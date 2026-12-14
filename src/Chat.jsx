import React, { useEffect, useRef, useState } from "react";
import "./chat.css";

export default function Chat({ findPassages, compose, busy, setBusy }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [turns, setTurns] = useState([]);
  const [status, setStatus] = useState("");
  const input = useRef(null);
  const launcher = useRef(null);
  const log = useRef(null);

  useEffect(() => {
    if (open) input.current.focus();
  }, [open]);
  useEffect(() => {
    if (open) log.current.scrollTop = log.current.scrollHeight;
  }, [open, turns, status]);

  function close() {
    setOpen(false);
    launcher.current.focus();
  }

  async function send(event) {
    event.preventDefault();
    const query = draft.trim();
    if (!query || busy) return;
    setBusy(true);
    setDraft("");
    setTurns([...turns, { query }]);
    setStatus("Buscando pasajes…");
    input.current.focus();
    try {
      const selected = await findPassages(query);
      if (!selected.length) throw new Error("No encontré pasajes cercanos. Prueba con otras palabras.");
      setStatus("Escribiendo…");
      const entry = await compose(query, selected);
      setTurns([...turns, entry]);
    } catch (error) {
      setTurns([...turns, { query, error: error.message }]);
      setDraft(current => current || query);
    } finally {
      setStatus("");
      setBusy(false);
    }
  }

  return <aside className="chat" aria-label="Chat con CUMZ" onKeyDown={e => {
    if (open && e.key === "Escape") close();
  }}>
    {open && <section id="chat-panel">
      <header><strong>CUMZ</strong><button aria-label="Cerrar chat" onClick={close}>×</button></header>
      <div className="chat-log" ref={log} role="log" aria-label="Conversación">
        {!turns.length && <p>Cuéntame una idea o hazme una pregunta. Buscaré pasajes relacionados en los PDFs y escribiré un poema con ellos. Puedes abrir las referencias para ver de dónde vienen.</p>}
        {turns.map(({ query, poem, sources, error }, i) => <div key={i}>
          <p className="chat-question">{query}</p>
          {error && <p role="alert">{error}</p>}
          {poem && <><p>{poem}</p><details><summary>Ver influencias</summary>
            {sources.map((source, j) => <p key={j}><b>{source.title} · p. {source.page}</b><br />{source.text}</p>)}
          </details></>}
        </div>)}
        {status && <small>{status}</small>}
      </div>
      <form onSubmit={send}>
        <textarea ref={input} aria-label="Mensaje" placeholder="Escribe un mensaje…" rows={2} maxLength={300}
          value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              e.currentTarget.form.requestSubmit();
            }
          }} />
        <button disabled={busy || !draft.trim()} aria-label="Enviar mensaje">↑</button>
      </form>
    </section>}
    <button className="chat-launch" ref={launcher} aria-label={open ? "Cerrar chat con CUMZ" : "Abrir chat con CUMZ"}
      aria-expanded={open} onClick={() => open ? close() : setOpen(true)}>
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
        <path d={open ? "M5 9l7 7 7-7" : "M6 3h12a3 3 0 013 3v10a3 3 0 01-3 3h-6l-6 3v-3a3 3 0 01-3-3V6a3 3 0 013-3z M8 9h8 M8 13h5"}/>
      </svg>
      <span>{open ? "Cerrar" : "Habla con CUMZ"}</span>
    </button>
  </aside>;
}
