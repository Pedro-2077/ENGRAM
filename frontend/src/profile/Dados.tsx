import { useEffect, useRef, useState } from "react";
import { UserState, api } from "../api";
import { Confirm } from "../components";
import { go } from "../router";
import { P } from "./icons";
import { setMe, useMe } from "./me";
import { Head, LoadFail, PI, Skel, Spin, failText, useToast } from "./ui";

const RULE = "3 a 20 caracteres: letras minúsculas, números, _ ou .";

export function Dados() {
  const { me, failed, reload } = useMe();
  const [name, setName] = useState<string | null>(null);
  const [un, setUn] = useState<string | null>(null);
  const [chk, setChk] = useState<UserState | "busy" | "net" | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [leave, setLeave] = useState(false);
  const [toast, flash] = useToast();
  const seq = useRef(0);
  const n = name ?? me?.name ?? "";
  const u = un ?? me?.username ?? "";
  const dirty = !!me && (n.trim() !== me.name || u !== me.username);

  useEffect(() => {
    if (!me || un === null || un === me.username) { setChk(null); return; }
    setChk("busy");
    const k = ++seq.current;
    const t = window.setTimeout(async () => {
      try { const r = await api.myUsername(un); if (k === seq.current) setChk(r); } catch { if (k === seq.current) setChk("net"); }
    }, 300);
    return () => window.clearTimeout(t);
  }, [un, me]);

  const st = typeof chk === "object" && chk ? chk.state : "";
  const unBad = st === "taken" || st === "short" || st === "bad";
  const can = dirty && n.trim().length > 0 && !unBad && chk !== "busy" && chk !== "net" && !saving;
  const save = async () => {
    if (!me) return;
    setSaving(true); setErr("");
    try {
      const body: { name?: string; username?: string } = {};
      if (n.trim() !== me.name) body.name = n.trim();
      if (u !== me.username) body.username = u;
      setMe(await api.patchMe(body));
      flash("Alterações salvas");
      setName(null); setUn(null); setChk(null);
    } catch (e) { setErr(failText(e).body); }
    setSaving(false);
  };
  const back = () => (dirty ? setLeave(true) : go("/config/perfil"));

  if (failed) return <div className="rdset"><Head title="Dados do perfil" back="/config/perfil" /><LoadFail title="Não deu para abrir os dados" onRetry={reload} /></div>;
  if (!me) return <div className="rdset" aria-busy="true"><Head title="Dados do perfil" back="/config/perfil" /><Skel h={300} /></div>;
  return (
    <div className="rdset">
      <Head title="Dados do perfil" onBack={back} backLabel="Voltar para o perfil" />
      <form className="panel stack" style={{ gap: 18 }} onSubmit={(e) => { e.preventDefault(); if (can) save(); }}>
        <label className="stack" style={{ gap: 6 }}>
          <span className="mono">NOME (COMO APARECE PARA OS OUTROS)</span>
          <div className="fld pf"><input aria-label="Nome" maxLength={60} autoComplete="name" placeholder="Como você quer ser chamado" value={n} onChange={(e) => setName(e.target.value)} /></div>
        </label>
        <div className="stack" style={{ gap: 6 }}>
          <label className="mono" htmlFor="dp-un">@USUÁRIO</label>
          <div className={"fld" + (unBad ? " er" : "")}>
            <span className="mu" style={{ fontFamily: "var(--fm)" }}>@</span>
            <input id="dp-un" maxLength={20} autoCapitalize="none" spellCheck={false} autoComplete="username" placeholder="seuusuario" value={u} onChange={(e) => setUn(e.target.value.toLowerCase().replace(/\s/g, ""))} />
          </div>
          <div className={"hnt" + (unBad || chk === "net" ? " bd" : st === "free" ? " gd" : "")} aria-live="polite">
            {chk === "busy" && <><Spin s={14} /><span>Verificando se está livre...</span></>}
            {chk === "net" && <><PI d={P.BADP} s={14} /><span>Não deu para verificar agora. Sem internet, ou o servidor está fora do ar.</span></>}
            {st === "free" && <><PI d={P.CHK} s={14} /><span>@{u} está livre</span></>}
            {st === "taken" && <><PI d={P.BADP} s={14} /><span>@{u} já está em uso.{typeof chk === "object" && chk && chk.suggestions.length > 0 ? " Que tal um destes?" : ""}</span></>}
            {st === "short" && <><PI d={P.BADP} s={14} /><span>Use pelo menos 3 caracteres.</span></>}
            {st === "bad" && <><PI d={P.BADP} s={14} /><span>Só letras minúsculas, números, _ e . (sem espaços, acentos ou hífen).</span></>}
            {(chk === null || st === "mine") && <span>{RULE}</span>}
          </div>
          {typeof chk === "object" && chk && st === "taken" && chk.suggestions.length > 0 && (
            <div className="chp">{chk.suggestions.map((s) => <button type="button" key={s} onClick={() => setUn(s)}>@{s}</button>)}</div>
          )}
        </div>
        <div className="stack" style={{ gap: 6 }}>
          <span className="mono">E-MAIL</span>
          <div className="fld ro"><span className="v">{me.email}</span><span className="mu" style={{ display: "inline-flex" }}><PI d={P.LOCK} s={18} /></span></div>
          <div className="hnt">Privado: só você vê. Usado para entrar e recuperar a conta.</div>
        </div>
        {err && <div className="fbox" role="alert"><p className="mono" style={{ color: "var(--dg)" }}>NÃO DEU CERTO</p><p style={{ fontSize: 14, lineHeight: 1.5 }}>{err}</p></div>}
        <button className="btn block" disabled={!can}>{saving ? "Salvando..." : "Salvar alterações"}</button>
      </form>
      {leave && <Confirm title="Descartar as alterações?" body="O que você mudou nos dados do perfil se perde e continua como está salvo." cta="Descartar" onCancel={() => setLeave(false)} onConfirm={() => go("/config/perfil")} />}
      {toast}
    </div>
  );
}
