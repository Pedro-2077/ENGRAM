import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { api, Avatar as AvatarT, FoundUser, Friend, ItemType, TStatus, TurmaInvite, TurmaKind, TurmaRole } from "../api";
import { Dots, Ico } from "../components";
import { Avatar } from "../profile/Avatar";
import { PATS } from "./pats";

export const TCOLORS = ["#7c6cf0", "#2f9e8f", "#d9822b", "#3b82c4", "#d0577a", "#8a9a2b"];
export const KINDS: { id: TurmaKind; label: string }[] = [
  { id: "materia", label: "Matéria" }, { id: "curso", label: "Curso" }, { id: "idioma", label: "Idioma" }, { id: "outro", label: "Outro" },
];
export const KIND_LABEL: Record<TurmaKind, string> = { materia: "Matéria", curso: "Curso", idioma: "Idioma", outro: "Outro" };
export const ROLE_LABEL: Record<TurmaRole, string> = { dono: "Dono", lider: "Líder", membro: "Membro" };

export const TI = {
  people: "M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1 M9.5 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z M21 19v-1a4 4 0 0 0-3-3.9 M15.5 3.1a3.5 3.5 0 0 1 0 6.8",
  plus: "M12 5v14 M5 12h14",
  x: "M6 6l12 12 M18 6L6 18",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 11v5.5 M12 7.6v.4",
  back: "M15 18l-6-6 6-6",
  check: "M5 12.5l4.5 4.5L19 7.5",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z M20 20l-3.5-3.5",
  key: "M14 10a4 4 0 1 0-3.5 4L12 15.5h2v2h2v2h3v-3l-5.5-5.5z",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  copy: "M9 9h10v10H9z M5 15V5h10",
  screen: "M3 5h18v11H3z M8 20h8 M12 16v4",
  mega: "M4 10v4h3l7 4V6L7 10z M18 9a4 4 0 0 1 0 6",
  file: "M6 3h9l4 4v14H6z M14 3v5h5 M9 13h6 M9 17h4",
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  book: "M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z M4 19V5",
  upload: "M12 16V4 M7 9l5-5 5 5 M5 20h14",
  play: "M8 5v14l11-7z",
  send: "M4 12l16-8-6 16-2-7z M12 13l8-9",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7v5l3 2",
};

const ITEM_ICON = "M6 3h9l4 4v14H6z M14 3v5h5 M9 13h6 M9 17h4";
export const ITEM_UI: Record<ItemType, { label: string; bg: string; d: string }> = {
  pdf: { label: "PDF", bg: "#d0577a", d: ITEM_ICON },
  img: { label: "Imagem", bg: "#2f9e8f", d: "M4 5h16v14H4z M4 15l5-5 4 4 3-3 4 4 M9 9h.01" },
  doc: { label: "Word", bg: "#3b82c4", d: ITEM_ICON },
  ppt: { label: "PowerPoint", bg: "#d9822b", d: ITEM_ICON },
  xls: { label: "Planilha", bg: "#2f9e8f", d: "M4 4h16v16H4z M4 10h16 M4 15h16 M10 4v16" },
  aud: { label: "Áudio", bg: "#8a9a2b", d: "M4 10v4 M8 7v10 M12 4v16 M16 8v8 M20 11v2" },
  tarefa: { label: "Tarefa", bg: "#d9822b", d: "M9 4h6v3H9z M7 5H5v16h14V5h-2 M9 13l2 2 4-4" },
  link: { label: "Link", bg: "#3b82c4", d: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" },
};
export function ItemIcon({ type, big }: { type: ItemType; big?: boolean }) {
  const u = ITEM_UI[type] || ITEM_UI.pdf;
  return <span className={"tm-mic" + (big ? " big" : "")} style={{ background: u.bg }} aria-hidden="true"><Ico d={u.d} s={big ? 22 : 18} /></span>;
}

export const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
/** Quando algo foi postado: "agora", "hoje, 09:00", "ontem, 18:30", "seg, 18:00" ou "12 de out". */
export function when(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const now = new Date();
  if (now.getTime() - d.getTime() < 90000) return "agora";
  const hm = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  if (diff === 0) return "hoje, " + hm;
  if (diff === 1) return "ontem, " + hm;
  if (diff > 1 && diff < 7) return d.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "") + ", " + hm;
  return d.toLocaleDateString("pt-BR", { day: "numeric", month: "short", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) }).replace(/\./g, "");
}

