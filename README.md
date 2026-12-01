# Hybrid RAG: JavaScript, Node.js & React Docs

A learning project implementing **Hybrid Retrieval-Augmented Generation (RAG)** in JavaScript (Node.js) using:

- **Dataset:** Curated official Markdown docs for **JavaScript** (MDN), **Node.js**, and **React** stored locally in `data/`
- **Embeddings:** Cohere (`embed-english-v3.0`, 1024 dims, batched up to 96 texts/request)
- **LLM Generation:** Google Gemini (`@google/genai` — `gemini-3.5-flash`)
- **Dense Retrieval:** Qdrant Cloud (`@qdrant/js-client-rest`)
- **Sparse Retrieval:** BM25 keyword search (in-memory over indexed chunks)
- **Fusion:** Reciprocal Rank Fusion (RRF)

## Project Structure

```text
js-node-react-rag/
├── data/                  # Downloaded Markdown docs (javascript/, nodejs/, react/)
├── scripts/
│   └── fetch-docs.js      # One-time script to download curated docs into data/
├── src/
│   ├── config.js          # Environment variables & model/chunking settings
│   ├── chunker.js         # Markdown cleaning & chunking helpers
│   ├── ingest.js          # Indexing pipeline: chunk -> embed -> Qdrant + local chunk store
│   ├── bm25.js            # Sparse BM25 scorer
│   ├── rrf.js             # Reciprocal Rank Fusion (dense + sparse)
│   └── query.js           # Query pipeline: dense + sparse -> RRF -> Gemini answer
├── storage/               # Generated at ingest time (chunks.json for BM25)
├── .env.example
└── package.json
```

## Getting Started

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Configure environment variables:**
   Copy `.env.example` to `.env` and fill in your `GEMINI_API_KEY`, `COHERE_API_KEY`, `QDRANT_URL`, and `QDRANT_API_KEY`.
3. **Index the docs into Qdrant Cloud (all topics, or one topic at a time):**
   ```bash
   # Ingest all topics (javascript, nodejs, react)
   npm run ingest

   # Or ingest one topic at a time
   npm run ingest nodejs
   npm run ingest react
   npm run ingest javascript

   # Or rebuild only the local BM25 chunk store (no Qdrant/Cohere calls)
   npm run build-bm25
   ```
4. **Ask questions via Hybrid RAG (CLI or Web UI):**
   ```bash
   # CLI
   npm run query "How does useEffect cleanup work in React?"

   # Local Web UI (http://localhost:3000)
   npm run ui
   ```
