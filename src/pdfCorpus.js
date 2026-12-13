function stableId(file) {
  return `${file.name}:${file.size}`;
}

export async function extractPdfPages(file) {
  const [{ getDocument, GlobalWorkerOptions }, workerModule] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]);
  GlobalWorkerOptions.workerSrc = workerModule.default;
  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await getDocument({ data }).promise;
  const pages = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    const text = content.items.map((item) => ("str" in item ? item.str : "")).join(" ").replace(/\s+/g, " ").trim();
    const chunks = text
      .split(/(?<=[.!?])\s+(?=[A-ZÀ-ÖØ-Þ0-9])/)
      .map((chunk) => chunk.trim())
      .filter((chunk) => chunk.length >= 70 && chunk.length <= 700)
      .filter((chunk) => !looksLikePdfNoise(chunk));
    pages.push({
      documentId: stableId(file),
      title: file.name.replace(/\.pdf$/i, ""),
      page: pageNumber,
      text,
      chunks,
    });
  }
  return pages;
}

function looksLikePdfNoise(text) {
  const words = text.split(/\s+/);
  const alpha = (text.match(/[A-Za-zÀ-ÿ]/g) || []).length;
  const digits = (text.match(/\d/g) || []).length;
  const symbols = (text.match(/[|•▪◆]/g) || []).length;
  const navigation = /\b(click|page \d+|contents|table of contents|www\.|http|copyright|et al\.|doi:|isbn|issn|references|bibliography)\b/i;
  const capitalized = (text.match(/\b[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ'-]+\b/g) || []).length;
  return alpha / Math.max(text.length, 1) < 0.55 || digits / Math.max(text.length, 1) > 0.18 || symbols > 2 || words.length < 10 || capitalized / words.length > 0.5 || navigation.test(text);
}
