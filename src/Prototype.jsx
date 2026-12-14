import React, { useEffect, useRef, useState } from "react";
import { EMBEDDING_MODELS, readConfig, WRITING_MODELS } from "./config";
import { listDocuments } from "./cloudflareApi";
import orbitArt from "./assets/cumz-orbit.webp";
import "./prototype.css";

const CHATS_KEY = "cumz-conversations-v1";
const starters = [
  "¿Qué puede aprender una casa de quienes la habitan?",
  "Escribe sobre la memoria y las máquinas.",
  "¿Cómo cambia una ciudad cuando se queda sin agua?",
];

function loadChats() {
  try { return JSON.parse(window.localStorage.getItem(CHATS_KEY) || "[]"); }
  catch { return []; }
}

function Logo() {
  return <a className="proto-logo" href="/" aria-label="CUMZ, inicio">CUMZ</a>;
}

function Sidebar({ chats, activeId, onNew, onSelect, onDelete }) {
  return <aside className="proto-sidebar">
    <div className="sidebar-top"><Logo /><span className="sidebar-orbit" aria-hidden="true">✦</span></div>
    <button className="new-chat-button" type="button" onClick={onNew}><span aria-hidden="true">＋</span> Nuevo chat</button>
    <p className="sidebar-label">TUS CHATS</p>
    <nav className="chat-history" aria-label="Tus chats">
      {chats.map((chat) => <div className={`history-row ${chat.id === activeId ? "is-active" : ""}`} key={chat.id}>
        <button type="button" onClick={() => onSelect(chat.id)} title={chat.title}>{chat.title}</button>
        <button className="delete-chat" type="button" aria-label={`Borrar ${chat.title}`} onClick={() => onDelete(chat.id)}>×</button>
      </div>)}
      {!chats.length && <p className="history-empty">Tus conversaciones aparecerán aquí.</p>}
    </nav>
    <div className="sidebar-bottom"><span className="shared-dot" /> Biblioteca compartida</div>
  </aside>;
}

export function ChatPrototype() {
  const [chats, setChats] = useState(loadChats);
  const [activeId, setActiveId] = useState(null);
  const [draft, setDraft] = useState("");
  const [showLocalNote, setShowLocalNote] = useState(false);
  const composer = useRef(null);
  const activeChat = chats.find((chat) => chat.id === activeId);

  useEffect(() => { window.localStorage.setItem(CHATS_KEY, JSON.stringify(chats)); }, [chats]);

  function newChat() {
    setActiveId(null);
    setDraft("");
    composer.current?.focus();
  }

  function deleteChat(id) {
    const remaining = chats.filter((chat) => chat.id !== id);
    setChats(remaining);
    if (activeId === id) setActiveId(null);
  }

  function submit(text = draft) {
    const query = text.trim();
    if (!query) return;
    const existing = chats.find((chat) => chat.id === activeId);
    const id = existing?.id || `${Date.now()}`;
    const response = {
      role: "assistant",
      sample: true,
      text: "El frío guarda un nombre\ndetrás del vidrio empañado.\nLa casa enciende la lámpara\npara recordar quién vuelve.",
    };
    const next = {
      id,
      title: existing?.title || query.slice(0, 42),
      updatedAt: Date.now(),
      messages: [...(existing?.messages || []), { role: "user", text: query }, response],
    };
    setChats((current) => [next, ...current.filter((chat) => chat.id !== id)]);
    setActiveId(id);
    setDraft("");
  }

  return <main className="prototype-app">
    <Sidebar chats={chats} activeId={activeId} onNew={newChat} onSelect={setActiveId} onDelete={deleteChat} />
    <section className="proto-main">
      <header className="proto-topbar"><div><span className="topbar-mark">CUMZ</span><span className="topbar-separator">/</span><span>Biblioteca compartida</span></div><span className="local-badge">CHATS PRIVADOS EN ESTE NAVEGADOR</span></header>
      {!activeChat ? <div className="welcome-screen">
        <img className="welcome-planet" src={orbitArt} alt="PDFs orbitan un planeta dorado." />
        <p className="welcome-kicker">CUMATRÓN, SEGUNDA ITERACIÓN</p>
        <h1>¿Qué quieres<br />poner en órbita?</h1>
        <p className="welcome-copy">Escribe una idea. CUMZ buscará pasajes relacionados en los PDFs compartidos y los convertirá en un poema nuevo.</p>
        <div className="starter-prompts" aria-label="Ideas para empezar">
          <p>PARA EMPEZAR</p>
          {starters.map((starter) => <button key={starter} type="button" onClick={() => { setDraft(starter); composer.current?.focus(); }}>{starter}<span aria-hidden="true">↗</span></button>)}
        </div>
      </div> : <div className="conversation" key={activeChat.id}>
        <div className="conversation-title"><span>CHAT</span><h1>{activeChat.title}</h1></div>
        {activeChat.messages.map((message, index) => <article className={`message message-${message.role}`} key={`${activeChat.id}-${index}`}>
          <div className="message-avatar">{message.role === "user" ? "TÚ" : "CZ"}</div>
          <div className="message-content"><span className="message-author">{message.role === "user" ? "TÚ" : "CUMZ"}{message.sample && <small> · RESPUESTA DE MUESTRA</small>}</span><p>{message.text}</p></div>
        </article>)}
        <p className="prototype-note">Las respuestas son de muestra en este prototipo visual.</p>
      </div>}
      <form className="composer" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <textarea ref={composer} value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); submit(); } }} placeholder="Escribe una idea o haz una pregunta…" rows={2} aria-label="Escribe una idea o haz una pregunta" />
        <div className="composer-footer"><span>Los pasajes del corpus inspiran cada poema.</span><button type="submit" disabled={!draft.trim()} aria-label="Enviar mensaje"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6" /></svg></button></div>
      </form>
      <button className="privacy-link" type="button" onClick={() => setShowLocalNote(!showLocalNote)} aria-expanded={showLocalNote}>ⓘ Tus chats se guardan en este navegador</button>
      {showLocalNote && <p className="privacy-popover">La biblioteca de PDFs es compartida. Tus conversaciones y poemas quedan en este navegador.</p>}
    </section>
  </main>;
}

