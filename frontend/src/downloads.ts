/**
 * Engram sem internet (fase 4): arquivos guardados no aparelho.
 *
 * Analogia: a playlist baixada do Spotify. Os arquivos ficam numa gaveta própria do navegador (Cache Storage
 * "engram-arquivos-v1"), guardados pela etiqueta fixa de cada um. O service worker (public/sw-arquivos.js)
 * entrega da gaveta quando o app pede o arquivo, com ou sem internet.
 *
 * - Leves (imagens e áudios dos cartões, áudio das frases): baixam sozinhos junto com o "Salvar tudo".
 * - Pesados (áudios das lições de uma coleção, materiais de uma turma): só quando a pessoa toca em ↓.
 *   Depois disso a coleção/turma fica "em dia" sozinha: arquivo novo baixa na próxima vez com internet.
 */
import { useEffect, useState } from "react";
import { api } from "./api";
import { currentUid, isOffline, notify, notifyChange, setFileHooks, Track, useNet } from "./offline";

const FILES = "engram-arquivos-v1";
const REG = "engram.baixados";
const REFS = "engram.midias";
const MEDIA_RE = /\/api\/media\/([0-9a-f]{32})\?k=([0-9]+\.[0-9a-f]+)/g;

export type PackKind = "col" | "tur";
export type PlanItem = { key: string; size: number; name: string; type: string; get: () => Promise<Response> };
type Pack = { kind: PackKind; id: number; name: string; files: Record<string, number>; want: number; at: number; pdfs?: boolean };
type Reg = { packs: Record<string, Pack>; auto: Record<string, number> };
type Live = { done: number; total: number; bytes: number; bytesTotal: number; cur: string; curPct: number; queue: string[] };

export const pk = (kind: PackKind, id: number) => kind + ":" + id;
/** Etiqueta fixa de um arquivo de cartão/frase/lição: o endereço sem a assinatura do dia. */
export const mediaKey = (url: string) => { try { return new URL(url, location.origin).pathname; } catch { return url.split("?")[0]; } };
export const turmaKey = (iid: number) => "/__arquivo/t/" + iid;

/* ---------- registro (o que está baixado) ---------- */
const regKey = () => REG + "." + (currentUid() || "anon");
let reg: Reg = { packs: {}, auto: {} };
let regFor = "";
function R(): Reg {
  const k = regKey();
  if (regFor !== k) { regFor = k; try { reg = JSON.parse(localStorage.getItem(k) || "null") || { packs: {}, auto: {} }; } catch { reg = { packs: {}, auto: {} }; } }
  return reg;
}
function saveReg() { try { localStorage.setItem(regKey(), JSON.stringify(reg)); } catch { /* */ } notifyChange(); }

const live: Record<string, Live> = {};
const running = new Set<string>();

/** Arquivo guardado (em alguma coleção/turma baixada ou entre os leves)? */
export function isSaved(key: string): boolean {
  const r = R();
  if (r.auto[key]) return true;
  return Object.values(r.packs).some((p) => p.files[key] !== undefined);
}

/* ---------- gaveta ---------- */
async function readAll(res: Response, onBytes: (n: number) => void): Promise<Blob> {
  if (!res.body) return res.blob();
  const reader = res.body.getReader();
  const parts: BlobPart[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value as BlobPart);
    onBytes((value as Uint8Array).byteLength);
  }
  return new Blob(parts, { type: res.headers.get("content-type") || "" });
}
async function put(key: string, res: Response, onBytes: (n: number) => void = () => {}): Promise<number> {
  const blob = await readAll(res, onBytes);
  const h = new Headers({ "Content-Type": res.headers.get("content-type") || "application/octet-stream", "Content-Length": String(blob.size), "Accept-Ranges": "bytes" });
  const cd = res.headers.get("content-disposition");
  if (cd) h.set("Content-Disposition", cd);
  const c = await caches.open(FILES);
  await c.put(new Request(location.origin + key), new Response(blob, { status: 200, headers: h }));
  return blob.size;
}
async function drop(keys: string[]) {
  if (!keys.length || !("caches" in window)) return;
  try { const c = await caches.open(FILES); await Promise.all(keys.map((k) => c.delete(new Request(location.origin + k)))); } catch { /* */ }
}
const usedElsewhere = (key: string, except: string) => {
  const r = R();
  return !!r.auto[key] || Object.entries(r.packs).some(([k, p]) => k !== except && p.files[key] !== undefined);
};

