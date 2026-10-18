import { useEffect, useState } from "react";
import { AiUsed, api, MateriaDetail, Study as StudyT } from "../api";
import { Fail, toFail } from "../aiError";
import { Busy, Confirm, FailBox, Selo, SrcTags, StaleBanner, ToolHead, plural, selectedIds } from "../components";

const Bulb = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: "0 0 auto", marginTop: 2 }}><path d="M9 18h6 M10 21h4 M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z" /></svg>;
const Flag = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: "0 0 auto", marginTop: 3 }}><path d="M5 21V4 M5 4h12l-2 4 2 4H5" /></svg>;

/** Resumo e Cartões da matéria: duas telas (view) sobre o mesmo material gerado. */
export function EstudoTool({ m }: { m: MateriaDetail }) {
  const id = m.id;
  const [st, setSt] = useState<StudyT | null>(null);
  const [gen, setGen] = useState(false);
  const [fail, setFail] = useState<Fail | null>(null);
  const [selo, setSelo] = useState<AiUsed | null>(null);
  const [openT, setOpenT] = useState<Record<number, boolean>>({ 0: true });
  const [confirm, setConfirm] = useState(false);
  const [lErr, setLErr] = useState("");

  async function load() {
    try { setSt(await api.study(id)); } catch (e) { setLErr((e as Error).message); }
  }
  useEffect(() => { setSt(null); load(); /* eslint-disable-next-line */ }, [id]);

  async function start() {
    setConfirm(false); setFail(null); setGen(true);
    try { await api.studyGenerate(id); setSelo(api.takeAi()); await load(); setOpenT({ 0: true }); } catch (e) { setFail(toFail(e)); } finally { setGen(false); }
  }

  if (!st) return lErr ? <p className="err" role="alert">{lErr}</p> : <p className="mu">Carregando...</p>;
  const ids = selectedIds(m);
  const none = ids.length === 0;
  const dim = (src: number[]) => src.length > 0 && src.every((x) => !ids.includes(x));
  const allOpen = st.topics.length > 0 && st.topics.every((_, i) => openT[i]);
  const menu = st.generated && !gen ? [{ label: "Refazer o resumo com a seleção atual...", sub: "Troca só o resumo e pede confirmação", onClick: () => setConfirm(true) }] : [];
  const head = <ToolHead eyebrow="RESUMO DA MATÉRIA" title="Estude tudo de uma vez" sub="Um resumo que junta as fontes marcadas. Cada assunto mostra de quais fontes veio." menu={menu} />;

  return (
    <>
      {head}
      {gen && <div className="panel"><Busy text={`Lendo ${plural(Math.max(ids.length, 1), "fonte", "fontes")} e montando o resumo...`} /></div>}

      {!gen && fail && (
        <div className="panel stack" style={{ borderColor: "var(--dg)" }}>
          <FailBox fail={fail} kept={st.generated ? "Seu material anterior continua salvo." : undefined} />
          <div className="row"><button className="btn" onClick={start}>Tentar de novo</button></div>
        </div>
      )}

      {!gen && !fail && !st.generated && (
        <div className="panel stack" style={{ gap: 12 }}>
          <h2>Ainda não há resumo desta matéria</h2>
          <p className="mu" style={{ lineHeight: 1.55 }}>{none ? "Marque ao menos uma fonte para gerar." : `A IA lê ${plural(ids.length, "fonte", "fontes")} e junta o que se repete entre elas, criando o resumo. Os cartões são feitos à parte. Usa uma chamada da sua cota de IA.`}</p>
          <div style={none ? { opacity: 0.45, pointerEvents: "none" } : undefined}><button className="btn" disabled={none} onClick={start}>Gerar resumo</button></div>
        </div>
      )}

      {!gen && st.generated && (
        <>
          <StaleBanner m={m} made={st.sources} />
          <Selo used={selo} />
          {(
            <div className="stack">
              {st.overview && (
                <div className="panel stack" style={{ gap: 8 }}>
                  <span className="mono" style={{ color: "var(--act)" }}>VISÃO GERAL</span>
                  <p style={{ lineHeight: 1.6 }}>{st.overview}</p>
                  <p className="mu" style={{ fontSize: 12 }}>{st.topics.length} assuntos, do mais básico ao mais avançado · feito com {plural(st.sources.length, "fonte", "fontes")}</p>
                </div>
              )}
              <div className="row" style={{ justifyContent: "space-between" }}>
                <strong>Assuntos</strong>
                <button className="btn2" onClick={() => setOpenT(Object.fromEntries(st.topics.map((_, i) => [i, !allOpen])))}>{allOpen ? "Fechar todos" : "Abrir todos"}</button>
              </div>
              {st.topics.map((t, i) => (
                <div key={i} className="panel" style={{ padding: 0, opacity: dim(t.src) ? 0.5 : 1 }}>
                  <button onClick={() => setOpenT({ ...openT, [i]: !openT[i] })} aria-expanded={!!openT[i]} style={{ width: "100%", minHeight: 64, padding: "12px 16px", border: 0, background: "transparent", color: "var(--tx)", cursor: "pointer", display: "flex", alignItems: "flex-start", gap: 12, textAlign: "left" }}>
                    <span aria-hidden="true" style={{ flex: "0 0 auto", width: 28, height: 28, borderRadius: 99, background: "var(--s2)", color: "var(--act)", fontSize: 13, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>{i + 1}</span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: "block", fontSize: 16, fontWeight: 600, lineHeight: 1.3 }}>{t.topic}</span>
                      {t.remember && <span className="mu" style={{ display: "flex", gap: 6, marginTop: 4, fontSize: 13, lineHeight: 1.5 }}><span style={{ display: "flex", color: "var(--act)" }}><Bulb /></span><span>{t.remember}</span></span>}
                    </span>
                    <span className="mu" style={{ flex: "0 0 auto", lineHeight: "28px" }}>{openT[i] ? "▾" : "▸"}</span>
                  </button>
                  {openT[i] && (
                    <div className="stack" style={{ gap: 10, padding: "0 16px 16px 56px" }}>
                      {t.lines.map((l, j) => <p key={j} style={{ lineHeight: 1.55 }}>{l}</p>)}
                      {t.trap && <div className="sumblock" style={{ display: "flex", gap: 8 }}><span style={{ display: "flex", opacity: 0.65 }}><Flag /></span><span>{t.trap}</span></div>}
                      {t.src.length > 0 && <div className="row" style={{ gap: 6 }}><span className="mu" style={{ fontSize: 12 }}>Veio de:</span><SrcTags m={m} ids={t.src} /></div>}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {confirm && (
        <Confirm title={`Refazer o resumo com ${plural(ids.length, "fonte", "fontes")}?`}
          body={`Você perde o resumo atual (${st.topics.length} assuntos, feito com ${st.sources.length} ${st.sources.length === 1 ? "fonte" : "fontes"}). Os cartões não mudam, nem os que você criou, e o progresso de revisão continua.`}
          note="Usa uma chamada da sua cota de IA." cta="Refazer resumo" onCancel={() => setConfirm(false)} onConfirm={start} />
      )}
    </>
  );
}
