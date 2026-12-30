import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { api, Card, EnAudio, EnCollection, EnOrg, EnPdf, EnPreview, EnSourceGroup, EnText } from "../api";
import { Fail, toFail } from "../aiError";
import { go } from "../router";
import { Confirm, Dots, Ico, IC, plural } from "../components";
import { PreviewData, PreviewDialog } from "../cards/Preview";
import { cardHtml } from "../cards/rich";
import { Editor, dueMs, dueText } from "./MateriaCartoes";
import { SpeakEn } from "../en/speak";
import { AddAudio, asQueue, AudMove, AudRename, AudRow, colName, LinkDlg, PLAY, playAll, WAVE } from "../en/Audios";
import { dlInfo, isSaved, mediaKey } from "../downloads";
import { DlButton } from "../DlButton";
import { isOffline, useNet } from "../offline";
import { lesson } from "../en/lesson";
import { cardsApi } from "../en/cardsApi";
import { Book } from "../en/Book";
import { Ck, forMany, SelAct, SelBar, SelBtn, selRow, useSel } from "../Selecao";

export const LANG = "M4 5h7 M7.5 3v2 M5.5 9c1.5 3 3.5 5 6 6 M10 5c-.5 4-2.8 8-6 10 M13 20l4-9 4 9 M14.5 17h5";
const PASTE = "M9 4h6v3H9z M7 5H5v16h14V5h-2 M8 12h8 M8 16h5";
const FOLD = "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z";
const CHECK = "M5 12.5l4.5 4.5L19 7.5";

