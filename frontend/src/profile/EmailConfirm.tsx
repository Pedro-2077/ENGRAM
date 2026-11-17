import { useEffect, useState } from "react";
import { Me, api } from "../api";
import { P } from "./icons";
import { reloadMe } from "./me";
import { PI, Spin } from "./ui";

const MAIL = "M3 6.5A1.5 1.5 0 0 1 4.5 5h15A1.5 1.5 0 0 1 21 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z M3.5 6.5l8.5 6.5 8.5-6.5";
const isNet = (e: unknown) => /^Sem conexão/.test((e as Error)?.message || "");
const isMany = (e: unknown) => /^Muitas tentativas/.test((e as Error)?.message || "");

/** Reenviar o link de confirmação, com espera de 60 s entre um pedido e outro. */
function useResend() {
  const [st, setSt] = useState<"" | "busy" | "sent" | "many" | "conn">("");
  const [cool, setCool] = useState(0);
  useEffect(() => { if (cool <= 0) return; const t = window.setTimeout(() => setCool(cool - 1), 1000); return () => window.clearTimeout(t); }, [cool]);
  const send = async () => {
    if (st === "busy" || cool > 0) return;
    setSt("busy");
    try { const r = await api.emailResend(); if (r.already) { await reloadMe(); return; } setSt("sent"); setCool(60); }
    catch (x) { setSt(isMany(x) ? "many" : "conn"); }
  };
  const label = st === "busy" ? "Enviando..." : cool > 0 ? `Reenviar em ${cool} s` : "Reenviar link";
  const note = st === "many" ? "Você já pediu vários links. Espere uns minutos e tente de novo." : st === "conn" ? "Não deu para enviar agora. Confira a internet e tente de novo." : "";
  return { send, label, note, st, off: st === "busy" || cool > 0 };
}

/** Faixa fina no topo enquanto o e-mail não foi confirmado. */
export function EmailBar({ me, hide }: { me: Me | null; hide?: boolean }) {
  const r = useResend();
  if (!me || me.email_ok !== false || hide) return null; // onde já aparece o aviso grande, a faixa some (sem texto repetido)
  return (
    <div className="embar" role="status">
      <span className="ic"><PI d={MAIL} s={16} /></span>
      <span className="tx"><b>Confirme seu e-mail.</b> <span className="mu">{r.st === "sent" ? "Link enviado de novo para " : "Enviamos um link para "}{me.email}.</span></span>
      <button type="button" className="lkb" disabled={r.off} onClick={r.send}>{r.label}</button>
      {r.note && <span className="nt" role="alert">{r.note}</span>}
    </div>
  );
}

/** No lugar das Turmas (e de outras partes que pedem e-mail confirmado). */
export function EmailGate({ me, title }: { me: Me; title: string }) {
  const r = useResend();
  return (
    <div className="emgate panel">
      <span className="emic"><PI d={MAIL} s={28} /></span>
      <h2>{title}</h2>
      <p className="mu">Enviamos um link para <b>{me.email}</b>. Abra seu e-mail e toque em <b>Confirmar e-mail</b>.</p>
      <button type="button" className="btn" disabled={r.off} onClick={r.send}>{r.st === "busy" ? <><Spin /> Enviando...</> : r.label}</button>
      {r.note ? <span className="hnt bd" role="alert"><PI d={P.BADP} s={14} /><span>{r.note}</span></span> : <span className="mu sm">Não chegou? Olhe também o spam e a aba Promoções.</span>}
    </div>
  );
}

/** Tela do link do e-mail (/?confirmar=...): funciona logado ou não, em qualquer aparelho. */
export function ConfirmLink({ t, logged, onDone }: { t: string; logged: boolean; onDone: () => void }) {
  const [st, setSt] = useState<"check" | "ok" | "bad" | "conn">("check");
  const run = () => { setSt("check"); api.emailConfirm(t).then(() => { setSt("ok"); if (logged) reloadMe(); }).catch((x) => setSt(isNet(x) ? "conn" : "bad")); };
  useEffect(run, [t]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="emlink">
      <div className="emgate panel">
        {st === "check" && <><span className="emic"><Spin s={26} /></span><h2>Confirmando seu e-mail...</h2></>}
        {st === "ok" && <><span className="emic ok"><PI d={P.CHK} s={30} /></span><h2>E-mail confirmado</h2>
          <p className="mu">Pronto, a conta está completa. Agora dá para usar Turmas, as duas etapas e o "Esqueci a senha".</p>
          <button type="button" className="btn" onClick={onDone}>{logged ? "Continuar" : "Entrar"}</button></>}
        {st === "bad" && <><span className="emic bad"><PI d={P.BADP} s={28} /></span><h2>Esse link não vale mais</h2>
          <p className="mu">Ele vence em 7 dias, ou o e-mail da conta mudou. {logged ? "Peça outro na faixa do topo." : "Entre na sua conta e peça outro."}</p>
          <button type="button" className="btn" onClick={onDone}>{logged ? "Continuar" : "Entrar"}</button></>}
        {st === "conn" && <><span className="emic bad"><PI d={P.BADP} s={28} /></span><h2>Não deu para falar com o servidor</h2>
          <p className="mu">Sem internet, ou o servidor está fora do ar agora. Tente de novo em instantes.</p>
          <button type="button" className="btn" onClick={run}>Tentar de novo</button></>}
      </div>
    </div>
  );
}
