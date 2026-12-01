/**
 * @fileoverview Indexing pipeline for the Hybrid RAG project.
 * Reads Markdown docs from `data/`, cleans and chunks them, saves the local
 * BM25 chunk store (`storage/chunks.json`), generates Cohere embeddings in batches
 * of up to 96 texts, and upserts vectors + payloads into Qdrant Cloud.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { QdrantClient } from '@qdrant/js-client-rest';
import { config } from './config.js';
import { chunkText } from './chunker.js';
import { embedTexts, sleep } from './embeddings.js';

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

const ALLOWED_TOPICS = ['javascript', 'nodejs', 'react'];

/**
 * Parses CLI flags and optional topic names.
 * Defaults to all topics when no topic names are passed.
 *
 * @param {string[]} args - CLI arguments (`process.argv.slice(2)`).
 * @returns {{ topics: string[], bm25Only: boolean }} Parsed topics and mode flag.
 */
function parseCliArgs(args) {
  const bm25Only = args.includes('--bm25-only');
  const topicArgs = args.filter((arg) => arg !== '--bm25-only');

  if (topicArgs.length === 0) {
    return { topics: ALLOWED_TOPICS, bm25Only };
  }

  const requested = topicArgs.map((arg) => arg.trim().toLowerCase()).filter(Boolean);
  const invalid = requested.filter((t) => !ALLOWED_TOPICS.includes(t));

  if (invalid.length > 0) {
    console.error(
      `Invalid topic(s): ${invalid.join(', ')}. Allowed topics: ${ALLOWED_TOPICS.join(', ')}`
    );
    process.exit(1);
  }

  return { topics: [...new Set(requested)], bm25Only };
}

/**
 * Executes the end-to-end ingestion workflow for all topics or selected CLI topics:
 * 1. Collects and chunks Markdown files for the selected topic(s).
 * 2. Merges the new chunks into `storage/chunks.json` for local BM25 sparse retrieval.
 * 3. Unless `--bm25-only` is set, creates/validates the Qdrant collection and embeds/upserts chunks.
 *
 * Usage:
 *   `npm run ingest`            -> ingests all topics (BM25 + Qdrant)
 *   `npm run ingest nodejs`     -> ingests only `nodejs` (BM25 + Qdrant)
 *   `npm run build-bm25`        -> builds only `storage/chunks.json` for BM25
 *
 * @returns {Promise<void>}
 */
async function main() {
  const { topics, bm25Only } = parseCliArgs(process.argv.slice(2));

  if (!bm25Only && (!config.cohereApiKey || !config.qdrantUrl || !config.qdrantApiKey)) {
    console.error('Missing COHERE_API_KEY, QDRANT_URL, or QDRANT_API_KEY in .env');
    process.exit(1);
  }

  console.log(`${bm25Only ? 'Building BM25 chunks' : 'Ingesting'} for topic(s): ${topics.join(', ')}`);
  const newChunks = [];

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

        newChunks.push({
          id,
          topic,
          source: `${topic}/${file.source}`,
          chunkIndex: idx,
          text,
        });
      });
    }
  }

  console.log(`Total chunks to index: ${newChunks.length}`);
  if (newChunks.length === 0) return;

  // Merge into local BM25 chunk store so ingesting one topic preserves previously ingested topics
  await fs.mkdir(config.storageDir, { recursive: true });
  const existingChunks = await fs
    .readFile(config.chunksFile, 'utf8')
    .then((raw) => JSON.parse(raw))
    .catch(() => []);
  const selectedTopicSet = new Set(topics);
  const mergedChunks = [
    ...existingChunks.filter((chunk) => !selectedTopicSet.has(chunk.topic)),
    ...newChunks,
  ];
  await fs.writeFile(config.chunksFile, JSON.stringify(mergedChunks, null, 2), 'utf8');
  console.log(
    `Saved ${mergedChunks.length} total chunks to local BM25 store (${config.chunksFile})`
  );

  if (bm25Only) {
    console.log('BM25 chunk store built! (Skipped Qdrant/Cohere because --bm25-only was set)');
    return;
  }

  const qdrant = new QdrantClient({
    url: config.qdrantUrl,
    apiKey: config.qdrantApiKey,
  });

  // Ensure Qdrant collection exists and matches Cohere's embedding dimension
  const collections = await qdrant.getCollections();
  const exists = collections.collections.some((c) => c.name === config.qdrantCollection);

  if (!exists) {
    await qdrant.createCollection(config.qdrantCollection, {
      vectors: { size: config.embeddingDimension, distance: 'Cosine' },
    });
    console.log(
      `Created Qdrant collection "${config.qdrantCollection}" (size=${config.embeddingDimension})`
    );
  } else {
    const info = await qdrant.getCollection(config.qdrantCollection);
    const existingSize = info.config?.params?.vectors?.size;
    if (existingSize && existingSize !== config.embeddingDimension) {
      throw new Error(
        `Qdrant collection "${config.qdrantCollection}" has vector size ${existingSize}, expected ${config.embeddingDimension}. Delete/recreate it or set a new QDRANT_COLLECTION in .env.`
      );
    }
  }

  // Embed in batches of up to 96 texts per Cohere request, skipping already-indexed chunks
  const batchSize = 96;
  const batchDelayMs = 1000;

  for (let i = 0; i < newChunks.length; i += batchSize) {
    const batch = newChunks.slice(i, i + batchSize);
    const existingPoints = await qdrant.retrieve(config.qdrantCollection, {
      ids: batch.map((c) => c.id),
      with_payload: false,
      with_vector: false,
    });
    const existingIds = new Set(existingPoints.map((p) => String(p.id)));
    const pendingChunks = batch.filter((c) => !existingIds.has(c.id));

    const processedCount = Math.min(i + batchSize, newChunks.length);
    if (pendingChunks.length === 0) {
      console.log(`Skipped ${processedCount}/${newChunks.length} chunks (already indexed)`);
      continue;
    }

    const vectors = await embedTexts(
      pendingChunks.map((c) => c.text),
      { inputType: 'search_document' }
    );

    const points = pendingChunks.map((chunk, idx) => ({
      id: chunk.id,
      vector: vectors[idx],
      payload: {
        topic: chunk.topic,
        source: chunk.source,
        chunkIndex: chunk.chunkIndex,
        text: chunk.text,
      },
    }));

    await qdrant.upsert(config.qdrantCollection, { wait: true, points });
    console.log(`Upserted ${processedCount}/${newChunks.length} chunks (+${points.length} new)`);

    if (i + batchSize < newChunks.length) {
      await sleep(batchDelayMs);
    }
  }

  console.log('Ingestion complete!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