/** Módulo Inglês: Textos (ler frase por frase) e Palavras (cartões do Inglês, com a mesma revisão das matérias). */
export function Ingles({ tab, col }: { tab: "textos" | "palavras" | "audios"; col?: number }) {
  useNet(); // redesenha quando a internet cai/volta e enquanto baixa
  const [texts, setTexts] = useState<EnText[] | null>(null);
  const [auds, setAuds] = useState<EnAudio[] | null>(null);
  const [addAud, setAddAud] = useState<number | null>(null);
  const [linkA, setLinkA] = useState<EnAudio | null>(null);
  const [moveA, setMoveA] = useState<EnAudio | null>(null);
  const [renA, setRenA] = useState<EnAudio | null>(null);
  const [delA, setDelA] = useState<EnAudio | null>(null);
  const [ctab, setCtab] = useState<"t" | "a" | "b">("t");
  useEffect(() => { let t: "t" | "b" = "t"; try { if (sessionStorage.getItem("engram.ctab") === "b") t = "b"; sessionStorage.removeItem("engram.ctab"); } catch { /* sem armazenamento */ } setCtab(t); }, [col]);
  const [cols, setCols] = useState<EnCollection[] | null>(null);
  const [newCol, setNewCol] = useState(false);
  const [moveT, setMoveT] = useState<EnText | null>(null);
  const [renC, setRenC] = useState<EnCollection | null>(null);
  const [delC, setDelC] = useState<EnCollection | null>(null);
  const [addTo, setAddTo] = useState<EnCollection | null>(null);
  const [words, setWords] = useState<Card[] | null>(null);
  const [err, setErr] = useState("");
  const [info, setInfo] = useState(false);
  const [add, setAdd] = useState(false);
  const [editor, setEditor] = useState<{ card: Card | null } | null>(null);
  const [peek, setPeek] = useState<{ card: Card; d: PreviewData } | null>(null);
  const [delW, setDelW] = useState<Card | null>(null);
  const [delT, setDelT] = useState<EnText | null>(null);
  const [ren, setRen] = useState<EnText | null>(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [orig, setOrig] = useState<"" | "expressao" | "texto" | "manual">("");
  const [delMany, setDelMany] = useState(false);
  const [delManyA, setDelManyA] = useState(false);
  const [toast, setToast] = useState("");
  const tRef = useRef<number>();
  const say = (t: string) => { setToast(t); window.clearTimeout(tRef.current); tRef.current = window.setTimeout(() => setToast(""), 3500); };
  useEffect(() => () => window.clearTimeout(tRef.current), []);

  const [revDue, setDue] = useState<{ due: number; texts: { id: number; title: string; n: number }[] } | null>(null);
  const wTerm = q.trim().toLowerCase();
  const wOrig = (c: Card) => (c.origin === "expressao" ? "expressao" : c.origin === "manual" ? "manual" : "texto");
  const wList = (words || []).filter((c) => (!orig || wOrig(c) === orig) && (!wTerm || (c.front + " " + c.back + " " + c.topic).toLowerCase().includes(wTerm)));
  const wsel = useSel(wList.map((c) => c.id));
  useEffect(() => { if (orig && words && !words.some((c) => wOrig(c) === orig)) setOrig(""); }, [words, orig]); // eslint-disable-line
  const asel = useSel((auds || []).map((a) => a.id));
  useEffect(() => { wsel.stop(); asel.stop(); }, [tab, col]); // eslint-disable-line
  const load = useCallback(() => {
    setErr("");
    Promise.all([api.enTexts(), api.enWords(), api.enCollections(), api.enAudios()]).then(([t, w, c, a]) => { setTexts(t); setWords(w); setCols(c); setAuds(a); }).catch((e) => setErr(e.message || "Não deu para carregar o Inglês."));
    cardsApi.count().then(setDue).catch(() => setDue(null));
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { // o tocador salvou onde parou: atualiza a lista
    const h = (e: Event) => { const a = (e as CustomEvent<EnAudio>).detail; setAuds((l) => l && l.map((x) => (x.id === a.id ? a : x))); };
    window.addEventListener("engram:audio", h);
    return () => window.removeEventListener("engram:audio", h);
  }, []);
  useEffect(() => {
    if (!info) return;
    const h = (ev: PointerEvent) => { if (!(ev.target as Element).closest(".pop, .infob")) setInfo(false); };
    document.addEventListener("pointerdown", h);
    return () => document.removeEventListener("pointerdown", h);
  }, [info]);

  const pal = tab === "palavras";
  const aud = tab === "audios" && !col;
  const due = (words || []).filter((c) => dueMs(c.due) <= Date.now()).length;
  const peekOf = (c: Card) => setPeek({ card: c, d: { topic: "Inglês", fh: cardHtml(c, "f"), bh: cardHtml(c, "b"), media: c.media || {} } });

  const head = (
    <div style={{ position: "relative" }}>
      <div className="cm-top">
        <div style={{ minWidth: 0 }}>
          <p className="mono">INGLÊS</p>
          <div className="row" style={{ gap: 6, flexWrap: "nowrap", marginTop: 6 }}>
            <h1>Inglês</h1>
            <button className="infob" aria-label="Como funciona o Inglês" aria-haspopup="dialog" aria-expanded={info} onClick={() => setInfo(!info)}><Ico d={IC.info} s={20} /></button>
          </div>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
        {tab === "textos" && !col && cols && cols.length > 0 && <button className="btn2 en-add ex-nc" aria-label="Nova coleção" onClick={() => setNewCol(true)}><Ico d={FOLD} s={16} /><span className="cm-bl">Nova coleção</span></button>}
        <button className="btn en-add" aria-label={pal ? "Nova palavra" : aud ? "Adicionar áudio" : "Adicionar texto"} onClick={() => (pal ? setEditor({ card: null }) : aud ? setAddAud(0) : setAdd(true))}>
          <Ico d={IC.plus} s={16} /><span className="cm-bl">{pal ? "Palavra" : aud ? "Áudio" : "Texto"}</span>
        </button>
        </div>
      </div>
      {info && (
        <div className="pop" style={{ top: 84 }} role="dialog" aria-label="Como funciona o Inglês">
          <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}><strong>Como funciona</strong><button className="more" aria-label="Fechar" onClick={() => setInfo(false)}><Ico d={IC.x} s={16} /></button></div>
          <div className="pi"><b>Textos</b><span>Você lê frase por frase, com a voz em inglês, vê a tradução e treina ouvindo e escrevendo. O app lembra onde você parou.</span></div>
          <div className="pi"><b>Tradução</b><span>Se o texto já traz a tradução (como as apostilas do curso), ela é usada. Senão, a IA traduz 20 frases por vez, uma vez só, e fica guardado.</span></div>
          <div className="pi"><b>Palavras</b><span>As palavras que você guarda viram cartões e entram na revisão do Hoje, junto com as matérias.</span></div>
        </div>
      )}
    </div>
  );
  const tabs = (
    <div className="tabs en-tabs ap-tabs" role="tablist" aria-label="Inglês">
      <button role="tab" aria-selected={!pal && !aud} className={!pal && !aud ? "on" : ""} onClick={() => go("/ingles")}>Textos{texts ? " · " + texts.length : ""}</button>
      <button role="tab" aria-selected={pal} className={pal ? "on" : ""} onClick={() => go("/ingles/palavras")}>Palavras{words ? " · " + words.length : ""}</button>
      <button role="tab" aria-selected={aud} className={aud ? "on" : ""} onClick={() => go("/ingles/audios")}>Áudios{auds ? " · " + auds.length : ""}</button>
    </div>
  );

  const textMenu = (t: EnText) => [
    { label: t.collection_id ? "Mover para outra coleção..." : "Pôr numa coleção...", onClick: () => setMoveT(t) },
    ...(t.collection_id ? [{ label: "Tirar da coleção", sub: "o texto continua no Inglês, solto", onClick: () => moveTo(t, 0) }] : []),
    { label: "Renomear...", onClick: () => setRen(t) },
    { label: "Tirar do Inglês...", danger: true, onClick: () => setDelT(t) },
  ];
  const moveTo = async (t: EnText, cid: number, name?: string) => {
    try {
      let id = cid;
      if (name) { const c = await api.enColCreate(name); setCols((cs) => cs && [...cs, c]); id = c.id; }
      const u = await api.enPatch(t.id, { collection_id: id });
      setTexts((ts) => ts && ts.map((x) => (x.id === u.id ? u : x)));
      const cn = id ? (name || (cols || []).find((c) => c.id === id)?.name) : "";
      say(id ? `Movido para “${cn}”` : `“${t.title}” saiu da coleção e ficou solto`);
    } catch (e) { say("Não deu para mover: " + (e as Error).message); }
  };

  const audMenu = (a: EnAudio) => [
    { label: a.text_id ? "Trocar ou desligar o texto..." : "Ligar a um texto...", onClick: () => setLinkA(a) },
    { label: (cols || []).length ? "Mover para outra coleção..." : "Mover...", onClick: () => setMoveA(a) },
    { label: "Renomear...", onClick: () => setRenA(a) },
    { label: "Apagar áudio...", danger: true, onClick: () => setDelA(a) },
  ];
  const audDone = (a: EnAudio, msg: string) => { setAuds((l) => l && l.map((x) => (x.id === a.id ? a : x))); lesson.update(a, a.id); say(msg); };
  const audsOf = (cid: number | null) => (auds || []).filter((a) => (a.collection_id || null) === cid).sort((x, y) => x.ord - y.ord);
  const audOrder = async (cid: number | null, ids: number[]) => {
    setAuds((l) => l && l.map((a) => (ids.includes(a.id) ? { ...a, ord: ids.indexOf(a.id) } : a)));
    try { await api.enAudOrder(cid || 0, ids); } catch (e) { say("Não deu para salvar a ordem: " + (e as Error).message); load(); }
  };
  const audList = (cid: number | null, ordered: boolean) => {
    const l = audsOf(cid);
    const q = asQueue(l, cols || []);
    const swap = (i: number, d: number) => { const ids = l.map((a) => a.id); const j = i + d; if (j < 0 || j >= ids.length) return; [ids[i], ids[j]] = [ids[j], ids[i]]; audOrder(cid, ids); };
    return { l, q, el: <div className="ex-ol" role="list">{l.map((a, i) => <AudRow key={a.id} a={a} queue={q} menu={audMenu(a)} dl={ordered && cid ? dlInfo("col", cid, l.map((x) => mediaKey(x.url))) : undefined} order={ordered ? { first: i === 0, last: i === l.length - 1, up: () => swap(i, -1), down: () => swap(i, 1) } : undefined} />)}</div> };
  };

  let body;
  if (err) {
    body = (
      <div className="panel stack" style={{ borderColor: "var(--dg)", gap: 12 }} role="alert">
        <h2>Não deu para carregar o Inglês</h2>
        <p className="mu" style={{ lineHeight: 1.55 }}>{err} Seus textos e palavras continuam salvos.</p>
        <div className="row"><button className="btn" onClick={load}>Tentar de novo</button></div>
      </div>
    );
  } else if (!texts || !words || !auds) {
    body = <div className="grid3 wide" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="sk" style={{ height: 170 }} />)}</div>;
  } else if (aud) {
    const groups = [...(cols || []).map((c) => ({ key: c.id, name: c.name })), { key: 0, name: "Sem coleção" }].map((g) => ({ ...g, ...audList(g.key || null, false) })).filter((g) => g.l.length);
    body = groups.length === 0 ? (
      <div className="ex-hint"><Ico d={WAVE} s={18} /><span><b>Coloque os áudios das lições.</b> <span className="mu">Cada um pode ficar ligado ao texto da lição.</span></span><button className="btn2" onClick={() => setAddAud(0)}>Adicionar áudio</button></div>
    ) : (
      <>
        {asel.on ? <SelBar sel={asel} one="selecionado" many="selecionados" m /> : (auds.length > 1 && <div className="row" style={{ justifyContent: "flex-end" }}><SelBtn sel={asel} label="Selecionar áudios" /></div>)}
        {groups.map((g) => (
          <div key={g.key} className="stack" style={{ gap: 8 }}>
            <div className="row ap-gh"><span className="mono">{g.name.toUpperCase()} · {plural(g.l.length, "áudio", "áudios")}</span>
              {!asel.on && g.l.length > 1 && <button type="button" className="lk ap-all" onClick={() => playAll(g.q)}><Ico d={PLAY} s={13} />Ouvir tudo</button>}</div>
            {asel.on ? (
              <ul className="cm-list" style={{ listStyle: "none", padding: 0, margin: 0 }}>
                {g.l.map((a) => (
                  <li key={a.id} {...selRow(asel, a.id, a.name)}>
                    <Ck />
                    <div className="tx"><span className="fr">{a.name}</span><span className="me">{a.text_title ? "ligado a “" + a.text_title + "”" : "sem texto ligado"}</span></div>
                  </li>
                ))}
              </ul>
            ) : g.el}
          </div>
        ))}
        <SelAct sel={asel} noun={["áudio", "áudios"]} onDel={() => setDelManyA(true)} />
      </>
    );
  } else if (!pal && col) {
    const c = (cols || []).find((x) => x.id === col);
    body = !cols ? null : !c ? (
      <div className="stack" style={{ gap: 12 }}><p className="mu">Essa coleção não existe mais.</p><div className="row"><button className="btn2" onClick={() => go("/ingles")}>Voltar para Inglês</button></div></div>
    ) : (
      <ColPage c={c} texts={texts.filter((t) => t.collection_id === c.id).sort((a, b) => a.ord - b.ord)} menu={(t) => textMenu(t)}
        ctab={ctab} setCtab={setCtab} audN={audsOf(c.id).length}
        bookPane={<Book key={c.id} cid={c.id} texts={texts.filter((t) => t.collection_id === c.id).sort((a, b) => a.ord - b.ord)} say={say}
          onPatched={(u) => setTexts((ts) => ts && ts.map((x) => (x.id === u.id ? { ...x, ...u } : x)))} />}
        audPane={(() => { const x = audList(c.id, true); return (
          <>
            {x.l.length ? x.el : <p className="mu ex-empty">Nenhum áudio nesta coleção ainda.</p>}
            <p className="mu ex-tip">Ligue cada áudio ao texto da lição: ele aparece na lista com o nome do texto. Áudios sem texto, como exercícios, também podem ficar aqui. O “Ouvir tudo” toca na ordem de ↑ ↓.</p>
          </>
        ); })()}
        audPlay={(() => { const x = audList(c.id, true); return x.l.length ? () => playAll(x.q) : null; })()}
        audDl={<DlButton kind="col" id={c.id} name={c.name} keys={audsOf(c.id).map((a) => mediaKey(a.url))} />}
        audDim={isOffline() && !audsOf(c.id).some((a) => isSaved(mediaKey(a.url)))}
        onAddAud={() => setAddAud(c.id)}
        onAdd={() => setAdd(true)} onRen={() => setRenC(c)} onDel={() => setDelC(c)}
        onOrder={async (ids) => {
          setTexts((ts) => ts && ts.map((t) => (ids.includes(t.id) ? { ...t, ord: ids.indexOf(t.id) } : t)));
          try { await api.enColPatch(c.id, { order: ids }); } catch (e) { say("Não deu para salvar a ordem: " + (e as Error).message); load(); }
        }} />
    );
  } else if (!pal) {
    const loose = texts.filter((t) => !t.collection_id);
    body = texts.length === 0 && !(cols && cols.length) ? (
      <div className="stack" style={{ gap: 14, alignItems: "center", textAlign: "center", padding: "40px 8px" }}>
        <span style={{ color: "var(--act)" }}><Ico d={LANG} s={32} /></span>
        <h1>Seu primeiro texto em inglês</h1>
        <p className="mu" style={{ lineHeight: 1.55, maxWidth: 400 }}>Cole um texto, envie um PDF ou use uma fonte que já está numa matéria.</p>
        <div className="row" style={{ justifyContent: "center" }}><button className="btn" onClick={() => setAdd(true)}>Adicionar texto</button></div>
      </div>
    ) : (
      <>
        {revDue && revDue.due > 0 && (
          <div className="panel en-due">
            <span className="en-dic"><Ico d={CARDS} s={20} /></span>
            <span className="en-dt"><b>Para revisar hoje: {plural(revDue.due, "frase", "frases")}</b><span className="mu">de {revDue.texts.length > 2 ? revDue.texts.slice(0, 2).map((x) => x.title).join(", ") + " e mais " + (revDue.texts.length - 2) : revDue.texts.map((x) => x.title).join(" e ")}</span></span>
            <button className="btn" onClick={() => go("/ingles/revisar")}>Revisar</button>
          </div>
        )}
        {cols && cols.length > 0 ? (
          <>
            <span className="mono ex-sec">COLEÇÕES</span>
            <div className="ex-g">{cols.map((c) => <ColCard key={c.id} c={c} texts={texts.filter((t) => t.collection_id === c.id).sort((a, b) => a.ord - b.ord)} onRen={() => setRenC(c)} onDel={() => setDelC(c)} onAdd={() => { go("/ingles/colecao/" + c.id); setAdd(true); }} />)}</div>
          </>
        ) : texts.length > 1 && (
          <div className="ex-hint"><Ico d={FOLD} s={18} /><span><b>Junte textos do mesmo curso numa coleção.</b> <span className="mu">Ex.: as lições de um curso ficam juntas e em ordem.</span></span><button className="btn2" onClick={() => setNewCol(true)}>Nova coleção</button></div>
        )}
        {loose.length > 0 && (
          <>
            {cols && cols.length > 0 && <span className="mono ex-sec">TEXTOS SOLTOS · SEM COLEÇÃO</span>}
            <div className="ex-g">{loose.map((t) => <TextCard key={t.id} t={t} menu={textMenu(t)} />)}</div>
          </>
        )}
      </>
    );
  } else {
    const list = wList;
    body = words.length === 0 ? (
      <div className="stack" style={{ gap: 14, alignItems: "center", textAlign: "center", padding: "40px 8px" }}>
        <span style={{ color: "var(--act)" }}><Ico d={IC.cards} s={32} /></span>
        <h1>Nenhuma palavra ainda</h1>
        <p className="mu" style={{ lineHeight: 1.55, maxWidth: 400 }}>Num texto, toque numa palavra e use "Guardar em Palavras". Ou crie uma à mão.</p>
        <div className="row" style={{ justifyContent: "center" }}><button className="btn" onClick={() => setEditor({ card: null })}>Criar palavra</button></div>
      </div>
    ) : (
      <>
        {wsel.on ? <SelBar sel={wsel} one="selecionada" many="selecionadas" /> : (
          <div className="row en-ps" style={{ gap: 8, flexWrap: "nowrap" }}>
            <input className="field" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar nas palavras" aria-label="Buscar nas palavras" style={{ flex: 1, minWidth: 0 }} />
            <SelBtn sel={wsel} label="Selecionar palavras" />
            {due > 0 ? <button className="btn2" style={{ whiteSpace: "nowrap" }} onClick={() => go("/estudar/en")}>Revisar {due}</button> : <span className="badge okt" style={{ whiteSpace: "nowrap" }}>em dia</span>}
          </div>
        )}
        {new Set(words.map(wOrig)).size > 1 && (
          <div className="sel-chips" role="group" aria-label="Filtrar palavras">
            {([["", "Todas"], ["expressao", "Expressão"], ["texto", "Do texto"], ["manual", "Manual"]] as const).map(([k, l]) => {
              const n = k ? words.filter((c) => wOrig(c) === k).length : words.length;
              return n > 0 || k === "" ? <button key={k} type="button" className={"chip" + (orig === k ? " on" : "")} aria-pressed={orig === k} onClick={() => setOrig(k)}>{l} · {n}</button> : null;
            })}
          </div>
        )}
        {list.length === 0 ? (
          <div className="stack" style={{ gap: 10, alignItems: "center", textAlign: "center", padding: "20px 8px" }}>
            <strong>Nenhuma palavra encontrada</strong><p className="mu">Tente outra palavra ou limpe a busca.</p>
          </div>
        ) : (
          <ul className={"cm-list" + (wsel.on ? " sl-on" : "")} style={{ listStyle: "none", padding: 0, margin: 0 }}>
            {list.map((c) => wsel.on ? (
              <li key={c.id} {...selRow(wsel, c.id, c.front)}>
                <Ck />
                <div className="tx">
                  <span className="fr">{c.front}</span>
                  <span className="me"><span className="en-mean">{c.back}</span><OrigBadge o={c.origin} /><span>{dueText(c)}</span></span>
                </div>
              </li>
            ) : (
              <li key={c.id} className="cm-row" role="button" tabIndex={0} aria-label={"Ver a palavra: " + c.front}
                onClick={(e) => { if (!(e.target as Element).closest(".more, .menu, .spk")) peekOf(c); }}
                onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) { e.preventDefault(); peekOf(c); } }}>
                <div className="tx">
                  <span className="fr">{c.front}</span>
                  <span className="me"><span className="en-mean">{c.back}</span><OrigBadge o={c.origin} /><span>{dueText(c)}</span></span>
                </div>
                <SpeakEn text={c.front} small label={"Ouvir " + c.front} />
                <Dots label={"Ações de " + c.front} items={[
                  { label: "Editar palavra...", onClick: () => setEditor({ card: c }) },
                  { label: "Apagar palavra...", danger: true, onClick: () => setDelW(c) },
                ]} />
              </li>
            ))}
          </ul>
        )}
        <SelAct sel={wsel} noun={["palavra", "palavras"]} onDel={() => setDelMany(true)} />
      </>
    );
  }

  return (
    <>
      {!col && head}
      {!col && tabs}
      {body}
      {add && <AddText cols={cols || []} inCol={col} fixedCol={col ? (cols || []).find((x) => x.id === col) : undefined} onExisting={col ? () => { const c = (cols || []).find((x) => x.id === col); setAdd(false); if (c) setAddTo(c); } : undefined} onClose={() => setAdd(false)} onDone={(msg) => { setAdd(false); say(col ? msg + " na coleção" : msg); load(); }} />}
      {newCol && texts && <NewCol loose={texts.filter((t) => !t.collection_id)} onClose={() => setNewCol(false)} onDone={(c) => { setNewCol(false); say(`Coleção “${c.name}” criada`); load(); }} />}
      {addTo && texts && <AddToCol c={addTo} cols={cols || []} others={texts.filter((t) => t.collection_id !== addTo.id)} onNew={() => { setAddTo(null); setAdd(true); }} onClose={() => setAddTo(null)} onDone={(n) => { setAddTo(null); say(n === 1 ? "1 texto trazido para " + addTo.name : `${n} textos trazidos para ` + addTo.name); load(); }} />}
      {moveT && <MoveDlg t={moveT} cols={cols || []} onClose={() => setMoveT(null)} onPick={(cid, name) => { const t = moveT; setMoveT(null); moveTo(t, cid, name); }} />}
      {renC && <RenameCol c={renC} onClose={() => setRenC(null)} onDone={(c) => { setCols((cs) => cs && cs.map((x) => (x.id === c.id ? c : x))); setRenC(null); say("Coleção renomeada"); }} />}
      {delC && (
        <Confirm title={`Apagar a coleção “${delC.name}”?`} cta="Apagar coleção" busy={busy} note="Os textos não são apagados."
          body={<p>Os {plural((texts || []).filter((t) => t.collection_id === delC.id).length, "texto", "textos")} dela voltam a ficar soltos no Inglês, com o progresso e as palavras guardadas.</p>}
          onCancel={() => setDelC(null)}
          onConfirm={async () => {
            setBusy(true);
            try { await api.enColDelete(delC.id); setCols((cs) => cs && cs.filter((x) => x.id !== delC.id)); setTexts((ts) => ts && ts.map((t) => (t.collection_id === delC.id ? { ...t, collection_id: null, ord: 0 } : t))); api.enAudios().then(setAuds).catch(() => {}); say("Coleção apagada. Os textos ficaram soltos."); if (col) go("/ingles"); }
            catch (e) { say("Não deu para apagar: " + (e as Error).message); } finally { setBusy(false); setDelC(null); }
          }} />
      )}
      {editor && (
        <Editor en card={editor.card} onClose={() => setEditor(null)}
          onSaved={(c, again) => {
            setWords((ws) => ws && (editor.card ? ws.map((x) => (x.id === c.id ? c : x)) : [c, ...ws]));
            say(editor.card ? "Palavra salva" : "Palavra criada");
            if (!again) setEditor(null);
          }} />
      )}
      {peek && <PreviewDialog d={peek.d} onClose={() => setPeek(null)} onEdit={() => { const c = peek.card; setPeek(null); setEditor({ card: c }); }} />}
      {delW && (
        <Confirm title="Apagar esta palavra?" cta="Apagar palavra" busy={busy} note="Não dá para desfazer."
          body={<><p className="cm-q">“{delW.front}”</p><p style={{ marginTop: 8 }}>Você perde a palavra e o progresso de revisão dela ({plural(delW.reps, "revisão", "revisões")}). Os textos não mudam.</p></>}
          onCancel={() => setDelW(null)}
          onConfirm={async () => {
            setBusy(true);
            try { await api.cardDelete(delW.id); setWords((ws) => ws && ws.filter((x) => x.id !== delW.id)); say("Palavra apagada"); } catch (e) { say("Não deu para apagar: " + (e as Error).message); } finally { setBusy(false); setDelW(null); }
          }} />
      )}
      {delT && (
        <Confirm title="Tirar este texto do Inglês?" cta="Tirar do Inglês" busy={busy} note="Não dá para desfazer."
          body={<><p className="cm-q">“{delT.title}”</p><p style={{ marginTop: 8 }}>Você perde onde parou e as traduções deste texto. As palavras que você guardou continuam em Palavras{delT.kind === "fonte" ? ", e a fonte continua na matéria" : ""}.</p></>}
          onCancel={() => setDelT(null)}
          onConfirm={async () => {
            setBusy(true);
            try { await api.enDelete(delT.id); setTexts((ts) => ts && ts.filter((x) => x.id !== delT.id)); setAuds((l) => l && l.map((a) => (a.text_id === delT.id ? { ...a, text_id: null, text_title: "" } : a))); say("Texto tirado do Inglês"); } catch (e) { say("Não deu para tirar: " + (e as Error).message); } finally { setBusy(false); setDelT(null); }
          }} />
      )}
      {ren && <Rename t={ren} onClose={() => setRen(null)} onDone={(t) => { setTexts((ts) => ts && ts.map((x) => (x.id === t.id ? t : x))); setRen(null); say("Nome salvo"); }} />}
      {addAud !== null && texts && <AddAudio cols={cols || []} texts={texts} inCol={addAud} onClose={() => setAddAud(null)} onDone={(a) => { setAddAud(null); setAuds((l) => l && [...l, a]); say(a.text_id ? "Áudio adicionado e ligado ao texto" : "Áudio adicionado"); }} />}
      {linkA && texts && <LinkDlg a={linkA} texts={texts} onClose={() => setLinkA(null)} onDone={(a) => { setLinkA(null); audDone(a, a.text_id ? `Áudio ligado a “${a.text_title}”` : "Áudio sem texto ligado"); }} />}
      {moveA && <AudMove a={moveA} cols={cols || []} onClose={() => setMoveA(null)} onDone={(a) => { setMoveA(null); audDone(a, `Áudio movido para “${colName(cols || [], a.collection_id)}”`); }} />}
      {renA && <AudRename a={renA} onClose={() => setRenA(null)} onDone={(a) => { setRenA(null); audDone(a, "Nome salvo"); }} />}
      {delA && (
        <Confirm title={`Apagar o áudio “${delA.name}”?`} cta="Apagar áudio" busy={busy} note="Não dá para desfazer."
          body={<p>O arquivo sai do app. O texto ligado a ele e o áudio das frases não mudam.</p>}
          onCancel={() => setDelA(null)}
          onConfirm={async () => {
            setBusy(true);
            try { await api.enAudDelete(delA.id); setAuds((l) => l && l.filter((x) => x.id !== delA.id)); lesson.update(null, delA.id); say("Áudio apagado"); } catch (e) { say("Não deu para apagar: " + (e as Error).message); } finally { setBusy(false); setDelA(null); }
          }} />
      )}
      {delMany && (
        <Confirm title={`Apagar ${plural(wsel.n, "palavra", "palavras")}?`} cta={"Apagar " + wsel.n} busy={busy} note="Não dá para desfazer."
          body={<p>{wsel.n === 1 ? "Ela sai" : "Elas saem"} de Palavras e {wsel.n === 1 ? "perde" : "perdem"} o progresso de revisão. As frases dos textos continuam como estão.</p>}
          onCancel={() => !busy && setDelMany(false)}
          onConfirm={async () => {
            setBusy(true);
            try {
              const r = await api.cardsDeleteMany(wsel.picked);
              const gone = new Set(r.deleted);
              setWords((ws) => ws && ws.filter((x) => !gone.has(x.id)));
              say(plural(gone.size, "palavra apagada", "palavras apagadas"));
              wsel.stop();
            } catch (e) { say("Não deu para apagar: " + (e as Error).message); } finally { setBusy(false); setDelMany(false); }
          }} />
      )}
      {delManyA && (
        <Confirm title={`Apagar ${plural(asel.n, "áudio", "áudios")}?`} cta={"Apagar " + asel.n} busy={busy} note="Não dá para desfazer."
          body={<p>{asel.n === 1 ? "O arquivo sai" : "Os arquivos saem"} do app. Os textos ligados e o áudio das frases não mudam.</p>}
          onCancel={() => !busy && setDelManyA(false)}
          onConfirm={async () => {
            setBusy(true);
            const r = await forMany(asel.picked, (id) => api.enAudDelete(id));
            const gone = new Set(r.ok);
            setAuds((l) => l && l.filter((x) => !gone.has(x.id)));
            r.ok.forEach((id) => lesson.update(null, id));
            say(r.fail ? `${plural(r.ok.length, "áudio apagado", "áudios apagados")}. ${r.fail} não deu para apagar.` : plural(r.ok.length, "áudio apagado", "áudios apagados"));
            if (!r.fail) asel.stop();
            setBusy(false); setDelManyA(false);
          }} />
      )}
      {toast && <div className="cm-toast" role="status">{toast}</div>}
    </>
  );
}

