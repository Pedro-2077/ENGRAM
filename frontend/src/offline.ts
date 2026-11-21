/**
 * Engram sem internet (fase 1: abrir e ver).
 *
 * Analogia: o "caderno do aparelho". Toda resposta que o servidor manda para uma LEITURA (GET) é copiada
 * para o armazenamento do navegador (Cache Storage). Sem internet, a leitura vem dessa cópia.
 * Gravações (POST, PUT, DELETE…) ainda precisam de internet nesta fase: sem ela, avisam com um recado.
 *
 * O estado (online, sem internet, sincronizando, sincronizado, não sincronizou) aparece como um ícone
 * discreto no menu (computador) e ao lado da engrenagem (celular).
 */
import { useEffect, useState } from "react";

export type NetState = "online" | "off" | "sinc" | "ok" | "erro" | "prep" | "falta";

const CACHE = "engram-dados-v1";
const UKEY = "engram.uid";
const SAVED = "engram.salvo";
const SEEN = "engram.vistos";
const MAX_SEEN = 400;
const QKEY = "engram.fila";

let state: NetState = typeof navigator !== "undefined" && navigator.onLine === false ? "off" : "online";
let savedAt = 0;
try { savedAt = Number(localStorage.getItem(SAVED) || 0); } catch { /* */ }
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
function set(s: NetState) { if (state !== s) { state = s; emit(); } }

export function netState() { return state; }
export function lastSaved() { return savedAt; }
export const isOffline = () => state === "off" || state === "erro";
export const TUTOR_NEEDS_NET = { title: "O Tutor precisa de internet", text: "Continue revisando: quando a internet voltar, é só tocar em \"Tirar dúvida no Tutor\"." };

/** Estado da conexão para as telas. */
export function useNet(): { state: NetState; savedAt: number } {
  const [, tick] = useState(0);
  useEffect(() => { const f = () => tick((x) => x + 1); subs.add(f); return () => { subs.delete(f); }; }, []);
  return { state, savedAt };
}

/* ---------- recados (toast) ---------- */
export type Notice = { title: string; text: string } | null;
let notice: Notice = null;
let noticeT = 0;
export function notify(n: Notice) {
  notice = n; emit();
  window.clearTimeout(noticeT);
  if (n) noticeT = window.setTimeout(() => { notice = null; emit(); }, 7000);
}
export function useNotice(): Notice {
  const [, tick] = useState(0);
  useEffect(() => { const f = () => tick((x) => x + 1); subs.add(f); return () => { subs.delete(f); }; }, []);
  return notice;
}
export const NEEDS_NET = { title: "Isso precisa de internet por enquanto", text: "Dá para ver tudo o que está salvo. Fazer mudanças sem internet chega na próxima versão." };
export const REVIEW_NEEDS_NET = { title: "Revisar precisa de internet por enquanto", text: "Dá para ver os cartões. Revisar sem internet chega na próxima versão." };

/* ---------- ganchos para os arquivos baixados (downloads.ts) ---------- */
type Hooks = { saved: (path: string, text: string) => void; forget: () => Promise<void>; afterSync: () => void; files: (track: Track) => Promise<void>; needFiles: () => boolean };
let hooks: Hooks = { saved: () => {}, forget: async () => {}, afterSync: () => {}, files: async () => {}, needFiles: () => false };
export function setFileHooks(h: Hooks) { hooks = h; }
export { emit as notifyChange, uid as currentUid, authHeaders as authHeadersFor };

/* ---------- de quem é o caderno ---------- */
/** O caderno é separado por conta: quem entrar com outra conta no mesmo aparelho não vê o do outro. */
export function setUser(id: number | null) {
  try { if (id) localStorage.setItem(UKEY, String(id)); } catch { /* */ }
}
function uid(): string { try { return localStorage.getItem(UKEY) || ""; } catch { return ""; } }

/** Ao sair da conta, o caderno do aparelho é apagado (os dados continuam na nuvem). */
export async function forgetDevice() {
  // o bloquinho de revisões NÃO é apagado: é por conta e sobe quando essa conta entrar de novo
  try { localStorage.removeItem(UKEY); localStorage.removeItem(SAVED); localStorage.removeItem(SEEN); localStorage.removeItem(SUM); } catch { /* */ }
  summary = null;
  savedAt = 0;
  try { if ("caches" in window) await caches.delete(CACHE); } catch { /* */ }
  try { await hooks.forget(); } catch { /* */ }
}

