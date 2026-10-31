import { useEffect, useState } from "react";
import { Ico } from "../components";
import { lesson } from "./lesson";

const SPK = "M4 10v4h4l5 4V6L8 10z M16.5 9a4 4 0 0 1 0 6 M19 6.5a7.5 7.5 0 0 1 0 11";
export const canSpeak = () => typeof window !== "undefined" && "speechSynthesis" in window;

export function voice(): SpeechSynthesisVoice | undefined {
  const vs = window.speechSynthesis.getVoices().filter((v) => v.lang?.toLowerCase().startsWith("en"));
  return vs.find((v) => /en-us/i.test(v.lang) && /google|natural|online/i.test(v.name)) || vs.find((v) => /en-us/i.test(v.lang)) || vs[0];
}

/** Lê um texto em inglês com a voz do navegador (grátis, não usa IA). */
export function speakEn(text: string, rate = 1, onEnd?: () => void): void {
  if (!canSpeak() || !text.trim()) { onEnd?.(); return; }
  const s = window.speechSynthesis;
  s.cancel();
  window.dispatchEvent(new Event("engram-audio"));
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "en-US";
  const v = voice();
  if (v) u.voice = v;
  u.rate = rate;
  u.onend = () => onEnd?.();
  u.onerror = () => onEnd?.();
  lesson.pause();
  s.speak(u);
}
export const stopSpeak = () => { if (canSpeak()) window.speechSynthesis.cancel(); };

/** Botão "Ouvir" com voz em inglês. */
export function SpeakEn({ text, rate = 1, label = "Ouvir em inglês", small }: { text: string; rate?: number; label?: string; small?: boolean }) {
  const [on, setOn] = useState(false);
  useEffect(() => () => { if (on) stopSpeak(); }, [on]);
  useEffect(() => { setOn(false); }, [text]);
  if (!canSpeak() || !text.trim()) return null;
  const go = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (on) { stopSpeak(); setOn(false); return; }
    setOn(true); speakEn(text, rate, () => setOn(false));
  };
  return (
    <button type="button" className={"spk" + (on ? " on" : "") + (small ? " en-spk" : "")} aria-label={label} aria-pressed={on} title={on ? "Parar" : label} onClick={go}>
      <Ico d={SPK} s={15} />{!small && (on ? "Parar" : "Ouvir")}
    </button>
  );
}
