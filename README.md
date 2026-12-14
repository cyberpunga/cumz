# CUMZ

CUMZ is the second iteration of Cumatron: a shared library of PDFs guides new poems through semantic search. The original Cumatron recombined randomly selected spreadsheet cells, inspired by Raymond Queneau's *Cent mille milliards de poèmes*. CUMZ keeps the playful recombination of source material, but searches document passages by meaning and asks a language model to write from the passages it finds.

## How it works

![CUMZ system architecture](docs/images/cumz-architecture.svg)

PDFs are read in the curator's browser. The PDF file itself is not uploaded. When the curator saves, extracted text passages and source details are sent in small batches to the shared Cloudflare service. Cloudflare creates and stores one embedding per passage. Readers' searches are embedded on the service, matched against that shared index, and the best passages are sent to a writing model. Each browser keeps its own poem history and writing preferences.

![CUMZ data flow](docs/images/cumz-data-flow.svg)

See [the architecture guide](docs/ARCHITECTURE.md) for components, API routes, storage boundaries, and current limitations.

## Run locally

```sh
npm install
npm run dev
```

The Vite development server serves the interface and proxies `/api` requests to the deployed Cloudflare Worker by default. Set `VITE_API_PROXY_TARGET` to use another Worker. Corpus changes and AI requests still go to that Worker.

## Worker development and deployment

The Worker uses Workers AI, Vectorize, and D1. Configure a Vectorize index and the curator secret:

```sh
npx wrangler vectorize create margen-index --dimensions=256 --metric=cosine
npx wrangler secret put CURATOR_TOKEN
npm run cf:dev
```

Sign in with `npx wrangler login`, then deploy with:

```sh
npm run cf:deploy
```

Only curators need the secret. Searching and writing are public in the current prototype. The app's document management controls are in the existing interface; a separate `/internal` admin route is not implemented in this version.

## Privacy and limits

- The original PDF is read in the browser and is not sent to the server.
- Saving sends extracted passage text and document, page, and fragment labels to Cloudflare. These passages and their embeddings form the shared corpus.
- Poems, poem source references, and writing settings are stored in that browser's `localStorage`; they are not shared between browsers.
- The small chat panel keeps its conversation in page memory and does not persist a separate set of chat threads.
- PDF text extraction does not perform OCR. Image-only scanned pages need OCR before their text can be indexed.
- Workers AI has a daily usage allowance and Vectorize has storage and query limits. This is a shared prototype, not an unlimited public service. Check Cloudflare's current [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) and [Vectorize pricing](https://developers.cloudflare.com/vectorize/platform/pricing/).
