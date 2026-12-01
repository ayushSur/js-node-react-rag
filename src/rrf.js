/**
 * @fileoverview Reciprocal Rank Fusion (RRF) for combining multiple ranked retrieval lists.
 *
 * Formula: `score(doc) = sum( 1 / (k + rank) )`
 */

/**
 * @typedef {object} RankedChunk
 * @property {string} id - Unique chunk identifier used for deduplication across lists.
 * @property {string} topic - Source domain (`javascript`, `nodejs`, or `react`).
 * @property {string} source - Relative file path under `data/`.
 * @property {string} text - Chunk text content.
 */

/**
 * @typedef {RankedChunk & { rrfScore: number }} FusedChunk
 */

/**
 * Merges multiple ranked retrieval lists (e.g., dense Qdrant + sparse BM25)
 * into a single deduplicated list sorted by descending RRF score.
 *
 * @param {RankedChunk[][]} rankedLists - Array of ranked result lists, each ordered best-first.
 * @param {object} [options] - Fusion parameters.
 * @param {number} [options.k=60] - Smoothing constant that dampens high-rank dominance.
 * @param {number} [options.topK=6] - Maximum number of fused chunks to return.
 * @returns {FusedChunk[]} Top-K fused chunks sorted by descending `rrfScore`.
 */
export function reciprocalRankFusion(rankedLists, { k = 60, topK = 6 } = {}) {
  const fused = new Map();

  for (const list of rankedLists) {
    list.forEach((item, index) => {
      const rank = index + 1;
      const rrfScore = 1 / (k + rank);
      const existing = fused.get(item.id);

      if (existing) {
        existing.rrfScore += rrfScore;
      } else {
        fused.set(item.id, { ...item, rrfScore });
      }
    });
  }

  return Array.from(fused.values())
    .sort((a, b) => b.rrfScore - a.rrfScore)
    .slice(0, topK);
}
