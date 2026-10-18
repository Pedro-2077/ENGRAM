import { useEffect, useRef, useState } from "react";
import { api, Card, SourceDetail, TutorAnswer } from "../api";
import { go } from "../router";
import { Fail, toFail } from "../aiError";

type Kind = "r" | "q" | "d";
const LABEL: Record<Kind, string> = { r: "RESUMO E FLASHCARDS", q: "QUESTÕES", d: "DISSERTATIVAS" };

export function SourcePage({ id }: { id: number }) {
  const [s, setS] = useState<SourceDetail | null>(null);
  const [cards, setCards] = useState<Card[]>([]);
  const [tab, setTab] = useState<"resumo" | "cartoes" | "tutor">("resumo");
  const [err, setErr] = useState("");
  const [gen, setGen] = useState<Kind | null>(null);
  const [fails, setFails] = useState<Partial<Record<Kind, Fail>>>({});
  const [done, setDone] = useState<Kind | null>(null);
  const [menu, setMenu] = useState<Kind | null>(null);
  const [confirm, setConfirm] = useState<Kind | "apagar" | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  async function load() {
    try {
      const d = await api.source(id);
      if (d.materia_id) { window.location.replace("#/materia/" + d.materia_id + "/fonte/" + id); return; }
      setS(d);
      setCards(d.card_count ? await api.cards(id) : []);
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [id]);
  useEffect(() => { if (confirm) cancelRef.current?.focus(); }, [confirm]);
  useEffect(() => {
    if (!menu) return;
    const h = (ev: PointerEvent) => {
      if (!(ev.target as Element).closest(".menu, .more")) setMenu(null);
    };
    document.addEventListener("pointerdown", h);
    return () => document.removeEventListener("pointerdown", h);
  }, [menu]);
  useEffect(() => {
    const h = (ev: KeyboardEvent) => { if (ev.key === "Escape") { setConfirm(null); setMenu(null); } };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  async function start(k: Kind) {
    setGen(k);
    setDone(null);
    setConfirm(null);
    setMenu(null);
    setFails((f) => ({ ...f, [k]: undefined }));
    try {
      if (k === "r") await api.generate(id);
      else if (k === "q") await api.genQuestions(id);
      else await api.genEssays(id);
      await load();
      setDone(k);
    } catch (e) {
      setFails((f) => ({ ...f, [k]: toFail(e) }));
      await load();
    } finally {
      setGen(null);
    }
  }

  async function remove() {
    try { await api.remove(id); go(s?.materia_id ? "/materia/" + s.materia_id : "/materias"); } catch (e) { setConfirm(null); setErr((e as Error).message); }
  }

  if (!s) return err ? <p className="err" role="alert">{err}</p> : <p className="mu">Carregando...</p>;
  const ready = s.status === "pronto" || s.card_count > 0;
  const has: Record<Kind, boolean> = { r: ready, q: s.question_count > 0, d: s.essay_count > 0 };
  const busy = gen !== null;

  const consequence = (k: Kind | "apagar"): { title: string; body: string; yes: string } => {
    if (k === "r") return {
      title: "Gerar o resumo e os flashcards de novo?",
      body: `Isto troca o resumo e os ${s.card_count} flashcards desta Fonte${s.reviewed_count ? `. ${s.reviewed_count} cartões já revisados voltam do zero` : ""}. Flashcards criados a partir de dissertativas também são apagados. Gasta uma chamada da IA.`,
      yes: "Gerar de novo",
    };
    if (k === "q") return {
      title: "Gerar as questões de novo?",
      body: `As ${s.question_count} questões atuais serão trocadas por novas${s.attempt_count || s.notebook_count ? `. O histórico de ${s.attempt_count} tentativas${s.notebook_count ? ` e as ${s.notebook_count} questões no Caderno de erros serão apagados` : " será apagado"}` : ""}. Gasta uma chamada da IA.`,
      yes: "Gerar de novo",
    };
    if (k === "d") return {
      title: "Gerar as dissertativas de novo?",
      body: `As ${s.essay_count} dissertativas atuais serão trocadas por novas${s.essay_attempt_count ? `. ${s.essay_attempt_count} respostas e notas anteriores serão apagadas` : ""}. Gasta uma chamada da IA.`,
      yes: "Gerar de novo",
    };
    return { title: "Apagar esta Fonte?", body: `Apaga a Fonte, o resumo, ${s.card_count} flashcards, ${s.question_count} questões, ${s.essay_count} dissertativas e todo o histórico. Não dá para desfazer.`, yes: "Apagar a Fonte" };
  };

  function Card_({ k }: { k: Kind }) {
    const f = fails[k];
    const g = gen === k;
    const sub: Record<Kind, string> = {
      r: `${s!.summary.length} assuntos · ${s!.card_count} flashcards · ${s!.due_count} para revisar`,
      q: `${s!.question_count} questões de múltipla escolha`,
      d: `${s!.essay_count} perguntas abertas, corrigidas por critérios`,
    };
    const idle: Record<Kind, string> = {
      r: "A IA monta o resumo por assunto e os flashcards, só com o que está no texto.",
      q: "Questões de múltipla escolha para praticar e montar o Caderno de erros.",
      d: "Perguntas abertas que a IA corrige por critérios, com resposta-modelo.",
    };
    const make: Record<Kind, string> = { r: "Gerar resumo e flashcards", q: "Gerar questões", d: "Gerar dissertativas" };
    const open: Record<Kind, [string, () => void] | null> = {
      r: s!.due_count > 0 ? [`Estudar (${s!.due_count})`, () => go("/estudar/" + s!.id)] : null,
      q: [`Praticar`, () => go("/questoes/" + s!.id)],
      d: [`Escrever`, () => go("/escrever/" + s!.id)],
    };
    return (
      <div className="panel stack" style={{ gap: 12, minHeight: 190, justifyContent: "space-between" }}>
        <div className="stack" style={{ gap: 10 }}>
          <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
            <span className="mono">{LABEL[k]}</span>
            {has[k] && !g && (
              <div style={{ position: "relative" }}>
                <button className="more" aria-label={`Mais ações de ${LABEL[k].toLowerCase()}`} aria-haspopup="menu" aria-expanded={menu === k} onClick={() => setMenu(menu === k ? null : k)}>⋯</button>
                {menu === k && (
                  <div className="menu" role="menu">
                    <button role="menuitem" onClick={() => { setMenu(null); setConfirm(k); }}>
                      Gerar de novo…<small>Troca este material e pede confirmação</small>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
          {g ? (
            <div className="stack" style={{ gap: 8 }} role="status" aria-live="polite">
              <p><strong>A IA está montando…</strong></p>
              <div className="bar"><i /></div>
              <p className="mu" style={{ fontSize: 13 }}>Pode levar até 1 minuto. Você pode ficar nesta página.</p>
            </div>
          ) : f ? (
            <div className="failbox" role="alert">
              {f.ai ? <span className="mono" style={{ color: "var(--dg)" }}>ERRO DA IA · GEMINI</span> : <span className="mono" style={{ color: "var(--dg)" }}>NÃO DEU CERTO</span>}
              <strong>{f.title}</strong>
              <p>{f.ai ? f.msg : f.text}</p>
              {f.hint && <p className="mu" style={{ fontSize: 13 }}>{f.hint}</p>}
              {f.ai && <p className="mu" style={{ fontSize: 12 }}>Não foi uma falha do Engram: quem não respondeu foi o provedor de IA.</p>}
              {has[k] && <p className="mu" style={{ fontSize: 12 }}>Seu material anterior continua salvo.</p>}
            </div>
          ) : has[k] ? (
            <>
              <p style={{ lineHeight: 1.5 }}>{sub[k]}</p>
              {done === k && <p className="ok" role="status" style={{ fontSize: 14 }}>✓ Pronto! Material novo gerado.</p>}
            </>
          ) : (
            <p className="mu" style={{ lineHeight: 1.5 }}>{idle[k]}</p>
          )}
        </div>
        <div className="row">
          {g ? <button className="btn" disabled>Gerando…</button>
            : f ? <><button className="btn" disabled={busy} onClick={() => start(k)}>Tentar de novo</button>{f.ai && f.kind !== "limite" && f.kind !== "ilegivel" && f.kind !== "conexao" && <span className="mu" style={{ fontSize: 13 }}>Chave de IA: em breve em Configurações</span>}</>
            : has[k] ? (open[k] ? <button className="btn" onClick={open[k]![1]}>{open[k]![0]}</button> : <span className="mu" style={{ fontSize: 13 }}>Nada para revisar agora</span>)
            : <button className="btn" disabled={busy} onClick={() => start(k)}>{make[k]}</button>}
        </div>
      </div>
    );
  }

  const c = confirm ? consequence(confirm) : null;

  return (
    <>
      <div>
        <button className="btn2" onClick={() => go(s.materia_id ? "/materia/" + s.materia_id : "/organizar")} style={{ minHeight: 40, marginBottom: 14 }}>Voltar</button>
        <p className="mono">FONTE · {s.kind.toUpperCase()} · {s.chars.toLocaleString("pt-BR")} CARACTERES</p>
        <h1 style={{ marginTop: 6 }}>{s.title}</h1>
      </div>

      <div className="grid3 wide">
        <Card_ k="r" />
        <Card_ k="q" />
        <Card_ k="d" />
      </div>
      {err && <p className="err" role="alert">{err}</p>}
      <p className="mu" style={{ fontSize: 13 }}>Cada material é gerado por um botão separado, para poupar o limite da IA. Para gerar de novo, use o menu ⋯ do cartão.</p>

      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === "resumo"} className={tab === "resumo" ? "on" : ""} onClick={() => setTab("resumo")}>Resumo</button>
        <button role="tab" aria-selected={tab === "cartoes"} className={tab === "cartoes" ? "on" : ""} onClick={() => setTab("cartoes")}>Flashcards ({cards.length})</button>
        <button role="tab" aria-selected={tab === "tutor"} className={tab === "tutor" ? "on" : ""} onClick={() => setTab("tutor")}>Tutor</button>
      </div>

      {tab !== "tutor" && !ready && gen !== "r" && <div className="panel"><p className="mu">Ainda não há resumo nem flashcards. Toque em "Gerar resumo e flashcards" e a IA monta tudo só com o que está no texto desta Fonte.</p></div>}

      {tab === "resumo" && ready && (
        <div className="stack">
          {s.summary.map((it, i) => (
            <div key={i} className="panel stack" style={{ gap: 10 }}>
              <h2>{it.topic}</h2>
              {it.lines.map((l, j) => <p key={j} style={{ lineHeight: 1.55 }}>{l}</p>)}
              {it.remember && <div className="sumblock"><span className="mono" style={{ color: "var(--act)" }}>PARA LEMBRAR</span><br />{it.remember}</div>}
              {it.trap && <div className="sumblock"><span className="mono" style={{ color: "var(--wn)" }}>PEGADINHA DE PROVA</span><br />{it.trap}</div>}
            </div>
          ))}
          {s.summary.length === 0 && <p className="mu">Sem resumo.</p>}
        </div>
      )}

      {tab === "cartoes" && ready && (
        <div className="stack">
          {cards.map((cd) => (
            <div key={cd.id} className="panel stack" style={{ gap: 8 }}>
              {cd.topic && <span className="mono">{cd.topic.toUpperCase()}</span>}
              <strong>{cd.front}</strong>
              <p className="mu">{cd.back}</p>
            </div>
          ))}
        </div>
      )}

      {tab === "tutor" && <Tutor sourceId={s.id} />}

      <div><button className="btn2" style={{ color: "var(--dg)" }} onClick={() => setConfirm("apagar")}>Apagar esta Fonte…</button></div>

      {c && confirm && (
        <div className="overlay" onClick={() => setConfirm(null)}>
          <div className="dialog panel stack" role="alertdialog" aria-modal="true" aria-labelledby="dlg-t" onClick={(e) => e.stopPropagation()}>
            <h2 id="dlg-t">{c.title}</h2>
            <p style={{ lineHeight: 1.55 }}>{c.body}</p>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button ref={cancelRef} className="btn" onClick={() => setConfirm(null)}>Cancelar</button>
              <button className="btn2" style={{ color: "var(--dg)" }} onClick={() => (confirm === "apagar" ? remove() : start(confirm))}>{c.yes}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

type Msg = { role: "me" | "ia"; text: string; src?: string; found?: boolean };

function Tutor({ sourceId }: { sourceId: number }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function send() {
    const question = q.trim();
    if (question.length < 2 || busy) return;
    setQ("");
    setErr("");
    setMsgs((m) => [...m, { role: "me", text: question }]);
    setBusy(true);
    try {
      const a: TutorAnswer = await api.tutor(sourceId, question);
      setMsgs((m) => [...m, { role: "ia", text: a.answer, src: a.src, found: a.found }]);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <p className="mu" style={{ fontSize: 13 }}>O Tutor responde só com o que está nesta Fonte e mostra de onde tirou.</p>
      {msgs.map((m, k) => m.role === "me" ? (
        <div key={k} className="panel" style={{ marginLeft: "auto", maxWidth: "85%", background: "var(--s2)" }}>{m.text}</div>
      ) : (
        <div key={k} className="panel stack" style={{ gap: 8, maxWidth: "92%" }}>
          <p style={{ lineHeight: 1.55 }}>{m.text}</p>
          {m.src ? <div className="sumblock"><span className="mono" style={{ color: "var(--act)" }}>NA FONTE</span><br />“{m.src}”</div>
            : m.found === false ? <span className="mono" style={{ color: "var(--wn)" }}>NÃO ESTÁ NA SUA FONTE</span> : null}
        </div>
      ))}
      {busy && <p className="mu">Pensando...</p>}
      {err && <p className="err" role="alert">{err}</p>}
      <div className="row" style={{ flexWrap: "nowrap" }}>
        <input className="field" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") send(); }} placeholder="Pergunte algo sobre a matéria..." aria-label="Pergunta ao Tutor" />
        <button className="btn" disabled={busy || q.trim().length < 2} onClick={send}>Enviar</button>
      </div>
    </div>
  );
}
