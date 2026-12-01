/**
 * @fileoverview Cohere v2 Embeddings client (`embed-english-v3.0`, 1024 dimensions).
 * Supports batching up to 96 texts in a single HTTP request with automatic 429 retry.
 */

import { config } from './config.js';

const COHERE_EMBED_URL = 'https://api.cohere.com/v2/embed';

/**
 * Sleeps for the specified number of milliseconds.
 *
 * @param {number} ms - Duration to wait in milliseconds.
 * @returns {Promise<void>}
 */
export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Generates float embeddings for an array of texts using Cohere's v2 Embed API.
 * Retries automatically on HTTP 429 rate-limit responses.
 *
 * @param {string[]} texts - Batch of texts to embed (max 96 per Cohere API call).
 * @param {object} [options] - Embedding options.
 * @param {'search_document' | 'search_query'} [options.inputType='search_document'] -
 *   Use `'search_document'` during ingestion and `'search_query'` when embedding user questions.
 * @param {number} [options.maxRetries=5] - Maximum retry attempts on rate-limit errors.
 * @returns {Promise<number[][]>} Array of 1024-dimensional embedding vectors matching `texts` order.
 */
export async function embedTexts(
  texts,
  { inputType = 'search_document', maxRetries = 5 } = {}
) {
  if (!config.cohereApiKey) {
    throw new Error('Missing COHERE_API_KEY in .env');
  }
  if (texts.length === 0) return [];

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const res = await fetch(COHERE_EMBED_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.cohereApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: config.embeddingModel,
        texts,
        input_type: inputType,
        embedding_types: ['float'],
      }),
      signal: AbortSignal.timeout(30_000),
    });

    if (res.ok) {
      const data = await res.json();
      return data.embeddings.float;
    }

    const bodyText = await res.text();
    if (res.status === 429 && attempt < maxRetries) {
      const retryAfterSec = Number(res.headers.get('retry-after'));
      const waitMs =
        Number.isFinite(retryAfterSec) && retryAfterSec > 0
          ? retryAfterSec * 1000 + 1000
          : Math.min(60000, 10000 * (attempt + 1));

      console.warn(
        `Cohere rate limited (429). Waiting ${(waitMs / 1000).toFixed(1)}s before retry ${attempt + 1}/${maxRetries}...`
      );
      await sleep(waitMs);
      continue;
    }

    throw new Error(`Cohere embed API error (${res.status}): ${bodyText}`);
  }
}
