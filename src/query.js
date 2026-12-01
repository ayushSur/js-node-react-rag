/**
 * @fileoverview Hybrid RAG query CLI.
 * Delegates retrieval and answer generation to `src/rag.js` and prints the result.
 */

import { askRag } from './rag.js';

/**
 * Parses the user question from CLI arguments and prints the Hybrid RAG answer
 * and top RRF source citations.
 *
 * @returns {Promise<void>}
 */
async function main() {
  const question = process.argv.slice(2).join(' ').trim();
  if (!question) {
    console.error('Usage: npm run query "Your question here"');
    process.exit(1);
  }

  const { answer, sources, stats } = await askRag(question);

  console.log('\n=== Answer ===\n');
  console.log(answer);
  console.log(`\n=== Sources Used (RRF Top Chunks, ${stats.durationMs}ms) ===`);
  sources.forEach((c, idx) => {
    console.log(`[${idx + 1}] ${c.source} (${c.matchedBy}, rrf=${c.rrfScore.toFixed(4)})`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
