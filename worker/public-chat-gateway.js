const ORIGIN = "https://cyberpun.ga";
const ROUTES = new Set(["/api/search", "/api/write"]);

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const headers = { "Access-Control-Allow-Origin": ORIGIN, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Vary": "Origin", "Cache-Control": "no-store" };
    if (!ROUTES.has(url.pathname)) return new Response("Not found", { status: 404, headers });
    if (request.headers.get("Origin") && request.headers.get("Origin") !== ORIGIN) return new Response("Forbidden", { status: 403, headers });
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers });
    try {
      const body = await request.json();
      // Public clients use the existing service's writing defaults.
      const payload = url.pathname === "/api/search" ? { query: body.query } : { topic: body.topic, passages: body.passages, memories: body.memories };
      const response = await fetch(`https://cumz.cyberpun.ga${url.pathname}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      return new Response(response.body, { status: response.status, headers: { ...headers, "Content-Type": "application/json" } });
    } catch {
      return Response.json({ error: "No se pudo completar la solicitud. Intenta de nuevo." }, { status: 502, headers });
    }
  },
};
