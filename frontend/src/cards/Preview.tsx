import { useEffect, useRef, useState } from "react";
import { CardMedia } from "../api";
import { CardImage, ClipButton, ClipLine, useClip } from "./CardMedia";
import { sanitize } from "./rich";

export type PreviewData = { topic: string; fh: string; bh: string; media: CardMedia };

/** O cartão exatamente como aparece na revisão. Ver não conta como revisão. */
export function PreviewFace({ d }: { d: PreviewData }) {
  const [shown, setShown] = useState(false);
  const fClip = useClip(d.media.aud_f?.url, true, d);
  const bClip = useClip(shown ? d.media.aud_b?.url : undefined, true, d);
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && (["INPUT", "TEXTAREA"].includes(e.target.tagName) || e.target.isContentEditable)) return;
      if ((e.key === "r" || e.key === "R") && !e.ctrlKey && !e.metaKey && !e.altKey) { const c = shown && bClip ? bClip : fClip; if (c) { e.preventDefault(); c.replay(); } }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [shown, fClip, bClip]);
  return (
    <>
      <div className="panel card-face pv-face">
        {d.topic && <span className="mono">{d.topic.toUpperCase()}</span>}
        <div className="fq"><div className="rtx" dangerouslySetInnerHTML={{ __html: sanitize(d.fh) }} />{fClip && <ClipButton clip={fClip} />}</div>
        {fClip && <ClipLine clip={fClip} />}
        {d.media.img_f && <CardImage src={d.media.img_f.url} />}
        {shown && (
          <>
            <hr style={{ border: 0, borderTop: "1px solid var(--bd)", width: "100%" }} />
            <div className="fq"><div className="rtx" style={{ color: "var(--act)" }} dangerouslySetInnerHTML={{ __html: sanitize(d.bh) }} />{bClip && <ClipButton clip={bClip} />}</div>
            {bClip && <ClipLine clip={bClip} />}
            {d.media.img_b && <CardImage src={d.media.img_b.url} />}
          </>
        )}
      </div>
      {shown
        ? <button ref={ref} className="btn2 block" onClick={() => setShown(false)}>Ver só a frente</button>
        : <button ref={ref} className="btn block" onClick={() => setShown(true)}>Mostrar resposta</button>}
      <p className="pvn">Ver o cartão não conta como revisão nem muda a data dele.</p>
    </>
  );
}

/** Janela "Cartão" aberta pela lista: ver e ir para Editar. */
export function PreviewDialog({ d, onClose, onEdit }: { d: PreviewData; onClose: () => void; onEdit: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { closeRef.current?.focus(); }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector(".lbx")) onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="overlay" onClick={onClose}>
      <div className="dialog cm-dlg panel stack" role="dialog" aria-modal="true" aria-labelledby="pv-t" onClick={(e) => e.stopPropagation()}>
        <div className="pvh"><h2 id="pv-t">Cartão</h2><span className="mono">COMO APARECE NA REVISÃO</span></div>
        <PreviewFace d={d} />
        <div className="cm-btns">
          <button ref={closeRef} className="btn2" onClick={onClose}>Fechar</button>
          <button className="btn" onClick={onEdit}>Editar</button>
        </div>
      </div>
    </div>
  );
}
