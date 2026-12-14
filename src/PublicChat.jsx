import React, { useEffect, useRef, useState } from "react";
import { searchCorpus, writePoem } from "./cloudflareApi";
import orbitArt from "./assets/cumz-orbit.webp";
import "./prototype.css";

const CHATS_KEY = "cumz-public-chats-v1";
const starters = [
  "¿Qué puede aprender una casa de quienes la habitan?",
  "Escribe sobre la memoria y las máquinas.",
  "¿Cómo cambia una ciudad cuando se queda sin agua?",
];

function loadChats() {
  try { return JSON.parse(window.localStorage.getItem(CHATS_KEY) || "[]"); }
  catch { return []; }
}

function Icon({ name }) {
  const paths = { plus: "M12 5v14M5 12h14", close: "m6 6 12 12M6 18 18 6", menu: "M4 6h16M4 12h16M4 18h16", arrow: "M7 17 17 7M7 7h10v10", book: "M4 4h6l2 2 2-2h6v15h-6l-2 2-2-2H4Z M12 6v15" };
  return <svg className="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}

function Logo() {
  return <a className="proto-logo" href={import.meta.env.BASE_URL} aria-label="CUMZ, inicio">CUMZ</a>;
}

function Sidebar({ chats, activeId, onNew, onSelect, onDelete, onClose }) {
  return <aside className="proto-sidebar" id="chat-sidebar">
    <div className="sidebar-top"><Logo /><button className="sidebar-close icon-button" onClick={onClose} aria-label="Cerrar chats"><Icon name="close" /></button></div>
    <button className="new-chat-button" type="button" onClick={onNew}><Icon name="plus" /> Nuevo chat</button>
    <p className="sidebar-label">TUS CHATS</p>
    <nav className="chat-history" aria-label="Tus chats">
      {chats.map((chat) => <div className={`history-row ${chat.id === activeId ? "is-active" : ""}`} key={chat.id}>
        <button type="button" onClick={() => onSelect(chat.id)} title={chat.title}>{chat.title}</button>
        <button className="delete-chat" type="button" aria-label={`Borrar ${chat.title}`} onClick={() => onDelete(chat.id)}><Icon name="close" /></button>
      </div>)}
      {!chats.length && <p className="history-empty">Tus conversaciones aparecerán aquí.</p>}
    </nav>
    <div className="sidebar-bottom"><Icon name="book" /><div>Biblioteca compartida<small>Una biblioteca. Muchas voces.</small></div></div>
  </aside>;
}

export function ChatPrototype() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [chats, setChats] = useState(loadChats);
  const [activeId, setActiveId] = useState(null);
  const [draft, setDraft] = useState("");
  const [showLocalNote, setShowLocalNote] = useState(false);
  const [pending, setPending] = useState(null);
  const sending = useRef(false);
  const conversationEnd = useRef(null);
  const composer = useRef(null);
  const activeChat = chats.find((chat) => chat.id === activeId);

  useEffect(() => { window.localStorage.setItem(CHATS_KEY, JSON.stringify(chats)); }, [chats]);

  useEffect(() => { conversationEnd.current?.scrollIntoView({ block: "nearest" }); }, [chats, pending, activeId]);

  function newChat() {
    setSidebarOpen(false);
    setActiveId(null);
    setDraft("");
    composer.current?.focus();
  }

  function deleteChat(id) {
    const remaining = chats.filter((chat) => chat.id !== id);
    setChats(remaining);
    if (activeId === id) setActiveId(null);
  }

  async function submit(text = draft) {
    const query = text.trim();
    if (!query || sending.current) return;
    sending.current = true;
    const existing = chats.find((chat) => chat.id === activeId);
    const id = existing?.id || crypto.randomUUID();
    const next = {
      id,
      title: existing?.title || query.slice(0, 42),
      updatedAt: Date.now(),
      messages: [...(existing?.messages || []), { role: "user", text: query }],
    };
    setChats((current) => [next, ...current.filter((chat) => chat.id !== id)]);
    setActiveId(id);
    setDraft("");
    setPending({ id, text: "Buscando pasajes en la biblioteca…" });
    function append(message) {
      setChats(current => current.map(chat => chat.id === id
        ? { ...chat, messages: [...chat.messages, message], updatedAt: Date.now() }
        : chat));
    }
    try {
      const { results = [] } = await searchCorpus(query);
      const best = results[0]?.score || 0;
      const selected = best >= 0.2
        ? results.filter(item => item.score >= Math.max(0.16, best - 0.16)).slice(0, 8)
        : [];
      if (!selected.length) throw new Error("No encontré pasajes cercanos en la biblioteca. Prueba con otro tema o más detalles.");
      setPending({ id, text: "Escribiendo con los pasajes encontrados…" });
      const memories = (existing?.messages || []).filter(message => message.role === "assistant" && !message.error)
        .slice(-2).reverse().map(message => ({ poem: message.text }));
      const { poem } = await writePoem({ topic: query, passages: selected.map(item => item.passage), memories });
      if (!poem?.trim()) throw new Error("No llegó una respuesta. Intenta de nuevo.");
      append({ role: "assistant", text: poem, sources: selected.map(({ passage }) => ({
        title: passage.title, page: passage.page, text: passage.text,
      })) });
    } catch (error) {
      append({ role: "assistant", error: true, text: error.message || "No se pudo conectar. Intenta de nuevo." });
      setDraft(current => current || query);
    } finally {
      sending.current = false;
      setPending(null);
    }
  }

  return <main className={`prototype-app ${sidebarOpen ? "sidebar-is-open" : ""}`} onKeyDown={event => { if (event.key === "Escape") setSidebarOpen(false); }}>
    {sidebarOpen && <button className="sidebar-scrim" aria-label="Cerrar lista de chats" onClick={() => setSidebarOpen(false)} />}
    <Sidebar chats={chats} activeId={activeId} onNew={newChat} onSelect={id => { setActiveId(id); setSidebarOpen(false); }} onDelete={deleteChat} onClose={() => setSidebarOpen(false)} />
    <section className="proto-main">
      <header className="proto-topbar"><div><button className="mobile-menu icon-button" aria-label="Abrir chats" aria-expanded={sidebarOpen} aria-controls="chat-sidebar" onClick={() => setSidebarOpen(true)}><Icon name="menu" /></button><span className="topbar-mark">CUMZ</span><span className="topbar-separator">/</span><span>Biblioteca compartida</span></div><span className="local-badge">Guardado en este navegador</span></header>
      {!activeChat ? <div className="welcome-screen">
        <img className="welcome-planet" src={orbitArt} alt="PDFs orbitan un planeta dorado." />

        <h1>¿Qué tienes en mente?</h1>
        <p className="welcome-copy">Escribe una idea. CUMZ buscará pasajes relacionados en los PDFs compartidos y los convertirá en un poema nuevo.</p>
        <div className="starter-prompts" aria-label="Ideas para empezar">

          {starters.map((starter) => <button key={starter} type="button" onClick={() => { setDraft(starter); composer.current?.focus(); }}>{starter}<Icon name="arrow" /></button>)}
        </div>
      </div> : <div className="conversation" key={activeChat.id}>
        <div className="conversation-title"><h1>{activeChat.title}</h1></div>
        {activeChat.messages.map((message, index) => <article className={`message message-${message.role}`} key={`${activeChat.id}-${index}`}>
          <div className="message-avatar">{message.role === "user" ? "TÚ" : "CZ"}</div>
          <div className="message-content"><span className="message-author">{message.role === "user" ? "TÚ" : "CUMZ"}</span><p role={message.error ? "alert" : undefined}>{message.text}</p>{message.sources?.length > 0 && <details className="chat-sources"><summary>Ver pasajes consultados · {message.sources.length}</summary>{message.sources.map((source, i) => <blockquote key={i}><strong>{source.title} · p. {source.page}</strong><p>{source.text}</p></blockquote>)}</details>}</div>
        </article>)}
        {pending?.id === activeId && <p className="prototype-note" role="status">{pending.text}</p>}<div ref={conversationEnd} />
      </div>}
      <form className="composer" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <textarea ref={composer} value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit(); } }} placeholder="Escribe una idea o haz una pregunta…" rows={2} maxLength={300} aria-label="Escribe una idea o haz una pregunta" />
        <div className="composer-footer"><span>Los pasajes del corpus inspiran cada poema.</span><button type="submit" disabled={!draft.trim() || !!pending} aria-label="Enviar mensaje"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6" /></svg></button></div>
      </form>
      <button className="privacy-link" type="button" onClick={() => setShowLocalNote(!showLocalNote)} aria-expanded={showLocalNote}>Tus chats se guardan aquí. Cómo funciona</button>
      {showLocalNote && <p className="privacy-popover">El historial se guarda en este navegador. Para responder, enviamos tu mensaje y hasta dos respuestas anteriores de este chat al servicio de CUMZ, que consulta la biblioteca compartida.</p>}
    </section>
  </main>;
}


export default ChatPrototype;
