/*
 * Arquivos baixados para usar sem internet (fase 4).
 * Roda dentro do service worker do app (importado antes do Workbox), então este "fetch" responde primeiro.
 *
 * - /api/media/<id>?k=...  (imagens e áudios dos cartões, áudio das frases, áudios das lições):
 *   se o arquivo está guardado, entrega daqui (com ou sem internet); senão, vai à internet como sempre.
 *   A guarda é pela etiqueta fixa (/api/media/<id>), sem o "?k=" (a assinatura muda todo dia; o arquivo não).
 * - /__arquivo/t/<id>  (materiais das Turmas): só existem guardados aqui.
 * Áudio pede pedaços (Range): o pedaço certo é recortado do arquivo guardado.
 */
const FILES = "engram-arquivos-v1";
const MEDIA = /^\/api\/media\/[0-9a-f]{32}$/;
const LOCAL = /^\/__arquivo\/t\/\d+$/;

async function served(req, key) {
  const c = await caches.open(FILES);
  const hit = await c.match(key);
  if (!hit) return null;
  const range = req.headers.get("range");
  if (!range) return hit;
  const m = /bytes=(\d*)-(\d*)/.exec(range);
  const blob = await hit.blob();
  const size = blob.size;
  if (!m) return hit;
  let start = m[1] === "" ? Math.max(0, size - Number(m[2] || 0)) : Number(m[1]);
  let end = m[1] !== "" && m[2] !== "" ? Number(m[2]) : size - 1;
  end = Math.min(end, size - 1);
  if (start > end || start >= size) return new Response(null, { status: 416, headers: { "Content-Range": "bytes */" + size } });
  const part = blob.slice(start, end + 1);
  const h = new Headers(hit.headers);
  h.set("Content-Range", "bytes " + start + "-" + end + "/" + size);
  h.set("Content-Length", String(part.size));
  h.set("Accept-Ranges", "bytes");
  return new Response(part, { status: 206, statusText: "Partial Content", headers: h });
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const u = new URL(req.url);
  if (u.origin !== self.location.origin) return;
  if (MEDIA.test(u.pathname)) {
    e.respondWith(served(req, u.pathname).then((r) => r || fetch(req)).catch(() => fetch(req)));
  } else if (LOCAL.test(u.pathname)) {
    e.respondWith(served(req, u.pathname).then((r) => r || new Response(
      "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'><body style='font-family:sans-serif;padding:24px;background:#0B0B10;color:#eee'>"
      + "<h3>Este material não foi baixado</h3><p>Com internet, abra a turma e toque em ↓ para baixar os materiais.</p>",
      { status: 404, headers: { "Content-Type": "text/html; charset=utf-8" } })));
  }
});
