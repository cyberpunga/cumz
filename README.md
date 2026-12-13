# cumz

A browser application for experimenting with document-grounded creative writing. It extracts text from local PDFs, ranks passages by embedding similarity, prompts a small language model to write from those passages, and stores poems with their source references in browser-local memory.

## Run

```sh
npm install
npm run dev
```

Open the local address printed by Vite and add PDF files. Text extraction, embeddings, and text generation run in the browser. Model weights are downloaded from Hugging Face on first use. Poems and their source references are stored in local storage on that device.

PDFs containing only scanned images need OCR; this prototype reports when no selectable text is present.
