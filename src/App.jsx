import React, { useMemo, useState } from "react";
import { extractPdfPages } from "./pdfCorpus";
import { composeWithCorpus, embedPassages, rankPassages } from "./semanticSearch";
import "./engine.css";

const MEMORY_KEY = "document-poetry-memory-v1";

function readMemory() {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(window.localStorage.getItem(MEMORY_KEY) || "[]");
  } catch (_) {
    return [];
  }
}

export default function EnginePage() {
  const [passages, setPassages] = useState([]);
  const [vectors, setVectors] = useState([]);
  const [indexedPassages, setIndexedPassages] = useState([]);
  const [memory, setMemory] = useState(readMemory);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [poem, setPoem] = useState("");
  const [status, setStatus] = useState("Carga PDFs para empezar a formar el corpus.");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [modelProgress, setModelProgress] = useState("");

  const documentCount = useMemo(() => new Set(passages.map((item) => item.documentId)).size, [passages]);

  async function handleFiles(event) {
    const files = Array.from(event.target.files || []).filter((file) => file.type === "application/pdf");
    if (!files.length) return;
    setBusy(true);
    setStatus(`Leyendo ${files.length} PDF${files.length === 1 ? "" : "s"} en este navegador…`);
    setProgress("");
    try {
      const extracted = [];
      for (let index = 0; index < files.length; index += 1) {
        setProgress(`${index + 1}/${files.length}: ${files[index].name}`);
        const pages = await extractPdfPages(files[index]);
        extracted.push(...pages);
      }
      setPassages(extracted);
      setVectors([]);
      setIndexedPassages([]);
      setResults([]);
      setPoem("");
      const readablePages = extracted.filter((item) => item.chunks.length).length;
      setStatus(
        readablePages
          ? `${readablePages} páginas con pasajes útiles de ${files.length} documentos. Los archivos se procesaron localmente.`
          : "No encontré texto seleccionable. Estos PDFs podrían necesitar OCR."
      );
    } catch (error) {
      setStatus(`No pude leer los PDFs: ${error.message}`);
    } finally {
      setBusy(false);
      setProgress("");
      event.target.value = "";
    }
  }

  async function searchCorpus(event) {
    event.preventDefault();
    if (!passages.length || !query.trim()) return;
    setBusy(true);
    setPoem("");
    setStatus("Cargando el modelo semántico y buscando relaciones…");
    try {
      let usable = indexedPassages;
      let indexedVectors = vectors;
      if (!usable.length || vectors.length !== usable.length) {
        const index = await embedPassages(passages);
        usable = index.passages;
        indexedVectors = index.vectors;
        setIndexedPassages(usable);
        setVectors(indexedVectors);
      }
      const ranked = await rankPassages(query.trim(), usable, indexedVectors);
      const topScore = ranked[0]?.score || 0;
      const filtered = topScore >= 0.2 ? ranked.filter(({ score }) => score >= Math.max(0.16, topScore - 0.16)).slice(0, 8) : [];
      setResults(filtered);
      setStatus(filtered.length
        ? `Encontré ${filtered.length} pasajes semánticamente cercanos. La cercanía sugiere una pista; no demuestra una relación.`
        : "No encontré pasajes con suficiente cercanía semántica. Prueba otra formulación.");
    } catch (error) {
      setStatus(`Falló la búsqueda semántica: ${error.message}`);
    } finally {
      setBusy(false);
    }
  }

  async function composePoem() {
    if (!results.length) return;
    const selected = results.slice(0, 8);
    setBusy(true);
    setStatus("Cargando el modelo de escritura local…");
    try {
    const nextPoem = await composeWithCorpus({
      topic: query.trim(),
      passages: selected.map(({ passage }) => passage),
      memories: memory,
      onProgress: (event) => setModelProgress(event.status === "progress" ? `Modelo de escritura ${Math.round(event.progress || 0)}%` : event.status || ""),
    });
    if (!nextPoem) throw new Error("El modelo no devolvió un poema. Intenta de nuevo.");
    const entry = {
      id: `${Date.now()}`,
      query: query.trim(),
      poem: nextPoem,
      sources: selected.map(({ passage }) => ({ title: passage.title, page: passage.page, chunk: passage.chunk, text: passage.text.slice(0, 240) })),
      createdAt: new Date().toISOString(),
    };
    const nextMemory = [entry, ...memory].slice(0, 50);
    setPoem(nextPoem);
    setMemory(nextMemory);
    window.localStorage.setItem(MEMORY_KEY, JSON.stringify(nextMemory));
    setStatus("Poema original generado localmente y guardado en la memoria del navegador.");
    } catch (error) {
      setStatus(`No pude generar el poema: ${error.message}`);
    } finally {
      setBusy(false);
      setModelProgress("");
    }
  }

  return (
    <main className="engine-page">
      <div className="engine-shell">
        <header className="engine-header">
          <a className="engine-home" href="/cumz/">CUMZ</a>
          <span>ESCRITURA ASISTIDA POR CORPUS</span>
        </header>
        <section className="engine-intro">
          <p className="eyebrow">UN EXPERIMENTO DE LECTURA Y ESCRITURA</p>
          <h1>Escribir desde<br />lo que se ha leído.</h1>
          <p className="engine-description">
            Carga documentos y pide un poema. El sistema encuentra pasajes cercanos a tu tema y le pide a un modelo local que escriba con el vocabulario y las ideas de esos textos. Puedes revisar qué influyó. Los PDFs y los poemas permanecen en este navegador.
          </p>
        </section>
        <section className="engine-panel corpus-panel">
          <div className="panel-heading"><span>01 / CORPUS</span><span>{documentCount} DOC · {passages.length} PÁG</span></div>
          <label className="upload-control">
            <input type="file" accept="application/pdf,.pdf" multiple onChange={handleFiles} disabled={busy} />
            <span className="upload-mark">＋</span>
            <span><strong>Agregar PDFs</strong><small>Se extrae texto por página; ningún archivo se sube.</small></span>
          </label>
          {passages.length > 0 && <div className="document-list">{Array.from(new Map(passages.map((p) => [p.documentId, p.title])).entries()).map(([id, title]) => <div key={id}><span className="status-dot" />{title}</div>)}</div>}
        </section>
        <section className="engine-panel prompt-panel">
          <div className="panel-heading"><span>02 / DESEO</span><span>¿QUÉ BUSCAMOS?</span></div>
          <form className="prompt-form" onSubmit={searchCorpus}>
            <label htmlFor="engine-query">¿Sobre qué quieres escribir?</label>
            <div className="prompt-row"><input id="engine-query" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Escribe un tema o una pregunta" /><button type="submit" disabled={busy || passages.length === 0 || !query.trim()}>{busy ? "BUSCANDO…" : "BUSCAR ↗"}</button></div>
          </form>
        </section>
        <p className="engine-status" role="status">{status}{progress ? ` ${progress}` : ""}</p>
        {results.length > 0 && <section className="results-section">
          <div className="panel-heading"><span>03 / LENTE DEL CORPUS</span><span>CONCEPTOS QUE INFLUYEN</span></div>
          <div className="passage-grid">{results.map(({ passage, score }, index) => <article className="passage-card" key={`${passage.documentId}-${passage.page}-${index}`}><div className="passage-meta"><span>0{index + 1}</span><span>{passage.title} · P. {passage.page} · FR. {passage.chunk}</span><span>{Math.round(score * 100)}%</span></div><p>{passage.text}</p></article>)}</div>
          <p className="lens-note">Estos pasajes orientan el vocabulario y las imágenes. El modelo escribirá un poema nuevo, no los pegará como versos.</p>
          <button className="compose-button" onClick={composePoem} disabled={busy}>{busy ? "ESCRIBIENDO…" : "ESCRIBIR CON ESTA LENTE ↗"}</button>
        </section>}
        {results.length === 0 && status.startsWith("No encontré") && <section className="no-results"><p>No hay fragmentos suficientemente cercanos para orientar esta petición todavía. Prueba otra formulación o un tema que aparezca en los documentos.</p></section>}
        {modelProgress && <p className="engine-status">{modelProgress}</p>}
        {poem && <section className="poem-section"><p className="eyebrow">POEMA / {query.toUpperCase()}</p><pre>{poem}</pre><details><summary>Ver influencias</summary><ol>{memory[0]?.sources.map((source, index) => <li key={index}><strong>{source.title}, página {source.page}, fragmento {source.chunk}</strong><p>{source.text}</p></li>)}</ol></details></section>}
        <section className="memory-section"><div className="panel-heading"><span>04 / MEMORIA</span><span>{memory.length} POEMAS</span></div>{memory.length ? <div className="memory-list">{memory.slice(0, 5).map((item) => <article key={item.id}><span>{new Date(item.createdAt).toLocaleDateString("es-CL")}</span><strong>{item.query}</strong><p>{item.poem.split("\n")[0]}</p></article>)}</div> : <p className="memory-empty">Todavía no hay poemas. La memoria empieza con la primera composición.</p>}</section>
        <section className="wtf-section">
          <div className="panel-heading"><span>05 / WTF IS THIS?</span><span>QUÉ HACE EL CÓDIGO</span></div>
          <div className="wtf-intro">
            <h2>Un generador de texto guiado por documentos.</h2>
            <p>La aplicación no entrena un modelo con tus archivos. Los usa como contexto temporal: busca fragmentos relacionados con tu tema y se los presenta a un modelo de lenguaje para inspirar un texto nuevo.</p>
          </div>
          <div className="wtf-grid">
            <article><span>01 — IMPORTAR</span><h3>Texto y fragmentos</h3><p>PDF.js extrae el texto página por página en el navegador. El código lo divide en fragmentos y conserva el nombre del documento y el número de página para mostrar sus fuentes.</p></article>
            <article><span>02 — BUSCAR</span><h3>Similitud semántica</h3><p>Transformers.js convierte cada fragmento y tu consulta en vectores numéricos. La aplicación ordena los fragmentos por similitud. Eso encuentra proximidad estadística; no explica ni prueba una relación metafórica.</p></article>
            <article><span>03 — GENERAR</span><h3>Contexto para el modelo</h3><p>Los fragmentos mejor puntuados y algunas palabras frecuentes de ellos se incluyen en una instrucción junto al tema. Un modelo pequeño propone un poema nuevo; todavía puede ignorar el corpus, sonar genérico o equivocarse.</p></article>
            <article><span>04 — GUARDAR</span><h3>Memoria local</h3><p>La aplicación guarda poemas, consultas y referencias de origen en localStorage. Esa memoria solo existe en este navegador y no se usa para entrenar ni actualizar el modelo.</p></article>
          </div>
          <p className="wtf-caveat">PRIVACIDAD Y LÍMITES · Los PDFs se procesan localmente. Los pesos de los modelos se descargan desde Hugging Face la primera vez que hacen falta. La calidad de búsqueda depende del modelo de embeddings; no hay OCR para páginas escaneadas.</p>
        </section>
        <footer className="engine-footer">CUMZ · EXPERIMENTO LOCAL <span>DOCUMENTOS Y MEMORIA EN ESTE NAVEGADOR</span></footer>
      </div>
    </main>
  );
}