function useEsc(fn: () => void, off = false) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape" && !off) fn(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });
}

function Rename({ t, onClose, onDone }: { t: EnText; onClose: () => void; onDone: (t: EnText) => void }) {
  const [v, setV] = useState(t.title);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEsc(onClose, busy);
  const save = async () => {
    if (!v.trim()) return;
    setBusy(true); setErr("");
    try { onDone(await api.enPatch(t.id, { title: v.trim() })); } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="dialog cm-dlg panel stack" role="dialog" aria-modal="true" aria-labelledby="enr-t" onClick={(e) => e.stopPropagation()}>
        <h2 id="enr-t">Renomear texto</h2>
        <label className="cm-lbl"><span>Nome</span><input className="field" autoFocus value={v} maxLength={255} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") save(); }} /></label>
        {err && <p className="err" role="alert">{err}</p>}
        <div className="cm-btns"><button className="btn2" onClick={onClose} disabled={busy}>Cancelar</button><button className="btn" disabled={busy || !v.trim()} onClick={save}>{busy ? "Salvando..." : "Salvar"}</button></div>
      </div>
    </div>
  );
}

type Mode = "colar" | "pdf" | "fonte";

/** Texto novo. Com fixedCol (o + Texto de dentro da coleção), ele já nasce nela, no fim da lista. */
function AddText({ cols, inCol, fixedCol, onExisting, onClose, onDone }: { cols: EnCollection[]; inCol?: number; fixedCol?: EnCollection; onExisting?: () => void; onClose: () => void; onDone: (msg: string) => void }) {
  const [colSel, setColSel] = useState<string>(inCol ? String(inCol) : "");
  const [mode, setMode] = useState<Mode>("colar");
  const [step, setStep] = useState<"pick" | "form">("pick");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [pdf, setPdf] = useState<EnPdf | null>(null);
  const [reading, setReading] = useState(false);
  const [org, setOrg] = useState<EnOrg | null>(null);
  const [orgBusy, setOrgBusy] = useState(false);
  const [orgFail, setOrgFail] = useState<Fail | null>(null);
  const [groups, setGroups] = useState<EnSourceGroup[] | null>(null);
  const [pick, setPick] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const fileIn = useRef<HTMLInputElement>(null);
  useEsc(onClose, busy || reading || orgBusy);

  const choose = (m: Mode) => {
    setErr(""); setMode(m);
    if (m === "pdf") { fileIn.current?.click(); return; }
    if (m === "fonte") {
      setStep("form"); setGroups(null);
      api.enSources().then((g) => { setGroups(g); setPick([]); }).catch((e) => setErr(e.message));
      return;
    }
    setStep("form");
  };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setMode("pdf"); setStep("form"); setReading(true); setErr(""); setPdf(null); setOrg(null); setOrgFail(null);
    try { const r = await api.enParsePdf(f); setPdf(r); setTitle(r.title); } catch (e) { setErr((e as Error).message); } finally { setReading(false); }
  };
  const runOrg = async () => {
    if (!pdf) return;
    setOrgBusy(true); setOrgFail(null);
    try { setOrg(await api.enOrganize(pdf.text)); } catch (e) { setOrgFail(toFail(e)); } finally { setOrgBusy(false); }
  };
  const create = async () => {
    setBusy(true); setErr("");
    try {
      let cid: number | undefined = colSel && !colSel.startsWith("new:") ? Number(colSel) : undefined;
      if (colSel.startsWith("new:")) cid = (await api.enColCreate(colSel.slice(4))).id;
      if (mode === "fonte") {
        const r = await api.enFromSources(pick, cid);
        onDone(r.length === 1 ? "Texto adicionado" : `${r.length} textos adicionados`);
      } else {
        const r = await api.enCreate(title.trim(), mode === "pdf" ? pdf!.text : text, mode === "pdf" ? "pdf" : "colado", mode === "pdf" && org ? org.pairs : undefined, cid);
        onDone(r.found ? `Texto adicionado · tradução encontrada em ${plural(r.found, "frase", "frases")}` : "Texto adicionado");
      }
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  // sugestão de coleção pelo nome da matéria das fontes escolhidas
  const sugName = mode === "fonte" && groups ? (groups.find((g) => g.sources.some((x) => pick.includes(x.id)))?.materia || "") : "";
  const sugCol = sugName ? cols.find((c) => c.name.trim().toLowerCase() === sugName.trim().toLowerCase()) : undefined;
  const sugVal = sugCol ? String(sugCol.id) : "new:" + sugName;
  const can = mode === "fonte" ? pick.length > 0 : mode === "pdf" ? !!pdf && !!title.trim() && !orgBusy : text.trim().length > 0;

  const opt = (m: Mode, ic: string, t: string, sub: string) => (
    <button type="button" className={"en-opt" + (step === "form" && mode === m ? " on" : "")} onClick={() => choose(m)}>
      <Ico d={ic} s={20} /><span><b>{t}</b><br /><span className="mu">{sub}</span></span>
    </button>
  );

  return (
    <div className="overlay" onClick={() => !busy && !reading && onClose()}>
      <div className="dialog cm-dlg panel stack" role="dialog" aria-modal="true" aria-labelledby="ena-t" onClick={(e) => e.stopPropagation()}>
        <h2 id="ena-t">{fixedCol ? "Novo texto em " + fixedCol.name : "Adicionar texto"}</h2>
        <input ref={fileIn} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
        {(step === "pick" || mode === "colar") && (
          <div className="stack" style={{ gap: 8 }}>
            {opt("colar", PASTE, "Colar texto", "Cole um texto em inglês")}
            {opt("pdf", IC.fon, "Enviar PDF", "O texto do PDF vira frases")}
            {opt("fonte", FOLD, "Usar fonte de uma matéria", "Sem copiar: a fonte continua na matéria")}
          </div>
        )}
        {step === "form" && mode === "colar" && (
          <>
            <label className="cm-lbl"><span>Título</span><input className="field" value={title} maxLength={255} placeholder="Ex.: The Little Prince, cap. 1" onChange={(e) => setTitle(e.target.value)} /></label>
            <label className="cm-lbl"><span>Texto</span><textarea className="field en-ta" rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder="Cole aqui o texto em inglês. Se vier com a tradução linha a linha, ela é usada." /></label>
          </>
        )}
        {step === "form" && mode === "pdf" && (
          reading ? (
            <div className="en-file" aria-busy="true"><span className="spin" style={{ display: "inline-flex" }}><Ico d="M12 3a9 9 0 1 0 9 9" s={18} /></span><span>Lendo o PDF...</span></div>
          ) : pdf ? (
            <>
              <div className="en-file"><Ico d={IC.fon} s={18} /><span><b>{pdf.file}</b><br /><span className="mu">{plural(pdf.pages, "página", "páginas")}</span></span><button className="more" aria-label="Trocar arquivo" disabled={orgBusy} onClick={() => fileIn.current?.click()}><Ico d={IC.x} s={16} /></button></div>
              {orgBusy ? (
                <>
                  <div className="en-file" aria-busy="true"><span className="spin" style={{ display: "inline-flex" }}><Ico d="M12 3a9 9 0 1 0 9 9" s={18} /></span><span><b>A IA está organizando o texto...</b><br /><span className="mu">Juntando cada frase com a tradução do arquivo. Leva alguns segundos.</span></span></div>
                  <div className="stack" style={{ gap: 6 }}>{[0, 1, 2].map((i) => <div key={i} className="sk" style={{ height: 44 }} />)}</div>
                </>
              ) : org ? (
                <>
                  <div className="en-found"><Ico d={CHECK} s={16} /><span><b>Organizado pela IA: {plural(org.n, "frase", "frases")}{org.found ? (org.found === org.n ? " com tradução" : `, ${org.found} com tradução`) : ""}</b><br /><span className="mu">Conferido: todas as frases existem no arquivo. Nada foi traduzido pela IA.</span></span></div>
                  <Preview p={org} />
                </>
              ) : (
                <>
                  {orgFail && <div className="en-er" role="alert"><Ico d={BAD} s={16} /><div><b>A IA não conseguiu organizar agora.</b><br /><span className="mu">{orgFail.msg} Você pode adicionar como está e tentar de novo depois.</span></div><button className="btn2" onClick={runOrg}>Tentar de novo</button></div>}
                  {!orgFail && (pdf.suspicious ? (
                    <div className="en-warn"><Ico d={WARN} s={16} /><span><b>O arquivo parece ter tradução, mas não deu para juntar as frases</b><br /><span className="mu">Sem organizar, ficam {plural(pdf.n, "trecho", "trechos")} sem tradução.</span></span></div>
                  ) : pdf.found > 0 ? (
                    <div className="en-found"><Ico d={CHECK} s={16} /><span><b>Organizado: {plural(pdf.n, "frase", "frases")}{pdf.found === pdf.n ? " com tradução" : `, ${pdf.found} com tradução`}</b><br /><span className="mu">A tradução veio do próprio PDF, sem usar a IA.</span></span></div>
                  ) : (
                    <div className="en-found"><Ico d={CHECK} s={16} /><span><b>{plural(pdf.n, "frase", "frases")} em inglês</b><br /><span className="mu">O arquivo não traz tradução. Quando você pedir, a IA traduz e guarda.</span></span></div>
                  ))}
                  <Preview p={pdf} />
                  {pdf.suspicious && !orgFail ? orgBtn(runOrg) : !orgFail && <details className="en-det"><summary>Ficou errado?</summary>{orgBtn(runOrg)}</details>}
                </>
              )}
              <label className="cm-lbl"><span>Título</span><input className="field" value={title} maxLength={255} onChange={(e) => setTitle(e.target.value)} /></label>
            </>
          ) : (
            <div className="stack" style={{ gap: 8 }}>
              {opt("colar", PASTE, "Colar texto", "Cole um texto em inglês")}
              {opt("pdf", IC.fon, "Enviar PDF", "O texto do PDF vira frases")}
              {opt("fonte", FOLD, "Usar fonte de uma matéria", "Sem copiar: a fonte continua na matéria")}
            </div>
          )
        )}
        {step === "form" && mode === "fonte" && (
          groups === null && !err ? (
            <div className="stack" style={{ gap: 8 }} aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="sk" style={{ height: 44 }} />)}</div>
          ) : groups && groups.length === 0 ? (
            <p className="mu" style={{ lineHeight: 1.5 }}>Você ainda não tem fontes em matérias. Cole o texto ou envie um PDF.</p>
          ) : groups && (
            <>
              <p className="mu" style={{ fontSize: 13.5, margin: 0 }}>Escolha as fontes. Elas continuam na matéria, e o Inglês só lê o texto delas.</p>
              <div className="stack en-srcs" style={{ gap: 6 }}>
                {groups.map((g) => (
                  <div key={g.materia} className="stack" style={{ gap: 6 }}>
                    <span className="mono">{g.materia.toUpperCase()}</span>
                    {g.sources.map((s) => (
                      <label key={s.id} className={"en-chk" + (s.used ? " dis" : "")}>
                        <input type="checkbox" disabled={s.used} checked={s.used || pick.includes(s.id)} onChange={(e) => setPick((p) => (e.target.checked ? [...p, s.id] : p.filter((x) => x !== s.id)))} />
                        <span>{s.title}</span><span className="mu">{s.used ? "já no Inglês" : s.english ? "" : "parece português"}</span>
                      </label>
                    ))}
                  </div>
                ))}
              </div>
            </>
          )
        )}
        {fixedCol && <p className="mu ex-into"><Ico d={FOLD} s={13} /><span>Vai entrar no fim da coleção <b>{fixedCol.name}</b>.</span></p>}
        {!fixedCol && step === "form" && (cols.length > 0 || sugName) && (
          <>
            <label className="cm-lbl"><span>Coleção <span className="cm-opt">(opcional)</span></span>
              <select className="field" value={colSel} onChange={(e) => setColSel(e.target.value)}>
                <option value="">Sem coleção</option>
                {cols.map((c) => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
                {colSel.startsWith("new:") && <option value={colSel}>{colSel.slice(4)} (nova)</option>}
              </select>
            </label>
            {sugName && colSel !== sugVal && <p className="ex-sug2"><Ico d={FOLD} s={14} /><span>Sugestão pelo nome da matéria: <b>{sugName}</b></span><button type="button" className="lk" onClick={() => setColSel(sugVal)}>{sugCol ? "Usar" : "Criar e usar"}</button></p>}
          </>
        )}
        {err && <p className="err" role="alert">{err}</p>}
        <div className="cm-btns">
          {onExisting && <button type="button" className="lk ex-exist" onClick={onExisting} disabled={busy}>ou trazer um texto que já existe</button>}
          {step === "form" && mode !== "colar" ? <button className="btn2" onClick={() => { setStep("pick"); setErr(""); }} disabled={busy}>Voltar</button> : <button className="btn2" onClick={onClose} disabled={busy}>Cancelar</button>}
          {step === "form" && <button className="btn" disabled={!can || busy || reading} onClick={create}>{busy ? "Adicionando..." : mode === "fonte" && pick.length > 1 ? `Adicionar ${pick.length} textos` : mode === "fonte" && pick.length === 1 ? "Adicionar 1 texto" : "Adicionar"}</button>}
        </div>
      </div>
    </div>
  );
}

const SPARK = "M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z";
const WARN = "M12 3l9.5 17h-19z M12 10v4 M12 17v.01";
const BAD = "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 8v5 M12 16v.01";

function orgBtn(onClick: () => void) {
  return (
    <button type="button" className="en-orgb" onClick={onClick}>
      <Ico d={SPARK} s={16} /><span><b>Organizar com IA</b><br /><span className="mu">A IA só junta cada frase em inglês com a tradução que está no arquivo. Não traduz. Usa 1 chamada.</span></span>
    </button>
  );
}

/** Prévia: as primeiras frases como vão ficar. */
function Preview({ p }: { p: EnPreview }) {
  if (!p.preview.length) return null;
  const rest = p.n - p.preview.length;
  return (
    <div className="en-pv">
      <span className="mono">COMO VAI FICAR</span>
      <ol>
        {p.preview.map((x, i) => <li key={i}><span className="e" lang="en">{x.en}</span>{x.pt ? <span className="p">{x.pt}</span> : <span className="p no">sem tradução</span>}</li>)}
      </ol>
      {rest > 0 && <span className="mu more">+ {plural(rest, "frase", "frases")}</span>}
    </div>
  );
}


// ---------- coleções ----------
const COLC = ["#7c6cf0", "#2f9e8f", "#d9822b", "#3b82c4", "#d0577a", "#8a9a2b"];
const MIC = "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z M5 11a7 7 0 0 0 14 0 M12 18v3";
const BKM = "M6 3h12v18l-6-4-6 4z";
const CLK = "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7v5l3 2";
const UP = "M12 19V5 M6 11l6-6 6 6";
const DN = "M12 5v14 M6 13l6 6 6-6";

const isFin = (t: EnText) => t.n > 0 && t.seen >= t.n - 1;
const isNew = (t: EnText) => !(t.opened || t.seen > 0 || t.pos > 0);
const pctOf = (t: EnText) => (t.n ? Math.round(((isFin(t) ? t.n : t.pos + (isNew(t) ? 0 : 1)) / t.n) * 100) : 0);
const statusOf = (t: EnText) => (isFin(t) ? "Lido até o fim" : isNew(t) ? "Não começado" : `Frase ${t.pos + 1} de ${t.n}`);
const ctaOf = (t: EnText) => (isFin(t) ? "Ler de novo" : isNew(t) ? "Começar" : "Continuar");
const originOf = (t: EnText) => (t.kind === "fonte" ? (t.materia ? "da matéria " + t.materia : "de uma fonte") : t.kind === "pdf" ? "PDF" : "colado");
function whenOf(t: EnText) {
  if (!t.opened_at) return "nunca aberto";
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(t.opened_at) ? t.opened_at : t.opened_at + "Z");
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const n = Math.round((day(new Date()) - day(d)) / 864e5);
  return n <= 0 ? "hoje" : n === 1 ? "ontem" : n < 30 ? `há ${n} dias` : d.toLocaleDateString("pt-BR");
}
const nextOf = (ts: EnText[]) => ts.find((t) => !isFin(t)) || ts[0];
const openText = (t: EnText) => go("/ingles/texto/" + t.id);

