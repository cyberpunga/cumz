# Margen

Margen uses a shared, curated document corpus to guide new writing. PDF.js extracts text in the browser. A curator sends selected passages to a Cloudflare Worker, which creates embeddings once and stores them in Vectorize. Each request embeds only its query, retrieves relevant passages, and asks Workers AI to write from them. Poems and their source references remain in browser-local memory.

## Run locally

```sh
npm install
npm run dev
```

`npm run dev` starts the local interface and proxies API calls to the deployed Cloudflare Worker by default. Set `VITE_API_PROXY_TARGET` to use a different Worker. Corpus changes and AI requests still go to that Worker.

To develop or deploy the Worker itself, create a free Workers AI Vectorize index and set the curator secret:

```sh
npx wrangler vectorize create margen-index --dimensions=256 --metric=cosine
npx wrangler secret put CURATOR_TOKEN
npm run cf:dev
```

Enter the curator token in the app to add or refresh corpus passages. Keep that token among the curators. Searching and writing are public and use the account's Workers AI daily free allowance. Sign in with `npx wrangler login`, then deploy using `npm run cf:deploy`.

Workers AI has a 10,000 Neurons/day free allowance; requests fail after that allowance is exhausted. Vectorize's free allocation is 5 million stored vector dimensions and 30 million queried dimensions/month. Margen uses 256-dimensional embeddings, so the storage allowance is roughly 19,500 passages before metadata and index overhead. This is a small shared prototype, not an unlimited public service. See Cloudflare's current [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) and [Vectorize pricing](https://developers.cloudflare.com/vectorize/platform/pricing/).

PDFs containing only scanned images need OCR; the app reports when no selectable text is present. PDF extraction happens locally, but when a curator saves the corpus the extracted passage text and source labels are sent to Cloudflare and persist in Vectorize. Poems are not shared between browsers in this version.