/** Prazo de uma atividade: "hoje, 23:59", "amanhã, 23:59", "sex, 23:59" ou "12 de nov, 23:59". */
export function dueWhen(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const hm = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(d) - day(new Date())) / 86400000);
  if (diff === 0) return "hoje, " + hm;
  if (diff === 1) return "amanhã, " + hm;
  if (diff === -1) return "ontem, " + hm;
  if (diff > 1 && diff < 7) return d.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "") + ", " + hm;
  return d.toLocaleDateString("pt-BR", { day: "numeric", month: "short", ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) }).replace(/\./g, "") + ", " + hm;
}

export const STATUS_UI: Record<TStatus, { label: string; cls: string }> = {
  pend: { label: "Pendente", cls: "" },
  late: { label: "Atrasada", cls: "dg" },
  sent: { label: "Entregue", cls: "ok" },
  sent_late: { label: "Entregue com atraso", cls: "wn" },
};
export const StatusPill = ({ s }: { s: TStatus }) => <span className={"badge tm-pill " + STATUS_UI[s].cls}>{STATUS_UI[s].label}</span>;

export const pessoas = (n: number) => plural(n, "pessoa", "pessoas");

/** Um dos 6 desenhos de capa, por cima da cor. O pai define a altura e position: relative. */
export function Pat({ n }: { n: number }) {
  return <svg className="tm-pat" viewBox="0 0 600 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true" dangerouslySetInnerHTML={{ __html: PATS[n] || PATS[0] }} />;
}

export function TAv({ a, name, cls = "" }: { a: AvatarT; name: string; cls?: string }) {
  return <Avatar r={a} size="xs" label={name} className={"tm-pq " + cls} />;
}

export function Prev({ name, kind, color, pat }: { name: string; kind: TurmaKind; color: number; pat: number }) {
  return (
    <div className="tm-prev" style={{ background: TCOLORS[color] }}>
      <Pat n={pat} /><span className="tm-ct">{name.trim() || "Nome da turma"}</span><span className="tm-cs">{KIND_LABEL[kind]}</span>
    </div>
  );
}

/** Cor + desenho da capa (usado ao criar e em "Trocar a capa"). */
export function CoverFields({ color, pat, onColor, onPat }: { color: number; pat: number; onColor: (n: number) => void; onPat: (n: number) => void }) {
  return (
    <>
      <div className="cm-lbl"><span>Cor</span>
        <div className="tm-chips">{TCOLORS.map((c, i) => <button key={c} type="button" className={"tm-sw" + (color === i ? " on" : "")} style={{ background: c }} aria-label={"Cor " + (i + 1)} aria-pressed={color === i} onClick={() => onColor(i)} />)}</div>
      </div>
      <div className="cm-lbl"><span>Capa</span>
        <div className="tm-cvg">{PATS.map((_, i) => (
          <button key={i} type="button" className={"tm-cvo" + (pat === i ? " on" : "")} style={{ background: TCOLORS[color] }} aria-label={"Capa " + (i + 1)} aria-pressed={pat === i} onClick={() => onPat(i)}><Pat n={i} /></button>
        ))}</div>
      </div>
    </>
  );
}

export function useToast(): [ReactNode, (m: string) => void] {
  const [msg, setMsg] = useState("");
  const t = useRef(0);
  useEffect(() => () => window.clearTimeout(t.current), []);
  const say = useCallback((m: string) => { window.clearTimeout(t.current); setMsg(m); t.current = window.setTimeout(() => setMsg(""), 2800); }, []);
  return [msg ? <div className="ex-toast" role="status"><span>{msg}</span></div> : null, say];
}

