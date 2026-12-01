/**
 * @fileoverview One-time script to download curated official Markdown docs for:
 *   1. JavaScript (MDN Web Docs)
 *   2. Node.js (Node.js core API docs)
 *   3. React (react.dev Learn & Reference docs)
 *
 * Uses shallow sparse git clones in a temp directory and copies only the
 * selected Markdown files into `./data/{javascript,nodejs,react}/`.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', 'data');

/**
 * Executes a `git` CLI command synchronously with inherited stdio.
 *
 * @param {string[]} args - Arguments passed to `git`.
 * @param {string} cwd - Working directory for the command.
 * @returns {void}
 */
function runGit(args, cwd) {
  execFileSync('git', args, { cwd, stdio: 'inherit' });
}

/**
 * Recursively copies `.md` and `.mdx` files from `srcDir` to `destDir`
 * that satisfy `filterFn`.
 *
 * @param {string} srcDir - Source directory path.
 * @param {string} destDir - Destination directory path.
 * @param {(filePath: string) => boolean} [filterFn] - Optional predicate to include/exclude files.
 * @returns {Promise<number>} Number of files copied.
 */
async function copyDirFiltered(srcDir, destDir, filterFn = () => true) {
  const entries = await fs.readdir(srcDir, { withFileTypes: true });
  let count = 0;

  for (const entry of entries) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);

    if (entry.isDirectory()) {
      count += await copyDirFiltered(srcPath, destPath, filterFn);
    } else if (entry.isFile() && /\.(md|mdx)$/i.test(entry.name) && filterFn(srcPath)) {
      await fs.mkdir(destDir, { recursive: true });
      await fs.copyFile(srcPath, destPath);
      count += 1;
    }
  }
  return count;
}

/**
 * Performs a shallow sparse git clone of `repoUrl`, extracts only `sparsePaths`,
 * copies matching Markdown files into `data/<targetSubdir>/`, and removes the temp clone.
 *
 * @param {object} options - Fetch options.
 * @param {string} options.name - Short label used for logging and temp directory naming.
 * @param {string} options.repoUrl - Git repository URL to clone.
 * @param {string[]} options.sparsePaths - Repository-relative directories to sparse-checkout.
 * @param {string} options.targetSubdir - Subdirectory under `data/` where files are saved.
 * @param {(filePath: string) => boolean} [options.postFilter] - Optional file filter applied during copy.
 * @returns {Promise<number>} Total number of Markdown files saved.
 */
async function sparseCloneAndCopy({ name, repoUrl, sparsePaths, targetSubdir, postFilter }) {
  const tmpBase = await fs.mkdtemp(path.join(os.tmpdir(), `rag-fetch-${name}-`));
  const repoDir = path.join(tmpBase, 'repo');

  try {
    console.log(`\n==> Fetching ${name} docs from ${repoUrl}...`);
    runGit(['clone', '--depth', '1', '--filter=blob:none', '--sparse', repoUrl, repoDir], tmpBase);
    runGit(['sparse-checkout', 'set', ...sparsePaths], repoDir);

    const destRoot = path.join(DATA_DIR, targetSubdir);
    await fs.rm(destRoot, { recursive: true, force: true });

    let totalFiles = 0;
    for (const relPath of sparsePaths) {
      const srcPath = path.join(repoDir, relPath);
      const stat = await fs.stat(srcPath).catch(() => null);
      if (!stat) continue;

      if (stat.isDirectory()) {
        const subName = path.basename(relPath);
        totalFiles += await copyDirFiltered(
          srcPath,
          path.join(destRoot, subName),
          postFilter
        );
      } else if (stat.isFile()) {
        await fs.mkdir(destRoot, { recursive: true });
        await fs.copyFile(srcPath, path.join(destRoot, path.basename(srcPath)));
        totalFiles += 1;
      }
    }

    console.log(`Saved ${totalFiles} Markdown files to data/${targetSubdir}/`);
    return totalFiles;
  } finally {
    await fs.rm(tmpBase, { recursive: true, force: true });
  }
}

/**
 * Downloads curated Node.js, React, and JavaScript documentation into `./data/`.
 *
 * @returns {Promise<void>}
 */
async function main() {
  await fs.mkdir(DATA_DIR, { recursive: true });

  // 1. Node.js core API docs (curated core modules)
  const allowedNodeFiles = new Set([
    'fs.md',
    'http.md',
    'stream.md',
    'events.md',
    'crypto.md',
    'path.md',
    'process.md',
    'buffer.md',
    'url.md',
    'timers.md',
    'errors.md',
    'async_context.md',
    'child_process.md',
    'os.md',
    'util.md',
  ]);

  await sparseCloneAndCopy({
    name: 'nodejs',
    repoUrl: 'https://github.com/nodejs/node.git',
    sparsePaths: ['doc/api'],
    targetSubdir: 'nodejs',
    postFilter: (filePath) => allowedNodeFiles.has(path.basename(filePath)),
  });

  // 2. React official docs (Learn + Reference)
  await sparseCloneAndCopy({
    name: 'react',
    repoUrl: 'https://github.com/reactjs/react.dev.git',
    sparsePaths: ['src/content/learn', 'src/content/reference/react'],
    targetSubdir: 'react',
  });

  // 3. JavaScript MDN docs (Guide + key Global Objects)
  await sparseCloneAndCopy({
    name: 'javascript',
    repoUrl: 'https://github.com/mdn/content.git',
    sparsePaths: [
      'files/en-us/web/javascript/guide',
      'files/en-us/web/javascript/reference/global_objects/array',
      'files/en-us/web/javascript/reference/global_objects/promise',
      'files/en-us/web/javascript/reference/global_objects/object',
      'files/en-us/web/javascript/reference/global_objects/map',
      'files/en-us/web/javascript/reference/global_objects/set',
      'files/en-us/web/javascript/reference/global_objects/json',
      'files/en-us/web/javascript/reference/global_objects/function',
    ],
    targetSubdir: 'javascript',
  });

  console.log('\nAll datasets downloaded into ./data successfully!');
}

main().catch((err) => {
  console.error('Failed to fetch docs:', err);
  process.exit(1);
});
