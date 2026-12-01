/**
 * Cleans raw Markdown (strips YAML frontmatter and collapses excess whitespace)
 * and splits it into overlapping chunks for indexing.
 */

export function cleanMarkdown(rawText) {
  // Remove YAML frontmatter (--- ... ---)
  const withoutFrontmatter = rawText.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
  // Normalize line endings and collapse 3+ newlines into 2
  return withoutFrontmatter.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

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
