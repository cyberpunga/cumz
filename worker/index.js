import { DEFAULT_CONFIG } from "../src/config.js";

const EMBEDDING_MODEL = "@cf/google/embeddinggemma-2";
const EMBEDDING_DIMENSIONS = 256;
const MAX_PASSAGES_PER_REQUEST = 24;
const MAX_TEXT_LENGTH = 700;
const MAX_QUERY_LENGTH = 300;
const MAX_PROMPT_LENGTH = 12000;
const ALLOWED_WRITING_MODELS = new Set([
  "@cf/google/gemma-4-26b-a4b-it",
  "@cf/qwen/qwen3.8-27b",
]);

function json(data, status = 200) {
  return Response.json(data, { status, headers: { "cache-control": "no-store" } });
}

function getGenerationText(result) {
  return result?.response || result?.result?.response || result?.choices?.[0]?.message?.content || "";
}

function fillTemplate(template, values) {
  return template.replace(/\{\{(tema|corpus|memoria)\}\}/g, (_, key) => values[key]);
}

async function stableVectorId(passage) {
  const source = `${passage.documentId}:${passage.page}:${passage.chunk}:${passage.text}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(source));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function embed(env, inputs) {
  const output = await env.AI.run(EMBEDDING_MODEL, {
    input: inputs,
    dimensions: EMBEDDING_DIMENSIONS,
  });
  const embeddings = output?.data?.map((item) => item.embedding) || [];
  if (embeddings.length !== inputs.length) throw new Error("El modelo de embeddings devolvió una respuesta incompleta.");
  return embeddings;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      if (url.pathname === "/api/documents" && request.method === "GET") {
        const { results } = await env.DB.prepare(
          "SELECT doc, title, COUNT(*) AS fragments, COUNT(DISTINCT page) AS pages FROM fragments GROUP BY doc, title ORDER BY title COLLATE NOCASE"
        ).all();
        return json({ documents: results });
      }
      if (request.method !== "POST") return json({ error: "Método no permitido." }, 405);
      let body;
      try {
        body = await request.json();
      } catch (_) {
        return json({ error: "El cuerpo de la solicitud debe ser JSON válido." }, 400);
      }

      try {
        if (["/api/index", "/api/remove"].includes(url.pathname)) {
          const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
          if (!env.CURATOR_TOKEN || token !== env.CURATOR_TOKEN) return json({ error: "Se necesita la clave de curaduría." }, 401);
          if (url.pathname === "/api/remove") {
            if (!body?.doc || typeof body.doc !== "string") return json({ error: "Falta el documento." }, 400);
            const { results } = await env.DB.prepare("SELECT id FROM fragments WHERE doc = ? LIMIT 400").bind(body.doc).all();
            if (!results.length) return json({ removed: 0 });
            for (let i = 0; i < results.length; i += 20) {
              const ids = results.slice(i, i + 20).map(row => row.id);
              await env.VECTORIZE.deleteByIds(ids);
              await env.DB.prepare("DELETE FROM fragments WHERE id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(ids)).run();
            }
            return json({ removed: results.length });
          }
          if (!Array.isArray(body.passages) || !body.passages.length || body.passages.length > MAX_PASSAGES_PER_REQUEST) {
            return json({ error: `Envía entre 1 y ${MAX_PASSAGES_PER_REQUEST} fragmentos por lote.` }, 400);
          }
          const passages = body.passages.map((passage) => ({
            documentId: String(passage.documentId || "").slice(0, 200),
            title: String(passage.title || "Documento").slice(0, 180),
            page: Math.max(1, Number(passage.page) || 1),
            chunk: Math.max(1, Number(passage.chunk) || 1),
            text: String(passage.text || "").slice(0, MAX_TEXT_LENGTH),
          })).filter((passage) => passage.text.length >= 40);
          if (!passages.length) return json({ error: "No hay fragmentos con suficiente texto." }, 400);
          const vectors = await embed(env, passages.map((passage) => `title: ${passage.title} | text: ${passage.text}`));
          const records = await Promise.all(passages.map(async (passage, index) => ({
            id: await stableVectorId(passage),
            values: vectors[index],
            metadata: passage,
          })));
          await env.DB.batch(records.map(({id, metadata: m}) =>
            env.DB.prepare("INSERT OR IGNORE INTO fragments VALUES (?, ?, ?, ?)").bind(id, m.documentId, m.title, m.page)
          ));
          await env.VECTORIZE.upsert(records);
          return json({ indexed: records.length });
        }

        if (url.pathname === "/api/search") {
          const query = String(body.query || "").trim().slice(0, MAX_QUERY_LENGTH);
          if (!query) return json({ error: "Escribe un tema para buscar." }, 400);
          const [queryVector] = await embed(env, [`task: search result | query: ${query}`]);
          const found = await env.VECTORIZE.query(queryVector, { topK: 8, returnMetadata: "all" });
          const { results } = await env.DB.prepare("SELECT id FROM fragments WHERE id IN (SELECT value FROM json_each(?))")
            .bind(JSON.stringify(found.matches.map(match => match.id))).all();
          const active = new Set(results.map(row => row.id));
          return json({ results: found.matches.filter(match => active.has(match.id)).map((match) => ({
            passage: match.metadata,
            score: match.score,
          })).filter((item) => item.passage?.text) });
        }

        if (url.pathname === "/api/write") {
          const model = ALLOWED_WRITING_MODELS.has(body.model) ? body.model : "@cf/google/gemma-4-26b-a4b-it";
          const topic = String(body.topic || "").trim().slice(0, MAX_QUERY_LENGTH);
          const systemPrompt = String(body.systemPrompt ?? DEFAULT_CONFIG.systemPrompt).slice(0, MAX_PROMPT_LENGTH);
          const writingPrompt = String(body.writingPrompt ?? DEFAULT_CONFIG.writingPrompt).slice(0, MAX_PROMPT_LENGTH);
          const passages = Array.isArray(body.passages) ? body.passages.slice(0, 8) : [];
          const memories = Array.isArray(body.memories) ? body.memories.slice(0, 2) : [];
          if (!topic || !passages.length) return json({ error: "Falta el tema o los pasajes del corpus." }, 400);
          const corpus = passages.map((item) => String(item.text || "").slice(0, MAX_TEXT_LENGTH)).join("\n");
          const echoes = memories.map((item) => String(item.poem || "").slice(0, 1200)).join("\n---\n") || "Aún sin memoria.";
          const userPrompt = fillTemplate(writingPrompt, { tema: topic, corpus, memoria: echoes });
          const output = await env.AI.run(model, {
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: userPrompt },
            ],
            max_completion_tokens: 1024,
            chat_template_kwargs: { enable_thinking: false },
            temperature: 0.75,
            top_p: 0.9,
          });
          const poem = getGenerationText(output).trim();
          if (!poem) return json({ error: "El modelo no devolvió un texto. Intenta de nuevo." }, 502);
          return json({ poem: poem });
        }
        return json({ error: "Ruta no encontrada." }, 404);
      } catch (error) {
        return json({ error: error?.message || "Falló el servicio de escritura." }, 500);
      }
    }

    return env.ASSETS.fetch(request);
  },
};
