/**
 * @fileoverview Indexing pipeline for the Hybrid RAG project.
 * Reads Markdown docs from `data/`, cleans and chunks them, saves the local
 * BM25 chunk store (`storage/chunks.json`), generates Gemini embeddings,
 * and upserts vectors + payloads into Qdrant Cloud.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { QdrantClient } from '@qdrant/js-client-rest';
import { config } from './config.js';
import { chunkText } from './chunker.js';

/**
 * @typedef {object} MarkdownFileEntry
 * @property {string} topic - Domain name (`javascript`, `nodejs`, or `react`).
 * @property {string} source - POSIX relative path from the topic root.
 * @property {string} fullPath - Absolute filesystem path to the Markdown file.
 */

/**
 * Recursively collects all `.md` and `.mdx` files inside a topic directory.
 *
 * @param {string} dir - Directory currently being traversed.
 * @param {string} topic - Topic label attached to discovered files.
 * @param {string} [baseDir=dir] - Root topic directory used to compute relative paths.
 * @returns {Promise<MarkdownFileEntry[]>} List of discovered Markdown file entries.
 */
async function collectMarkdownFiles(dir, topic, baseDir = dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectMarkdownFiles(fullPath, topic, baseDir)));
    } else if (entry.isFile() && /\.(md|mdx)$/i.test(entry.name)) {
      files.push({
        topic,
        source: path.relative(baseDir, fullPath).replace(/\\/g, '/'),
        fullPath,
      });
    }
  }
  return files;
}

/**
 * Executes the end-to-end ingestion workflow:
 * 1. Collects and chunks Markdown files across `javascript`, `nodejs`, and `react`.
 * 2. Writes `storage/chunks.json` for local BM25 sparse retrieval.
 * 3. Creates the Qdrant collection (if missing) using the detected embedding dimension.
 * 4. Embeds chunks in batches with Gemini and upserts them to Qdrant Cloud.
 *
 * @returns {Promise<void>}
 */
async function main() {
  if (!config.geminiApiKey || !config.qdrantUrl || !config.qdrantApiKey) {
    console.error('Missing GEMINI_API_KEY, QDRANT_URL, or QDRANT_API_KEY in .env');
    process.exit(1);
  }

  const ai = new GoogleGenAI({ apiKey: config.geminiApiKey });
  const qdrant = new QdrantClient({
    url: config.qdrantUrl,
    apiKey: config.qdrantApiKey,
  });

  const topics = ['javascript', 'nodejs', 'react'];
  const allChunks = [];

  for (const topic of topics) {
    const topicDir = path.join(config.dataDir, topic);
    const files = await collectMarkdownFiles(topicDir, topic).catch(() => []);
    console.log(`Found ${files.length} files for topic "${topic}"`);

    for (const file of files) {
      const raw = await fs.readFile(file.fullPath, 'utf8');
      const pieces = chunkText(raw, {
        chunkSize: config.chunkSize,
        chunkOverlap: config.chunkOverlap,
      });

      pieces.forEach((text, idx) => {
        const id = crypto
          .createHash('md5')
          .update(`${topic}:${file.source}:${idx}`)
          .digest('hex');

        allChunks.push({
          id,
          topic,
          source: `${topic}/${file.source}`,
          chunkIndex: idx,
          text,
        });
      });
    }
  }

  console.log(`Total chunks to index: ${allChunks.length}`);
  if (allChunks.length === 0) return;

  // Save chunks locally for BM25 sparse retrieval
  await fs.mkdir(config.storageDir, { recursive: true });
  await fs.writeFile(config.chunksFile, JSON.stringify(allChunks, null, 2), 'utf8');
  console.log(`Saved local BM25 chunk store to ${config.chunksFile}`);

  // Embed first chunk to detect vector dimension and ensure Qdrant collection exists
  const sampleRes = await ai.models.embedContent({
    model: config.embeddingModel,
    contents: allChunks[0].text,
  });
  const vectorSize = sampleRes.embeddings[0].values.length;

  const collections = await qdrant.getCollections();
  const exists = collections.collections.some((c) => c.name === config.qdrantCollection);

  if (!exists) {
    await qdrant.createCollection(config.qdrantCollection, {
      vectors: { size: vectorSize, distance: 'Cosine' },
    });
    console.log(`Created Qdrant collection "${config.qdrantCollection}" (size=${vectorSize})`);
  }

  // Embed and upsert in small batches
  const batchSize = 20;
  for (let i = 0; i < allChunks.length; i += batchSize) {
    const batch = allChunks.slice(i, i + batchSize);
    const points = [];

    for (const chunk of batch) {
      const embRes = await ai.models.embedContent({
        model: config.embeddingModel,
        contents: chunk.text,
      });
      points.push({
        id: chunk.id,
        vector: embRes.embeddings[0].values,
        payload: {
          topic: chunk.topic,
          source: chunk.source,
          chunkIndex: chunk.chunkIndex,
          text: chunk.text,
        },
      });
    }

    await qdrant.upsert(config.qdrantCollection, { wait: true, points });
    console.log(`Upserted ${Math.min(i + batchSize, allChunks.length)}/${allChunks.length} chunks`);
  }

  console.log('Ingestion complete!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
