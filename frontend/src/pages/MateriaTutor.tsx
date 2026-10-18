import { ReactNode, useEffect, useRef, useState } from "react";
import { AiUsed, api, MateriaDetail, TutorMsg } from "../api";
import { Fail, toFail } from "../aiError";
import { go } from "../router";
import { Confirm, FailBox, Selo, Ico, IC, plural, sameSet, selectedIds } from "../components";

const chipName = (t: string) => (t.length > 26 ? t.slice(0, 24) + "…" : t);
const SUGS = ["Resuma as ideias principais das fontes", "Quais termos eu preciso saber para a prova?", "Explique o assunto mais difícil com um exemplo"];

/** Painel do Tutor: conversa só com as fontes marcadas, com citação por fonte. */
export function TutorPanel({ m, ctl, showHead, onOpenSources, onClearable }: { m: MateriaDetail; ctl: ReactNode; showHead: boolean; onOpenSources: () => void; onClearable: (c: { f: () => void } | null) => void }) {
  const id = m.id;
  const [msgs, setMsgs] = useState<TutorMsg[] | null>(null);
  const [q, setQ] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [fail, setFail] = useState<Fail | null>(null);
  const [selo, setSelo] = useState<AiUsed | null>(null);
  const [clear, setClear] = useState(false);
  const [cBusy, setCBusy] = useState(false);
  const [hErr, setHErr] = useState("");
  const [openCite, setOpenCite] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const inRef = useRef<HTMLInputElement>(null);

  useEffect(() => { setMsgs(null); api.tutorHistory(id).then(setMsgs).catch((e) => setHErr(e.message)); }, [id]);
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [msgs?.length, pending, fail]);

  const ids = selectedIds(m);
  const none = ids.length === 0;
  const busy = pending !== null;
  const list = msgs ?? [];
  const asked = list.filter((x) => x.role === "me").length;
  const title = (sid: number) => m.sources.find((s) => s.id === sid)?.title ?? "Fonte apagada";
  const exists = (sid: number) => m.sources.some((s) => s.id === sid);

  async function ask(question: string) {
    setFail(null); setPending(question); setQ("");
    try {
      const a = await api.tutorAsk(id, question); setSelo(api.takeAi());
      const mine: TutorMsg = { id: -Date.now(), role: "me", text: question, cites: [], found: true, used: ids, created_at: new Date().toISOString() };
      setMsgs((x) => [...(x ?? []), mine, a]);
    } catch (e) { setFail(toFail(e)); setQ(question); } finally { setPending(null); }
  }
  async function doClear() {
    setCBusy(true);
    try { await api.tutorClear(id); setMsgs([]); setClear(false); setFail(null); } catch (e) { setHErr((e as Error).message); setClear(false); } finally { setCBusy(false); }
  }

  useEffect(() => { onClearable(asked > 0 ? { f: () => setClear(true) } : null); return () => onClearable(null); }, [asked]); // eslint-disable-line

  let prevUsed: number[] | null = null;
  const canSend = !none && !busy && q.trim().length >= 2;

  return (
    <section className="mw-pane free" aria-label="Tutor">
      {showHead && (
        <div className="mw-ph slim" data-hd="tutor">
          <span className="mu" style={{ fontSize: 13 }}>Tutor</span><span className="mw-grow" />
          {ctl}
        </div>
      )}
      <div className="mw-msgs" aria-live="polite">
        {msgs === null && !hErr && <p className="mu">Carregando...</p>}
        {hErr && <p className="err" role="alert">{hErr}</p>}
        {msgs && none && (
          <div className="mw-empty">
            <div className="ico"><Ico d={IC.chat} s={26} /></div>
            <h2>{m.sources.length === 0 ? "Adicione uma fonte para conversar" : "Marque ao menos uma fonte"}</h2>
            <p className="mu" style={{ lineHeight: 1.55 }}>O Tutor responde só com as fontes marcadas. {m.sources.length === 0 ? "Comece enviando um PDF ou colando um texto." : "Use as caixinhas da lista de fontes."}</p>
            <button className="btn" onClick={onOpenSources}>{m.sources.length === 0 ? "Adicionar fonte" : "Escolher fontes"}</button>
          </div>
        )}
        {msgs && !none && list.length === 0 && !busy && (
          <div className="mw-empty">
            <div className="ico"><Ico d={IC.chat} s={26} /></div>
            <h2>Pergunte às suas fontes</h2>
            <p className="mu" style={{ lineHeight: 1.55 }}>O Tutor responde só com {plural(ids.length, "a fonte marcada", "as fontes marcadas")} e mostra de onde tirou cada trecho. Se não estiver nas fontes, ele diz isso.</p>
            <div className="mw-sugs">{SUGS.map((s) => <button key={s} className="chip" onClick={() => { setQ(s); inRef.current?.focus(); }}>{s}</button>)}</div>
            <p className="mw-note">Sugestões prontas. Não gastam sua cota de IA até você enviar.</p>
          </div>
        )}
        {list.map((t) => {
          const changed = prevUsed !== null && !sameSet(prevUsed, t.used);
          prevUsed = t.used;
          const divider = changed ? <p key={"d" + t.id} className="mono" style={{ textAlign: "center", color: "var(--wn)" }}>— AS FONTES MARCADAS MUDARAM: AGORA {t.used.length} {t.used.length === 1 ? "FONTE" : "FONTES"} —</p> : null;
          if (t.role === "me") return <div key={t.id} className="stack" style={{ gap: 14 }}>{divider}<div className="mw-me">{t.text}</div></div>;
          return (
            <div key={t.id} className="mw-ia">
              <div className="tx">{t.text}</div>
              {t.cites.length > 0 && (
                <>
                  <div className="mw-chips">
                    {t.cites.map((c, k) => { const key = t.id + ":" + k; return (
                      <button key={k} className={"mw-chip" + (openCite === key ? " on" : "")} aria-expanded={openCite === key} onClick={() => setOpenCite(openCite === key ? "" : key)}><b>{k + 1}</b> {chipName(title(c.source_id))}</button>
                    ); })}
                  </div>
                  {t.cites.map((c, k) => openCite === t.id + ":" + k && (
                    <div key={k} className="mw-cite">
                      <b>[{k + 1}] {title(c.source_id)}</b>
                      <span>“{c.quote}”</span>
                      {exists(c.source_id) && <button className="mw-lnk" style={{ padding: 0 }} onClick={() => go("/materia/" + m.id + "/fonte/" + c.source_id)}>Abrir fonte ›</button>}
                    </div>
                  ))}
                </>
              )}
              {!t.found && (
                <div className="mw-cite" style={{ borderLeft: "3px solid var(--wn)" }}>
                  <b style={{ color: "var(--wn)" }}>NÃO ESTÁ NAS FONTES MARCADAS</b>
                  <span>Se a resposta estiver em outra fonte da matéria, marque-a e pergunte de novo.</span>
                  <button className="mw-lnk" style={{ padding: 0 }} onClick={onOpenSources}>Mudar fontes</button>
                </div>
              )}
            </div>
          );
        })}
        {pending && (
          <>
            <div className="mw-me">{pending}</div>
            <div className="mw-ia"><div className="stack" style={{ gap: 8, minWidth: 240 }} role="status"><p><strong>Lendo {plural(ids.length, "fonte", "fontes")}...</strong></p><div className="bar"><i /></div><p className="mu" style={{ fontSize: 13 }}>Pode levar até 1 minuto. Você pode abrir outros painéis.</p></div></div>
          </>
        )}
        {fail && (
          <div className="stack" style={{ gap: 8 }}>
            <FailBox fail={fail} kept="Sua pergunta continua na caixa abaixo." />
            <div><button className="btn2" disabled={busy || q.trim().length < 2} onClick={() => ask(q.trim())}>Tentar de novo</button></div>
          </div>
        )}
        {!pending && !fail && <Selo used={selo} />}
        <div ref={endRef} />
      </div>
      <div className="mw-compw">
        <div className="mw-comp">
          <input ref={inRef} className="mw-in" value={q} disabled={none || busy} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && canSend) ask(q.trim()); }}
            placeholder={none ? "Marque ao menos uma fonte para perguntar" : busy ? "Aguarde a resposta..." : "Pergunte algo sobre as fontes marcadas"} aria-label="Pergunta ao Tutor" />
          <div className="mw-crow">
            <button className="mw-pill" onClick={onOpenSources} title="Mudar fontes"><Ico d={IC.fon} s={14} /> {plural(ids.length, "fonte", "fontes")} em uso</button>
            <span className="mw-grow" />
            <button className="mw-send" disabled={!canSend} onClick={() => ask(q.trim())} aria-label="Enviar pergunta"><Ico d={IC.send} s={18} /></button>
          </div>
        </div>
      </div>
      {clear && <Confirm title="Limpar a conversa com o Tutor?" body={`Você perde ${asked === 1 ? "a pergunta e a resposta" : `as ${asked} perguntas e respostas`} desta matéria. As fontes e o que foi gerado nelas não mudam.`} note="Não dá para desfazer. Limpar não usa a cota de IA." cta="Limpar conversa" busy={cBusy} onCancel={() => setClear(false)} onConfirm={doClear} />}
    </section>
  );
}
