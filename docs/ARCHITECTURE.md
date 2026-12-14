# CUMZ architecture

CUMZ is the second iteration of Cumatron, a project that used to make poems by randomly combining spreadsheet cells, in the spirit of Raymond Queneau's *Cent mille milliards de poèmes*. This version uses semantic search over a shared PDF corpus to find source passages for new writing.

## System overview

![Diagram of CUMZ clients, Cloudflare Worker, AI, D1 and Vectorize](images/cumz-architecture.svg)

### Browser application

The React app is built with Vite. `src/App.jsx` owns the search, writing, document-management, PDF-import, and settings flows. `src/Chat.jsx` provides a small chat panel that reuses the same search and writing functions. `src/pdfCorpus.js` extracts selectable PDF text one page at a time and splits it into short passages. It keeps each passage's document name, page, and fragment number so the UI can cite its sources.

The original PDF is not uploaded. The browser sends passage batches to the API only when a curator chooses to save them. Batches contain at most 24 passages. A curator token is held in browser local storage and sent to the indexing and removal routes.

### API and Cloudflare services

`src/cloudflareApi.js` calls the `/api` endpoints. In production, `worker/index.js` handles those routes and serves the static Vite build through the Assets binding. `functions/api/[[path]].js` forwards Pages API requests to the Worker. During local Vite development, `vite.config.js` proxies `/api` to the deployed Worker by default.

The Worker uses:

- **Workers AI** to embed passage text during indexing and queries during search, and to write poems.
- **Vectorize** to store and search passage embeddings and their metadata.
- **D1** to keep the catalog of active passage IDs and document/page information. The SQL schema is in `worker/schema.sql`.

The embedding model and vector dimensions are set in `worker/index.js`. Writing model choices and default prompts are in `src/config.js`; the Worker limits which writing models it accepts.

## Request flows

![Step-by-step corpus indexing, search and writing flow](images/cumz-data-flow.svg)

### Add a PDF

1. The curator selects a PDF in the browser.
2. PDF.js extracts selectable text locally. Pages are filtered and split into passages.
3. On save, the browser sends passages and source labels in batches of up to 24, using the curator token.
4. The Worker embeds each batch with Workers AI, writes passage metadata to D1, and upserts vectors and metadata into Vectorize.

The shared corpus consists of extracted passages, source details, and embeddings; it does not contain the original PDF file. If a batch fails, the browser reports the failure. Scanned image-only pages are not OCR'd.

### Search and write

1. The browser sends a topic to `/api/search`.
2. The Worker embeds the query and asks Vectorize for up to eight nearest passages.
3. It checks the returned passage IDs against D1, then returns active matches and similarity scores.
4. The browser sends the topic, selected passage text, prompt settings, and up to two recent local poems to `/api/write`.
5. Workers AI writes the poem. The browser stores that poem and its source references in local storage.

The embedding score is a ranking signal. It does not establish that two ideas are truly related. The writing model may also misread or ignore its context.

## Storage and privacy boundaries

| Data | Where it lives | Shared across users? |
| --- | --- | --- |
| Original PDF | Curator's device while being read | No; it is not uploaded |
| Extracted corpus passages and source labels | Cloudflare D1 and Vectorize | Yes |
| Embeddings | Cloudflare Vectorize | Yes |
| Search query and generated poem request | Sent to the Cloudflare API to perform the request | No persistent shared history is implemented |
| Poem history and source references | Browser `localStorage` | No |
| Writing and embedding settings | Browser `localStorage` | No |
| Curator token | Browser `localStorage`; sent for protected corpus operations | No; keep it among curators |

The code currently stores only the passage IDs and document/page fields in D1; passage text and source labels are also attached as Vectorize metadata. The D1 catalog is used to filter out vectors that have been removed.

## Current scope

- Everyone searches the same shared PDF library.
- A curator manages documents from the existing page's document-management controls. A separate hidden `/internal` administration route is not implemented.
- The chat panel is transient page state, not a system of persistent, multiple chat threads.
- Poem history is local to each browser. Clearing that browser's site data removes it.
- No OCR is provided for scanned PDFs.
- API search and writing are public in the current Worker. Corpus indexing and removal require `CURATOR_TOKEN`.

## Main code map

| File | Responsibility |
| --- | --- |
| `src/App.jsx` | Main interface, import, corpus management, search, writing, local memory |
| `src/Chat.jsx` | Transient chat panel using the shared search/write functions |
| `src/pdfCorpus.js` | Browser-side PDF text extraction and passage splitting |
| `src/cloudflareApi.js` | Browser API client |
| `src/config.js` | Local model and prompt preferences, default writing instructions |
| `functions/api/[[path]].js` | Cloudflare Pages API forwarding |
| `worker/index.js` | API routes and Cloudflare AI, D1, and Vectorize operations |
| `worker/schema.sql` | D1 fragment catalog schema |
| `wrangler.toml` | Worker bindings and deployment configuration |