export function InternalPrototype() {
  const [config, setConfig] = useState(readConfig);
  const [documents, setDocuments] = useState([]);
  const [fileNames, setFileNames] = useState([]);
  const [notice, setNotice] = useState("");

  useEffect(() => { listDocuments().then((data) => setDocuments(data.documents || [])).catch(() => setDocuments([])); }, []);
  function change(key, value) { setConfig((current) => ({ ...current, [key]: value })); }

  return <main className="internal-app">
    <header className="internal-topbar"><Logo /><span className="internal-chip">RUTA INTERNA · MAQUETA VISUAL</span><a href="/">Volver al chat ↗</a></header>
    <div className="internal-layout">
      <aside className="internal-nav"><p>CONFIGURACIÓN</p><a href="#library">Biblioteca</a><a href="#writing">Escritura</a><a href="#search">Búsqueda</a><small>Solo para el equipo de CUMZ</small></aside>
      <section className="internal-content">
        <div className="internal-heading"><div><span className="welcome-kicker">PANEL INTERNO</span><h1>Control de misión</h1><p>Administra la biblioteca compartida y las instrucciones que usan todos los chats.</p></div><button className="save-settings" type="button" onClick={() => setNotice("Maqueta visual: los cambios todavía no se guardan en el servicio compartido.")}>Guardar cambios</button></div>
        <p className="prototype-notice">Esta maqueta local todavía no pide contraseña ni guarda cambios centrales.</p>
        {notice && <p className="prototype-notice" role="status">{notice}</p>}
        <section className="internal-section" id="library"><div className="section-title"><div><span>01 / BIBLIOTECA</span><h2>PDFs compartidos</h2></div><small>{documents.length} DOCUMENTOS</small></div>
          <p>Estos son los textos que CUMZ consulta en todos los chats.</p>
          <div className="internal-documents">{documents.map((document) => <article key={document.doc}><span className="pdf-stamp">PDF</span><div><strong>{document.title}</strong><small>{document.fragments} pasajes · {document.pages} páginas</small></div><button type="button" aria-label={`Quitar ${document.title}`} onClick={() => setNotice("En la versión final, aquí podrás quitar este PDF de la biblioteca.")}>×</button></article>)}{!documents.length && <p className="internal-empty">La lista de PDFs se mostrará aquí.</p>}</div>
          <label className="internal-upload"><input type="file" accept="application/pdf,.pdf" multiple onChange={(event) => setFileNames(Array.from(event.target.files || []).map((file) => file.name))} /><span>＋</span><div><strong>Agregar PDFs</strong><small>{fileNames.length ? fileNames.join(", ") : "El equipo podrá sumar documentos a la biblioteca compartida."}</small></div></label>
        </section>
        <section className="internal-section" id="writing"><div className="section-title"><div><span>02 / ESCRITURA</span><h2>Cómo escribe CUMZ</h2></div></div><p>Estas instrucciones son comunes a todas las personas.</p>
          <label className="internal-field">Modelo de escritura<select value={config.writingModel} onChange={(event) => change("writingModel", event.target.value)}>{WRITING_MODELS.map((model) => <option value={model.id} key={model.id}>{model.label}</option>)}</select></label>
          <label className="internal-field">Instrucciones para la voz<textarea rows={5} value={config.systemPrompt} onChange={(event) => change("systemPrompt", event.target.value)} /></label>
          <label className="internal-field">Instrucciones para cada poema<textarea rows={7} value={config.writingPrompt} onChange={(event) => change("writingPrompt", event.target.value)} /></label>
        </section>
        <section className="internal-section" id="search"><div className="section-title"><div><span>03 / BÚSQUEDA</span><h2>Cómo encuentra pasajes</h2></div></div><p>Este modelo compara la idea de la persona con los textos de los PDFs.</p>
          <label className="internal-field">Modelo de búsqueda<select value={config.embeddingModel} onChange={(event) => change("embeddingModel", event.target.value)}>{EMBEDDING_MODELS.map((model) => <option value={model.id} key={model.id}>{model.label}</option>)}</select></label>
          <p className="internal-hint">La selección y el botón de guardar son solo visuales por ahora; los ajustes actuales todavía no se conectan a la configuración compartida.</p>
        </section>
      </section>
    </div>
  </main>;
}

export default function PrototypeApp() {
  return window.location.pathname.replace(/\/+$/, "") === "/internal" ? <InternalPrototype /> : <ChatPrototype />;
}
