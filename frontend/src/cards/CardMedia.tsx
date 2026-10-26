import { useEffect, useMemo, useRef, useState } from "react";
import { Ico, IC } from "../components";

export const PLAY = "M8 5v14l11-7z";
export const PAUSE = "M8 5h3v14H8z M13 5h3v14h-3z";
export const SPK = "M4 10v4h4l5 4V6L8 10z M16.5 9a4 4 0 0 1 0 6 M19 6.5a7.5 7.5 0 0 1 0 11";
const HS = [8, 14, 20, 12, 24, 16, 10, 18, 22, 9, 15, 21, 13, 7, 17, 23, 11, 19, 14, 8, 20, 12, 16, 10, 22, 15, 9, 18, 13, 24];
export const mmss = (s: number) => { const t = Math.max(0, Math.floor(s)); return Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0"); };

/** Player do áudio do cartão: play/pausa, onda clicável e tempo. */
export function AudioPlayer({ src, label = "Ouvir o áudio do cartão", onRemove, style }: { src: string; label?: string; onRemove?: () => void; style?: React.CSSProperties }) {
  const a = useRef<HTMLAudioElement>(null);
  const [on, setOn] = useState(false);
  const [t, setT] = useState(0);
  const [d, setD] = useState(0);
  const bars = useMemo(() => { let h = 0; for (const c of src) h = (h * 31 + c.charCodeAt(0)) >>> 0; return HS.map((_, i) => HS[(i + h) % HS.length]); }, [src]);
  const fin = Number.isFinite(d) && d > 0;
  const frac = fin ? t / d : 0;
  const toggle = () => { const el = a.current; if (!el) return; if (el.paused) el.play().catch(() => setOn(false)); else el.pause(); };
  const seek = (e: React.MouseEvent<HTMLSpanElement>) => {
    const el = a.current; if (!el || !fin) return;
    const r = e.currentTarget.getBoundingClientRect(); el.currentTime = ((e.clientX - r.left) / r.width) * d;
  };
  return (
    <div className="aud" style={style}>
      <audio ref={a} src={src} preload="metadata" onPlay={() => setOn(true)} onPause={() => setOn(false)} onEnded={() => { setOn(false); setT(0); }}
        onTimeUpdate={(e) => setT(e.currentTarget.currentTime)} onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          // gravações do navegador (webm) chegam sem duração: pula para o fim para o navegador calcular
          if (!Number.isFinite(el.duration)) { const f = () => { el.removeEventListener("timeupdate", f); el.currentTime = 0; setD(el.duration); }; el.addEventListener("timeupdate", f); el.currentTime = 1e7; } else setD(el.duration);
        }} onDurationChange={(e) => setD(e.currentTarget.duration)} />
      <button type="button" className="pl" aria-label={on ? "Pausar" : label} title={on ? "Pausar" : "Ouvir"} onClick={toggle}><Ico d={on ? PAUSE : PLAY} s={15} /></button>
      <span className="wv" aria-hidden="true" onClick={seek}>{bars.map((h, i) => <i key={i} className={i < Math.round(frac * bars.length) ? "p" : ""} style={{ height: h }} />)}</span>
      <span className="tm">{t > 0 || on ? mmss(t) + (fin ? " / " + mmss(d) : "") : fin ? mmss(d) : ""}</span>
      {onRemove && <button type="button" className="ax" aria-label="Tirar o áudio" title="Tirar o áudio" onClick={onRemove}><Ico d={IC.x} s={15} /></button>}
    </div>
  );
}

/** Imagem em tela cheia. Fecha tocando fora, no × ou com Esc. */
export function Lightbox({ src, onClose }: { src: string; onClose: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [onClose]);
  return (
    <div className="lbx" role="dialog" aria-modal="true" aria-label="Imagem ampliada" onClick={onClose}>
      <button ref={ref} className="cl" aria-label="Fechar a imagem" onClick={onClose}><Ico d={IC.x} s={20} /></button>
      <img src={src} alt="Imagem do cartão ampliada" onClick={(e) => e.stopPropagation()} />
      <span className="lbh">Toque fora ou aperte Esc para fechar</span>
    </div>
  );
}

/** Imagem do cartão na revisão: toque para ampliar. */
export function CardImage({ src }: { src: string }) {
  const [big, setBig] = useState(false);
  return (
    <>
      <button type="button" className="fimg" aria-label="Ampliar a imagem" onClick={() => setBig(true)}><img src={src} alt="Imagem do cartão" loading="lazy" /></button>
      <span className="zh">Toque na imagem para ampliar</span>
      {big && <Lightbox src={src} onClose={() => setBig(false)} />}
    </>
  );
}

