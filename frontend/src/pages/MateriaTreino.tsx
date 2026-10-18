import { useState } from "react";
import { AiUsed, api, EssayResult, MateriaDetail } from "../api";
import { Fail, toFail } from "../aiError";
import { Busy, FailBox, Selo, SrcTags, selectedIds, shortName } from "../components";

const fmt = (n: number) => n.toFixed(1).replace(".", ",");
const lsGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* sem storage */ } };

export type SetMenu = (x: { label: string; sub: string; onClick: () => void }[]) => void;

/** Acertos por fonte, a partir das questões respondidas. */
export function BySource({ m, rows }: { m: MateriaDetail; rows: { src: number[]; right: boolean }[] }) {
  const stats = m.sources.map((s) => { const r = rows.filter((x) => x.src.includes(s.id)); return { s, n: r.length, ok: r.filter((x) => x.right).length }; }).filter((x) => x.n > 0);
  if (stats.length === 0) return null;
  return (
    <div className="stack" style={{ gap: 10 }}>
      <span className="mu" style={{ fontSize: 13 }}>Acertos por fonte</span>
      {stats.map(({ s, n, ok }) => (
        <div key={s.id} className="stack" style={{ gap: 4 }}>
          <div className="row" style={{ justifyContent: "space-between", fontSize: 13 }}><span>{shortName(s.title)}</span><span className="mu">{ok} de {n}</span></div>
          <div className="progress"><i style={{ width: (ok / n) * 100 + "%" }} /></div>
        </div>
      ))}
    </div>
  );
}

export function EssayBox({ m, essay, onGraded, locked, onNext, nextLabel, cta }: { m: MateriaDetail; essay: { id: number; prompt: string; src?: number[] }; onGraded?: () => void; locked?: boolean; onNext?: () => void; nextLabel?: string; cta?: string }) {
  const key = "engram.draft.essay." + essay.id;
  const [text, setText] = useState(() => lsGet(key) ?? "");
  const [res, setRes] = useState<EssayResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState<Fail | null>(null);
  const [selo, setSelo] = useState<AiUsed | null>(null);
  const [cardMade, setCardMade] = useState(false);
  const [cErr, setCErr] = useState("");
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const ids = selectedIds(m);

  async function grade() {
    setFail(null); setBusy(true);
    try { setRes(await api.gradeEssay(essay.id, text.trim())); setSelo(api.takeAi()); setCardMade(false); lsSet(key, null); onGraded?.(); } catch (e) { setFail(toFail(e)); } finally { setBusy(false); }
  }
  async function makeCard() {
    if (!res) return;
    try { await api.essayFlashcard(res.attempt_id); setCardMade(true); } catch (e) { setCErr((e as Error).message); }
  }

  const pct = res ? res.score / res.points : 0;
  const color = pct >= 0.8 ? "var(--ok)" : pct >= 0.5 ? "var(--wn)" : "var(--dg)";
  return (
    <>
      <div className="panel stack" style={{ gap: 8 }}>
        <span className="mono" style={{ color: "var(--act)" }}>PERGUNTA</span>
        <p style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.4 }}>{essay.prompt}</p>
        {(essay.src ?? []).length > 0 && <div className="row" style={{ gap: 6 }}><span className="mu" style={{ fontSize: 12 }}>Cobre:</span><SrcTags m={m} ids={essay.src ?? []} /></div>}
      </div>

      {!res && !busy && !fail && (
        <div className="stack" style={{ gap: 10 }}>
          <textarea className="field" style={{ minHeight: 160 }} value={text} disabled={locked} onChange={(e) => { setText(e.target.value); lsSet(key, e.target.value); }} placeholder="Escreva aqui com as suas palavras..." aria-label="Sua resposta" />
          <p className="mu" style={{ fontSize: 12 }}>{words} {words === 1 ? "palavra" : "palavras"}. Seu rascunho fica salvo enquanto você escreve.</p>
          <div style={ids.length === 0 ? { opacity: 0.45, pointerEvents: "none" } : undefined}><button className="btn" disabled={text.trim().length < 10 || ids.length === 0 || locked} onClick={grade}>{cta ?? "Corrigir com a IA"}</button></div>
          <p className="mu" style={{ fontSize: 12 }}>Usa uma chamada da sua cota de IA.</p>
        </div>
      )}
      {busy && <div className="panel"><Busy text="Comparando o seu texto com as fontes..." hint="Seu texto está salvo. Pode levar até 1 minuto." /></div>}
      {fail && !busy && (
        <div className="panel stack" style={{ borderColor: "var(--dg)" }}>
          <FailBox fail={fail} kept={`Seu texto de ${words} palavras continua salvo.`} />
          <div className="row"><button className="btn" onClick={grade}>Tentar de novo</button></div>
        </div>
      )}
      {res && (
        <div className="panel stack" style={{ gap: 14 }}>
          <div><p className="mono">NOTA</p><p style={{ marginTop: 6, fontSize: 28, fontWeight: 700, color }}>{fmt(res.score)} de {fmt(res.points)}</p>{res.headline && <p className="mu" style={{ marginTop: 4 }}>{res.headline}. {res.comment}</p>}</div>
          {res.criteria.some((c) => c.ok) && (
            <div className="stack" style={{ gap: 6 }}><strong className="ok" style={{ fontSize: 13 }}>O que você acertou</strong>{res.criteria.filter((c) => c.ok).map((c, k) => <p key={k} style={{ lineHeight: 1.5 }}>{c.t}</p>)}</div>
          )}
          {res.criteria.some((c) => !c.ok) && (
            <div className="stack" style={{ gap: 8 }}><strong style={{ fontSize: 13, color: "var(--wn)" }}>O que faltou</strong>
              {res.criteria.filter((c) => !c.ok).map((c, k) => <div key={k} className="stack" style={{ gap: 4 }}><p style={{ lineHeight: 1.5 }}>{c.t}</p>{(c.src ?? []).length > 0 && <SrcTags m={m} ids={c.src ?? []} />}</div>)}
            </div>
          )}
          {res.outside.length > 0 && <div className="sumblock"><span className="mono" style={{ color: "var(--wn)" }}>FORA DAS SUAS FONTES</span><br />{res.outside.join(" · ")}</div>}
          <div className="sumblock stack" style={{ gap: 6 }}><span className="mono" style={{ color: "var(--act)" }}>RESPOSTA-MODELO</span><p style={{ lineHeight: 1.6 }}>{res.model_answer}</p></div>
          <Selo used={selo} />
          {cErr && <p className="err" role="alert">{cErr}</p>}
          <div className="row">
            {onNext && <button className="btn" onClick={onNext}>{nextLabel ?? "Próxima pergunta"}</button>}
            <button className={onNext ? "btn2" : "btn"} onClick={() => { setRes(null); setFail(null); }}>Escrever de novo</button>
            {(res.can_flashcard || cardMade) && <button className="btn2" disabled={cardMade} onClick={makeCard}>{cardMade ? "Cartão criado" : "Criar cartão do ponto que faltou"}</button>}
          </div>
        </div>
      )}
    </>
  );
}
