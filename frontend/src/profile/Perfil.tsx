import { useEffect, useRef, useState } from "react";
import { Friend, api } from "../api";
import { Confirm, Dots, Ico } from "../components";
import { go } from "../router";
import { Avatar, Ring, TRAIL } from "./Avatar";
import { P } from "./icons";
import { longDate, plural, useMe } from "./me";
import { Dlg, Head, LoadFail, PI, Skel, Spin, failText, useToast } from "./ui";

const INFO = {
  title: "Sobre o perfil",
  items: [
    ["O que os outros veem", "Seu personagem, seu nome e seu @usuário. Seu e-mail nunca aparece."],
    ["Os números", "Vêm dos seus estudos. A sequência conta dias seguidos com pelo menos uma revisão."],
    ["Código de amigo", "Mande para quem você quer como amigo. Quem tiver o seu código pode te adicionar."],
    ["Trocar o @usuário", "O @ antigo fica livre para outras pessoas. O login por e-mail continua igual."],
  ] as [string, string][],
};

const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 9);

function AddFriend({ onClose, onAdded }: { onClose: () => void; onAdded: (f: Friend) => void }) {
  const [code, setCode] = useState("");
  const [st, setSt] = useState<"idle" | "busy" | "bad" | "self" | "dup" | "ok" | "net">("idle");
  const [who, setWho] = useState<Friend | null>(null);
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState("");
  const seq = useRef(0);
  useEffect(() => {
    setWho(null); setErr("");
    if (code.length < 9) { setSt("idle"); return; }
    setSt("busy");
    const n = ++seq.current;
    const t = window.setTimeout(async () => {
      try {
        const r = await api.friendLookup(code);
        if (n !== seq.current) return;
        setSt(r.state); setWho(r.friend || null);
      } catch { if (n === seq.current) setSt("net"); }
    }, 250);
    return () => window.clearTimeout(t);
  }, [code]);
  const add = async () => {
    setAdding(true); setErr("");
    try { const f = await api.friendAdd(code); onAdded(f); } catch (e) { setErr(failText(e).body); setAdding(false); }
  };
  const msg: Record<string, string> = {
    idle: "O código tem o formato ENG-XXXXX e fica no perfil do seu amigo.",
    busy: "Procurando a pessoa...",
    bad: "Não achamos esse código. Confira com o seu amigo se ele foi copiado inteiro.",
    self: "Esse é o seu próprio código. Mande para um amigo e peça o dele.",
    dup: "Vocês já são amigos.",
    ok: "Achamos a pessoa. Confira e toque em Adicionar amigo.",
    net: "Sem internet, ou o servidor está fora do ar agora. Tente de novo.",
  };
  const bad = st === "bad" || st === "self" || st === "net" || st === "dup";
  return (
    <Dlg title="Adicionar amigo" cta="Adicionar amigo" busy={adding} disabled={st !== "ok"} onCancel={onClose} onOk={add} err={err ? { title: "Não deu para adicionar", body: err } : null}>
      <label className="stack" style={{ gap: 6 }}>
        <span className="mono">CÓDIGO DE AMIGO</span>
        <div className="fld"><input aria-label="Código de amigo" autoFocus autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="ENG-XXXXX" value={code} onChange={(e) => setCode(norm(e.target.value))} /></div>
      </label>
      <div className={"hnt" + (bad ? " bd" : st === "ok" ? " gd" : "")} aria-live="polite">
        {st === "busy" && <Spin s={14} />}{bad && <PI d={P.BADP} s={14} />}{st === "ok" && <PI d={P.CHK} s={14} />}<span>{msg[st]}</span>
      </div>
      {who && st === "ok" && (
        <div className="pqfr" style={{ borderTop: 0 }}>
          <Avatar r={who.avatar} size="xs" decorative />
          <div className="pqfn"><b>{who.name}</b><span>@{who.username}</span></div>
          <span className="pqfs"><PI d={P.FLAME} s={16} />{plural(who.streak, "dia", "dias")} de sequência</span>
        </div>
      )}
    </Dlg>
  );
}

