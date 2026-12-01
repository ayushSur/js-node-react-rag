/**
 * @fileoverview Markdown cleaning and overlapping text chunking utilities.
 */

/**
 * Strips YAML frontmatter (`--- ... ---`), normalizes line endings to `\n`,
 * and collapses 3 or more consecutive newlines into a single blank line.
 *
 * @param {string} rawText - Raw Markdown file content.
 * @returns {string} Cleaned Markdown text ready for chunking.
 */
export function cleanMarkdown(rawText) {
  // Remove YAML frontmatter (--- ... ---)
  const withoutFrontmatter = rawText.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
  // Normalize line endings and collapse 3+ newlines into 2
  return withoutFrontmatter.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Splits Markdown text into overlapping character chunks, preferring to break
 * at paragraph boundaries (`\n\n`) when one occurs in the second half of the window.
 *
 * @param {string} text - Raw or pre-cleaned Markdown text.
 * @param {object} [options] - Chunking configuration.
 * @param {number} [options.chunkSize=1000] - Maximum character length per chunk.
 * @param {number} [options.chunkOverlap=150] - Number of overlapping characters carried into the next chunk.
 * @returns {string[]} Array of non-empty trimmed text chunks.
 */
export function chunkText(text, { chunkSize = 1000, chunkOverlap = 150 } = {}) {
  const cleaned = cleanMarkdown(text);
  if (!cleaned) return [];

  const chunks = [];
  let start = 0;

  while (start < cleaned.length) {
    let end = Math.min(start + chunkSize, cleaned.length);

    // Prefer breaking at a paragraph or newline boundary when not at the end
    if (end < cleaned.length) {
      const lastBreak = cleaned.lastIndexOf('\n\n', end);
      if (lastBreak > start + chunkSize * 0.5) {
        end = lastBreak;
      }
    }

    const slice = cleaned.slice(start, end).trim();
    if (slice) chunks.push(slice);

    if (end >= cleaned.length) break;
    start = Math.max(end - chunkOverlap, start + 1);
  }

  return chunks;
}
