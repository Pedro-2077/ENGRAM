import { useCallback, useEffect, useState } from "react";
import { AiUsed, api, MateriaDetail, Source, Study } from "../api";
import { Fail, toFail } from "../aiError";
import { Confirm, Dots, FailBox, Selo, Ico, IC, ToolHead } from "../components";
import { Block, organize } from "../textFormat";

const URL_RE = /(https?:\/\/[^\s]+)/g;
function Rich({ x }: { x: string }) {
  return <>{x.split(URL_RE).map((p, i) => (i % 2 ? <span key={i} style={{ color: "var(--act)", wordBreak: "break-all" }}>{p}</span> : p))}</>;
}
function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <div className="stack" style={{ gap: 12, lineHeight: 1.65, fontSize: 15 }}>
      {blocks.map((b, i) => b.t === "h" ? (b.sub ? <p key={i}><strong><Rich x={b.x} /></strong></p> : <h3 key={i} style={{ fontSize: 17, marginTop: i ? 6 : 0 }}><Rich x={b.x} /></h3>)
        : b.t === "p" ? <p key={i}><Rich x={b.x} /></p>
        : <ul key={i} style={{ margin: 0, paddingLeft: 22, display: "flex", flexDirection: "column", gap: 4 }}>{b.items.map((it, j) => <li key={j}><Rich x={it} /></li>)}</ul>)}
    </div>
  );
}

const KIND: Record<string, string> = { pesquisa: "PESQUISA NA WEB", texto: "TEXTO", pdf: "PDF", arquivo: "ARQUIVO" };