const keyOf = (path: string) => new Request(location.origin + "/__caderno/" + (uid() || "anon") + "/api" + path);

async function save(path: string, res: Response) {
  if (!("caches" in window) || !uid()) return;
  try {
    const c = await caches.open(CACHE);
    const text = await res.clone().text();
    await c.put(keyOf(path), res);
    remember(path);
    hooks.saved(path, text);
  } catch { /* armazenamento cheio ou bloqueado: segue sem guardar */ }
}
async function load(path: string): Promise<Response | null> {
  if (!("caches" in window) || !uid()) return null;
  try { return (await (await caches.open(CACHE)).match(keyOf(path))) || null; } catch { return null; }
}

/** Lista das leituras feitas, para atualizar todas quando a internet voltar. */
function remember(path: string) {
  try {
    const l: string[] = JSON.parse(localStorage.getItem(SEEN) || "[]");
    const i = l.indexOf(path);
    if (i >= 0) l.splice(i, 1);
    l.unshift(path);
    localStorage.setItem(SEEN, JSON.stringify(l.slice(0, MAX_SEEN)));
  } catch { /* */ }
}
function seen(): string[] { try { return JSON.parse(localStorage.getItem(SEEN) || "[]"); } catch { return []; } }

/** Leituras que não devem ir para o caderno (dados da sessão e coisas que só valem na hora). */
const SKIP = [/^\/auth\//, /^\/health/, /^\/media\//, /^\/settings\/ai/, /^\/turmas\/file\//, /^\/turmas\/\d+\/items\/\d+\/open$/, /^\/en\/words?\/peek/];
const cacheable = (path: string) => !SKIP.some((r) => r.test(path));

export class OfflineError extends Error {}

/* ---------- bloquinho: revisões feitas sem internet (fase 2) ---------- */
type Op = { op: string; path: string; body: Record<string, unknown>; kind: "c" | "s" | "p"; id: number; at: string; method?: string };
const CARD_RE = /^\/cards\/(\d+)\/review$/;
const SENT_RE = /^\/en\/sentences\/(\d+)\/rate$/;
/** "Onde parei" (frase do texto, segundo do áudio): grava em segundo plano; sem internet vai para o bloquinho, vale o mais recente. */
const POS_RE = /^\/en\/(texts|audios)\/(\d+)$/;
const POS_KEYS = new Set(["pos", "done", "dur"]);
/** Gravações automáticas (não foi a pessoa que pediu): sem internet falham em silêncio, sem recado. */
const QUIET = [/^\/en\/texts\/\d+\/prepare$/];

function qkey() { return QKEY + "." + (uid() || "anon"); }
function readQ(): Op[] { try { return JSON.parse(localStorage.getItem(qkey()) || "[]"); } catch { return []; } }
function writeQ(q: Op[]) { try { localStorage.setItem(qkey(), JSON.stringify(q)); } catch { /* */ } emit(); }
/** Quantas revisões estão esperando para subir. */
export function pending(): number { return readQ().filter((o) => o.kind !== "p").length; }
export function usePending(): number { useNet(); return pending(); }

function newOp(): string {
  try { return crypto.randomUUID(); } catch { return Date.now().toString(36) + Math.random().toString(36).slice(2, 10); }
}

/** Guarda a revisão no bloquinho e responde como o servidor responderia (o suficiente para a tela seguir). */
function enqueue(path: string, init: RequestInit): Response | null {
  let body: Record<string, unknown> = {};
  try { body = JSON.parse(String(init.body || "{}")); } catch { /* */ }
  const mp = POS_RE.exec(path);
  if (mp && (init.method || "").toUpperCase() === "PATCH" && Object.keys(body).every((k) => POS_KEYS.has(k))) {
    const q = readQ();
    const old = q.find((o) => o.kind === "p" && o.path === path);
    const op: Op = { op: newOp(), path, body: { ...(old?.body || {}), ...body }, kind: "p", id: Number(mp[2]), at: new Date().toISOString(), method: "PATCH" };
    writeQ([...q.filter((o) => o !== old), op]);
    return new Response(null, { status: 204 });
  }
  const mc = CARD_RE.exec(path), ms = SENT_RE.exec(path);
  if (!mc && !ms) return null;
  const rating = Number(body.rating);
  const at = new Date().toISOString();
  const op: Op = { op: newOp(), path, body: { ...body, at }, kind: mc ? "c" : "s", id: Number((mc || ms)![1]), at };
  writeQ([...readQ(), op]);
  const due = new Date(Date.now() + (rating === 0 ? 10 * 60000 : 86400000)).toISOString();
  const fake = mc
    ? { id: op.id, due }
    : { sid: op.id, last: rating, back: "", intervals: { "0": "10 min", "1": "1 d", "2": "1 d", "3": "3 d" } };
  return new Response(JSON.stringify(fake), { status: 200, headers: { "content-type": "application/json" } });
}

/** O que veio do caderno, ajustado ao bloquinho: cartão já revisado sem internet não aparece de novo. */
async function adjust(path: string, res: Response): Promise<Response> {
  const q = readQ();
  if (!q.length) return res;
  const cards = new Set(q.filter((o) => o.kind === "c").map((o) => o.id));
  const sents = new Set(q.filter((o) => o.kind === "s").map((o) => o.id));
  let j: unknown;
  try { j = await res.clone().json(); } catch { return res; }
  let out: unknown = j;
  const mt = /^\/en\/texts\/(\d+)$/.exec(path);
  const pos = mt && q.find((o) => o.kind === "p" && o.path === path);
  if (pos && j && typeof j === "object" && (j as { text?: object }).text) {
    const o = j as { text: object };
    out = { ...o, text: { ...o.text, ...pos.body } }; // abre na frase onde parou, mesmo sem internet
  } else if (/^\/cards\/due/.test(path) && Array.isArray(j)) out = j.filter((c: { id: number }) => !cards.has(c.id));
  else if (/^\/en\/review\?/.test(path) && j && typeof j === "object" && Array.isArray((j as { items?: unknown[] }).items)) {
    const o = j as { items: { sentence: { id: number } }[] };
    out = { ...o, items: o.items.filter((x) => !sents.has(x.sentence.id)) };
  } else if (path === "/today" && j && typeof j === "object") {
    const t = j as { mat_due: number; done_mat: number; en: { sentences_due: number }; done_en: number };
    out = { ...t, mat_due: Math.max(0, t.mat_due - cards.size), done_mat: t.done_mat + cards.size,
      en: { ...t.en, sentences_due: Math.max(0, t.en.sentences_due - sents.size) }, done_en: t.done_en + sents.size };
  } else if (path === "/stats" && j && typeof j === "object") {
    const t = j as { due_now: number; reviewed_today: number };
    out = { ...t, due_now: Math.max(0, t.due_now - cards.size), reviewed_today: t.reviewed_today + cards.size };
  } else if (path === "/en/review/count" && j && typeof j === "object") {
    const t = j as { due: number };
    out = { ...t, due: Math.max(0, t.due - sents.size) };
  } else return res;
  return new Response(JSON.stringify(out), { status: 200, headers: { "content-type": "application/json" } });
}

/** Sobe o bloquinho, na ordem em que as revisões foram feitas. Devolve false se a internet caiu no meio. */
async function flush(): Promise<boolean> {
  let q = readQ();
  while (q.length) {
    const o = q[0];
    let r: Response;
    try {
      const h = authHeaders(); h.set("Content-Type", "application/json");
      const body = o.kind === "p" ? o.body : { ...o.body, op: o.op };
      r = await fetch("/api" + o.path, { method: o.method || "POST", headers: h, body: JSON.stringify(body) });
    } catch { return false; }
    if (r.status >= 500 || r.status === 401) return false; // tenta de novo depois, nada se perde
    q = readQ().filter((x) => x.op !== o.op); // 2xx: subiu; 4xx (cartão apagado etc.): não adianta repetir
    writeQ(q);
  }
  return true;
}

/**
 * O "fetch" do Engram: igual ao normal com internet; sem internet, leituras vêm do caderno,
 * revisões vão para o bloquinho e as outras gravações dão o recado de que precisam de internet.
 */
export async function netFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const method = (init.method || "GET").toUpperCase();
  const read = method === "GET" && cacheable(path);
  // com revisões no bloquinho, a nova entra na fila atrás delas (a ordem importa)
  if (method === "POST" && pending() > 0 && (CARD_RE.test(path) || SENT_RE.test(path))) {
    const r = enqueue(path, init);
    if (r) { if (state !== "off") backOnline(); return r; }
  }
  let res: Response;
  try {
    res = await fetch("/api" + path, init);
  } catch {
    goneOffline();
    if (read && prog.running) fellBack.add(path); // sincronizando: usou a cópia antiga, então conta como "faltou salvar"
    if (read) {
      const hit = await load(path);
      if (hit) return adjust(path, hit);
      throw new OfflineError("Sem internet, e isso ainda não estava salvo neste aparelho. Abra com internet uma vez para guardar.");
    }
    if (method === "POST" || method === "PATCH") { const r = enqueue(path, init); if (r) return r; }
    if (method !== "GET" && !QUIET.some((x) => x.test(path))) notify(NEEDS_NET);
    throw new OfflineError(method === "GET" ? "Sem internet." : NEEDS_NET.title + ".");
  }
  if (state === "off" || state === "erro") backOnline();
  if (read && res.ok && (res.headers.get("content-type") || "").includes("json")) {
    save(path, res.clone());
    if (readQ().length > 0) return adjust(path, res);
  }
  return res;
}

