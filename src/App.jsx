import { useEffect } from "react";
import { listDocuments, removeDocument } from "./cloudflareApi";
import Chat from "./Chat";
import React, { useMemo, useState } from "react";
import { extractPdfPages } from "./pdfCorpus";
import { indexCorpus as sendCorpus, searchCorpus as searchRemote, writePoem } from "./cloudflareApi";
import { CONFIG_KEY, CURATOR_KEY, DEFAULT_CONFIG, EMBEDDING_MODELS, WRITING_MODELS, readConfig } from "./config";
import PromptEditor from "./PromptEditor";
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
  const [memory, setMemory] = useState(readMemory);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [poem, setPoem] = useState("");
  const [status, setStatus] = useState("Escribe un tema para buscar en el corpus compartido.");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [curatorToken, setCuratorToken] = useState(() => window.localStorage.getItem(CURATOR_KEY) || "");
  const [config, setConfig] = useState(readConfig);
  const [openSettings, setOpenSettings] = useState("writing");

  const documentCount = useMemo(() => new Set(passages.map((item) => item.documentId)).size, [passages]);

  const [documents, setDocuments] = useState(null);
  const [manage, setManage] = useState(false);
  const [notice, setNotice] = useState("");
  const [saveProgress, setSaveProgress] = useState(null);

  async function refreshDocuments() {
    try {
      const data = await listDocuments();
      setDocuments(data.documents);
    } catch {
      setDocuments(null);
      setNotice("No se pudo consultar el catálogo. Intenta actualizar.");
    }
  }
  useEffect(() => { refreshDocuments(); }, []);

  async function remove(doc) {
    if (!window.confirm("¿Eliminar «" + doc.title + "» y sus " + doc.fragments + " fragmentos para todos? No se puede deshacer. Los poemas y citas ya guardados en cada navegador se conservan.")) return;
    setBusy(true);
    setNotice("Eliminando…");
    try {
      let batch;
      do {
        batch = await removeDocument(doc.doc, curatorToken.trim());
      } while (batch.removed === 400);
      setResults([]);
      setPassages(current => current.filter(page => page.documentId !== doc.doc));
      setNotice("Documento eliminado del corpus compartido.");
    } catch (error) {
      setNotice("No se completó el borrado. " + error.message);
    } finally {
      await refreshDocuments();
      setBusy(false);
    }
  }

  function updateConfig(key, value) {
    const next = { ...config, [key]: value };
    setConfig(next);
    window.localStorage.setItem(CONFIG_KEY, JSON.stringify(next));
  }

  function settingsButton(step, label) {
    return <button className="settings-toggle" type="button" aria-label={`${label}: configuración`} aria-expanded={openSettings === step} title="Configurar prompts y modelos" onClick={() => setOpenSettings(openSettings === step ? "" : step)}>⚙</button>;
  }

  function settingsPanel(step, children) {
    if (openSettings !== step) return null;
    return <div className="settings-panel">{children}</div>;
  }

  function modelSelect(key, models, label) {
    const isCustom = !models.some(({ id }) => id === config[key]);
    return <>
      <select aria-label={label} value={isCustom ? "__custom__" : config[key]} onChange={(event) => updateConfig(key, event.target.value === "__custom__" ? "" : event.target.value)}>
        {models.map(({ id, label: optionLabel }) => <option key={id} value={id}>{optionLabel}</option>)}
        <option value="__custom__">Personalizado…</option>
      </select>
      {isCustom && <input value={config[key]} onChange={(event) => updateConfig(key, event.target.value)} placeholder="Organización/nombre-del-modelo" autoComplete="off" spellCheck="false" />}
    </>;
  }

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

  async function findPassages(topic) {
    const { results: ranked } = await searchRemote(topic);
    const topScore = ranked[0]?.score || 0;
    const filtered = topScore >= 0.2 ? ranked.filter(({ score }) => score >= Math.max(0.16, topScore - 0.16)).slice(0, 8) : [];
    return filtered;
  }

  async function compose(topic, selected) {
    const { poem: nextPoem } = await writePoem({
      topic: topic,
      passages: selected.map(({ passage }) => passage),
      memories: memory.slice(0, 2).map(({ poem }) => ({ poem })),
      model: config.writingModel,
      systemPrompt: config.systemPrompt,
      writingPrompt: config.writingPrompt,
    });
    if (!nextPoem) throw new Error("El modelo no devolvió un poema. Intenta de nuevo.");
    const entry = {
      id: `${Date.now()}`,
      query: topic,
      poem: nextPoem,
      sources: selected.map(({ passage }) => ({ title: passage.title, page: passage.page, chunk: passage.chunk, text: passage.text.slice(0, 240) })),
      createdAt: new Date().toISOString(),
    };
    const nextMemory = [entry, ...memory].slice(0, 50);

    setMemory(nextMemory);
    window.localStorage.setItem(MEMORY_KEY, JSON.stringify(nextMemory));
    return entry;
  }

  async function searchCorpus(event) {
    event.preventDefault();
    if (!query.trim()) return;
    setBusy(true);
    setPoem("");
    setStatus("Buscando relaciones en el corpus compartido…");
    try {
      const filtered = await findPassages(query.trim());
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
    setStatus("Escribiendo con el modelo de Cloudflare…");
    try {
      setPoem(await compose(query.trim(), selected));
      setStatus("Poema escrito con Cloudflare AI y guardado en la memoria de este navegador.");
    } catch (error) {
      setStatus(`No pude generar el poema: ${error.message}`);
    } finally {
      setBusy(false);
    }
  }

  async function saveCorpus() {
    if (!curatorToken.trim()) {
      setStatus("Agrega la clave de curaduría para guardar el corpus compartido.");
      return;
    }
    const chunks = passages.flatMap((page) => page.chunks.map((text, index) => ({
      documentId: page.documentId,
      title: page.title,
      page: page.page,
      chunk: index + 1,
      text,
    })));
    if (!chunks.length) return;
    window.localStorage.setItem(CURATOR_KEY, curatorToken.trim());
    setBusy(true);
    setStatus("Guardando pasajes y preparando la búsqueda compartida…");
    setProgress("");
    const batchSize = 24;
    const totalBatches = Math.ceil(chunks.length / batchSize);
    let completedBatches = 0;
    let indexed = 0;
    setSaveProgress({ completedBatches, totalBatches, indexed, totalPassages: chunks.length });
    try {
      for (let offset = 0; offset < chunks.length; offset += batchSize) {
        const { indexed: count } = await sendCorpus(chunks.slice(offset, offset + batchSize), curatorToken.trim());
        indexed += count;
        completedBatches += 1;
        setSaveProgress({ completedBatches, totalBatches, indexed, totalPassages: chunks.length });
      }
      setPassages([]);
      setNotice("Documentos guardados. La búsqueda puede tardar unos segundos en actualizarse.");
      setStatus("Corpus actualizado.");
    } catch (error) {
      setNotice(error.message);
    } finally {
      await refreshDocuments();
      setBusy(false);
      setProgress("");
      setSaveProgress(null);
    }
  }

  return (
    <main className="engine-page">
      <div className="engine-shell">
        <header className="engine-header">
          <a className="engine-home" href="/">CUMZ</a>
          <span>ESCRITURA ASISTIDA POR CORPUS</span>
        </header>
        <section className="engine-intro">
          <p className="eyebrow">UN EXPERIMENTO DE LECTURA Y ESCRITURA</p>
          <h1>Escribir desde<br />lo que se ha leído.</h1>
          <p className="engine-description">
            El corpus compartido orienta cada poema: el sistema busca pasajes cercanos a tu tema y los usa como lenguaje y materia para escribir. Una persona curadora carga los documentos una vez; las búsquedas y la escritura usan Cloudflare AI. Tus poemas guardados permanecen en este navegador.
          </p>
        </section>
        <section className="engine-panel corpus-panel">
          <div className="panel-heading"><span>01 / CORPUS COMPARTIDO</span><span>{documents?.length ?? "…"} DOC</span></div>
          <div className="catalog">
            {documents?.map(item => <div key={item.doc}>
              <div><strong>{item.title}</strong><small>{item.fragments} fragmentos · {item.pages} páginas con texto indexado</small></div>
              {manage && <button type="button" disabled={busy || !curatorToken.trim()} onClick={() => remove(item)}>Eliminar</button>}
            </div>)}
            {documents?.length === 0 && <p>Aún no hay documentos compartidos.</p>}
            <div><button disabled={busy} onClick={() => setManage(!manage)} aria-expanded={manage}>{manage ? "Cerrar gestión" : "Gestionar documentos"}</button>
            <button disabled={busy} onClick={() => { setNotice(""); refreshDocuments(); }}>Actualizar</button></div>
          </div>
          {notice && <p role="status" className="engine-status">{notice}</p>}
          {manage && <>
          <div className="settings-panel"><label>Clave de curaduría<input type="password" value={curatorToken} onChange={event => setCuratorToken(event.target.value)} /></label></div>
          <label className="upload-control">
            <input type="file" accept="application/pdf,.pdf" multiple onChange={handleFiles} disabled={busy} />
            <span className="upload-mark">＋</span>
            <span><strong>Agregar PDFs</strong><small>El texto se extrae aquí. Al guardar, todos los fragmentos extraídos serán públicos.</small></span>
          </label>
          {passages.length > 0 && <div className="document-list">{Array.from(new Map(passages.map((p) => [p.documentId, p.title])).entries()).map(([id, title]) => <div key={id}><span className="status-dot" />{title}</div>)}</div>}
          {passages.length > 0 && <div className="corpus-admin"><button type="button" onClick={saveCorpus} disabled={busy || !curatorToken.trim() || !passages.some((page) => page.chunks.length)}>{busy ? "GUARDANDO…" : "GUARDAR CORPUS COMPARTIDO ↗"}</button></div>}
          {saveProgress && <div className="save-progress" role="status" aria-live="polite">
            <div className="save-progress-label"><span>Guardando pasajes en la biblioteca</span><strong>Lote {saveProgress.completedBatches} de {saveProgress.totalBatches}</strong></div>
            <div className="save-progress-track" role="progressbar" aria-label="Progreso de guardado" aria-valuemin="0" aria-valuemax={saveProgress.totalBatches} aria-valuenow={saveProgress.completedBatches} aria-valuetext={`${saveProgress.completedBatches} de ${saveProgress.totalBatches} lotes`}>
              <span style={{ width: `${(saveProgress.completedBatches / saveProgress.totalBatches) * 100}%` }} />
            </div>
            <small>{saveProgress.indexed.toLocaleString("es-CL")} de {saveProgress.totalPassages.toLocaleString("es-CL")} pasajes enviados. Cada lote contiene hasta 24 pasajes.</small>
          </div>}
          </>}
        </section>
        <section className="engine-panel prompt-panel">
          <div className="panel-heading"><div className="panel-title"><span>02 / DESEO</span>{settingsButton("search", "Búsqueda semántica")}</div><span>¿QUÉ BUSCAMOS?</span></div>
          {settingsPanel("search", <label>Modelo de embeddings{modelSelect("embeddingModel", EMBEDDING_MODELS, "Modelo de embeddings")}<small>El modelo se ejecuta en Cloudflare. Se crean embeddings al guardar el corpus; una búsqueda solo crea el vector de tu consulta.</small></label>)}
          <form className="prompt-form" onSubmit={searchCorpus}>
            <label htmlFor="engine-query">¿Sobre qué quieres escribir?</label>
            <div className="prompt-row"><input id="engine-query" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Escribe un tema o una pregunta" /><button type="submit" disabled={busy || !query.trim()}>{busy ? "BUSCANDO…" : "BUSCAR ↗"}</button></div>
          </form>
        </section>
        <p className="engine-status" role="status">{status}{progress ? ` ${progress}` : ""}</p>
        <section className="results-section">
          <div className="panel-heading"><div className="panel-title"><span>03 / LENTE DEL CORPUS</span>{settingsButton("writing", "Generación de texto")}</div><span>CONCEPTOS QUE INFLUYEN</span></div>
          {settingsPanel("writing", <>
            <label>Modelo de escritura{modelSelect("writingModel", WRITING_MODELS, "Modelo de escritura")}<small>Los modelos se ejecutan en Cloudflare AI y comparten la cuota gratuita diaria de 10.000 Neurons.</small></label>
            <label>Instrucción del sistema<textarea rows="5" value={config.systemPrompt} onChange={(event) => updateConfig("systemPrompt", event.target.value)} /></label>
            <div className="writing-field" role="group" aria-labelledby="writing-label"><span id="writing-label">Instrucción de escritura</span><PromptEditor value={config.writingPrompt} onChange={(value) => updateConfig("writingPrompt", value)} /><small>Escribe normalmente o inserta una variable en el cursor con las fichas.</small></div>
            <button className="settings-reset" type="button" onClick={() => { setConfig(DEFAULT_CONFIG); window.localStorage.setItem(CONFIG_KEY, JSON.stringify(DEFAULT_CONFIG)); setResults([]); }}>Restablecer valores originales</button>
          </>)}
          {results.length ? <>
            <div className="passage-grid">{results.map(({ passage, score }, index) => <article className="passage-card" key={`${passage.documentId}-${passage.page}-${index}`}><div className="passage-meta"><span>0{index + 1}</span><span>{passage.title} · P. {passage.page} · FR. {passage.chunk}</span><span>{Math.round(score * 100)}%</span></div><p>{passage.text}</p></article>)}</div>
            <p className="lens-note">Estos pasajes orientan el vocabulario y las imágenes. El modelo escribirá un poema nuevo, no los pegará como versos.</p>
            <button className="compose-button" onClick={composePoem} disabled={busy}>{busy ? "ESCRIBIENDO…" : "ESCRIBIR CON ESTA LENTE ↗"}</button>
          </> : <p className="lens-empty">Los pasajes cercanos a tu tema aparecerán aquí. Ejecuta una búsqueda en el paso 02.</p>}
        </section>
        {results.length === 0 && status.startsWith("No encontré") && <section className="no-results"><p>No hay fragmentos suficientemente cercanos para orientar esta petición todavía. Prueba otra formulación o un tema que aparezca en los documentos.</p></section>}
        {poem && <section className="poem-section"><p className="eyebrow">POEMA / {poem.query.toUpperCase()}</p><pre>{poem.poem}</pre><details><summary>Ver influencias</summary><ol>{poem.sources.map((source, index) => <li key={index}><strong>{source.title}, página {source.page}, fragmento {source.chunk}</strong><p>{source.text}</p></li>)}</ol></details></section>}
        <section className="memory-section"><div className="panel-heading"><span>04 / MEMORIA</span><span>{memory.length} POEMAS</span></div>{memory.length ? <div className="memory-list">{memory.slice(0, 5).map((item) => <article key={item.id}><span>{new Date(item.createdAt).toLocaleDateString("es-CL")}</span><strong>{item.query}</strong><p>{item.poem.split("\n")[0]}</p></article>)}</div> : <p className="memory-empty">Todavía no hay poemas. La memoria empieza con la primera composición.</p>}</section>
        <section className="wtf-section">
          <div className="panel-heading"><span>05 / WTF IS THIS?</span><span>QUÉ HACE EL CÓDIGO</span></div>
          <div className="wtf-intro">
            <h2>Un generador de texto guiado por documentos.</h2>
            <p>La aplicación no entrena un modelo con tus archivos. Los usa como contexto temporal: busca fragmentos relacionados con tu tema y se los presenta a un modelo de lenguaje para inspirar un texto nuevo.</p>
          </div>
          <div className="wtf-grid">
            <article><span>01 — IMPORTAR</span><h3>Texto y fragmentos</h3><p>PDF.js extrae el texto página por página en el navegador. El código lo divide en fragmentos y conserva el nombre del documento y el número de página para mostrar sus fuentes.</p></article>
            <article><span>02 — BUSCAR</span><h3>Similitud semántica</h3><p>Cloudflare AI convierte cada fragmento y tu consulta en vectores numéricos. Vectorize devuelve los pasajes más cercanos. La similitud encuentra proximidad estadística; no explica ni prueba una relación metafórica.</p></article>
            <article><span>03 — GENERAR</span><h3>Contexto para el modelo</h3><p>Los pasajes mejor puntuados y algunos poemas anteriores de este navegador se incluyen en una instrucción junto al tema. Workers AI propone un poema nuevo; puede ignorar el corpus, sonar genérico o equivocarse.</p></article>
            <article><span>04 — GUARDAR</span><h3>Memoria local</h3><p>La aplicación guarda poemas, consultas y referencias de origen en localStorage. Esa memoria solo existe en este navegador y no se usa para entrenar ni actualizar el modelo.</p></article>
          </div>
          <p className="wtf-caveat">PRIVACIDAD Y LÍMITES · El PDF se procesa en este navegador y el archivo original no se sube. Al guardar, sus fragmentos de texto y datos de origen se envían a Cloudflare para crear embeddings y alimentar la biblioteca compartida. Los poemas y ajustes se quedan en este navegador. No hay OCR para páginas escaneadas.</p>
        </section>
        <footer className="engine-footer">CUMZ · EXPERIMENTO LOCAL <span>DOCUMENTOS Y MEMORIA EN ESTE NAVEGADOR</span></footer>
      </div>
    <Chat findPassages={findPassages} compose={compose} busy={busy} setBusy={setBusy} />
    </main>
  );
}
