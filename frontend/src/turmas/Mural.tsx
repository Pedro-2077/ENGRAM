import { isSaved, turmaKey } from "../downloads";
import { useNet } from "../offline";
import { DlMark } from "../DlButton";
import { useEffect, useRef, useState } from "react";
import { api, TPost, TWho } from "../api";
import { Confirm, Dots, Ico } from "../components";
import { useMe } from "../profile/me";
import { DueChip } from "./Tarefa";
import { ItemIcon, ROLE_LABEL, TAv, TI, when } from "./shared";

const Badge = ({ w }: { w: TWho }) => (w.role === "dono" || w.role === "lider" ? <span className="badge lead">{w.label || ROLE_LABEL[w.role]}</span> : null);

/** Mural da turma: avisos dos líderes (linha do tempo) e comentários de todo mundo. */
export function Mural({ tid, lead, say, openItem }: { tid: number; lead: boolean; say: (m: string) => void; openItem: (id: number) => void }) {
  const { me } = useMe();
  useNet();
  const [posts, setPosts] = useState<TPost[] | null>(null);
  const [err, setErr] = useState("");
  const [comp, setComp] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<Record<number, boolean>>({});
  const [cd, setCd] = useState<Record<number, string>>({});
  const [sending, setSending] = useState<number | null>(null);
  const [del, setDel] = useState<TPost | null>(null);
  const first = useRef(true);

  const apply = (l: TPost[]) => {
    setPosts(l); setErr("");
    if (first.current) { first.current = false; if (l[0] && l[0].comments.length) setOpen({ [l[0].id]: true }); }
  };
  useEffect(() => { first.current = true; setPosts(null); api.turmaPosts(tid).then(apply).catch((e) => setErr((e as Error).message)); }, [tid]);
  useEffect(() => { // comentários novos de outras pessoas aparecem sozinhos
    const h = window.setInterval(() => { if (!document.hidden) api.turmaPosts(tid).then((l) => setPosts(l)).catch(() => {}); }, 30000);
    return () => window.clearInterval(h);
  }, [tid]);

  const publish = async () => {
    const tx = draft.trim();
    if (!tx || busy) return;
    setBusy(true);
    try { apply(await api.turmaPost(tid, tx)); setDraft(""); setComp(false); say("Aviso publicado para a turma"); } catch (e) { say((e as Error).message); }
    setBusy(false);
  };
  const send = async (p: TPost) => {
    const tx = (cd[p.id] || "").trim();
    if (!tx || sending !== null) return;
    setSending(p.id);
    try { apply(await api.turmaComment(tid, p.id, tx)); setCd((c) => ({ ...c, [p.id]: "" })); setOpen((o) => ({ ...o, [p.id]: true })); } catch (e) { say((e as Error).message); }
    setSending(null);
  };
  const remove = async () => {
    if (!del) return;
    setBusy(true);
    try { apply(await api.turmaPostDelete(tid, del.id)); say("Aviso apagado"); } catch (e) { say((e as Error).message); }
    setBusy(false); setDel(null);
  };

  if (err && !posts) return <p className="err" role="alert">{err}</p>;
  if (!posts) return <p className="mu ex-empty" role="status">Carregando o mural...</p>;

  return (
    <div className="stack tm-feed">
      {lead && me && (
        <div className="panel tm-comp">
          {!comp
            ? <button type="button" className="tm-compb" onClick={() => setComp(true)}><TAv a={me.avatar} name={me.name} /><span>Escreva um aviso para a turma</span></button>
            : <>
              <div className="row" style={{ gap: 12, flexWrap: "nowrap", alignItems: "flex-start" }}>
                <TAv a={me.avatar} name={me.name} />
                <textarea className="field" rows={3} autoFocus maxLength={2000} placeholder="Escreva um aviso para a turma" aria-label="Aviso para a turma" value={draft} onChange={(e) => setDraft(e.target.value)} />
              </div>
              <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
                <button type="button" className="btn2" disabled={busy} onClick={() => { setComp(false); setDraft(""); }}>Cancelar</button>
                <button type="button" className="btn" disabled={!draft.trim() || busy} onClick={publish}>{busy ? "Publicando..." : "Publicar"}</button>
              </div>
            </>}
        </div>
      )}

      {posts.map((p) => {
        const n = p.comments.length;
        const op = !!open[p.id];
        return (
          <article className="panel tm-post" key={p.id}>
            <div className="tm-ph">
              <TAv a={p.who.avatar} name={p.who.name} />
              <span style={{ minWidth: 0, flex: 1 }}><b>{p.who.name}</b> <Badge w={p.who} />{p.ref && <span className="mu">{p.ref.kind === "atv" ? " postou uma atividade" : " adicionou um material"}</span>}<br /><span className="mu" style={{ fontSize: 12.5 }}>{when(p.at)}</span></span>
              {p.mine && <Dots label="Mais ações do aviso" items={[{ label: "Apagar do mural", danger: true, onClick: () => setDel(p) }]} />}
            </div>
            {p.text && <p className="tm-ptx">{p.text}</p>}
            {p.ref && (
              <button type="button" className="tm-ref" onClick={() => openItem(p.ref!.id)}>
                <ItemIcon type={p.ref.type} /><span className="tm-rt"><b>{p.ref.title}</b>{p.ref.kind === "atv" ? <DueChip due={p.ref.due} /> : <span className="mu">{p.ref.meta}{isSaved(turmaKey(p.ref.id)) && <DlMark m="ok" />}</span>}</span>
              </button>
            )}
            <div className="tm-cm">
              {n > 0 && <button type="button" className="lk tm-cmt" aria-expanded={op} onClick={() => setOpen((o) => ({ ...o, [p.id]: !op }))}><Ico d={TI.people} s={15} />{op ? "Esconder comentários" : n === 1 ? "1 comentário para a turma" : n + " comentários para a turma"}</button>}
              {op && p.comments.map((k) => (
                <div className="tm-ci" key={k.id}>
                  <TAv a={k.who.avatar} name={k.who.name} cls="sm" />
                  <span><b>{k.who.name}</b> <span className="mu" style={{ fontSize: 12 }}>{when(k.at)}</span><br /><span className="tm-ctx">{k.text}</span></span>
                </div>
              ))}
              {me && (
                <div className="tm-cin">
                  <TAv a={me.avatar} name={me.name} cls="sm" />
                  <input className="field" placeholder="Adicionar comentário para a turma" aria-label="Adicionar comentário" maxLength={1000} value={cd[p.id] || ""}
                    onChange={(e) => setCd((c) => ({ ...c, [p.id]: e.target.value }))} onKeyDown={(e) => { if (e.key === "Enter") send(p); }} />
                  <button type="button" className="more" aria-label="Enviar comentário" disabled={!(cd[p.id] || "").trim() || sending !== null} onClick={() => send(p)}><Ico d={TI.send} s={18} /></button>
                </div>
              )}
            </div>
          </article>
        );
      })}
      {posts.length === 0 && <p className="mu ex-empty">Nada no mural ainda.{lead ? "" : " Os avisos dos líderes aparecem aqui."}</p>}

      {del && <Confirm title="Apagar este aviso?" body="O aviso e os comentários dele somem do mural para toda a turma." cta="Apagar aviso" busy={busy} onCancel={() => !busy && setDel(null)} onConfirm={remove} />}
    </div>
  );
}
