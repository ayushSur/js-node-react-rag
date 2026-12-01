/**
 * Reciprocal Rank Fusion (RRF) combines ranked results from dense (Qdrant)
 * and sparse (BM25) retrieval into a single ranked list.
 *
 * Formula: score(doc) = sum( 1 / (k + rank) )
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
