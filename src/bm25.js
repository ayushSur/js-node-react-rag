/**
 * Simple in-memory BM25 scorer for sparse keyword retrieval.
 * Operates on chunks saved to storage/chunks.json during ingestion.
 */

function tokenize(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

export class BM25Index {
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

  search(query, topK = 10) {
    const queryTerms = tokenize(query);
    const scores = [];

    for (let i = 0; i < this.docCount; i++) {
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
