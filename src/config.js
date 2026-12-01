/**
 * @fileoverview Centralized configuration for the Hybrid RAG pipeline.
 * Loads environment variables from `.env` and defines model names,
 * filesystem paths, chunking parameters, and retrieval/RRF defaults.
 */

import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Absolute path to the repository root directory. */
export const ROOT_DIR = path.resolve(__dirname, '..');

/**
 * Global application configuration.
 * @type {{
 *   geminiApiKey: string | undefined,
 *   qdrantUrl: string | undefined,
 *   qdrantApiKey: string | undefined,
 *   qdrantCollection: string,
 *   embeddingModel: string,
 *   generationModel: string,
 *   dataDir: string,
 *   storageDir: string,
 *   chunksFile: string,
 *   chunkSize: number,
 *   chunkOverlap: number,
 *   topKDense: number,
 *   topKSparse: number,
 *   topKFinal: number,
 *   rrfK: number
 * }}
 */
export const config = {
  geminiApiKey: process.env.GEMINI_API_KEY,
  qdrantUrl: process.env.QDRANT_URL,
  qdrantApiKey: process.env.QDRANT_API_KEY,
  qdrantCollection: process.env.QDRANT_COLLECTION || 'dev_docs_rag',

  // Models (@google/genai)
  embeddingModel: 'gemini-embedding-2',
  generationModel: 'gemini-3.5-flash',

  // Paths
  dataDir: path.join(ROOT_DIR, 'data'),
  storageDir: path.join(ROOT_DIR, 'storage'),
  chunksFile: path.join(ROOT_DIR, 'storage', 'chunks.json'),

  // Chunking & Retrieval defaults
  chunkSize: 1000,
  chunkOverlap: 150,
  topKDense: 10,
  topKSparse: 10,
  topKFinal: 6,
  rrfK: 60,
};
