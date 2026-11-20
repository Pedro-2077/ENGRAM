import { useSyncExternalStore } from "react";
import { api, EnAudio } from "../api";

/** Tocador dos áudios das lições: um só para o app inteiro, continua tocando enquanto a pessoa navega. */
export type LessonItem = EnAudio & { group: string };
export type LessonState = { q: LessonItem[]; i: number; on: boolean; t: number; d: number; rate: number; loading: boolean; err: string };

let st: LessonState | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const set = (p: Partial<LessonState> | null) => { st = p === null ? null : { ...(st as LessonState), ...p }; emit(); };

let el: HTMLAudioElement | null = null;
let lastSave = 0;
let savedDur = 0;

/** Avisa as telas que um áudio mudou (onde parou, ouvido, duração). */
function changed(a: EnAudio) { window.dispatchEvent(new CustomEvent<EnAudio>("engram:audio", { detail: a })); }

function cur(): LessonItem | null { return st ? st.q[st.i] || null : null; }

function save(extra: { done?: boolean } = {}) {
  const a = cur();
  if (!a || !el) return;
  const pos = Math.floor(el.currentTime);
  const dur = Number.isFinite(el.duration) && el.duration > 0 ? Math.round(el.duration) : 0;
  const body: { pos: number; done?: boolean; dur?: number } = { pos, ...extra };
  if (dur && Math.abs(dur - (a.dur || 0)) > 1 && savedDur !== a.id) { body.dur = dur; savedDur = a.id; }
  lastSave = Date.now();
  api.enAudPatch(a.id, body).then((u) => { if (u) changed(u); }).catch(() => { /* tenta de novo no próximo salvamento */ });
}

function media(a: LessonItem) {
  const ms = navigator.mediaSession;
  if (!ms || typeof MediaMetadata === "undefined") return;
  ms.metadata = new MediaMetadata({ title: a.name, artist: a.group || "Inglês", album: "Engram" });
  const h = (k: MediaSessionAction, f: () => void) => { try { ms.setActionHandler(k, f); } catch { /* ação não suportada */ } };
  h("play", () => lesson.toggle(true));
  h("pause", () => lesson.toggle(false));
  h("seekbackward", () => lesson.back());
  h("nexttrack", () => lesson.next());
  h("previoustrack", () => lesson.prev());
}

function audio(): HTMLAudioElement {
  if (el) return el;
  el = new Audio();
  el.preload = "metadata";
  el.addEventListener("timeupdate", () => {
    if (!st || !el) return;
    set({ t: el.currentTime });
    if (Date.now() - lastSave > 10000) save();
  });
  el.addEventListener("durationchange", () => { if (st && el && Number.isFinite(el.duration)) set({ d: el.duration }); });
  el.addEventListener("playing", () => st && set({ on: true, loading: false, err: "" }));
  el.addEventListener("waiting", () => st && set({ loading: true }));
  el.addEventListener("pause", () => { if (st) { set({ on: false }); save(); } });
  el.addEventListener("ended", () => {
    if (!st) return;
    save({ done: true });
    if (st.i + 1 < st.q.length) lesson.play(st.q, st.i + 1);
    else set({ on: false, t: st.d });
  });
  el.addEventListener("error", () => st && set({ on: false, loading: false, err: "Não deu para tocar este áudio." }));
  return el;
}

export const lesson = {
  /** Toca a fila a partir do item i (continua de onde parou, se não tinha terminado). */
  play(q: LessonItem[], i: number) {
    const a = q[i];
    if (!a) return;
    window.dispatchEvent(new Event("engram:lesson-play"));
    const e = audio();
    const rate = st?.rate || 1;
    const start = a.pos > 0 && (!a.dur || a.pos < a.dur - 2) ? a.pos : 0;
    st = { q, i, on: false, t: start, d: a.dur || 0, rate, loading: true, err: "" };
    emit();
    e.src = a.url;
    e.playbackRate = rate;
    const go_ = () => { e.currentTime = start; e.play().catch(() => set({ loading: false, on: false })); };
    if (start) e.addEventListener("loadedmetadata", go_, { once: true }); else go_();
    media(a);
  },
  toggle(force?: boolean) {
    if (!st || !el) return;
    const want = force ?? el.paused;
    if (want) {
      window.dispatchEvent(new Event("engram:lesson-play"));
      if (st.d && el.currentTime >= st.d - 0.5) el.currentTime = 0;
      el.play().catch(() => set({ on: false }));
    } else el.pause();
  },
  pause() { if (el && !el.paused) el.pause(); },
  back() { if (el) el.currentTime = Math.max(0, el.currentTime - 5); },
  seek(f: number) { if (el && st && st.d) el.currentTime = Math.max(0, Math.min(st.d, f * st.d)); },
  next() { if (st && st.i + 1 < st.q.length) { save(); lesson.play(st.q, st.i + 1); } },
  prev() { if (st && st.i > 0) { save(); lesson.play(st.q, st.i - 1); } },
  rate() { if (!st || !el) return; const r = st.rate === 1 ? 0.75 : 1; el.playbackRate = r; set({ rate: r }); },
  retry() { if (st) lesson.play(st.q, st.i); },
  close() {
    if (el) { save(); el.pause(); el.removeAttribute("src"); el.load(); }
    try { if (navigator.mediaSession) navigator.mediaSession.metadata = null; } catch { /* */ }
    set(null);
  },
  /** O áudio foi renomeado, movido ou apagado em outra tela. */
  update(a: EnAudio | null, id: number) {
    if (!st) return;
    if (!a) { if (cur()?.id === id) lesson.close(); else set({ q: st.q.filter((x) => x.id !== id), i: Math.max(0, st.q.slice(0, st.i).filter((x) => x.id !== id).length) }); return; }
    set({ q: st.q.map((x) => (x.id === id ? { ...x, ...a } : x)) });
  },
  current: cur,
};

export function useLesson(): LessonState | null {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => st);
}

export const fmt = (s: number) => { const v = Math.max(0, Math.round(s || 0)); const h = Math.floor(v / 3600), m = Math.floor((v % 3600) / 60), x = v % 60; return (h ? h + ":" + String(m).padStart(2, "0") : String(m)) + ":" + String(x).padStart(2, "0"); };