/** revisão de hoje do texto: [faltam (vencidas + erradas esperando os 10 min), feitas hoje] */
const revOf = (t: EnText) => (t as EnText & { rev?: [number, number] }).rev || [0, 0];
const emDia = (t: EnText) => isFin(t) && revOf(t)[0] === 0;
/** O que a barra da coleção mostra: a revisão de hoje (se tem), senão a leitura, senão "Em dia". */
function colState(texts: EnText[]) {
  const pend = texts.reduce((a, t) => a + revOf(t)[0], 0), done = texts.reduce((a, t) => a + revOf(t)[1], 0);
  const fr = texts.reduce((a, t) => a + t.n, 0);
  const rd = texts.reduce((a, t) => a + (isFin(t) ? t.n : t.pos + (isNew(t) ? 0 : 1)), 0);
  const ok = texts.filter(emDia).length;
  if (pend > 0) { const pct = Math.floor((done / (done + pend)) * 100); return { mode: "rev" as const, pct, lbl: "Revisão de hoje · " + pct + "%", pend, ok }; }
  if (texts.some((t) => !isFin(t))) { const pct = fr ? Math.round((rd / fr) * 100) : 0; return { mode: "read" as const, pct, lbl: "Leitura · " + pct + "%", pend, ok }; }
  return { mode: "ok" as const, pct: 100, lbl: texts.length ? "Em dia" : "", pend, ok };
}
const CARDS = "M4 8h12v12H4z M8 4h12v12";

