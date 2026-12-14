import { useEffect } from "react";
import { listDocuments, removeDocument } from "./cloudflareApi";
import Chat from "./Chat";
import React, { useMemo, useState } from "react";
import { extractPdfPages } from "./pdfCorpus";
import { indexCorpus as sendCorpus, searchCorpus as searchRemote, writePoem } from "./cloudflareApi";
import { CONFIG_KEY, CURATOR_KEY, DEFAULT_CONFIG, WRITING_MODELS, readConfig } from "./config";
import PromptEditor from "./PromptEditor";
import orbitIllustration from "./assets/cumz-orbit.webp";
import PrototypeApp from "./Prototype";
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

function LegacyEnginePage() {
  const [passages, setPassages] = useState([]);
  const [memory, setMemory] = useState(readMemory);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [poem, setPoem] = useState("");
  const [status, setStatus] = useState("Escribe una idea o pregunta para encontrar pasajes relacionados.");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [curatorToken, setCuratorToken] = useState(() => window.localStorage.getItem(CURATOR_KEY) || "");
  const [config, setConfig] = useState(readConfig);
  const [openSettings, setOpenSettings] = useState("");

  const documentCount = useMemo(() => new Set(passages.map((item) => item.documentId)).size, [passages]);

  const [documents, setDocuments] = useState(null);
  const [manage, setManage] = useState(false);
  const [notice, setNotice] = useState("");

  async function refreshDocuments() {
    try {
      const data = await listDocuments();
      setDocuments(data.documents);
    } catch {
      setDocuments(null);
      setNotice("No se pudo cargar la biblioteca de PDFs. Intenta actualizar.");
    }
  }
  useEffect(() => { refreshDocuments(); }, []);

  async function remove(doc) {
    if (!window.confirm("¿Quitar «" + doc.title + "» y sus " + doc.fragments + " pasajes de la biblioteca para todas las personas? No se puede deshacer. Los poemas guardados en cada navegador se conservan.")) return;
    setBusy(true);
    setNotice("Eliminando…");
    try {
      let batch;
      do {
        batch = await removeDocument(doc.doc, curatorToken.trim());
      } while (batch.removed === 400);
      setResults([]);
      setPassages(current => current.filter(page => page.documentId !== doc.doc));
      setNotice("PDF quitado de la biblioteca compartida.");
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
    return <button className="settings-toggle" type="button" aria-expanded={openSettings === step} onClick={() => setOpenSettings(openSettings === step ? "" : step)}><span aria-hidden="true">⚙</span> {openSettings === step ? "Cerrar ajustes" : label}</button>;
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
    setStatus("Buscando pasajes relacionados en los PDFs…");
    try {
      const filtered = await findPassages(query.trim());
      setResults(filtered);
      setStatus(filtered.length
        ? `Encontré ${filtered.length} pasajes que podrían relacionarse con tu idea. Revísalos antes de escribir.`
        : "No encontré pasajes relacionados. Prueba con otras palabras.");
    } catch (error) {
      setStatus(`No se pudo buscar en los PDFs: ${error.message}`);
    } finally {
      setBusy(false);
    }
  }

  async function composePoem() {
    if (!results.length) return;
    const selected = results.slice(0, 8);
    setBusy(true);
    setStatus("Escribiendo un poema a partir de los pasajes…");
    try {
      setPoem(await compose(query.trim(), selected));
      setStatus("Poema guardado en este navegador.");
    } catch (error) {
      setStatus(`No pude generar el poema: ${error.message}`);
    } finally {
      setBusy(false);
    }
  }

  async function saveCorpus() {
    if (!curatorToken.trim()) {
      setStatus("Agrega la clave de administración para guardar estos PDFs en la biblioteca.");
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
    try {
      let indexed = 0;
      for (let offset = 0; offset < chunks.length; offset += 24) {
        const { indexed: count } = await sendCorpus(chunks.slice(offset, offset + 24), curatorToken.trim());
        indexed += count;
        setProgress(`${indexed}/${chunks.length} pasajes`);
      }
      setPassages([]);
      setNotice("PDFs agregados. La búsqueda puede tardar unos segundos en encontrarlos.");
      setStatus("Biblioteca actualizada.");
    } catch (error) {
      setNotice(error.message);
    } finally {
      await refreshDocuments();
      setBusy(false);
      setProgress("");
    }
  }

  return (
    <main className="engine-page">
      <div className="engine-shell">
        <header className="engine-header">
          <a className="engine-home" href="/">CUMZ</a>
          <span>POEMAS A PARTIR DE DOCUMENTOS</span>
        </header>
        <section className="engine-intro">
          <div className="engine-intro-copy">
            <h1>Poemas hechos<br />de lo que leemos.</h1>
            <p className="engine-description">
              Cumatrón empezó como un bot para Twitter, Telegram y la web: componía poemas combinando al azar celdas de una hoja de cálculo, inspirado en Cien mil millones de poemas, de Raymond Queneau. CUMZ retoma esa idea en la era de los modelos de lenguaje: busca pasajes con un sentido parecido al de tu tema dentro de una colección de PDFs y los usa para escribir un poema nuevo. Puedes explorar y escribir; quienes administran la colección también pueden agregar documentos.
            </p>
          </div>
          <figure className="orbit-art"><img src={orbitIllustration} alt="PDFs amarillos vuelan alrededor de un planeta dorado." /></figure>
        </section>
        <section className="engine-panel corpus-panel">
          <div className="panel-heading"><span>01 / DOCUMENTOS DE REFERENCIA</span><span>{documents?.length ?? "…"} PDF</span></div>
          <p className="section-help">Estos PDFs forman la biblioteca que CUMZ consulta para encontrar ideas y lenguaje relacionados con tu búsqueda.</p>
          <div className="catalog">
            {documents?.map(item => <div key={item.doc}>
              <div><strong>{item.title}</strong><small>{item.fragments} pasajes · {item.pages} páginas con texto</small></div>
              {manage && <button type="button" disabled={busy || !curatorToken.trim()} onClick={() => remove(item)}>Quitar PDF</button>}
            </div>)}
            {documents?.length === 0 && <p>Aún no se han agregado PDFs a la biblioteca.</p>}
            <div><button disabled={busy} onClick={() => setManage(!manage)} aria-expanded={manage}>{manage ? "Cerrar administración" : "Administrar PDFs"}</button>
            <button disabled={busy} onClick={() => { setNotice(""); refreshDocuments(); }}>Actualizar lista</button></div>
          </div>
          {notice && <p role="status" className="engine-status">{notice}</p>}
          {manage && <>
          <div className="settings-panel"><label>Clave para administrar la biblioteca<input type="password" value={curatorToken} onChange={event => setCuratorToken(event.target.value)} /><small>Solo hace falta para agregar o quitar PDFs.</small></label></div>
          <label className="upload-control">
            <input type="file" accept="application/pdf,.pdf" multiple onChange={handleFiles} disabled={busy} />
            <span className="upload-mark">＋</span>
            <span><strong>Agregar PDFs a la biblioteca</strong><small>El texto se lee en este navegador. Al guardar, los pasajes extraídos quedan disponibles para todas las personas que usan CUMZ.</small></span>
          </label>
          {passages.length > 0 && <div className="document-list">{Array.from(new Map(passages.map((p) => [p.documentId, p.title])).entries()).map(([id, title]) => <div key={id}><span className="status-dot" />{title}</div>)}</div>}
          {passages.length > 0 && <div className="corpus-admin"><button type="button" onClick={saveCorpus} disabled={busy || !curatorToken.trim() || !passages.some((page) => page.chunks.length)}>{busy ? "GUARDANDO…" : "AGREGAR A LA BIBLIOTECA"}</button></div>}
          </>}
        </section>
        <section className="engine-panel prompt-panel">
          <div className="panel-heading"><span>02 / ENCUENTRA PASAJES</span></div>
          <p className="section-help">Escribe una idea, imagen o pregunta. CUMZ compara su sentido con los textos de los PDFs; no hace falta repetir sus palabras exactas.</p>
          <form className="prompt-form" onSubmit={searchCorpus}>
            <label htmlFor="engine-query">¿Qué idea quieres explorar en un poema?</label>
            <div className="prompt-row"><input id="engine-query" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Por ejemplo: la memoria de una casa" /><button type="submit" disabled={busy || !query.trim()}>{busy ? "BUSCANDO…" : "ENCONTRAR PASAJES"}</button></div>
          </form>
        </section>
        <p className="engine-status" role="status">{status}{progress ? ` ${progress}` : ""}</p>
        <section className="results-section">
          <div className="panel-heading"><span>03 / ESCRIBE EL POEMA</span>{settingsButton("writing", "Ajustes de escritura")}</div>
          <p className="section-help">Revisa los pasajes encontrados y elige “Escribir poema”. El modelo los toma como inspiración y crea versos nuevos; las citas y sus páginas quedan visibles como referencia.</p>
          {settingsPanel("writing", <>
            <label>Modelo que escribe el poema{modelSelect("writingModel", WRITING_MODELS, "Modelo que escribe el poema")}<small>Este ajuste técnico cambia el modelo de lenguaje que redacta los versos.</small></label>
            <label>Instrucciones para la voz del poema<textarea rows="5" value={config.systemPrompt} onChange={(event) => updateConfig("systemPrompt", event.target.value)} /></label>
            <div className="writing-field" role="group" aria-labelledby="writing-label"><span id="writing-label">Instrucciones para cada poema</span><PromptEditor value={config.writingPrompt} onChange={(value) => updateConfig("writingPrompt", value)} /><small>Puedes editar las instrucciones o insertar tema, textos de los PDFs y poemas anteriores.</small></div>
          <button className="settings-reset" type="button" onClick={() => { setConfig(DEFAULT_CONFIG); window.localStorage.setItem(CONFIG_KEY, JSON.stringify(DEFAULT_CONFIG)); setResults([]); }}>Volver a las instrucciones originales</button>
          </>)}
          {results.length ? <>
            <div className="passage-grid">{results.map(({ passage, score }, index) => <article className="passage-card" key={`${passage.documentId}-${passage.page}-${index}`}><div className="passage-meta"><span>0{index + 1}</span><span>{passage.title} · P. {passage.page} · FR. {passage.chunk}</span><span>{Math.round(score * 100)}%</span></div><p>{passage.text}</p></article>)}</div>
            <p className="lens-note">El porcentaje es una puntuación de similitud, no una probabilidad. Sirve para ordenar los pasajes; no explica por qué podrían relacionarse con tu idea.</p>
            <button className="compose-button" onClick={composePoem} disabled={busy}>{busy ? "ESCRIBIENDO…" : "ESCRIBIR POEMA CON ESTOS PASAJES"}</button>
          </> : <p className="lens-empty">Cuando busques una idea, aquí aparecerán los pasajes de los PDFs que tengan un sentido más cercano.</p>}
        </section>
        {results.length === 0 && status.startsWith("No encontré") && <section className="no-results"><p>No encontré pasajes suficientemente relacionados. Prueba con otras palabras o con una idea presente en los PDFs.</p></section>}
        {poem && <section className="poem-section"><p className="eyebrow">POEMA / {poem.query.toUpperCase()}</p><pre>{poem.poem}</pre><details><summary>Ver influencias</summary><ol>{poem.sources.map((source, index) => <li key={index}><strong>{source.title}, página {source.page}, fragmento {source.chunk}</strong><p>{source.text}</p></li>)}</ol></details></section>}
        <section className="memory-section"><div className="panel-heading"><span>04 / POEMAS DE ESTE NAVEGADOR</span><span>{memory.length} POEMAS</span></div><p className="section-help">Los poemas y sus referencias se guardan solo en este navegador. Los dos poemas más recientes pueden influir en futuras escrituras.</p>{memory.length ? <div className="memory-list">{memory.slice(0, 5).map((item) => <article key={item.id}><span>{new Date(item.createdAt).toLocaleDateString("es-CL")}</span><strong>{item.query}</strong><p>{item.poem.split("\n")[0]}</p></article>)}</div> : <p className="memory-empty">Todavía no hay poemas guardados.</p>}</section>
        <section className="wtf-section">
          <div className="panel-heading"><span>05 / CÓMO FUNCIONA</span><span>EN POCAS PALABRAS</span></div>
          <div className="wtf-intro">
            <h2>Una idea antigua, con otra forma de buscar.</h2>
            <p>El primer Cumatrón combinaba al azar celdas de una hoja de cálculo, inspirado en Cien mil millones de poemas, de Raymond Queneau. CUMZ mantiene el juego de crear a partir de materiales ajenos, pero ahora encuentra textos relacionados por su significado y le pide a un modelo de lenguaje que los transforme en un poema.</p>
          </div>
          <div className="wtf-grid">
            <article><span>01 — LEER</span><h3>De PDF a pasajes</h3><p>El texto seleccionable se extrae en tu navegador. Al guardar un PDF en la biblioteca, se envían sus pasajes y datos de página al servicio de CUMZ para que las búsquedas puedan encontrarlos.</p></article>
            <article><span>02 — ENCONTRAR</span><h3>Comparar significados</h3><p>Un modelo convierte cada pasaje y tu búsqueda en representaciones numéricas. CUMZ encuentra los pasajes más cercanos aunque no usen las mismas palabras. La cercanía es una pista automática: no demuestra que dos ideas tengan una relación.</p></article>
            <article><span>03 — ESCRIBIR</span><h3>Crear algo nuevo</h3><p>El modelo de lenguaje recibe tu tema y los pasajes seleccionados para escribir el poema. Puede inspirarse en ellos, pero también puede apartarse, sonar genérico o cometer errores.</p></article>
            <article><span>04 — RECORDAR</span><h3>Poemas guardados aquí</h3><p>Las consultas, los poemas y sus fuentes se guardan en el almacenamiento de este navegador. No se comparten con otras personas ni se usan para entrenar los modelos.</p></article>
          </div>
          <p className="wtf-caveat">LÍMITES Y DATOS · Los PDFs escaneados como imágenes necesitan OCR y todavía no se pueden leer. Al buscar y escribir, la consulta y los pasajes seleccionados se envían a Cloudflare AI. Al agregar un PDF, sus pasajes quedan guardados en la biblioteca compartida. Los poemas y sus fuentes permanecen en este navegador.</p>
        </section>
        <footer className="engine-footer">CUMZ · EXPERIMENTO DE ESCRITURA <span>POEMAS Y MEMORIA EN ESTE NAVEGADOR</span></footer>
      </div>
    <Chat findPassages={findPassages} compose={compose} busy={busy} setBusy={setBusy} />
    </main>
  );
}

export default function App() {
  const path = window.location.pathname.replace(/\/+$/, "");
  if (path === "/legacy") return <LegacyEnginePage />;
  return <PrototypeApp />;
}
