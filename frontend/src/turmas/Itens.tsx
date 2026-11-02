import { useEffect, useRef, useState } from "react";
import { api, LinkPreview, TItem, TItemDetail, uploadTurmaFile } from "../api";
import { Confirm, Dots, Ico } from "../components";
import { ITEM_UI, ItemIcon, TI, useEsc, when } from "./shared";

const MAX_MB = 25;
const ACCEPT = ".pdf,.png,.jpg,.jpeg,.gif,.webp,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.mp3,.m4a,.wav,.ogg,.webm";
const LINK_OK = /^https?:\/\/\S+\.\S+/;
const bytes = (n: number) => (n < 1024 ? n + " B" : n < 1048576 ? Math.round(n / 1024) + " KB" : (n / 1048576).toFixed(1).replace(".", ",") + " MB");

/** Abre um material em outra aba. A aba é aberta já no clique (senão o navegador bloqueia) e recebe o endereço depois. */
function openItem(tid: number, iid: number, fail: (m: string) => void) {
  const w = window.open("about:blank", "_blank");
  if (w) w.opener = null;
  api.turmaItemOpen(tid, iid).then((r) => { if (w) w.location.href = r.url; else window.location.href = r.url; })
    .catch((e) => { w?.close(); fail((e as Error).message); });
}

/** Aba Atividades (parte 3: só materiais). `sel` é o material aberto, vindo do mural ou de um clique na lista. */
export function Itens({ tid, lead, owner, sel, setSel, reload, say }: {
  tid: number; lead: boolean; owner: boolean; sel: number | null; setSel: (id: number | null) => void; reload: number; say: (m: string) => void;
}) {
  const [items, setItems] = useState<TItem[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { api.turmaItems(tid).then((l) => { setItems(l); setErr(""); }).catch((e) => setErr((e as Error).message)); }, [tid, reload, sel]);

  if (sel !== null) return <Detalhe tid={tid} iid={sel} lead={lead} owner={owner} back={() => setSel(null)} say={say} />;
  if (err && !items) return <p className="err" role="alert">{err}</p>;
  if (!items) return <p className="mu ex-empty" role="status">Carregando os materiais...</p>;
  return (
    <div className="stack" style={{ gap: 12 }}>
      {items.length > 0 && (
        <div className="ex-ol" role="list">
          {items.map((x) => (
            <div className="ex-li tm-it" role="listitem" key={x.id}>
              <button type="button" className="tm-itb" onClick={() => setSel(x.id)}>
                <ItemIcon type={x.type} />
                <span className="ex-lt" style={{ cursor: "pointer" }}><span className="ex-ltt">{x.title}</span><span className="mu ex-meta">{x.meta} · {when(x.at)}</span></span>
                <span className="tm-st">{ITEM_UI[x.type]?.label}</span>
              </button>
            </div>
          ))}
        </div>
      )}
      {items.length === 0 && <p className="mu ex-empty">Nada aqui ainda.{lead ? " Use o + para adicionar um arquivo ou link." : " Os materiais dos líderes aparecem aqui."}</p>}
    </div>
  );
}

// ---------- detalhe ----------
function Detalhe({ tid, iid, lead, owner, back, say }: { tid: number; iid: number; lead: boolean; owner: boolean; back: () => void; say: (m: string) => void }) {
  const [d, setD] = useState<TItemDetail | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false);
  useEffect(() => { setD(null); setErr(""); api.turmaItem(tid, iid).then(setD).catch((e) => setErr((e as Error).message)); }, [tid, iid]);

  const backBtn = <button type="button" className="lk ex-bk" onClick={back}><Ico d={TI.back} s={16} />Atividades</button>;
  if (err) return <div className="tm-det">{backBtn}<p className="err" role="alert">{err}</p></div>;
  if (!d) return <div className="tm-det">{backBtn}<p className="mu ex-empty" role="status">Carregando...</p></div>;

  const canRemove = lead && (d.mine || owner);
  const study = async () => {
    setBusy(true);
    try { const r = await api.turmaItemStudy(tid, d.id); say("PDF colocado na matéria “" + r.materia + "” como fonte"); } catch (e) { say((e as Error).message); }
    setBusy(false);
  };
  const remove = async () => {
    setBusy(true);
    try { await api.turmaItemDelete(tid, d.id); say("Material tirado da turma"); back(); } catch (e) { say((e as Error).message); setBusy(false); setAsk(false); }
  };
  const open = () => openItem(tid, d.id, say);

  return (
    <div className="tm-det">
      {backBtn}
      <div className="tm-dh">
        <ItemIcon type={d.type} big />
        <div><h2 className="tm-dt">{d.title}</h2><p className="mu tm-dm">{ITEM_UI[d.type]?.label} · por {d.who.name}{d.mine ? " (você)" : ""} · {when(d.at)}</p></div>
        {canRemove && <Dots label="Mais ações do material" items={[{ label: "Tirar da turma...", danger: true, onClick: () => setAsk(true) }]} />}
      </div>

      {d.type === "link" ? (
        <button type="button" className="tm-lnk" onClick={open}>
          <span className={"tm-lth" + (d.video ? " video" : "")}><Ico d={d.video ? TI.play : ITEM_UI.link.d} s={26} /></span>
          <span><b>{d.title}</b><span className="mu">{d.domain}{d.video ? " · vídeo" : ""}</span></span>
        </button>
      ) : (
        <div className="panel tm-file">
          <div className="tm-att"><Ico d={ITEM_UI[d.type]?.d || ITEM_UI.pdf.d} s={16} /><span>{d.name} · {bytes(d.size || 0)}</span></div>
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <button type="button" className={d.type === "pdf" ? "btn2" : "btn"} onClick={open}>{["pdf", "img", "aud"].includes(d.type) ? "Abrir" : "Baixar"}</button>
            {d.type === "pdf" && <button type="button" className="btn" disabled={busy} onClick={study}><Ico d={TI.book} s={15} /> {busy ? "Colocando..." : "Estudar com o Engram"}</button>}
          </div>
          {d.type === "pdf" && <p className="mu tm-small">“Estudar com o Engram” põe o PDF numa matéria sua: aí dá para gerar resumo, cartões e questões.</p>}
        </div>
      )}

      {ask && <Confirm title={"Tirar “" + d.title + "” da turma?"} body="A turma deixa de ver este material e o cartão dele some do mural. Quem já abriu ou estudou o PDF guarda o que fez na própria matéria."
        cta="Tirar da turma" busy={busy} onCancel={() => !busy && setAsk(false)} onConfirm={remove} />}
    </div>
  );
}