function TextCard({ t, menu }: { t: EnText; menu: { label: string; sub?: string; danger?: boolean; onClick: () => void }[] }) {
  const fin = isFin(t), nw = isNew(t);
  return (
    <div className="panel ex-tc" role="link" tabIndex={0} aria-label={"Abrir " + t.title}
      onClick={(e) => { if (!(e.target as Element).closest(".more, .menu, [data-tip]")) openText(t); }}
      onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) { e.preventDefault(); openText(t); } }}>
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap", gap: 8, alignItems: "flex-start" }}>
        <h2 className="ex-tth">{t.title}</h2>
        <Dots label={"Mais ações de " + t.title} items={menu} />
      </div>
      <p className="mu ex-meta">{originOf(t)} · {plural(t.n, "frase", "frases")}</p>
      <div className="ex-st">
        <span tabIndex={0} data-tip={t.aud_n ? `${t.aud_n} de ${t.n} frases com áudio seu` : "Nenhuma frase com áudio seu (usa a voz automática)"}><Ico d={MIC} s={13} />{t.aud_n}/{t.n}</span>
        <span tabIndex={0} data-tip="Palavras que você guardou deste texto"><Ico d={BKM} s={13} />{plural(t.words_n, "palavra", "palavras")}</span>
        <span><Ico d={CLK} s={13} />{whenOf(t)}</span>
      </div>
      <div className="en-pg"><i style={{ width: pctOf(t) + "%" }} /></div>
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap", gap: 8 }}>
        <span className="mu" style={{ fontSize: 12 }}>{statusOf(t)}</span>
        <span className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
          {revOf(t)[0] > 0 ? <span className="badge en-dueb">{revOf(t)[0]} para revisar</span> : fin ? <span className="badge okt">Em dia</span> : nw && <span className="badge">Novo</span>}
          <span className="ex-go">{ctaOf(t)} ›</span>
        </span>
      </div>
    </div>
  );
}

