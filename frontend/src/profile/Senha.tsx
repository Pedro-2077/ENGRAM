import { useState } from "react";
import { api } from "../api";
import { Confirm } from "../components";
import { go } from "../router";
import { P } from "./icons";
import { PI, Head, Spin, failText } from "./ui";

const MIN = 10;
type Lvl = "short" | "mid" | "strong";
function level(p: string): Lvl {
  if (p.length < MIN) return "short";
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(p)).length;
  return p.length >= 14 || classes >= 3 ? "strong" : "mid";
}

function Pw({ label, ph, v, set, show, toggle, ac, bad }: { label: string; ph: string; v: string; set: (s: string) => void; show: boolean; toggle?: () => void; ac: string; bad?: boolean }) {
  return (
    <label className="stack" style={{ gap: 6 }}>
      <span className="mono">{label}</span>
      <div className={"fld" + (bad ? " er" : "")}>
        <input aria-label={label.charAt(0) + label.slice(1).toLowerCase()} type={show ? "text" : "password"} autoComplete={ac} placeholder={ph} value={v} onChange={(e) => set(e.target.value)} />
        {toggle && <button type="button" aria-label={show ? "Esconder as senhas" : "Mostrar as senhas"} onClick={toggle}><PI d={show ? P.EYEOFF : P.EYE} s={18} /> <span>{show ? "Esconder" : "Mostrar"}</span></button>}
      </div>
    </label>
  );
}

export function Senha({ onDone }: { onDone: (msg: string) => void }) {
  const [cur, setCur] = useState("");
  const [nw, setNw] = useState("");
  const [cf, setCf] = useState("");
  const [others, setOthers] = useState(true);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [curErr, setCurErr] = useState("");
  const [err, setErr] = useState("");
  const [leave, setLeave] = useState(false);
  const lv = level(nw);
  const dirty = !!(cur || nw || cf);
  const mism = cf.length > 0 && cf !== nw;
  const can = !!cur && lv !== "short" && cf === nw && !busy;
  const submit = async () => {
    setBusy(true); setCurErr(""); setErr("");
    try { await api.changePassword(cur, nw, others); onDone("Senha alterada"); go("/config/seguranca"); }
    catch (e) {
      const m = (e as Error).message;
      if (/senha atual/i.test(m)) setCurErr("Essa não é a sua senha atual. Confira e tente de novo.");
      else setErr(failText(e).body);
    }
    setBusy(false);
  };
  const hint = lv === "short" ? (nw ? `Muito curta: faltam ${MIN - nw.length} caracteres.` : `Use ${MIN} caracteres ou mais. Uma frase longa funciona bem.`) : lv === "mid" ? "Aceitável. Com 14 caracteres ou mais, ou misturando letras, números e símbolos, fica forte." : "Forte.";
  const on = lv === "short" ? (nw ? 1 : 0) : lv === "mid" ? 2 : 3;
  return (
    <div className="rdset">
      <Head title="Alterar senha" onBack={() => (dirty ? setLeave(true) : go("/config/seguranca"))} backLabel="Voltar para a segurança" />
      <form className="panel pqpw" onSubmit={(e) => { e.preventDefault(); if (can) submit(); }}>
        <div className="stack" style={{ gap: 6 }}>
          <Pw label="SENHA ATUAL" ph="Sua senha de hoje" v={cur} set={(s) => { setCur(s); setCurErr(""); }} show={show} ac="current-password" bad={!!curErr} />
          {curErr && <div className="hnt bd" role="alert"><PI d={P.BADP} s={14} /><span>{curErr}</span></div>}
        </div>
        <div className="stack" style={{ gap: 6 }}>
          <Pw label="NOVA SENHA" ph={`${MIN} caracteres ou mais`} v={nw} set={setNw} show={show} toggle={() => setShow(!show)} ac="new-password" />
          <div className="pqbar" aria-hidden="true">{[0, 1, 2].map((i) => <span key={i} className={i < on ? (lv === "short" ? "bad" : "on") : ""} />)}</div>
          <div className={"hnt" + (lv === "short" && nw ? " bd" : lv === "strong" ? " gd" : "")} aria-live="polite">{lv === "strong" && <PI d={P.CHK} s={14} />}<span>{hint}</span></div>
        </div>
        <div className="stack" style={{ gap: 6 }}>
          <Pw label="CONFIRMAR A NOVA SENHA" ph="Digite a nova senha de novo" v={cf} set={setCf} show={show} ac="new-password" bad={mism} />
          {mism && <div className="hnt bd" role="alert"><PI d={P.BADP} s={14} /><span>As senhas não são iguais.</span></div>}
        </div>
        <label className="pqck">
          <input type="checkbox" checked={others} onChange={(e) => setOthers(e.target.checked)} /><span className="pqcb2" />
          <span className="pqct2"><b>Sair dos outros aparelhos</b><span>Recomendado. Você continua conectado neste.</span></span>
        </label>
        {err && <div className="fbox" role="alert"><p className="mono" style={{ color: "var(--dg)" }}>NÃO DEU CERTO</p><p style={{ fontSize: 14, lineHeight: 1.5 }}>{err}</p></div>}
        <div className="row" style={{ gap: 10 }}>
          <button className="btn" disabled={!can}>{busy ? <><Spin /> Alterando...</> : "Alterar senha"}</button>
          {dirty && !busy && <button type="button" className="btn2" onClick={() => setLeave(true)}>Descartar</button>}
        </div>
      </form>
      {leave && <Confirm title="Descartar a troca de senha?" body="O que você digitou se perde e a senha continua a mesma." cta="Descartar" onCancel={() => setLeave(false)} onConfirm={() => go("/config/seguranca")} />}
    </div>
  );
}