/** Leitor de uma fonte dentro da matéria: substitui a antiga página solta da fonte. */
export function FonteReader({ m, sid, onAsk, onResumo, onTirar, onApagar, onMissing }: {
  m: MateriaDetail; sid: number; onAsk: () => void; onResumo: () => void; onTirar: (s: Source) => void; onApagar: (s: Source) => void; onMissing: () => void;
}) {
  const s = m.sources.find((x) => x.id === sid);
  const [text, setText] = useState<{ text: string; chars: number; truncated: boolean } | null>(null);
  const [more, setMore] = useState<"idle" | "load" | "fail">("idle");
  const [study, setStudy] = useState<Study | null>(null);
  const [err, setErr] = useState("");
  const [openT, setOpenT] = useState<number | null>(null);
  const [showTxt, setShowTxt] = useState(false);
  const [view, setView] = useState<"org" | "ori" | "ai">("org");
  const [ai, setAi] = useState<Block[] | null>(null);
  const [aiSt, setAiSt] = useState<"idle" | "ask" | "busy" | "fail">("idle");
  const [aiFail, setAiFail] = useState<Fail | null>(null);
  const [selo, setSelo] = useState<AiUsed | null>(null);

  async function runAi() {
    setAiSt("busy"); setAiFail(null); setView("org");
    try { const r = await api.organizeSource(sid); setSelo(api.takeAi()); setAi(r.blocks); setView("ai"); setAiSt("idle"); }
    catch (e) { setAiFail(toFail(e)); setAiSt("fail"); }
  }
  const load = useCallback(() => {
    setErr(""); setText(null);
    Promise.all([api.sourceText(sid), api.study(m.id).catch(() => null)])
      .then(([t, st]) => { setText(t); setStudy(st); })
      .catch(() => setErr("fail"));
    api.sourceOrganized(sid).then((o) => { if (o.blocks) { setAi(o.blocks); setView("ai"); } }).catch(() => {});
  }, [sid, m.id]);
  useEffect(() => { load(); }, [load]);
  async function loadMore() {
    if (!text) return;
    setMore("load");
    try {
      const r = await api.sourceText(sid, text.text.length, 10000);
      // servidor antigo ignora o "offset" e devolve o começo de novo: não emenda texto repetido
      if (r.offset !== text.text.length || !r.text) { setMore("fail"); return; }
      setText({ text: text.text + r.text, chars: r.chars, truncated: r.truncated });
      setMore("idle");
    } catch { setMore("fail"); }
  }
  useEffect(() => { if (!s) onMissing(); /* eslint-disable-next-line */ }, [s]);
  if (!s) return null;

  const topics = (study?.topics ?? []).map((t, i) => ({ t, i })).filter((x) => x.t.src.includes(sid));
  const menu = [
    { label: "Tirar da matéria...", sub: "Volta para \"Sem matéria\". Cartões e questões dela saem do estudo", onClick: () => onTirar(s) },
    { label: "Apagar fonte...", sub: "Apaga o arquivo, os cartões e as questões dela", onClick: () => onApagar(s) },
  ];
  const head = <ToolHead eyebrow={`FONTE · ${KIND[s.kind] ?? s.kind.toUpperCase()} · ${s.chars.toLocaleString("pt-BR")} CARACTERES`} title={s.title} sub="" menu={menu} />;

  if (err) {
    return (
      <>
        {head}
        <div className="panel stack" style={{ borderColor: "var(--dg)", gap: 12 }}>
          <h2>Não deu para abrir esta fonte</h2>
          <p className="mu" style={{ lineHeight: 1.55 }}>O Engram não conseguiu falar com o servidor. A fonte, os cartões e as questões dela continuam salvos; nada foi perdido.</p>
          <div className="row"><button className="btn" onClick={load}>Tentar de novo</button></div>
        </div>
      </>
    );
  }
  if (!text) {
    return (
      <div aria-busy="true" className="stack" style={{ gap: 14 }}>
        <div className="sk" style={{ width: 160, height: 12 }} /><div className="sk" style={{ width: "70%", height: 32 }} />
        <div className="sk" style={{ width: 260, height: 44 }} /><div className="sk" style={{ height: 56 }} /><div className="sk" style={{ height: 200 }} />
        <p className="mu" style={{ textAlign: "center", fontSize: 13 }}>Abrindo a fonte...</p>
      </div>
    );
  }

  return (
    <>
      {head}
      <div className="row" style={{ gap: 8 }}>
        <span className={"badge " + (s.selected ? "ok" : "")}>{s.selected ? "Marcada para o estudo" : "Fora do estudo"}</span>
      </div>
      <div className="stack" style={{ gap: 8 }}>
        <button className="btn" style={{ alignSelf: "flex-start" }} onClick={onAsk}><Ico d={IC.chat} s={16} /> Perguntar só sobre esta fonte</button>
        <p className="mu" style={{ fontSize: 12.5, lineHeight: 1.5 }}>Marca só esta fonte e abre o Tutor. Para incluir as outras de novo, use as caixinhas em Fontes.</p>
      </div>
      <div className="stack" style={{ gap: 8 }}>
        <p className="mono">ASSUNTOS DO RESUMO QUE VIERAM DELA</p>
        {topics.length === 0 ? (
          <p className="mu" style={{ fontSize: 13, lineHeight: 1.5 }}>{study?.generated ? "O resumo atual da matéria não usou esta fonte." : "A matéria ainda não tem resumo. Gere em Estúdio > Resumo para ver aqui os assuntos que vieram desta fonte."}</p>
        ) : (
          <>
            {topics.map(({ t, i }) => {
              const on = openT === i;
              return (
                <div key={i} className="panel" style={{ padding: 0, borderColor: on ? "var(--ac)" : undefined }}>
                  <button onClick={() => setOpenT(on ? null : i)} aria-expanded={on} style={{ width: "100%", minHeight: 52, padding: "12px 16px", border: 0, background: "transparent", color: "var(--tx)", cursor: "pointer", display: "flex", alignItems: "center", gap: 12, textAlign: "left" }}>
                    <span aria-hidden="true" style={{ flex: "0 0 auto", width: 26, height: 26, borderRadius: 99, background: "var(--s2)", color: "var(--act)", fontSize: 12, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>{i + 1}</span>
                    <strong style={{ flex: 1, minWidth: 0 }}>{t.topic}</strong>
                    <span className="mu" style={{ fontSize: 18, lineHeight: 1 }}>{on ? "▾" : "›"}</span>
                  </button>
                  {on && (
                    <div className="stack" style={{ gap: 10, padding: "0 16px 16px 54px", lineHeight: 1.55 }}>
                      {t.lines.map((l, j) => <p key={j}>{l}</p>)}
                      {t.remember && <div className="sumblock"><span className="mono" style={{ color: "var(--act)" }}>PARA LEMBRAR</span><br />{t.remember}</div>}
                      {t.trap && <div className="sumblock"><span className="mono" style={{ color: "var(--wn)" }}>PEGADINHA DE PROVA</span><br />{t.trap}</div>}
                      <button className="lk" style={{ alignSelf: "flex-start", padding: 0 }} onClick={onResumo}>Abrir no Resumo da matéria ›</button>
                    </div>
                  )}
                </div>
              );
            })}
            <p className="mu" style={{ fontSize: 12.5, lineHeight: 1.5 }}>O resumo da matéria tem {study?.topics.length ?? 0} assuntos; {topics.length} {topics.length === 1 ? "usou" : "usaram"} esta fonte. Toque num assunto para ler aqui mesmo, sem sair da fonte.</p>
          </>
        )}
      </div>
      <div className="panel stack" style={{ gap: 10 }}>
        <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap", alignItems: "flex-start" }}>
          <div style={{ minWidth: 0 }}>
            <p className="mono">TEXTO DA FONTE</p>
            <p className="mu" style={{ fontSize: 12.5, marginTop: 4, lineHeight: 1.5 }}>É o que a IA leu do seu PDF. Confira se saiu certo: se o texto estiver bagunçado, as respostas também ficam.</p>
          </div>
          <button className="btn2" style={{ minHeight: 40, whiteSpace: "nowrap" }} aria-expanded={showTxt} onClick={() => setShowTxt(!showTxt)}>{showTxt ? "Esconder texto" : "Ver texto"}</button>
        </div>
        {showTxt && (
          <div className="stack" style={{ gap: 12, borderTop: "1px solid var(--bd)", paddingTop: 12 }}>
            <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap", gap: 8 }}>
              <div className="tabs" role="tablist" style={{ flex: "0 1 auto" }}>
                <button role="tab" aria-selected={view === "org"} className={view === "org" ? "on" : ""} onClick={() => setView("org")} style={{ minHeight: 40, padding: "0 14px" }}>Organizado</button>
                <button role="tab" aria-selected={view === "ori"} className={view === "ori" ? "on" : ""} onClick={() => setView("ori")} style={{ minHeight: 40, padding: "0 14px" }}>Original</button>
                {ai && <button role="tab" aria-selected={view === "ai"} className={view === "ai" ? "on" : ""} onClick={() => setView("ai")} style={{ minHeight: 40, padding: "0 14px" }}>Com IA</button>}
              </div>
              <Dots boxed label="Mais ações do texto" items={[{ label: ai ? "Organizar com IA de novo..." : "Organizar com IA...", sub: "Reescreve em seções e listas, só para leitura. Usa 1 chamada da sua cota de IA", onClick: () => setAiSt("ask") }]} />
            </div>

            {aiSt === "busy" && (
              <div className="stack" style={{ gap: 10 }} aria-busy="true">
                <div className="sk" style={{ width: "40%", height: 22 }} /><div className="sk" style={{ height: 16 }} /><div className="sk" style={{ height: 16, width: "85%" }} /><div className="sk" style={{ height: 16, width: "70%" }} />
                <p className="mu" style={{ fontSize: 13 }}>A IA está organizando o texto, leva cerca de 20 segundos. Você pode continuar usando o app.</p>
              </div>
            )}
            {aiSt === "fail" && aiFail && (
              <div className="panel stack" style={{ borderColor: "var(--dg)", gap: 10 }}>
                <FailBox fail={aiFail} kept={'Nada mudou: o texto "Organizado" e o "Original" continuam aqui.'} />
                <div className="row"><button className="btn" onClick={runAi}>Tentar de novo</button></div>
              </div>
            )}

            {aiSt !== "busy" && view === "ai" && <Selo used={selo} />}
            {aiSt !== "busy" && view === "org" && <Blocks blocks={organize(text.text)} />}
            {aiSt !== "busy" && view === "ori" && (
              <>
                <pre style={{ margin: 0, whiteSpace: "pre-wrap", fontFamily: "var(--fm)", fontSize: 13, lineHeight: 1.5, color: "var(--tx)" }}>{text.text}</pre>
                <p className="mu" style={{ fontSize: 12.5, lineHeight: 1.5 }}>Texto original, exatamente como o Engram leu do PDF. É esse texto que a IA usa para estudar.</p>
              </>
            )}
            {aiSt !== "busy" && view === "ai" && ai && (
              <>
                <span className="badge ok" style={{ alignSelf: "flex-start" }}>Organizado com IA</span>
                <Blocks blocks={ai} />
                <p className="mu" style={{ fontSize: 12.5, lineHeight: 1.5 }}>A IA pode ter omitido ou resumido algum trecho. Confira no "Original". Para estudar, o Engram continua usando o texto original. Organizados só os primeiros 20.000 caracteres.</p>
              </>
            )}

            {view !== "ai" && (
              <div className="stack" style={{ gap: 8, alignItems: "flex-start" }}>
                <p className="mu" style={{ fontSize: 12.5, lineHeight: 1.5 }}>{text.truncated ? `Mostrando os primeiros ${text.text.length.toLocaleString("pt-BR")} de ${text.chars.toLocaleString("pt-BR")} caracteres.` : `Fim do texto · ${text.chars.toLocaleString("pt-BR")} caracteres`}</p>
                {text.truncated && more !== "load" && <button className="btn2" style={{ minHeight: 44 }} onClick={loadMore}>Mostrar mais · faltam {Math.max(0, text.chars - text.text.length).toLocaleString("pt-BR")} caracteres</button>}
                {more === "load" && <><div className="sk" style={{ width: "100%", height: 60 }} /><p className="mu" style={{ fontSize: 13 }}>Carregando mais texto...</p></>}
                {more === "fail" && <p className="err" role="alert">Não deu para carregar mais texto. O que já apareceu continua aqui. Tente de novo; se continuar, feche e abra o iniciar.bat para atualizar o servidor.</p>}
                {view === "org" && <p className="mu" style={{ fontSize: 12.5, lineHeight: 1.5 }}>O texto é organizado por regras simples, só para leitura. Rodapés repetidos e números de página soltos ficam escondidos aqui, mas continuam no texto que a IA lê.</p>}
              </div>
            )}
          </div>
        )}
      </div>
      {aiSt === "ask" && (
        <Confirm title="Organizar o texto com IA?"
          body={<p>A IA reescreve o texto em seções, com títulos e listas, só para leitura. Você não perde nada: o texto original continua salvo, e é ele que a IA usa para estudar. Leva cerca de 20 segundos.{ai ? " A versão organizada anterior será substituída." : ""}</p>}
          note="Usa 1 chamada da sua cota de IA. Textos muito longos são organizados só nos primeiros 20.000 caracteres."
          cta="Organizar com IA" onCancel={() => setAiSt("idle")} onConfirm={runAi} />
      )}
    </>
  );
}