// ---------- adicionar material ----------
export function AddMaterial({ tid, onClose, onDone }: { tid: number; onClose: () => void; onDone: (n: number) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [link, setLink] = useState("");
  const [prev, setPrev] = useState<LinkPreview | null>(null);
  const [prevBusy, setPrevBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [pct, setPct] = useState(0);
  const [err, setErr] = useState("");
  const pick = useRef<HTMLInputElement>(null);
  useEsc(onClose, busy);

  const lk = link.trim();
  const linkOk = LINK_OK.test(lk);
  useEffect(() => {
    setPrev(null);
    if (!linkOk) { setPrevBusy(false); return; }
    let live = true;
    setPrevBusy(true);
    const h = window.setTimeout(() => {
      api.turmaLinkPreview(lk).then((p) => { if (live) { setPrev(p); setPrevBusy(false); } }).catch(() => { if (live) setPrevBusy(false); });
    }, 500);
    return () => { live = false; window.clearTimeout(h); };
  }, [lk, linkOk]);

  const onFile = (f: File | undefined) => {
    if (!f) return;
    if (f.size > MAX_MB * 1048576) { setErr("O arquivo passa do limite de " + MAX_MB + " MB."); return; }
    setErr(""); setFile(f);
  };
  const none = !file && !linkOk;
  const add = async () => {
    setBusy(true); setErr(""); setPct(0);
    let n = 0;
    try {
      if (file) { await uploadTurmaFile(tid, file, msg, setPct); n++; }
      if (linkOk) { await api.turmaItemLink(tid, { url: lk, title: prev?.title || "", message: n ? "" : msg }); n++; }
      onDone(n);
    } catch (e) { setErr((e as Error).message); setBusy(false); if (n) onDone(n); }
  };

  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="dialog panel stack tm-dlg" role="dialog" aria-modal="true" aria-label="Adicionar material" onClick={(e) => e.stopPropagation()}>
        <h2>Adicionar material</h2>
        {!file
          ? <button type="button" className="tm-drop" onClick={() => pick.current?.click()} disabled={busy}><Ico d={TI.upload} s={22} /><b>Escolher arquivo</b><span className="mu">PDF, imagem, Word, PowerPoint, planilha ou áudio · até {MAX_MB} MB</span></button>
          : <div className="tm-att"><Ico d={TI.upload} s={16} /><span>{file.name} · {bytes(file.size)}</span><button type="button" className="more" aria-label="Tirar arquivo" disabled={busy} onClick={() => setFile(null)}><Ico d={TI.x} s={14} /></button></div>}
        <input ref={pick} type="file" accept={ACCEPT} hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
        <label className="cm-lbl"><span>Ou cole um link</span><input className="field" placeholder="https://..." value={link} disabled={busy} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => setLink(e.target.value)} /></label>
        {linkOk && (prevBusy ? <p className="mu tm-small" role="status">Buscando a prévia do link...</p> : prev && (
          <div className="tm-lnk sm"><span className={"tm-lth" + (prev.video ? " video" : "")}><Ico d={prev.video ? TI.play : ITEM_UI.link.d} s={18} /></span><span><b>{prev.title}</b><span className="mu">{prev.domain}{prev.video ? " · vídeo" : ""}</span></span></div>
        ))}
        <label className="cm-lbl"><span>Mensagem no mural <span className="cm-opt">(opcional)</span></span><input className="field" placeholder="Ex.: comecem por aqui" maxLength={2000} value={msg} disabled={busy} onChange={(e) => setMsg(e.target.value)} /></label>
        <p className="mu tm-small">Todo mundo da turma pode abrir o material. Ele aparece no mural.</p>
        {busy && file && <div className="en-pg" aria-label="Enviando"><i style={{ width: Math.round(pct * 100) + "%" }} /></div>}
        {err && <p className="err" role="alert">{err}</p>}
        <div className="cm-btns"><button type="button" className="btn2" onClick={onClose} disabled={busy}>Cancelar</button><button type="button" className="btn" disabled={none || busy} onClick={add}>{busy ? "Enviando..." : "Adicionar"}</button></div>
      </div>
    </div>
  );
}