export function useEsc(on: () => void, off = false) {
  useEffect(() => {
    if (off) return;
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") on(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
    // eslint-disable-next-line
  }, [off]);
}

// ---------- código ao vivo ----------
export const mmss = (s: number) => Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");

/** Código ao vivo e link da turma. O código vale 5 minutos; quando vence, pede o novo sozinho. */
export function useInvite(id: number | null) {
  const [inv, setInv] = useState<TurmaInvite | null>(null);
  const [err, setErr] = useState("");
  const [left, setLeft] = useState(0);
  const end = useRef(0);
  const busy = useRef(false);
  const load = useCallback(async () => {
    if (id == null || busy.current) return;
    busy.current = true;
    try { const i = await api.turmaInvite(id); end.current = Date.now() + i.left * 1000; setLeft(i.left); setInv(i); setErr(""); }
    catch (e) { setErr((e as Error).message); }
    finally { busy.current = false; }
  }, [id]);
  useEffect(() => { setInv(null); setErr(""); load(); }, [load]);
  useEffect(() => {
    if (!inv) return;
    const h = window.setInterval(() => {
      const l = Math.max(0, Math.ceil((end.current - Date.now()) / 1000));
      setLeft(l);
      if (l === 0) load();
    }, 500);
    return () => window.clearInterval(h);
  }, [inv, load]);
  const apply = (i: TurmaInvite) => { end.current = Date.now() + i.left * 1000; setLeft(i.left); setInv(i); };
  const pct = inv ? Math.round((left / inv.total) * 100) + "%" : "0%";
  return { inv, err, left, pct, time: mmss(left), reload: load, apply };
}
export type InviteState = ReturnType<typeof useInvite>;

export const linkUrl = (token: string) => window.location.origin + "/#/t/" + token;

export function CodeBox({ s }: { s: InviteState }) {
  return (
    <div className="tm-code">
      <span className="mono tm-cl">CÓDIGO AO VIVO</span>
      <b className="tm-cv" aria-live="off">{s.inv ? s.inv.code : s.err ? "—" : "···-···"}</b>
      <span className="tm-cd"><Ico d={TI.clock} s={13} />{s.inv ? "troca em " + s.time : s.err || "buscando o código..."}</span>
      <div className="en-pg"><i style={{ width: s.pct }} /></div>
    </div>
  );
}

