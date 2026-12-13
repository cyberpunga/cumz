export function onRequest({ request }) {
  const url = new URL(request.url);
  url.hostname = "margen.hola-011.workers.dev";
  return fetch(new Request(url, request), { redirect: "manual" });
}