let asked = false;
function persist() {
  if (asked) return;
  asked = true;
  try { navigator.storage?.persist?.(); } catch { /* */ } // pede para o celular não apagar sozinho quando faltar espaço
}

/* ---------- o que entra em cada download ---------- */
export async function planOf(kind: PackKind, id: number): Promise<PlanItem[]> {
  if (kind === "col") {
    const auds = (await api.enAudios()).filter((a) => a.collection_id === id);
    return auds.map((a) => ({ key: mediaKey(a.url), size: a.size || 0, name: a.name, type: "aud", get: () => fetch(a.url + (a.url.includes("?") ? "&" : "?") + "via=app") }));
  }
  const its = (await api.turmaItems(id)).items.filter((i) => i.kind === "mat" && i.type !== "link");
  const out: PlanItem[] = [];
  for (const i of its) {
    const d = await api.turmaItem(id, i.id); // também deixa o detalhe guardado para abrir sem internet
    out.push({ key: turmaKey(i.id), size: d.size || 0, name: d.name || i.title, type: i.type, get: async () => { const o = await api.turmaItemOpen(id, i.id); return fetch(o.url + "?via=app"); } });
  }
  return out;
}

/** Baixa (ou deixa em dia) uma coleção/turma. Arquivo que saiu de lá é tirado do aparelho. */
async function run(key: string): Promise<boolean> {
  const p = R().packs[key];
  if (!p || running.has(key) || !("caches" in window)) return false;
  running.add(key);
  notifyChange();
  let ok = true;
  try {
    const plan = await planOf(p.kind, p.id);
    const keep = new Set(plan.map((x) => x.key));
    const gone = Object.keys(p.files).filter((k) => !keep.has(k));
    for (const k of gone) delete p.files[k];
    await drop(gone.filter((k) => !usedElsewhere(k, key)));
    p.want = plan.length;
    p.pdfs = plan.length > 0 && plan.every((x) => x.type === "pdf");
    saveReg();
    const miss = plan.filter((x) => p.files[x.key] === undefined);
    const lv: Live = { done: plan.length - miss.length, total: plan.length, bytes: plan.filter((x) => p.files[x.key] !== undefined).reduce((a, x) => a + (p.files[x.key] || x.size), 0),
      bytesTotal: plan.reduce((a, x) => a + x.size, 0), cur: "", curPct: 0, queue: miss.map((x) => x.key) };
    live[key] = lv;
    notifyChange();
    if (miss.length) persist();
    for (const x of miss) {
      lv.cur = x.key; lv.curPct = 0; lv.queue = lv.queue.filter((k) => k !== x.key);
      let got = 0;
      const r = await x.get();
      if (!r.ok) throw new Error(String(r.status));
      const total = Number(r.headers.get("content-length")) || x.size || 0;
      let last = 0;
      const size = await put(x.key, r, (n) => {
        got += n; lv.bytes += n;
        if (total) lv.curPct = Math.min(99, Math.round((got / total) * 100));
        const now = Date.now();
        if (now - last > 250) { last = now; notifyChange(); }
      });
      if (!x.size) lv.bytesTotal += size;
      p.files[x.key] = size;
      p.at = Date.now();
      lv.done += 1;
      saveReg();
    }
  } catch { ok = false; }
  finally { delete live[key]; running.delete(key); notifyChange(); }
  return ok;
}

/** Tocou em ↓ e confirmou. */
export async function startDownload(kind: PackKind, id: number, name: string): Promise<boolean> {
  const key = pk(kind, id);
  const r = R();
  if (!r.packs[key]) r.packs[key] = { kind, id, name, files: {}, want: 0, at: Date.now() };
  else r.packs[key].name = name;
  saveReg();
  return run(key);
}

/** "Remover download": tira os arquivos do aparelho (continuam na nuvem). */
export async function removeDownload(kind: PackKind, id: number) {
  const key = pk(kind, id);
  const p = R().packs[key];
  if (!p) return;
  const keys = Object.keys(p.files);
  delete reg.packs[key];
  saveReg();
  await drop(keys.filter((k) => !usedElsewhere(k, key)));
}

