/**
 * @fileoverview Hybrid RAG query CLI.
 * Runs dense vector retrieval (Cohere query embedding + Qdrant Cloud) and
 * sparse keyword retrieval (BM25), merges both ranked lists via Reciprocal
 * Rank Fusion (RRF), and generates a grounded answer with Gemini.
 */

import fs from 'node:fs/promises';
import { GoogleGenAI } from '@google/genai';
import { QdrantClient } from '@qdrant/js-client-rest';
import { config } from './config.js';
import { embedTexts } from './embeddings.js';
import { BM25Index } from './bm25.js';
import { reciprocalRankFusion } from './rrf.js';

/**
 * Parses the user question from CLI arguments, executes hybrid retrieval
 * (Qdrant dense + BM25 sparse + RRF), and prints the Gemini-generated answer
 * along with the top fused source citations.
 *
 * @returns {Promise<void>}
 */
async function main() {
  const question = process.argv.slice(2).join(' ').trim();
  if (!question) {
    console.error('Usage: npm run query "Your question here"');
    process.exit(1);
  }

  if (!config.geminiApiKey || !config.cohereApiKey || !config.qdrantUrl || !config.qdrantApiKey) {
    console.error(
      'Missing GEMINI_API_KEY, COHERE_API_KEY, QDRANT_URL, or QDRANT_API_KEY in .env'
    );
    process.exit(1);
  }

  const ai = new GoogleGenAI({ apiKey: config.geminiApiKey });
  const qdrant = new QdrantClient({
    url: config.qdrantUrl,
    apiKey: config.qdrantApiKey,
  });

  // 1. Dense Retrieval (Cohere query embedding + Qdrant)
  const [queryVector] = await embedTexts([question], { inputType: 'search_query' });
  const denseResponse = await qdrant.query(config.qdrantCollection, {
    query: queryVector,
    limit: config.topKDense,
    with_payload: true,
  });

  const denseRanked = denseResponse.points.map((hit) => ({
    id: String(hit.id),
    topic: hit.payload.topic,
    source: hit.payload.source,
    text: hit.payload.text,
  }));

  // 2. Sparse Retrieval (BM25)
  const chunksRaw = await fs.readFile(config.chunksFile, 'utf8');
  const chunks = JSON.parse(chunksRaw);
  const bm25 = new BM25Index(chunks);
  const sparseResults = bm25.search(question, config.topKSparse);

  const sparseRanked = sparseResults.map((res) => ({
    id: String(res.chunk.id),
    topic: res.chunk.topic,
    source: res.chunk.source,
    text: res.chunk.text,
  }));

  // 3. Reciprocal Rank Fusion (RRF)
  const topChunks = reciprocalRankFusion([denseRanked, sparseRanked], {
    k: config.rrfK,
    topK: config.topKFinal,
  });

  // 4. Generate grounded answer with Gemini
  const contextBlock = topChunks
    .map((c, idx) => `[${idx + 1}] (${c.source})\n${c.text}`)
    .join('\n\n---\n\n');

  const prompt = `You are a helpful developer documentation assistant for JavaScript, Node.js, and React.
Answer the user's question using ONLY the provided context. Cite sources using [1], [2], etc.
If the context does not contain enough information, say so clearly.

Context:
${contextBlock}

Question: ${question}`;

  const response = await ai.models.generateContent({
    model: config.generationModel,
    contents: prompt,
  });

  console.log('\n=== Answer ===\n');
  console.log(response.text);
  console.log('\n=== Sources Used (RRF Top Chunks) ===');
  topChunks.forEach((c, idx) => {
    console.log(`[${idx + 1}] ${c.source} (rrf=${c.rrfScore.toFixed(4)})`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
