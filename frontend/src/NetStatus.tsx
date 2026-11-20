import { useEffect, useState } from "react";
import { notify, savedLabel, syncNow, useNet, useNotice } from "./offline";

const OFF = "M3 3l18 18 M8.6 8.7A5 5 0 0 0 7 18h10.5 M20.5 16.6A4 4 0 0 0 17.5 11h-.7A6 6 0 0 0 11 6.1";
const CLOUD = "M7 18.5h10.5a4.25 4.25 0 0 0 .2-8.5h-.6A6 6 0 0 0 5.6 11.2 3.7 3.7 0 0 0 7 18.5z";
const SPIN = "M21 12a9 9 0 1 1-6.2-8.6";
const CHK = "M5 12.5l4.5 4.5L19 7.5";
const CLK = "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7v5l3 2";
const NOAI = "M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8z M4 4l16 16";
const X = "M6 6l12 12 M18 6 6 18";

function I({ d, s = 20, spin }: { d: string; s?: number; spin?: boolean }) {
  return (
    <svg className={spin ? "sp" : undefined} width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const LABEL = { off: "Sem internet", erro: "Não sincronizou · tocar para tentar de novo", sinc: "Sincronizando…", ok: "Sincronizado" } as const;

/**
 * O ícone da conexão. Com internet não aparece nada.
 * "rail": no menu lateral (computador); senão, ao lado da engrenagem (celular).
 */
export function NetIcon({ rail, open, onToggle }: { rail?: boolean; open: boolean; onToggle: () => void }) {
  const { state } = useNet();
  if (state === "online") return null;
  const label = LABEL[state];
  const d = state === "ok" ? CLOUD : state === "sinc" ? SPIN : OFF;
  const cls = "netic st-" + state + (open ? " st-on" : "");
  const click = () => { if (state === "off") onToggle(); else if (state === "erro") syncNow(); };
  if (rail) return <button type="button" className={"nav " + cls} title={label} aria-label={label} aria-expanded={state === "off" ? open : undefined} onClick={click}><I d={d} spin={state === "sinc"} /> <span className="lb">{label}</span></button>;
  return <button type="button" className={"themeic " + cls} title={label} aria-label={label} aria-expanded={state === "off" ? open : undefined} onClick={click}><I d={d} spin={state === "sinc"} /></button>;
}

/** A caixinha que abre ao tocar no ícone de "Sem internet". */
export function NetPop({ open, onClose, rail }: { open: boolean; onClose: () => void; rail: boolean }) {
  const { state, savedAt } = useNet();
  useEffect(() => {
    if (!open) return;
    const h = (e: PointerEvent) => { if (!(e.target as Element).closest(".netpop, .netic")) onClose(); };
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("pointerdown", h); window.addEventListener("keydown", k);
    return () => { document.removeEventListener("pointerdown", h); window.removeEventListener("keydown", k); };
  }, [open, onClose]);
  useEffect(() => { if (open && state !== "off") onClose(); }, [open, state, onClose]);
  if (!open || state !== "off") return null;
  const when = savedLabel(savedAt);
  return (
    <div className={"netpop" + (rail ? " rail" : "")} role="dialog" aria-label="Sem internet">
      <h3><I d={OFF} s={18} />Sem internet</h3>
      <p>{when ? <>Você está vendo o que ficou salvo neste aparelho <b>{when}</b>.</> : <>Você está vendo o que ficou salvo neste aparelho.</>}</p>
      <ul>
        <li className="y"><I d={CHK} s={16} /><span><b>Dá para ver tudo:</b> matérias, cartões, resumos e textos do inglês.</span></li>
        <li className="s"><I d={CLK} s={16} /><span><b>Revisar e editar sem internet:</b> chega na próxima versão.</span></li>
        <li className="n"><I d={NOAI} s={16} /><span><b>IA precisa de internet:</b> Tutor, gerar, traduzir e pesquisar.</span></li>
      </ul>
      <button type="button" className="btn2 block" onClick={() => { onClose(); syncNow(); }}>Tentar conectar</button>
    </div>
  );
}

/** O recado que aparece embaixo quando algo precisa de internet. */
export function NetToast() {
  const n = useNotice();
  if (!n) return null;
  return (
    <div className="nettoast" role="status">
      <I d={OFF} s={18} />
      <div><b>{n.title}</b><span>{n.text}</span></div>
      <button type="button" aria-label="Fechar aviso" onClick={() => notify(null)}><I d={X} s={16} /></button>
    </div>
  );
}

/** Aviso na tela de entrar quando não há internet (a primeira entrada no aparelho precisa dela). */
export function OfflineLoginNote() {
  const { state } = useNet();
  const [off, setOff] = useState(typeof navigator !== "undefined" && navigator.onLine === false);
  useEffect(() => {
    const a = () => setOff(true), b = () => setOff(false);
    window.addEventListener("offline", a); window.addEventListener("online", b);
    return () => { window.removeEventListener("offline", a); window.removeEventListener("online", b); };
  }, []);
  if (!off && state !== "off") return null;
  return (
    <div className="offn" role="status">
      <I d={OFF} s={18} />
      <div><b>Sem internet</b><span>Na primeira vez neste aparelho, entre com internet. Depois o Engram abre mesmo sem ela.</span></div>
    </div>
  );
}
