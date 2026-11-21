import { useEffect, useState } from "react";
import { notify, pendingCounts, savedLabel, syncNow, useNet, useNotice, usePending, useProgress, useSummary } from "./offline";

const OFF = "M3 3l18 18 M8.6 8.7A5 5 0 0 0 7 18h10.5 M20.5 16.6A4 4 0 0 0 17.5 11h-.7A6 6 0 0 0 11 6.1";
const CLOUD = "M7 18.5h10.5a4.25 4.25 0 0 0 .2-8.5h-.6A6 6 0 0 0 5.6 11.2 3.7 3.7 0 0 0 7 18.5z";
const SPIN = "M21 12a9 9 0 1 1-6.2-8.6";
const CHK = "M5 12.5l4.5 4.5L19 7.5";
const NOAI = "M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8z M4 4l16 16";
const X = "M6 6l12 12 M18 6 6 18";
const UP = "M12 16V5 M7.5 9.5L12 5l4.5 4.5 M5 19h14";
const ALR = "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 8v5 M12 16v.01";
const IMG = "M4 5h16v14H4z M4 16l5-5 4 4 3-3 4 4 M15.5 9.5v.01";

function I({ d, s = 20, spin }: { d: string; s?: number; spin?: boolean }) {
  return (
    <svg className={spin ? "sp" : undefined} width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const rev = (n: number) => (n === 1 ? "1 revisão" : n + " revisões");
const edi = (n: number) => (n === 1 ? "1 edição" : n + " edições");
/** "2 revisões e 1 edição" (o que está no bloquinho). */
function what(): string {
  const c = pendingCounts();
  return [c.rev ? rev(c.rev) : "", c.edit ? edi(c.edit) : ""].filter(Boolean).join(" e ") || rev(0);
}
const one = () => { const c = pendingCounts(); return c.rev + c.edit === 1; };

/** Texto do ícone (aparece ao passar o mouse) para cada estado. */
function label(state: string, n: number, done: number, total: number, nFail: number): string {
  if (state === "off") return n ? `Sem internet · ${what()} esperando para subir` : "Sem internet";
  if (state === "erro") return n ? `Não sincronizou · ${what()} continuam guardadas · tocar para tentar de novo` : "Não sincronizou · tocar para tentar de novo";
  if (state === "sinc") return n ? `Enviando ${what()}…` : "Sincronizando…";
  if (state === "prep") return `Preparando para usar sem internet… ${done} de ${total}`;
  if (state === "falta") return `Faltou salvar ${nFail} de ${total} itens · tocar para ver`;
  return "Pronto para usar sem internet";
}

/**
 * O ícone da conexão. Com internet e tudo salvo não aparece nada.
 * "rail": no menu lateral (computador); senão, ao lado da engrenagem (celular).
 * Clicar abre os detalhes (caixinha ou balão), igual em todos os estados.
 */
export function NetIcon({ rail, open, onToggle }: { rail?: boolean; open: boolean; onToggle: () => void }) {
  const { state } = useNet();
  const n = usePending();
  const p = useProgress();
  const sum = useSummary();
  if (state === "online") return null;
  const t = label(state, n, p.done, p.total, sum?.nFail ?? p.failed.length);
  const d = state === "ok" || state === "falta" ? CLOUD : state === "sinc" || state === "prep" ? SPIN : OFF;
  const spin = state === "sinc" || state === "prep";
  const cls = "netic st-" + state + (open ? " st-on" : "");
  const click = () => { if (state === "erro") syncNow(); else onToggle(); };
  const bd = n > 0 && (state === "off" || state === "erro") ? <span className="netbdg" aria-hidden="true">{n}</span> : null;
  if (rail) return <button type="button" className={"nav " + cls} title={t} aria-label={t} aria-expanded={open} onClick={click}><I d={d} spin={spin} />{bd} <span className="lb">{t}</span></button>;
  return <button type="button" className={"themeic " + cls} title={t} aria-label={t} aria-expanded={open} onClick={click}><I d={d} spin={spin} />{bd}</button>;
}

/** O que abre ao clicar no ícone: a caixinha (sem internet / faltou salvar) ou o balão (preparando / pronto). */
export function NetPop({ open, onClose, rail }: { open: boolean; onClose: () => void; rail: boolean }) {
  const { state, savedAt } = useNet();
  const n = usePending();
  const p = useProgress();
  const sum = useSummary();
  useEffect(() => {
    if (!open) return;
    const h = (e: PointerEvent) => { if (!(e.target as Element).closest(".netpop, .nettip, .netic")) onClose(); };
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("pointerdown", h); window.addEventListener("keydown", k);
    return () => { document.removeEventListener("pointerdown", h); window.removeEventListener("keydown", k); };
  }, [open, onClose]);
  useEffect(() => { if (open && (state === "online" || state === "sinc" || state === "erro")) onClose(); }, [open, state, onClose]);
  if (!open) return null;
  if (state === "prep" || state === "ok") {
    const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
    return (
      <div className={"nettip" + (rail ? " rail" : "") + (state === "ok" ? " ok" : "")} role="status">
        {state === "prep" ? <>Preparando para usar sem internet<small>{p.done} de {p.total} itens</small><span className="bar"><i style={{ width: pct + "%" }} /></span></>
          : <>Pronto para usar sem internet<small>Tudo salvo neste aparelho</small></>}
      </div>
    );
  }
  if (state === "falta") {
    const nf = sum?.nFail ?? p.failed.length;
    const names = Array.from(new Set(sum?.failed || []));
    return (
      <div className={"netpop" + (rail ? " rail" : "")} role="dialog" aria-label="Faltou salvar">
        <h3 className="wn"><I d={CLOUD} s={18} />Faltou salvar {nf} de {sum?.total ?? p.total} itens</h3>
        <p>A internet caiu no meio. O resto já está salvo neste aparelho.</p>
        {names.length > 0 && <ul><li className="u"><I d={ALR} s={16} /><span><b>Faltou:</b> {names.slice(0, 4).join(", ")}{names.length > 4 ? "…" : ""}.</span></li></ul>}
        <button type="button" className="btn2 block" onClick={() => { onClose(); syncNow(); }}>Tentar de novo</button>
      </div>
    );
  }
  if (state !== "off") return null;
  const when = savedLabel(savedAt);
  return (
    <div className={"netpop" + (rail ? " rail" : "")} role="dialog" aria-label="Sem internet">
      <h3><I d={OFF} s={18} />Sem internet</h3>
      <p>{when ? <>Você está vendo o que ficou salvo neste aparelho <b>{when}</b>.</> : <>Você está vendo o que ficou salvo neste aparelho.</>}</p>
      <ul>
        {n > 0 && <li className="u"><I d={UP} s={16} /><span><b>{what()} esperando para subir.</b> {one() ? "Sobe sozinha" : "Sobem sozinhas"} quando a internet voltar.</span></li>}
        <li className="y"><I d={CHK} s={16} /><span><b>Dá para ver, revisar e editar:</b> cartões, questões e frases do inglês.</span></li>
        <li className="s"><I d={IMG} s={16} /><span><b>Imagem e áudio novos precisam de internet.</b> O texto dá para mudar.</span></li>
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
    <div className={"nettoast" + (n.icon ? " " + n.icon : "")} role="status">
      <I d={n.icon === "up" ? UP : n.icon === "alert" ? ALR : OFF} s={18} />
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