export function Perfil({ onLogout }: { onLogout: () => void }) {
  const { me, failed, reload } = useMe();
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [ferr, setFerr] = useState(false);
  const [adding, setAdding] = useState(false);
  const [rm, setRm] = useState<Friend | null>(null);
  const [rming, setRming] = useState(false);
  const [rmErr, setRmErr] = useState("");
  const [out, setOut] = useState(false);
  const [toast, flash] = useToast();
  const load = async () => { setFerr(false); try { setFriends(await api.friends()); } catch { setFerr(true); } };
  useEffect(() => { load(); }, []);

  const copy = async () => {
    if (!me) return;
    try { await navigator.clipboard.writeText(me.friend_code); } catch {
      const t = document.createElement("textarea"); t.value = me.friend_code; document.body.appendChild(t); t.select(); try { document.execCommand("copy"); } catch { /* */ } t.remove();
    }
    flash("Código copiado: " + me.friend_code);
  };
  const remove = async () => {
    if (!rm) return;
    setRming(true); setRmErr("");
    try { await api.friendRemove(rm.id); setFriends((fs) => (fs || []).filter((f) => f.id !== rm.id)); setRm(null); } catch (e) { setRmErr(failText(e).body); }
    setRming(false);
  };

  if (failed) return <div className="rdset"><Head title="Perfil" back="/config" backLabel="Voltar para Configurações" /><LoadFail title="Não deu para abrir o seu perfil" onRetry={reload} /></div>;
  if (!me) return <div className="rdset" aria-busy="true"><Head title="Perfil" back="/config" backLabel="Voltar para Configurações" /><Skel h={300} /><Skel h={140} /></div>;
  const s = me.stats;
  return (
    <div className="rdset">
      <Head title="Perfil" back="/config" backLabel="Voltar para Configurações" info={INFO} />
      <div className="panel pqhero">
        <div className="pqbn">{TRAIL}</div>
        <div className="pqhb">
          <div className="pqtop">
            <Ring><Avatar r={me.avatar} size="md" label={"Personagem de " + me.name} /></Ring>
            <div className="pqwho"><b>{me.name}</b><span className="u">@{me.username}</span></div>
          </div>
          <div className="pqacts">
            <button className="btn" onClick={() => go("/config/perfil/personagem")}>Editar personagem</button>
            <button className="btn2" onClick={() => go("/config/perfil/dados")}>Dados do perfil</button>
          </div>
          <div className="pqcode">
            <div className="pqct"><span className="mono">SEU CÓDIGO DE AMIGO</span><b>{me.friend_code}</b></div>
            <div className="pqcb"><button className="more" aria-label="Copiar o código de amigo" title="Copiar" onClick={copy}><Ico d={P.COPYI} s={20} /></button></div>
          </div>
          <div className="pqsts">
            <div className="pqst"><PI d={P.FLAME} s={20} /><b>{plural(s.streak, "dia", "dias")}</b><span>Sequência</span></div>
            <div className="pqst"><PI d={P.STACK} s={20} /><b>{s.reviews}</b><span>Revisões</span></div>
            <div className="pqst"><PI d={P.BOOK} s={20} /><b>{s.topics}</b><span>Assuntos</span></div>
          </div>
        </div>
      </div>

      <div className="panel stack" style={{ gap: 6 }}>
        <div className="pqrow"><h3 className="mono" style={{ margin: 0 }}>AMIGOS</h3>
          <button className="btn2 pqad" onClick={() => setAdding(true)}><PI d={P.PLUSI} s={18} /><span className="pqlbl">Adicionar amigo</span></button>
        </div>
        {friends === null && !ferr && <Skel h={56} />}
        {ferr && <LoadFail title="Não deu para carregar os amigos" onRetry={load} />}
        {friends && friends.length === 0 && <p className="mu" style={{ fontSize: 14, lineHeight: 1.5 }}>Você ainda não adicionou ninguém. Peça o código de amigo de alguém e toque em Adicionar amigo.</p>}
        {friends && friends.map((f) => (
          <div className="pqfr" key={f.id}>
            <Avatar r={f.avatar} size="xs" decorative />
            <div className="pqfn"><b>{f.name}</b><span>@{f.username}</span></div>
            <span className="pqfs"><PI d={P.FLAME} s={16} />{plural(f.streak, "dia", "dias")}</span>
            <Dots label={"Mais opções de " + f.name} items={[{ label: "Remover amigo...", danger: true, onClick: () => { setRmErr(""); setRm(f); } }]} />
          </div>
        ))}
      </div>

      <div className="panel stack" style={{ gap: 12 }}>
        <h3 className="mono" style={{ margin: 0 }}>CONTA</h3>
        <div className="pqcd"><div className="pqcn"><span>Membro desde</span><b>{longDate(me.created_at)}</b></div></div>
        <button className="pqlk" onClick={() => go("/config/seguranca")}>
          <span className="pqli"><PI d={P.SHIELDI} s={22} /></span>
          <span className="pqlt"><b>Segurança</b><span>Senha, duas etapas e dispositivos</span></span>
          <PI d={P.RIGHT} s={18} />
        </button>
        <div className="pqrow" style={{ gap: 14 }}>
          <p className="mu" style={{ fontSize: 13.5, lineHeight: 1.45 }}>Sair deste aparelho. Seus estudos continuam salvos na conta.</p>
          <button className="btn2" style={{ flex: "0 0 auto" }} onClick={() => setOut(true)}>Sair</button>
        </div>
      </div>

      {adding && <AddFriend onClose={() => setAdding(false)} onAdded={(f) => { setAdding(false); setFriends((fs) => [...(fs || []), f].sort((a, b) => a.name.localeCompare(b.name))); flash(f.name + " agora é seu amigo"); }} />}
      {rm && (
        <Dlg title={`Remover ${rm.name.split(" ")[0]} dos seus amigos?`} cta="Remover amigo" danger busy={rming} onCancel={() => setRm(null)} onOk={remove} err={rmErr ? { title: "Não deu para remover", body: rmErr } : null}>
          <p style={{ lineHeight: 1.55 }}>Vocês deixam de aparecer na lista um do outro. Para voltar a ser amigos, basta adicionar de novo com o código.</p>
        </Dlg>
      )}
      {out && <Confirm title="Sair deste aparelho?" body="Seus estudos continuam salvos na conta. Para entrar de novo, vai precisar da senha." cta="Sair" danger={false} onCancel={() => setOut(false)} onConfirm={onLogout} />}
      {toast}
    </div>
  );
}
