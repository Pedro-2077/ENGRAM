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

export type NetState = "online" | "off" | "sinc" | "ok" | "erro";

const CACHE = "engram-dados-v1";
const UKEY = "engram.uid";
const SAVED = "engram.salvo";
const SEEN = "engram.vistos";
const MAX_SEEN = 400;

let state: NetState = typeof navigator !== "undefined" && navigator.onLine === false ? "off" : "online";
let savedAt = 0;
try { savedAt = Number(localStorage.getItem(SAVED) || 0); } catch { /* */ }
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
function set(s: NetState) { if (state !== s) { state = s; emit(); } }

export function netState() { return state; }
export function lastSaved() { return savedAt; }
export const isOffline = () => state === "off" || state === "erro";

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

/* ---------- de quem é o caderno ---------- */
/** O caderno é separado por conta: quem entrar com outra conta no mesmo aparelho não vê o do outro. */
export function setUser(id: number | null) {
  try { if (id) localStorage.setItem(UKEY, String(id)); } catch { /* */ }
}
function uid(): string { try { return localStorage.getItem(UKEY) || ""; } catch { return ""; } }

/** Ao sair da conta, o caderno do aparelho é apagado (os dados continuam na nuvem). */
export async function forgetDevice() {
  try { localStorage.removeItem(UKEY); localStorage.removeItem(SAVED); localStorage.removeItem(SEEN); } catch { /* */ }
  savedAt = 0;
  try { if ("caches" in window) await caches.delete(CACHE); } catch { /* */ }
}

const keyOf = (path: string) => new Request(location.origin + "/__caderno/" + (uid() || "anon") + "/api" + path);

async function save(path: string, res: Response) {
  if (!("caches" in window) || !uid()) return;
  try {
    const c = await caches.open(CACHE);
    await c.put(keyOf(path), res);
    remember(path);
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
const SKIP = [/^\/auth\//, /^\/health/, /^\/media\//, /^\/settings\/ai/, /^\/turmas\/file\//, /^\/en\/words?\/peek/];
const cacheable = (path: string) => !SKIP.some((r) => r.test(path));

export class OfflineError extends Error {}

/**
 * O "fetch" do Engram: igual ao normal com internet; sem internet, leituras vêm do caderno
 * e gravações dão o recado de que precisam de internet.
 */
export async function netFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const method = (init.method || "GET").toUpperCase();
  const read = method === "GET" && cacheable(path);
  let res: Response;
  try {
    res = await fetch("/api" + path, init);
  } catch {
    goneOffline();
    if (read) {
      const hit = await load(path);
      if (hit) return hit;
      throw new OfflineError("Sem internet, e isso ainda não estava salvo neste aparelho. Abra com internet uma vez para guardar.");
    }
    if (method !== "GET") notify(NEEDS_NET);
    throw new OfflineError(method === "GET" ? "Sem internet." : NEEDS_NET.title + ".");
  }
  if (state === "off" || state === "erro") backOnline();
  if (read && res.ok && (res.headers.get("content-type") || "").includes("json")) save(path, res.clone());
  return res;
}

/* ---------- sincronizar ---------- */
let syncing: Promise<void> | null = null;
let probe = 0;

function goneOffline() {
  if (state === "sinc") return;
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

let extraLists: () => Promise<unknown> = () => Promise.resolve();
/** As listas principais (matérias, inglês, turmas…) que o app também guarda ao sincronizar. */
export function setMainLists(fn: () => Promise<unknown>) { extraLists = fn; }

/**
 * Atualiza o caderno: as listas principais e tudo o que já foi lido neste aparelho.
 * Normal (voltou a internet): mostra "sincronizando", depois a nuvem verde por 2 s, e some.
 * quiet (o app abriu com internet): faz o mesmo em segundo plano, sem mostrar nada.
 */
export function syncNow(quiet = false): Promise<void> {
  if (syncing) return syncing;
  if (!quiet) set("sinc");
  syncing = (async () => {
    if (!(await reachable())) { set(quiet ? "off" : "erro"); startProbe(); return; }
    stopProbe();
    try {
      await extraLists();
      const paths = seen().slice(0, 150);
      const headers = authHeaders();
      for (let i = 0; i < paths.length; i += 6) {
        await Promise.all(paths.slice(i, i + 6).map(async (p) => {
          try { const r = await fetch("/api" + p, { headers }); if (r.ok && (r.headers.get("content-type") || "").includes("json")) await save(p, r); } catch { /* um só que falhe não estraga o resto */ }
        }));
      }
      markSaved();
      if (quiet) { if (state !== "online") set("online"); return; }
      set("ok");
      window.setTimeout(() => { if (state === "ok") set("online"); }, 2000);
    } catch {
      if (quiet) return;
      set("erro");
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