/** Código, "Mostrar na tela", link de convite e "Aprovar quem entra". */
export function ShareBox({ id, s, onBig, say, onApprove }: { id: number; s: InviteState; onBig: () => void; say: (m: string) => void; onApprove?: (v: boolean) => void }) {
  const inv = s.inv;
  const copy = async () => {
    if (!inv) return;
    const url = linkUrl(inv.link);
    try { await navigator.clipboard.writeText(url); }
    catch {
      const ta = document.createElement("textarea"); ta.value = url; ta.style.position = "fixed"; ta.style.opacity = "0"; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); } catch { /* sem permissão */ }
      ta.remove();
    }
    say("Link copiado");
  };
  const act = async (a: "rotate" | "on" | "off") => {
    try {
      s.apply(await api.turmaLink(id, a));
      say(a === "rotate" ? "Link trocado. O antigo não funciona mais." : a === "on" ? "Link ligado" : "Link desligado: ninguém entra por ele");
    } catch (e) { say((e as Error).message); }
  };
  const approve = async (v: boolean) => {
    if (!inv) return;
    s.apply({ ...inv, approve: v, left: s.left || inv.left });
    try { await api.turmaPatch(id, { approve: v }); onApprove?.(v); } catch (e) { s.apply({ ...inv, left: s.left || inv.left }); say((e as Error).message); }
  };
  return (
    <div className="stack" style={{ gap: 10 }}>
      <CodeBox s={s} />
      {s.err && <p className="err" role="alert">{s.err}</p>}
      <div className="row" style={{ gap: 8 }}><button type="button" className="btn2" onClick={onBig} disabled={!inv}><Ico d={TI.screen} s={16} /> Mostrar na tela</button></div>
      <span className="mono tm-cl" style={{ marginTop: 4 }}>LINK DE CONVITE</span>
      <div className="tm-link">
        <Ico d={TI.link} s={16} />
        <span className="tm-lu">{!inv ? "..." : inv.link_on ? linkUrl(inv.link).replace(/^https?:\/\//, "") : "Link desligado"}</span>
        <button type="button" className="btn2 tm-sm" onClick={copy} disabled={!inv || !inv.link_on}><Ico d={TI.copy} s={14} /> Copiar</button>
        {inv && <Dots label="Mais ações do link" items={[
          { label: "Trocar o link", sub: "o link antigo para de funcionar", onClick: () => act("rotate") },
          { label: inv.link_on ? "Desligar o link" : "Ligar o link", onClick: () => act(inv.link_on ? "off" : "on") },
        ]} />}
      </div>
      <p className="mu tm-small">Para mandar no grupo. Não muda sozinho: troque ou desligue no ⋯.</p>
      <label className="tm-tog">
        <input type="checkbox" checked={inv ? inv.approve : true} disabled={!inv} onChange={(e) => approve(e.target.checked)} />
        <span><b>Aprovar quem entra</b><span className="mu">quem usar o código ou o link espera um líder aceitar</span></span>
      </label>
    </div>
  );
}

/** Código em tela cheia, para a aula presencial. */
export function BigCode({ name, s, onClose }: { name: string; s: InviteState; onClose: () => void }) {
  useEsc(onClose);
  return (
    <div className="tm-big" role="dialog" aria-modal="true" aria-label="Código da turma">
      <button type="button" className="more tm-bx" aria-label="Fechar" onClick={onClose}><Ico d={TI.x} s={20} /></button>
      <span className="mono">ENTRE NA TURMA</span>
      <h2>{name}</h2>
      <p className="mu">No Engram: Turmas › Entrar com código</p>
      <b className="tm-bv">{s.inv ? s.inv.code : "···-···"}</b>
      <span className="tm-cd big"><Ico d={TI.clock} s={16} />{s.inv ? "o código troca em " + s.time : s.err || "buscando o código..."}</span>
      <div className="en-pg" style={{ width: 320, maxWidth: "80vw" }}><i style={{ width: s.pct }} /></div>
      {s.inv?.approve && <p className="mu" style={{ fontSize: 13 }}>Os pedidos aparecem em Pessoas para um líder aceitar.</p>}
    </div>
  );
}

// ---------- escolher pessoas (Amigos / Buscar) ----------
export type Pick = { id: number; name: string; username: string; avatar: AvatarT; friend: boolean };
const asPick = (u: Friend | FoundUser, friend: boolean): Pick => ({ id: u.id, name: u.name, username: u.username, avatar: u.avatar, friend });

export function useFriends() {
  const [list, setList] = useState<Friend[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { api.friends().then(setList).catch((e) => setErr((e as Error).message)); }, []);
  return { list, err };
}

function PickRow({ p, on, off, sub, toggle }: { p: Pick; on: boolean; off?: boolean; sub: string; toggle: () => void }) {
  return (
    <label className={"ex-pk tm-pk" + (off ? " off" : "")}>
      <input type="checkbox" checked={on || !!off} disabled={off} onChange={toggle} />
      <TAv a={p.avatar} name={p.name} />
      <span><b>{p.name}</b><span className="mu">{sub}</span></span>
    </label>
  );
}

/** Aviso: quem não é amigo recebe um convite em vez de entrar na hora. */
export function StrangerNote({ picked }: { picked: Record<number, Pick> }) {
  if (!Object.values(picked).some((p) => !p.friend)) return null;
  return <p className="mu tm-small tm-note"><Ico d={TI.info} s={14} />Quem não é seu amigo recebe um convite e só entra quando aceitar.</p>;
}

export function PeopleTabs({ tab, setTab, extra }: { tab: "F" | "S" | "C"; setTab: (t: "F" | "S" | "C") => void; extra?: boolean }) {
  return (
    <div className="tabs tm-itabs" role="tablist">
      <button role="tab" aria-selected={tab === "F"} className={tab === "F" ? "on" : ""} onClick={() => setTab("F")}>Amigos</button>
      <button role="tab" aria-selected={tab === "S"} className={tab === "S" ? "on" : ""} onClick={() => setTab("S")}>Buscar</button>
      {extra && <button role="tab" aria-selected={tab === "C"} className={tab === "C" ? "on" : ""} onClick={() => setTab("C")}>Código e link</button>}
    </div>
  );
}

/** Lista de amigos ou busca por @usuário exato. `picked` guarda quem foi marcado, venha de onde vier. */
export function PeoplePicker({ tab, picked, toggle, inIds }: { tab: "F" | "S"; picked: Record<number, Pick>; toggle: (p: Pick) => void; inIds?: Set<number> }) {
  const fr = useFriends();
  const [q, setQ] = useState("");
  const [res, setRes] = useState<{ q: string; user: Pick | null } | null>(null);
  const [err, setErr] = useState("");
  const qq = q.trim();
  useEffect(() => {
    setErr("");
    if (qq.length < 3) { setRes(null); return; }
    let live = true;
    const h = window.setTimeout(() => {
      api.turmaSearch(qq).then((r) => { if (live) setRes({ q: qq, user: r.user ? asPick(r.user, !!fr.list?.some((f) => f.id === r.user!.id)) : null }); }).catch((e) => { if (live) { setRes(null); setErr((e as Error).message); } });
    }, 350);
    return () => { live = false; window.clearTimeout(h); };
  }, [qq]);
  const sub = (p: Pick) => (inIds?.has(p.id) ? "já está na turma" : "@" + p.username + (p.friend ? "" : " · recebe convite"));
  if (tab === "F") {
    return (
      <div className="ex-pick tm-pick">
        {fr.err && <p className="err" role="alert">{fr.err}</p>}
        {!fr.list && !fr.err && <p className="mu tm-small">Carregando amigos...</p>}
        {fr.list && fr.list.length === 0 && <p className="mu tm-small">Você ainda não tem amigos no Engram. Use a aba Buscar, o código ao vivo ou o link da turma.</p>}
        {fr.list?.map((f) => { const p = asPick(f, true); return <PickRow key={p.id} p={p} on={!!picked[p.id]} off={inIds?.has(p.id)} sub={sub(p)} toggle={() => toggle(p)} />; })}
      </div>
    );
  }
  const found = res && res.q === qq ? res.user : undefined;
  return (
    <div className="stack" style={{ gap: 10 }}>
      <label className="tm-search">
        <Ico d={TI.search} s={16} />
        <input className="field" placeholder="@usuário ou código de amigo" value={q} maxLength={40} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => setQ(e.target.value)} aria-label="Buscar pessoa" />
      </label>
      {qq.length < 3 && <p className="mu tm-small">Digite o @usuário exato da pessoa. Por segurança, o Engram não mostra a lista de todos os usuários nem o e-mail de ninguém.</p>}
      {err && <p className="err" role="alert">{err}</p>}
      {qq.length >= 3 && !err && found === undefined && <p className="mu tm-small">Procurando...</p>}
      {qq.length >= 3 && found === null && <p className="mu tm-small">Ninguém com esse @usuário. Confira com a pessoa ou mande o link da turma.</p>}
      {found && <div className="ex-pick tm-pick"><PickRow p={found} on={!!picked[found.id]} off={inIds?.has(found.id)} sub={sub(found)} toggle={() => toggle(found)} /></div>}
    </div>
  );
}