/* ---------- sincronizar ---------- */
let syncing: Promise<void> | null = null;
let probe = 0;

function goneOffline() {
  if (state === "sinc" || state === "prep") return;
  set("off");
  startProbe();
}

/** Enquanto estiver sem internet, confere de tempos em tempos se ela voltou. */
function startProbe() {
  if (probe) return;
  probe = window.setInterval(async () => {
    if (state !== "off" && state !== "erro") { stopProbe(); return; }
    if (await reachable()) backOnline();
  }, 20000);
}
function stopProbe() { window.clearInterval(probe); probe = 0; }

async function reachable(): Promise<boolean> {
  try { const r = await fetch("/api/health", { cache: "no-store" }); return r.ok; } catch { return false; }
}

function backOnline() { if (!syncing) syncNow(); }

/* ---------- contagem do que foi salvo ---------- */
export type Progress = { done: number; total: number; failed: string[]; running: boolean };
let prog: Progress = { done: 0, total: 0, failed: [], running: false };
const fellBack = new Set<string>();
const names = new Map<string, string>();
/** Nome que a pessoa entende para um caminho (ex.: "/materias/2" → "Banco de Dados"), para o "Faltou:". */
export function nameFor(prefix: string, name: string) { names.set(prefix, name); }
function friendly(path: string): string {
  for (const [p, n] of names) if (path === p || path.startsWith(p + "/") || path.startsWith(p + "?")) return n;
  if (/^\/en\//.test(path)) return "Inglês";
  if (/^\/turmas/.test(path)) return "Turmas";
  if (/^\/cards/.test(path)) return "Cartões para revisar";
  if (/^\/notebook/.test(path)) return "Caderno de erros";
  return "outros itens";
}
const SUM = "engram.resumo";
export type Summary = { counts: Record<string, number>; failed: string[]; nFail?: number; total?: number; at: number };
let summary: Summary | null = null;
try { summary = JSON.parse(localStorage.getItem(SUM) || "null"); } catch { /* */ }
export function useProgress(): Progress { useNet(); return prog; }
export function useSummary(): Summary | null { useNet(); return summary; }

/** O que o app guarda ao sincronizar: cada chamada é contada (deu certo ou faltou). */
export type Track = <T>(label: string, p: Promise<T>) => Promise<T | null>;
let extraLists: (track: Track) => Promise<Record<string, number>> = async () => ({});
/** As listas principais (matérias, inglês, turmas…) que o app guarda ao sincronizar. */
export function setMainLists(fn: (track: Track) => Promise<Record<string, number>>) { extraLists = fn; }

const track: Track = async (label, p) => {
  prog = { ...prog, total: prog.total + 1 }; emit();
  try { const v = await p; prog = { ...prog, done: prog.done + 1 }; emit(); return v; }
  catch { prog = { ...prog, done: prog.done + 1, failed: [...prog.failed, label] }; emit(); return null; }
};

/**
 * Sincroniza: sobe o bloquinho, guarda as listas principais e atualiza tudo o que já foi lido.
 * Voltou a internet (normal): mostra o ícone girando, a nuvem verde por 2 s, e some.
 * Abriu o app com internet (quiet): em segundo plano; o ícone só aparece se demorar (primeira vez
 * ou muita coisa nova), e fica amarelo se faltar salvar alguma coisa.
 */
export function syncNow(quiet = false): Promise<void> {
  if (syncing) return syncing;
  if (!quiet) set("sinc");
  prog = { done: 0, total: 0, failed: [], running: true };
  fellBack.clear();
  let shown = !quiet;
  // em segundo plano, o ícone só aparece na primeira vez neste aparelho (atualização de rotina fica invisível)
  const showT = quiet && !savedAt ? window.setTimeout(() => { if (prog.running) { shown = true; set("prep"); } }, 0) : 0;
  syncing = (async () => {
    if (!(await reachable())) { window.clearTimeout(showT); prog = { ...prog, running: false }; set(quiet ? "off" : "erro"); startProbe(); return; }
    stopProbe();
    try {
      if (!(await flush())) throw new Error("bloquinho");
      const counts = await extraLists(track);
      const paths = seen().slice(0, 150);
      const headers = authHeaders();
      for (let i = 0; i < paths.length; i += 6) {
        await Promise.all(paths.slice(i, i + 6).map((p) => track(p, (async () => {
          const r = await fetch("/api" + p, { headers });
          if (r.status === 404) return; // apagado: não conta como faltando
          if (!r.ok) throw new Error(String(r.status));
          if ((r.headers.get("content-type") || "").includes("json")) await save(p, r);
        })())));
      }
      await hooks.files(track); // imagens e áudios dos cartões e das frases: fazem parte do "tudo salvo"
      window.clearTimeout(showT);
      const allFail = [...prog.failed, ...fellBack];
      const nFail = new Set(allFail).size;
      const failed = Array.from(new Set(allFail.map((f) => (f.startsWith("/") ? friendly(f) : f)))); // nomes que a pessoa entende
      prog = { ...prog, failed: allFail };
      prog = { ...prog, running: false };
      summary = { counts, failed: nFail ? failed : [], nFail, total: prog.total, at: Date.now() };
      try { localStorage.setItem(SUM, JSON.stringify(summary)); } catch { /* */ }
      if (!nFail) markSaved();
      hooks.afterSync(); // coleções e turmas baixadas (↓) ficam em dia, em segundo plano
      if (nFail) { set("falta"); return; }
      if (quiet && !shown) { if (state !== "online") set("online"); return; }
      set("ok");
      window.setTimeout(() => { if (state === "ok") set("online"); }, 2000);
    } catch {
      window.clearTimeout(showT);
      prog = { ...prog, running: false };
      set(quiet && pending() === 0 ? "off" : "erro");
      startProbe();
    }
  })().finally(() => { syncing = null; });
  return syncing;
}

let getToken: () => string = () => "";
export function setTokenGetter(fn: () => string) { getToken = fn; }
function authHeaders(): Headers {
  const h = new Headers();
  const t = getToken();
  if (t) h.set("Authorization", "Bearer " + t);
  return h;
}

/** Marca a hora do último "tudo salvo" quando o app abre com internet e as leituras deram certo. */
/** Atualização de rotina: no máximo a cada 30 min (abrir e fechar o app várias vezes não baixa tudo de novo). */
export const REFRESH_MS = 30 * 60000;
/** Ao abrir o app (ou voltar para ele): sobe o bloquinho na hora e atualiza o caderno se já passou da hora. */
export function onAppOpen() {
  if (syncing) return;
  if (readQ().length > 0) { syncNow(); return; }
  if (!savedAt || Date.now() - savedAt > REFRESH_MS || hooks.needFiles()) syncNow(true);
}

export function markSaved() {
  savedAt = Date.now();
  try { localStorage.setItem(SAVED, String(savedAt)); } catch { /* */ }
  emit();
}

if (typeof window !== "undefined") {
  window.addEventListener("offline", () => goneOffline());
  window.addEventListener("online", () => { if (state === "off" || state === "erro") backOnline(); });
}

/** "hoje às 17:42", "ontem às 09:10", "18/11 às 21:05". */
export function savedLabel(ms: number): string {
  if (!ms) return "";
  const d = new Date(ms);
  const hm = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(new Date()) - day(d)) / 86400000);
  if (diff === 0) return "hoje às " + hm;
  if (diff === 1) return "ontem às " + hm;
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) + " às " + hm;
}
