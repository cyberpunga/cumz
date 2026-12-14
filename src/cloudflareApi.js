const API_BASE = import.meta.env.VITE_API_BASE || "";

async function request(path, body, headers = {}) {
  const response = await fetch(`${API_BASE}/api${path}`, {
    method: body ? "POST" : "GET",
    headers: body ? { "content-type": "application/json", ...headers } : headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Error ${response.status}`);
  return data;
}

export function indexCorpus(passages, curatorToken) {
  return request("/index", { passages }, { authorization: `Bearer ${curatorToken}` });
}

export function searchCorpus(query) {
  return request("/search", { query });
}

export function writePoem(payload) {
  return request("/write", payload);
}

export const listDocuments = () => request("/documents");
export const removeDocument = (doc, token) =>
  request("/remove", { doc }, { authorization: "Bearer " + token });