/** Coleção/turma baixada com arquivo novo: baixa sozinho quando tem internet. */
export function keepUpToDate(kind: PackKind, id: number) {
  const key = pk(kind, id);
  if (R().packs[key] && !isOffline() && !running.has(key)) void run(key);
}

/* ---------- para as telas ---------- */
export type DlState = "nd" | "ing" | "ok" | "new";
export type DlInfo = { state: DlState; pct: number; count: number; bytes: number; live: Live | null; mark: (key: string) => "ok" | "ing" | "fila" | "" };

/** Situação de uma coleção/turma. "keys": os arquivos que ela tem agora (para saber se entrou arquivo novo). */
export function useDownload(kind: PackKind, id: number, keys?: string[]): DlInfo {
  useNet();
  return dlInfo(kind, id, keys);
}
/** O mesmo, sem ser hook (para listas). Quem chama precisa redesenhar com useNet(). */
export function dlInfo(kind: PackKind, id: number, keys?: string[]): DlInfo {
  const key = pk(kind, id);
  const p = R().packs[key];
  const lv = live[key] || null;
  const have = p ? Object.keys(p.files) : [];
  const missing = p ? (keys ? keys.filter((k) => p.files[k] === undefined).length : Math.max(0, p.want - have.length)) : 0;
  const state: DlState = !p ? "nd" : lv ? "ing" : missing > 0 ? "new" : "ok";
  const pct = lv && lv.bytesTotal ? Math.min(99, Math.round((lv.bytes / lv.bytesTotal) * 100)) : lv && lv.total ? Math.round((lv.done / lv.total) * 100) : 0;
  const mark = (k: string): "ok" | "ing" | "fila" | "" => {
    if (lv && lv.cur === k) return "ing";
    if (p && p.files[k] !== undefined) return "ok";
    if (lv && lv.queue.includes(k)) return "fila";
    return "";
  };
  return { state, pct, count: have.length, bytes: have.reduce((a, k) => a + (p!.files[k] || 0), 0), live: lv, mark };
}
export function curPct(kind: PackKind, id: number) { return live[pk(kind, id)]?.curPct || 0; }

export type DlRow = { key: string; kind: PackKind; id: number; name: string; count: number; bytes: number; pdfs: boolean };
/** Lista para Configurações › Usar sem internet. */
export function useDownloads(): { packs: DlRow[]; autoCount: number; autoBytes: number } {
  useNet();
  const r = R();
  const packs = Object.entries(r.packs).map(([key, p]) => ({ key, kind: p.kind, id: p.id, name: p.name, count: Object.keys(p.files).length,
    bytes: Object.values(p.files).reduce((a, b) => a + b, 0), pdfs: !!p.pdfs }));
  const vals = Object.values(r.auto);
  return { packs, autoCount: vals.length, autoBytes: vals.reduce((a, b) => a + b, 0) };
}

/** Quanto o app ocupa e quanto ainda cabe (o navegador informa uma estimativa). */
export function useStorage(): { used: number; free: number } | null {
  const [s, setS] = useState<{ used: number; free: number } | null>(null);
  const { packs, autoBytes } = useDownloads();
  const sig = packs.map((p) => p.bytes).join(",") + ":" + autoBytes;
  useEffect(() => {
    let on = true;
    navigator.storage?.estimate?.().then((e) => { if (on) setS({ used: e.usage || 0, free: Math.max(0, (e.quota || 0) - (e.usage || 0)) }); }).catch(() => {});
    return () => { on = false; };
  }, [sig]);
  return s;
}

export const fmtBytes = (n: number) => (n < 1048576 ? Math.max(1, Math.round(n / 1024)) + " KB" : n < 1073741824 ? (n / 1048576).toFixed(n < 10485760 ? 1 : 0).replace(".", ",") + " MB" : (n / 1073741824).toFixed(1).replace(".", ",") + " GB");

/* ---------- leves: imagens e áudios dos cartões e das frases ---------- */
const refsKey = () => REFS + "." + (currentUid() || "anon");
function readRefs(): Record<string, string[]> { try { return JSON.parse(localStorage.getItem(refsKey()) || "{}"); } catch { return {}; } }