function ColCard({ c, texts, onRen, onDel, onAdd }: { c: EnCollection; texts: EnText[]; onRen: () => void; onDel: () => void; onAdd: () => void }) {
  const st = colState(texts);
  const nx = nextOf(texts);
  const open = () => go("/ingles/colecao/" + c.id);
  return (
    <div className="panel ex-cc">
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap", gap: 8, alignItems: "flex-start" }}>
        <button type="button" className="ex-tt ex-cth" onClick={open}><span className="ex-cic" style={{ background: COLC[c.color % COLC.length] }}><Ico d={FOLD} s={18} /></span>
          <span style={{ minWidth: 0 }}><h2>{c.name}</h2><span className="mu ex-meta">{plural(texts.length, "texto", "textos")} · {st.ok} em dia</span></span></button>
        <Dots label={"Mais ações de " + c.name} items={[{ label: "Abrir coleção", onClick: open }, { label: "Renomear...", onClick: onRen }, { label: "Apagar coleção...", sub: "os textos não são apagados", danger: true, onClick: onDel }]} />
      </div>
      <ColBar st={st} />
      <p className="ex-next">{!texts.length ? "Sem textos ainda" : st.mode === "rev" ? `${st.pend === 1 ? "Falta" : "Faltam"} ${plural(st.pend, "frase", "frases")} para revisar hoje` : st.mode === "read" && nx ? `Próximo: ${nx.title} · ${statusOf(nx)}` : "Tudo lido e revisado."}</p>
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap", gap: 8 }}>
        <button type="button" className="lk" onClick={open}>{texts.length ? `Ver os ${texts.length} textos` : "Abrir"}</button>
        {st.mode === "rev"
          ? <button type="button" className="btn ex-cont" onClick={() => go("/ingles/revisar/c/" + c.id)}>Revisar · {st.pend}</button>
          : <button type="button" className="btn ex-cont" onClick={() => (nx ? openText(nx) : onAdd())}>{nx ? ctaOf(nx) : "Adicionar textos"} ›</button>}
      </div>
    </div>
  );
}

