/**
 * @fileoverview In-memory Okapi BM25 scorer for sparse keyword retrieval.
 * Operates on chunks saved to `storage/chunks.json` during ingestion.
 */

/**
 * @typedef {object} ChunkRecord
 * @property {string} id - Deterministic MD5 chunk identifier.
 * @property {string} topic - Source domain (`javascript`, `nodejs`, or `react`).
 * @property {string} source - Relative file path under `data/`.
 * @property {number} chunkIndex - Zero-based chunk index within the source file.
 * @property {string} text - Chunk text content.
 */

/**
 * @typedef {object} BM25SearchResult
 * @property {ChunkRecord} chunk - Matched chunk record.
 * @property {number} score - BM25 relevance score.
 */

/**
 * Normalizes and splits text into lowercase alphanumeric/underscore tokens.
 *
 * @param {string} text - Input text to tokenize.
 * @returns {string[]} Array of normalized tokens.
 */
function tokenize(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * In-memory Okapi BM25 index over document chunks.
 */
export class BM25Index {
  /**
   * Builds term-frequency and inverse-document-frequency statistics for the corpus.
   *
   * @param {ChunkRecord[]} chunks - Indexed document chunks.
   * @param {object} [options] - BM25 hyperparameters.
   * @param {number} [options.k1=1.5] - Term frequency saturation parameter.
   * @param {number} [options.b=0.75] - Document length normalization factor (0..1).
   */
  constructor(chunks, { k1 = 1.5, b = 0.75 } = {}) {
    this.chunks = chunks;
    this.k1 = k1;
    this.b = b;
    this.docCount = chunks.length;
    this.docTokens = chunks.map((c) => tokenize(c.text));
    this.avgDocLen =
      this.docTokens.reduce((sum, tokens) => sum + tokens.length, 0) /
      Math.max(this.docCount, 1);

    // Document frequency per term
    this.df = new Map();
    for (const tokens of this.docTokens) {
      const unique = new Set(tokens);
      for (const term of unique) {
        this.df.set(term, (this.df.get(term) || 0) + 1);
      }
    }
  }

  /**
   * Scores all chunks against the query using Okapi BM25 and returns the top-K matches.
   *
   * @param {string} query - User search query.
   * @param {number} [topK=10] - Maximum number of results to return.
   * @param {object} [options] - Optional search filters.
   * @param {string} [options.topic] - Optional topic filter (`javascript`, `nodejs`, or `react`).
   * @returns {BM25SearchResult[]} Ranked chunks sorted by descending BM25 score.
   */
  search(query, topK = 10, { topic } = {}) {
    const queryTerms = tokenize(query);
    const scores = [];

    for (let i = 0; i < this.docCount; i++) {
      if (topic && this.chunks[i].topic !== topic) continue;
      const tokens = this.docTokens[i];
      const docLen = tokens.length;
      if (docLen === 0) continue;

      const tfMap = new Map();
      for (const t of tokens) {
        tfMap.set(t, (tfMap.get(t) || 0) + 1);
      }

      let score = 0;
      for (const term of queryTerms) {
        const tf = tfMap.get(term) || 0;
        if (tf === 0) continue;

        const df = this.df.get(term) || 0;
        const idf = Math.log((this.docCount - df + 0.5) / (df + 0.5) + 1);
        const denom = tf + this.k1 * (1 - this.b + this.b * (docLen / this.avgDocLen));
        score += idf * ((tf * (this.k1 + 1)) / denom);
      }

      if (score > 0) {
        scores.push({ chunk: this.chunks[i], score });
      }
    }

    return scores.sort((a, b) => b.score - a.score).slice(0, topK);
  }
}