/** Cada leitura guardada no caderno: anota quais arquivos ela usa. */
function onSaved(path: string, text: string) {
  const urls = Array.from(new Set(Array.from(text.matchAll(MEDIA_RE), (m) => m[0])));
  const refs = readRefs();
  if (!urls.length && !refs[path]) return;
  if (urls.length) refs[path] = urls; else delete refs[path];
  try { localStorage.setItem(refsKey(), JSON.stringify(refs)); } catch { /* */ }
}

const FILES_OK = "engram.arqok";
const filesOkKey = () => FILES_OK + "." + (currentUid() || "anon");
/** Ainda não baixou os leves neste aparelho (ex.: logo depois de atualizar o app): sincroniza já, sem esperar 30 min. */
function needFiles(): boolean { try { return !!currentUid() && !localStorage.getItem(filesOkKey()); } catch { return false; } }

/**
 * Leves: baixa os que faltam e tira os que nenhum cartão/frase usa mais. Faz parte do "Salvar tudo"
 * (cada arquivo conta no "X de Y itens"; se a internet cair, entra no "Faltou salvar"). Os áudios das lições ficam de fora (são por ↓).
 */
async function syncAuto(track: Track) {
  if (!("caches" in window) || !currentUid()) return;
  const refs = readRefs();
  const heavy = new Set((refs["/en/audios"] || []).map(mediaKey));
  const want = new Map<string, string>();
  for (const [path, urls] of Object.entries(refs)) {
    if (path === "/en/audios") continue;
    for (const u of urls) { const k = mediaKey(u); if (!heavy.has(k)) want.set(k, u); }
  }
  const r = R();
  const gone = Object.keys(r.auto).filter((k) => !want.has(k));
  for (const k of gone) delete r.auto[k];
  if (gone.length) { saveReg(); await drop(gone.filter((k) => !usedElsewhere(k, ""))); }
  const miss = Array.from(want).filter(([k]) => r.auto[k] === undefined && !Object.values(r.packs).some((p) => p.files[k] !== undefined));
  let fails = 0;
  for (let i = 0; i < miss.length; i += 4) {
    await Promise.all(miss.slice(i, i + 4).map(([k, u]) => track("Áudios e imagens", (async () => {
      const res = await fetch(u + "&via=app");
      if (res.status === 404) return; // apagado: não conta como faltando
      if (!res.ok) throw new Error(String(res.status));
      r.auto[k] = await put(k, res);
      saveReg();
    })()).then((v) => { if (v === null) fails += 1; })));
  }
  if (!fails) { try { localStorage.setItem(filesOkKey(), "1"); } catch { /* */ } }
}

async function afterSync() {
  for (const key of Object.keys(R().packs)) { if (isOffline()) break; await run(key); }
}

async function forget() {
  try { if ("caches" in window) await caches.delete(FILES); } catch { /* */ }
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i) || "";
      if (k.startsWith(REG + ".") || k.startsWith(REFS + ".") || k.startsWith(FILES_OK + ".")) localStorage.removeItem(k);
    }
  } catch { /* */ }
  reg = { packs: {}, auto: {} }; regFor = "";
}

setFileHooks({ saved: onSaved, forget, afterSync: () => { void afterSync(); }, files: syncAuto, needFiles });

/** Abre um material baixado da turma. Com o service worker ativo abre pelo endereço guardado (mantém o nome do arquivo). */
export async function openSaved(iid: number) {
  const key = turmaKey(iid);
  if (navigator.serviceWorker?.controller) { window.open(key, "_blank", "noopener"); return; }
  const c = await caches.open(FILES);
  const r = await c.match(new Request(location.origin + key));
  if (!r) { notify(FILE_NOT_SAVED); return; }
  window.open(URL.createObjectURL(await r.blob()), "_blank", "noopener");
}

/* ---------- avisos ---------- */
export const AUD_NOT_SAVED = { title: "Este áudio não foi baixado", text: "Com internet, toque em ↓ ao lado de \"Ouvir tudo\" para baixar a coleção." };
export const FILE_NOT_SAVED = { title: "Este material não foi baixado", text: "Com internet, toque em ↓ no topo da turma para abrir sem internet." };
export const DL_NEEDS_NET = { title: "Baixar precisa de internet", text: "Quando a internet voltar, toque em ↓ de novo." };
export { notify };