/** Lê o texto em voz alta com a voz do navegador (não usa IA). */
export function Speak({ text, label = "Ouvir em voz alta" }: { text: string; label?: string }) {
  const [on, setOn] = useState(false);
  const ok = typeof window !== "undefined" && "speechSynthesis" in window;
  useEffect(() => () => { if (ok && on) window.speechSynthesis.cancel(); }, [ok, on]);
  useEffect(() => { if (ok) window.speechSynthesis.cancel(); setOn(false); }, [text, ok]);
  if (!ok || !text.trim()) return null;
  const go = () => {
    const s = window.speechSynthesis;
    if (on) { s.cancel(); setOn(false); return; }
    s.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "pt-BR";
    const v = s.getVoices().find((x) => x.lang?.toLowerCase().startsWith("pt"));
    if (v) u.voice = v;
    u.onend = () => setOn(false); u.onerror = () => setOn(false);
    setOn(true); s.speak(u);
  };
  return <button type="button" className={"spk" + (on ? " on" : "")} aria-label={label} aria-pressed={on} title={on ? "Parar" : label} onClick={go}><Ico d={SPK} s={15} />{on ? "Parar" : "Ouvir"}</button>;
}

export type Clip = { on: boolean; t: number; d: number; blocked: boolean; toggle: () => void; replay: () => void; seek: (f: number) => void } | null;

/** Áudio do cartão na revisão: toca uma vez sozinho quando aparece (se `auto`), depois só com clique. */
export function useClip(src: string | undefined, auto: boolean, appear: unknown): Clip {
  const [on, setOn] = useState(false);
  const [t, setT] = useState(0);
  const [d, setD] = useState(0);
  const [blocked, setBlocked] = useState(false);
  const el = useMemo(() => (src ? new Audio(src) : null), [src, appear]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setOn(false); setT(0); setD(0); setBlocked(false);
    if (!el) return;
    el.preload = "auto";
    const meta = () => {
      if (!Number.isFinite(el.duration)) { const f = () => { el.removeEventListener("timeupdate", f); el.currentTime = 0; setD(el.duration); }; el.addEventListener("timeupdate", f); el.currentTime = 1e7; }
      else setD(el.duration);
    };
    const play = () => { setOn(true); setBlocked(false); window.dispatchEvent(new CustomEvent("engram-audio", { detail: el })); };
    const other = (e: Event) => { if ((e as CustomEvent).detail !== el && !el.paused) el.pause(); };
    window.addEventListener("engram-audio", other);
    const pause = () => setOn(false);
    const end = () => { setOn(false); setT(el.duration || 0); };
    const time = () => { if (el.currentTime < 1e6) setT(el.currentTime); };
    el.addEventListener("loadedmetadata", meta); el.addEventListener("play", play); el.addEventListener("pause", pause); el.addEventListener("ended", end); el.addEventListener("timeupdate", time);
    if (auto) el.play().catch(() => setBlocked(true));
    return () => { el.pause(); window.removeEventListener("engram-audio", other); el.removeEventListener("loadedmetadata", meta); el.removeEventListener("play", play); el.removeEventListener("pause", pause); el.removeEventListener("ended", end); el.removeEventListener("timeupdate", time); };
  }, [el]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!el) return null;
  const go = () => el.play().catch(() => setBlocked(true));
  return {
    on, t, d, blocked,
    toggle: () => { if (!el.paused) el.pause(); else { if (el.ended) el.currentTime = 0; go(); } },
    replay: () => { el.currentTime = 0; go(); },
    seek: (f: number) => { if (Number.isFinite(el.duration) && el.duration > 0) { el.currentTime = f * el.duration; setT(el.currentTime); } },
  };
}

export function ClipButton({ clip }: { clip: NonNullable<Clip> }) {
  return (
    <button type="button" className={"spk" + (clip.on ? " on" : clip.blocked ? " nudge" : "")} aria-label={clip.on ? "Parar o áudio" : "Ouvir o áudio"} aria-pressed={clip.on} onClick={clip.toggle}>
      <Ico d={clip.on ? PAUSE : SPK} s={15} />{clip.on ? "Parar" : "Ouvir"}
    </button>
  );
}

export function ClipLine({ clip }: { clip: NonNullable<Clip> }) {
  const fin = Number.isFinite(clip.d) && clip.d > 0;
  const w = fin ? Math.min(100, (clip.t / clip.d) * 100) : 0;
  const seek = (e: React.MouseEvent<HTMLSpanElement>) => { const r = e.currentTarget.getBoundingClientRect(); clip.seek(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))); };
  const key = (e: React.KeyboardEvent) => {
    if (!fin) return;
    if (e.key === "ArrowRight") { e.preventDefault(); clip.seek(Math.min(1, (clip.t + 2) / clip.d)); }
    if (e.key === "ArrowLeft") { e.preventDefault(); clip.seek(Math.max(0, (clip.t - 2) / clip.d)); }
  };
  return (
    <>
      <div className="tl">
        <span>{mmss(clip.t)}</span>
        <span className="tr" role="slider" tabIndex={0} aria-label="Ir para um ponto do áudio" aria-valuemin={0} aria-valuemax={Math.round(clip.d || 0)} aria-valuenow={Math.round(clip.t)} aria-valuetext={mmss(clip.t)} onClick={seek} onKeyDown={key}>
          <i style={{ width: w + "%" }} /><b style={{ left: w + "%" }} />
        </span>
        <span>{fin ? mmss(clip.d) : "--:--"}</span>
      </div>
      {clip.blocked && <p className="nbh">O navegador não tocou o som sozinho. Toque em Ouvir.</p>}
    </>
  );
}