/** Barra da coleção: revisão de hoje em %, leitura em %, ou cheia e verde quando está tudo em dia. */
function ColBar({ st, big }: { st: ReturnType<typeof colState>; big?: boolean }) {
  return (
    <div className="ex-cb">
      <div className={"en-pg ex-cbp" + (big ? " big" : "") + (st.mode === "ok" ? " ok" : "")} role="progressbar" aria-valuenow={st.pct} aria-valuemin={0} aria-valuemax={100} aria-label={st.lbl}><i style={{ width: st.pct + "%" }} /></div>
      {st.lbl && <span className={"ex-cbl" + (st.mode === "ok" ? " ok" : "")}>{st.mode === "ok" && <Ico d={CHECK} s={12} />}{st.lbl}</span>}
    </div>
  );
}

function ColPage({ c, texts, menu, onAdd, onRen, onDel, onOrder, ctab, setCtab, audN, audPane, bookPane, audPlay, onAddAud, audDl, audDim }: { audDl: ReactNode; audDim: boolean; audPlay: (() => void) | null; onAddAud: () => void; c: EnCollection; texts: EnText[]; menu: (t: EnText) => { label: string; sub?: string; danger?: boolean; onClick: () => void }[]; onAdd: () => void; onRen: () => void; onDel: () => void; onOrder: (ids: number[]) => void; ctab: "t" | "a" | "b"; setCtab: (t: "t" | "a" | "b") => void; audN: number; audPane: ReactNode; bookPane: ReactNode }) {
  const st = colState(texts);
  const nx = nextOf(texts);
  const swap = (i: number, d: number) => { const ids = texts.map((t) => t.id); const j = i + d; if (j < 0 || j >= ids.length) return; [ids[i], ids[j]] = [ids[j], ids[i]]; onOrder(ids); };
  return (
    <div className="stack" style={{ gap: 14 }}>
      <button type="button" className="lk ex-bk" onClick={() => go("/ingles")}><Ico d={IC.chL} s={16} />Inglês</button>
      <div className="cm-top">
        <div className="row" style={{ gap: 10, flexWrap: "nowrap", minWidth: 0 }}>
          <span className="ex-cic big" style={{ background: COLC[c.color % COLC.length] }}><Ico d={FOLD} s={22} /></span>
          <div style={{ minWidth: 0 }}>
            <div className="row" style={{ gap: 4, flexWrap: "nowrap", alignItems: "center", minWidth: 0 }}>
              <h1 className="en-h1" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>{c.name}</h1>
              <ColInfo ctab={ctab} />
            </div>
            <p className="mu ex-sub">{plural(texts.length, "texto", "textos")} · {st.ok} em dia</p>
          </div>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: "nowrap", flex: "0 0 auto" }}>
          {ctab !== "b" && <button className="btn en-add" aria-label={ctab === "a" ? "Adicionar áudio" : "Adicionar textos"} onClick={ctab === "a" ? onAddAud : onAdd}><Ico d={IC.plus} s={16} /><span className="cm-bl">{ctab === "a" ? "Áudio" : "Texto"}</span></button>}
          <Dots label={"Mais ações de " + c.name} items={[{ label: "Renomear...", onClick: onRen }, { label: "Apagar coleção...", sub: "os textos não são apagados", danger: true, onClick: onDel }]} />
        </div>
      </div>
      {ctab !== "b" && <ColBar st={st} big />}
      {ctab !== "b" && nx && <p className="ex-next">{st.mode === "rev" ? `${st.pend === 1 ? "Falta" : "Faltam"} ${plural(st.pend, "frase", "frases")} para revisar hoje` : st.mode === "read" ? `Próximo: ${nx.title} · ${statusOf(nx)}` : "Tudo lido e revisado."}</p>}
      <div className="ex-cbar">
      <div className="tabs ex-ctabs" role="tablist" aria-label="Conteúdo da coleção">
        <button role="tab" aria-selected={ctab === "t"} className={ctab === "t" ? "on" : ""} onClick={() => setCtab("t")}>Textos · {texts.length}</button>
        <button role="tab" aria-selected={ctab === "a"} className={ctab === "a" ? "on" : ""} onClick={() => setCtab("a")}>Áudios · {audN}</button>
        <button role="tab" aria-selected={ctab === "b"} className={ctab === "b" ? "on" : ""} onClick={() => setCtab("b")}>Só inglês</button>
      </div>
      {ctab === "t" && nx && (st.mode === "rev"
        ? <button type="button" className="btn ex-cont" onClick={() => go("/ingles/revisar/c/" + c.id)}>Revisar · {st.pend}</button>
        : <button type="button" className="btn ex-cont" onClick={() => openText(nx)}>{ctaOf(nx)} ›</button>)}
      {ctab === "a" && <div className="dlrow"><button type="button" className={"btn ex-cont" + (audDim ? " dimx" : "")} disabled={!audPlay} onClick={() => audPlay && audPlay()}><Ico d={PLAY} s={15} />Ouvir tudo</button>{audN > 0 && audDl}</div>}
      </div>
      {ctab === "b" ? bookPane : ctab === "a" ? audPane : <>
      {texts.length === 0 ? <p className="mu ex-empty">Nenhum texto aqui ainda. Toque em + Texto, no topo.</p> : (
        <div className="ex-ol" role="list">
          {texts.map((t, i) => (
            <div key={t.id} className="ex-li" role="listitem">
              <span className="ex-ln">{i + 1}</span>
              <button type="button" className="ex-lt" onClick={() => openText(t)}>
                <span className="ex-ltt">{t.title}{revOf(t)[0] > 0 ? <span className="badge en-dueb">{revOf(t)[0]} para revisar</span> : emDia(t) ? <span className="badge okt"><Ico d={CHECK} s={12} />Em dia</span> : nx && nx.id === t.id && <span className="badge ex-nb">Próximo</span>}</span>
                <span className="mu ex-meta">{plural(t.n, "frase", "frases")} · {statusOf(t)} · <Ico d={MIC} s={11} /> {t.aud_n}/{t.n}</span>
                {!isFin(t) && <span className="en-pg"><i style={{ width: pctOf(t) + "%" }} /></span>}
              </button>
              <span className="ex-ord">
                <button type="button" className="more" aria-label={`Subir ${t.title}`} disabled={i === 0} onClick={() => swap(i, -1)}><Ico d={UP} s={15} /></button>
                <button type="button" className="more" aria-label={`Descer ${t.title}`} disabled={i === texts.length - 1} onClick={() => swap(i, 1)}><Ico d={DN} s={15} /></button>
              </span>
              <Dots label={"Mais ações de " + t.title} items={menu(t)} />
            </div>
          ))}
        </div>
      )}
      <p className="mu ex-tip">Use ↑ ↓ para pôr os textos na ordem das lições. O botão de continuar abre sempre o próximo que você ainda não terminou.</p>
      </>}
    </div>
  );
}

