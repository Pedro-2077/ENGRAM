import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { canSpeak, voice } from "./speak";
import { lesson } from "./lesson";

const WPS = 2.6; // palavras por segundo da voz automática em 1x (para estimar a linha do tempo)

export type Player = { on: boolean; t: number; d: number; own: boolean; blocked: boolean; word: number; mapped: boolean; playWord: (k: number) => void; jumpTo: (k: number) => void; playSpan: (k: number) => void; toggle: () => void; play: () => void; stop: () => void; back5: () => void; seek: (f: number) => void };

/** Toca a frase: o áudio que a pessoa colocou (exato) ou a voz automática do navegador (linha do tempo estimada). */
export function usePlayer(text: string, src: string, rate: number, times: (number | null)[] = []): Player {
  const [on, setOn] = useState(false);
  const [t, setT] = useState(0);
  const [aud, setAud] = useState(0);
  const [blocked, setBlocked] = useState(false);
  const words = useMemo(() => text.split(/\s+/).filter(Boolean), [text]);
  const est = words.length / (WPS * rate);
  const audio = useMemo(() => (src ? new Audio(src) : null), [src]);
  const tts = useRef<{ from: number; ts: number; timer: number; at: number } | null>(null);
  const wordAt = useRef(0); // palavra onde a voz automática recomeça
  const stopAt = useRef<number | null>(null); // tocar só um trecho (uma palavra) e parar

  // ---------- áudio próprio ----------
  useEffect(() => {
    if (!audio) return;
    audio.preload = "metadata";
    const tu = () => { setT(audio.currentTime); if (stopAt.current !== null && audio.currentTime >= stopAt.current) { stopAt.current = null; audio.pause(); } };
    const du = () => { if (Number.isFinite(audio.duration)) setAud(audio.duration); };
    const lm = () => {
      if (!Number.isFinite(audio.duration)) { // gravação webm sem duração: pula para o fim para o navegador calcular
        const f = () => { audio.removeEventListener("timeupdate", f); audio.currentTime = 0; du(); };
        audio.addEventListener("timeupdate", f); audio.currentTime = 1e7;
      } else du();
    };
    const pl = () => { lesson.pause(); setOn(true); }, pa = () => setOn(false), en = () => { stopAt.current = null; setOn(false); setT(0); audio.currentTime = 0; };
    audio.addEventListener("timeupdate", tu); audio.addEventListener("durationchange", du); audio.addEventListener("loadedmetadata", lm);
    audio.addEventListener("play", pl); audio.addEventListener("pause", pa); audio.addEventListener("ended", en);
    return () => {
      audio.pause();
      audio.removeEventListener("timeupdate", tu); audio.removeEventListener("durationchange", du); audio.removeEventListener("loadedmetadata", lm);
      audio.removeEventListener("play", pl); audio.removeEventListener("pause", pa); audio.removeEventListener("ended", en);
    };
  }, [audio]);
  useEffect(() => { if (audio) audio.playbackRate = rate; }, [audio, rate]);

  // ---------- voz automática ----------
  const ttsStop = useCallback(() => {
    if (tts.current) { window.clearInterval(tts.current.timer); tts.current = null; }
    if (canSpeak()) window.speechSynthesis.cancel();
  }, []);
  const ttsFrom = useCallback((k: number) => {
    if (!canSpeak()) return;
    ttsStop();
    const from = Math.max(0, Math.min(words.length - 1, k));
    const sub = words.slice(from).join(" ");
    const u = new SpeechSynthesisUtterance(sub);
    u.lang = "en-US"; const v = voice(); if (v) u.voice = v; u.rate = rate;
    const st = { from, ts: performance.now(), timer: 0, at: from };
    tts.current = st;
    const per = 1 / (WPS * rate);
    st.timer = window.setInterval(() => {
      if (tts.current !== st) return;
      const el = (performance.now() - st.ts) / 1000;
      const w = Math.min(words.length, Math.max(st.at, from + el / per));
      setT(Math.min(est, w * per));
    }, 100);
    u.onboundary = (e) => { // posição exata da palavra (quando a voz avisa)
      if (tts.current !== st || e.name === "sentence") return;
      const done = sub.slice(0, e.charIndex).split(/\s+/).filter(Boolean).length;
      st.at = from + done; st.ts = performance.now() - (done * per * 1000);
      wordAt.current = from + done;
    };
    const end = () => { if (tts.current === st) { window.clearInterval(st.timer); tts.current = null; setOn(false); setT(0); wordAt.current = 0; } };
    u.onend = end; u.onerror = end;
    window.dispatchEvent(new Event("engram-audio"));
    lesson.pause();
    window.speechSynthesis.speak(u);
    setT(from * per); setOn(true);
  }, [words, rate, est, ttsStop]);

  // trocar de frase ou de áudio: para tudo
  useEffect(() => { ttsStop(); setOn(false); setT(0); setAud(0); setBlocked(false); wordAt.current = 0; }, [text, src, ttsStop]);
  useEffect(() => () => ttsStop(), [ttsStop]);
  // outro som começou em outro lugar do app: este para
  useEffect(() => {
    const h = () => { if (audio && !audio.paused) audio.pause(); };
    window.addEventListener("engram-audio", h);
    return () => window.removeEventListener("engram-audio", h);
  }, [audio]);

  const per = 1 / (WPS * rate);
  const curWord = () => Math.round(t / per);
  const mapped = !!audio && times.some((x) => x !== null && x !== undefined);
  // palavra que está sendo falada agora (para acender no texto)
  let word = -1;
  if (on) {
    if (mapped) { for (let k = 0; k < words.length; k++) { const x = times[k]; if (x !== null && x !== undefined && x <= t + 0.05) word = k; } }
    else if (audio) { const d = aud || 0; word = d ? Math.min(words.length - 1, Math.floor((t / d) * words.length)) : -1; }
    else word = Math.min(words.length - 1, Math.floor(t / per));
  }
  // onde a palavra k começa no áudio próprio (marcada ou estimada pelo tamanho do áudio)
  const startOf = (k: number) => {
    const x = mapped ? times[k] : null;
    if (x !== null && x !== undefined) return x;
    const d = aud || 0; return d ? (k / Math.max(1, words.length)) * d : 0;
  };
  const playWord = (k: number) => {
    if (audio) {
      stopAt.current = null;
      audio.currentTime = Math.max(0, startOf(k) - 0.05); setT(audio.currentTime);
      if (audio.paused) play();
      return;
    }
    ttsFrom(k);
  };
  // leva o áudio até a palavra: tocando, continua dali; parado, fica pronto para tocar dali
  const jumpTo = (k: number) => {
    if (audio) { stopAt.current = null; audio.currentTime = Math.max(0, startOf(k) - 0.05); setT(audio.currentTime); return; }
    if (on) ttsFrom(k); else { setT(k * per); wordAt.current = k; }
  };
  // toca só a palavra k do áudio próprio
  const playSpan = (k: number) => {
    if (!audio) return;
    const a = startOf(k);
    let b: number | null = null;
    for (let j = k + 1; j < words.length && mapped; j++) { const x = times[j]; if (x !== null && x !== undefined) { b = x; break; } }
    if (b === null) b = mapped ? a + 0.7 : startOf(k + 1);
    audio.currentTime = Math.max(0, a - 0.05); setT(audio.currentTime);
    stopAt.current = Math.max(a + 0.15, b);
    if (audio.paused) play();
  };
  const play = () => {
    if (audio) { window.dispatchEvent(new Event("engram-audio")); if (canSpeak()) window.speechSynthesis.cancel(); setBlocked(false); audio.play().catch(() => { setOn(false); setBlocked(true); }); }
    else ttsFrom(t > 0 ? curWord() : 0);
  };
  const stop = () => { stopAt.current = null; if (audio) audio.pause(); else { ttsStop(); setOn(false); } };
  const toggle = () => (on ? stop() : (stopAt.current = null, play()));
  const back5 = () => {
    if (audio) { audio.currentTime = Math.max(0, audio.currentTime - 5); setT(audio.currentTime); if (audio.paused) play(); return; }
    ttsFrom(Math.max(0, curWord() - Math.round(5 * WPS * rate)));
  };
  const seek = (f: number) => {
    const x = Math.max(0, Math.min(1, f));
    if (audio) { const d = aud || 0; if (d) { audio.currentTime = x * d; setT(audio.currentTime); } return; }
    const k = Math.round(x * words.length);
    if (on) ttsFrom(k); else { setT(k * per); wordAt.current = k; }
  };
  const stopRef = useRef(stop);
  stopRef.current = stop;
  useEffect(() => { const h = () => stopRef.current(); window.addEventListener("engram:lesson-play", h); return () => window.removeEventListener("engram:lesson-play", h); }, []);
  return { on, t, d: audio ? aud : est, own: !!audio, blocked, word, mapped, playWord, jumpTo, playSpan, toggle, play, stop, back5, seek };
}
