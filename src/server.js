/**
 * @fileoverview Lightweight local HTTP server for the Hybrid RAG web UI.
 * Serves `public/index.html` and exposes `POST /api/ask`.
 */

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { ROOT_DIR } from './config.js';
import { askRag, getBm25Index } from './rag.js';

const PORT = Number(process.env.PORT) || 3000;
const INDEX_HTML_PATH = path.join(ROOT_DIR, 'public', 'index.html');

/**
 * Reads and parses a JSON request body.
 *
 * @param {http.IncomingMessage} req - Incoming HTTP request.
 * @returns {Promise<Record<string, unknown>>} Parsed JSON payload.
 */
async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

/**
 * Sends a JSON HTTP response.
 *
 * @param {http.ServerResponse} res - HTTP response object.
 * @param {number} statusCode - HTTP status code.
 * @param {unknown} data - Serializable response body.
 * @returns {void}
 */
function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

/**
 * Handles incoming HTTP requests for the static UI and `/api/ask` endpoint.
 *
 * @param {http.IncomingMessage} req - Incoming HTTP request.
 * @param {http.ServerResponse} res - HTTP response object.
 * @returns {Promise<void>}
 */
async function handleRequest(req, res) {
  const urlPath = (req.url || '/').split('?')[0];

  if (req.method === 'GET' && urlPath === '/') {
    const html = await fs.readFile(INDEX_HTML_PATH, 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
    return;
  }

  if (req.method === 'POST' && urlPath === '/api/ask') {
    const reqStart = Date.now();
    try {
      const body = await readJsonBody(req);
      const question = typeof body.question === 'string' ? body.question : '';
      const topic = typeof body.topic === 'string' ? body.topic : 'all';
      console.log(`[server] POST /api/ask question="${question}" topic="${topic}"`);

      const result = await askRag(question, { topic });
      console.log(`[server] POST /api/ask completed in ${Date.now() - reqStart}ms`);
      sendJson(res, 200, result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unexpected server error';
      console.error(`[server] POST /api/ask failed after ${Date.now() - reqStart}ms:`, err);
      sendJson(res, 400, { error: message });
    }
    return;
  }

  sendJson(res, 404, { error: 'Not found' });
}

/**
 * Pre-warms the in-memory BM25 index and starts the local HTTP server.
 *
 * @returns {Promise<void>}
 */
async function startServer() {
  const bm25 = await getBm25Index();
  console.log(`Loaded BM25 index (${bm25.docCount} chunks)`);

  const server = http.createServer((req, res) => {
    handleRequest(req, res).catch((err) => {
      console.error('Unhandled request error:', err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: 'Internal server error' });
      }
    });
  });

  server.listen(PORT, () => {
    console.log(`Hybrid RAG UI running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