/** ⓘ ao lado do título da coleção: explica as três abas. */
function ColInfo({ ctab }: { ctab: "t" | "a" | "b" }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const h = (ev: PointerEvent) => { if (!(ev.target as Element).closest(".lv-info, .infob")) setOpen(false); };
    const k = (ev: KeyboardEvent) => { if (ev.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", h);
    window.addEventListener("keydown", k);
    return () => { document.removeEventListener("pointerdown", h); window.removeEventListener("keydown", k); };
  }, [open]);
  return (
    <span className="ex-mw">
      <button type="button" className="infob" aria-label="Como funciona a coleção" aria-expanded={open} onClick={() => setOpen(!open)}><Ico d={IC.info} s={20} /></button>
      {open && (
        <div className="menu ex-menu lv-info" role="dialog">
          <p style={{ margin: 0 }}><b>Textos</b> · o Continuar abre o próximo texto no Estudar, frase por frase.</p>
          <p style={{ margin: 0 }}><b>Áudios</b> · as lições em áudio da coleção, com o tocador embaixo.</p>
          <p style={{ margin: 0 }}><b>Só inglês</b> · a coleção inteira como um livro, só em inglês, em rolagem ou em páginas. Para ver significados, ligue a tradução em Aa: aí dá para tocar numa palavra ou arrastar sobre um trecho. O que já foi traduzido é reaproveitado, sem pedir de novo.</p>
          {ctab === "b" && <p className="mu" style={{ margin: 0 }}>Os textos sem parágrafos marcados foram organizados sozinhos.</p>}
        </div>
      )}
    </span>
  );
}

const natural = (a: EnText, b: EnText) => a.title.localeCompare(b.title, "pt-BR", { numeric: true, sensitivity: "base" });
function Pick({ list, pick, setPick }: { list: EnText[]; pick: number[]; setPick: (p: number[]) => void }) {
  return (
    <div className="ex-pick">
      {[...list].sort(natural).map((t) => (
        <label key={t.id} className="ex-pk">
          <input type="checkbox" checked={pick.includes(t.id)} onChange={(e) => setPick(e.target.checked ? [...pick, t.id] : pick.filter((x) => x !== t.id))} />
          <span><b>{t.title}</b><span className="mu">{originOf(t)} · {plural(t.n, "frase", "frases")}</span></span>
        </label>
      ))}
    </div>
  );
}

function NewCol({ loose, onClose, onDone }: { loose: EnText[]; onClose: () => void; onDone: (c: EnCollection) => void }) {
  const [name, setName] = useState("");
  const [pick, setPick] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEsc(onClose, busy);
  const go_ = async () => { setBusy(true); setErr(""); try { onDone(await api.enColCreate(name.trim(), pick)); } catch (e) { setErr((e as Error).message); setBusy(false); } };
  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="dialog cm-dlg panel stack" role="dialog" aria-modal="true" aria-label="Nova coleção" onClick={(e) => e.stopPropagation()}>
        <h2>Nova coleção</h2>
        <label className="cm-lbl"><span>Nome</span><input className="field" autoFocus value={name} maxLength={120} placeholder="Ex.: Jack Hannaford" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && name.trim() && !busy) go_(); }} /></label>
        {loose.length > 0 && <div className="cm-lbl"><span>Já colocar estes textos <span className="cm-opt">(opcional)</span></span><Pick list={loose} pick={pick} setPick={setPick} /></div>}
        {err && <p className="err" role="alert">{err}</p>}
        <div className="cm-btns"><button className="btn2" onClick={onClose} disabled={busy}>Cancelar</button><button className="btn" disabled={!name.trim() || busy} onClick={go_}>{busy ? "Criando..." : pick.length ? `Criar com ${plural(pick.length, "texto", "textos")}` : "Criar coleção"}</button></div>
      </div>
    </div>
  );
}

/** Trazer para a coleção textos que já existem (soltos ou de outra coleção). Eles saem de onde estão. */
function AddToCol({ c, others, cols, onNew, onClose, onDone }: { c: EnCollection; others: EnText[]; cols: EnCollection[]; onNew: () => void; onClose: () => void; onDone: (n: number) => void }) {
  const [pick, setPick] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEsc(onClose, busy);
  const go_ = async () => {
    setBusy(true); setErr("");
    try { for (const id of pick) await api.enPatch(id, { collection_id: c.id }); onDone(pick.length); } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  const where = (t: EnText) => (t.collection_id ? "Na coleção " + (cols.find((x) => x.id === t.collection_id)?.name || "") : "Fora de coleção");
  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="dialog cm-dlg panel stack" role="dialog" aria-modal="true" aria-label={"Trazer para " + c.name} onClick={(e) => e.stopPropagation()}>
        <h2>Trazer para {c.name}</h2>
        {others.length ? <>
          <p className="mu" style={{ margin: 0, fontSize: 13.5 }}>Escolha os textos que vão para esta coleção. Eles saem de onde estão agora.</p>
          <div className="ex-pick">
            {[...others].sort(natural).map((t) => (
              <label key={t.id} className="ex-pk">
                <input type="checkbox" checked={pick.includes(t.id)} onChange={(e) => setPick(e.target.checked ? [...pick, t.id] : pick.filter((x) => x !== t.id))} />
                <span><b>{t.title}</b><span className="mu">{where(t)} · {plural(t.n, "frase", "frases")}</span></span>
              </label>
            ))}
          </div>
        </> : <p className="mu">Todos os seus textos já estão nesta coleção.</p>}
        {err && <p className="err" role="alert">{err}</p>}
        <div className="cm-btns">
          <button type="button" className="lk ex-exist" onClick={onNew} disabled={busy}>Criar um texto novo</button>
          <button className="btn2" onClick={onClose} disabled={busy}>Cancelar</button>
          <button className="btn" disabled={!pick.length || busy} onClick={go_}>{busy ? "Trazendo..." : pick.length ? `Trazer ${pick.length === 1 ? "1 texto" : pick.length + " textos"}` : "Trazer"}</button>
        </div>
      </div>
    </div>
  );
}

function MoveDlg({ t, cols, onClose, onPick }: { t: EnText; cols: EnCollection[]; onClose: () => void; onPick: (cid: number, name?: string) => void }) {
  const opts = cols.filter((c) => c.id !== t.collection_id);
  const [to, setTo] = useState<number | "new">(opts.length ? opts[0].id : t.collection_id ? 0 : "new");
  const [name, setName] = useState("");
  useEsc(onClose);
  const ok = to !== "new" || !!name.trim();
  return (
    <div className="overlay" onClick={onClose}>
      <div className="dialog cm-dlg panel stack" role="dialog" aria-modal="true" aria-label="Mover texto" onClick={(e) => e.stopPropagation()}>
        <h2>Mover “{t.title}”</h2>
        <div className="ex-pick" role="radiogroup">
          {opts.map((c) => <label key={c.id} className="ex-pk"><input type="radio" name="mv" checked={to === c.id} onChange={() => setTo(c.id)} /><span><b>{c.name}</b></span></label>)}
          {t.collection_id && <label className="ex-pk"><input type="radio" name="mv" checked={to === 0} onChange={() => setTo(0)} /><span><b>Sem coleção</b><span className="mu">fica solto no Inglês</span></span></label>}
          <label className="ex-pk"><input type="radio" name="mv" checked={to === "new"} onChange={() => setTo("new")} /><span><b>Nova coleção</b>{to === "new" && <input className="field ex-in" autoFocus value={name} maxLength={120} placeholder="Nome da coleção" onChange={(e) => setName(e.target.value)} />}</span></label>
        </div>
        <div className="cm-btns"><button className="btn2" onClick={onClose}>Cancelar</button><button className="btn" disabled={!ok} onClick={() => (to === "new" ? onPick(0, name.trim()) : onPick(to))}>Mover</button></div>
      </div>
    </div>
  );
}

function RenameCol({ c, onClose, onDone }: { c: EnCollection; onClose: () => void; onDone: (c: EnCollection) => void }) {
  const [v, setV] = useState(c.name);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEsc(onClose, busy);
  const save = async () => { setBusy(true); setErr(""); try { onDone(await api.enColPatch(c.id, { name: v.trim() })); } catch (e) { setErr((e as Error).message); setBusy(false); } };
  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="dialog cm-dlg panel stack" role="dialog" aria-modal="true" aria-label="Renomear coleção" onClick={(e) => e.stopPropagation()}>
        <h2>Renomear coleção</h2>
        <label className="cm-lbl"><span>Nome</span><input className="field" autoFocus value={v} maxLength={120} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && v.trim() && !busy) save(); }} /></label>
        {err && <p className="err" role="alert">{err}</p>}
        <div className="cm-btns"><button className="btn2" onClick={onClose} disabled={busy}>Cancelar</button><button className="btn" disabled={!v.trim() || busy} onClick={save}>{busy ? "Salvando..." : "Salvar"}</button></div>
      </div>
    </div>
  );
}

function OrigBadge({ o }: { o?: string }) {
  return o === "expressao" ? <span className="badge xp">Expressão</span> : <span className="badge">{o === "manual" ? "Manual" : "Do texto"}</span>;
}
