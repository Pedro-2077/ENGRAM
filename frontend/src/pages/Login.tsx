import { FormEvent, useEffect, useRef, useState } from "react";
import { UserState, api, auth } from "../api";
import { Ico, IC } from "../components";
import { OfflineLoginNote } from "../NetStatus";
import { P } from "../profile/icons";
import { PW_MIN, pwHint, pwLevel } from "../profile/pwrule";
import { setMe } from "../profile/me";
import { Theme } from "../theme";

type Props = {
  onDone: () => void;
  theme: Theme;
  setTheme: (t: Theme) => void;
  ThemePicker: (p: { theme: Theme; setTheme: (t: Theme) => void }) => JSX.Element;
  reset?: string; // chave do link "Esqueci a senha" (vem do e-mail)
  onResetDone?: () => void;
};

const MAIL = "M4 6h16v12H4z M4 7l8 6 8-6";
const USER = "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21c0-4 4-6 8-6s8 2 8 6";
const AT = "M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z M16 12v1.5a2.5 2.5 0 0 0 5 0V12a9 9 0 1 0-3.5 7.1";
const EMAIL_OK = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const ic = (d: string, s = 18) => <Ico d={d} s={s} />;

function Mark({ s }: { s: number }) {
  return (
    <svg width={s} height={s} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <path d="M14 46 C 24 46, 22 30, 32 30 S 42 18, 50 18" stroke="var(--acfg)" strokeWidth="3.6" strokeLinecap="round" />
      <circle cx="14" cy="46" r="5" fill="var(--acfg)" /><circle cx="32" cy="30" r="4" fill="var(--acfg)" />
      <circle cx="50" cy="18" r="7" stroke="var(--acfg)" strokeWidth="3.6" /><circle cx="50" cy="18" r="2.6" fill="var(--acfg)" />
    </svg>
  );
}

const DECO = (
  <svg className="axd" viewBox="0 0 480 680" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <pattern id="axp" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.5" fill="var(--acfg)" /></pattern>
      <linearGradient id="axg1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity="0" /><stop offset=".55" stopColor="#fff" stopOpacity="0" /><stop offset="1" stopColor="#fff" stopOpacity="1" /></linearGradient>
      <mask id="axm"><rect width="480" height="680" fill="url(#axg1)" /></mask>
    </defs>
    <rect width="480" height="680" fill="url(#axp)" opacity=".34" mask="url(#axm)" />
    <g fill="none" stroke="var(--acfg)" opacity=".13"><circle cx="440" cy="640" r="130" /><circle cx="440" cy="640" r="210" /><circle cx="440" cy="640" r="290" /></g>
    <g fill="none" stroke="var(--acfg)" strokeLinecap="round">
      <path d="M60 560 C 150 560, 140 440, 235 440 S 330 330, 410 330" strokeWidth="7" opacity=".2" />
      <path className="axtr" d="M60 560 C 150 560, 140 440, 235 440 S 330 330, 410 330" pathLength={1} strokeDasharray="1" strokeWidth="7" opacity=".62" />
    </g>
    <g fill="var(--acfg)"><circle className="axnd" cx="60" cy="560" r="11" fillOpacity=".5" /><circle className="axnd axn2" cx="235" cy="440" r="8" /><circle className="axnd axn3" cx="410" cy="330" r="8" /></g>
    <g className="axr"><circle r="17" fill="none" stroke="var(--acfg)" strokeWidth="7" opacity=".85" /><circle r="6" fill="var(--acfg)" /></g>
  </svg>
);

function Fbox({ title, body }: { title: string; body: string }) {
  return <div className="fbox" role="alert"><p className="mono" style={{ color: "var(--dg)" }}>NÃO DEU CERTO</p><p style={{ fontWeight: 600 }}>{title}</p><p style={{ lineHeight: 1.5, fontSize: 14 }}>{body}</p></div>;
}
const isNet = (e: unknown) => /^Sem conexão/.test((e as Error)?.message || "");
const isMany = (e: unknown) => /^Muitas tentativas/.test((e as Error)?.message || "");
const isExp = (e: unknown) => /^O tempo para digitar/.test((e as Error)?.message || "");
const Spin = () => <span className="spin" style={{ display: "inline-flex" }}>{ic(P.SPIN, 16)}</span>;

export function Login({ onDone, theme, setTheme, ThemePicker, reset = "", onResetDone }: Props) {
  const [up, setUp] = useState(false);
  const [done, setDone] = useState<"" | "in" | "up">("");
  const [show, setShow] = useState(false);
  // entrar
  const [id, setId] = useState("");
  const [pw, setPw] = useState("");
  const [inErr, setInErr] = useState<"" | "cred" | "conn" | "many">("");
  const [manyMsg, setManyMsg] = useState("");
  const [inBusy, setInBusy] = useState(false);
  // duas etapas (depois da senha certa)
  const [tf, setTf] = useState<"" | "code" | "backup">("");
  const [ticket, setTicket] = useState("");
  const [tfv, setTfv] = useState("");
  const [tfe, setTfe] = useState<"" | "bad" | "exp">("");
  const tfRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (tf) tfRef.current?.focus(); }, [tf]);
  // esqueci a senha: pedir o link (ask), link enviado (sent), criar a senha nova pelo link (new)
  const [fg, setFg] = useState<"" | "ask" | "sent" | "new">(reset ? "new" : "");
  const [fmail, setFmail] = useState("");
  const [fBusy, setFBusy] = useState(false);
  const [fErr, setFErr] = useState<"" | "conn" | "many">("");
  const [cool, setCool] = useState(0);
  useEffect(() => { if (cool <= 0) return; const t = window.setTimeout(() => setCool(cool - 1), 1000); return () => window.clearTimeout(t); }, [cool]);
  const [rs, setRs] = useState<"check" | "ok" | "bad" | "conn" | "done">("check");
  const [ru, setRu] = useState({ username: "", name: "" });
  const [npw, setNpw] = useState("");
  const [ncp, setNcp] = useState("");
  const [nErr, setNErr] = useState("");
  const [nBusy, setNBusy] = useState(false);
  const checkReset = () => { setRs("check"); api.resetCheck(reset).then((r) => { setRu(r); setRs("ok"); }).catch((x) => setRs(isNet(x) ? "conn" : "bad")); };
  useEffect(() => { if (reset) checkReset(); }, [reset]); // eslint-disable-line react-hooks/exhaustive-deps
  const fmRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (fg === "ask") fmRef.current?.focus(); }, [fg]);
  // criar
  const [name, setName] = useState("");
  const [un, setUn] = useState("");
  const [uChk, setUChk] = useState<UserState | "busy" | "net" | null>(null);
  const [mail, setMail] = useState("");
  const [spw, setSpw] = useState("");
  const [cpw, setCpw] = useState("");
  const [upErr, setUpErr] = useState<{ t: string; b: string } | null>(null);
  const [upBusy, setUpBusy] = useState(false);
  const [info, setInfo] = useState(false);
  const seq = useRef(0);
  const doneTimer = useRef<number>();
  useEffect(() => () => window.clearTimeout(doneTimer.current), []);

  useEffect(() => {
    if (!info) return;
    const h = (ev: PointerEvent) => { if (!(ev.target as Element).closest(".pop, .infob")) setInfo(false); };
    const k = (ev: KeyboardEvent) => { if (ev.key === "Escape") setInfo(false); };
    document.addEventListener("pointerdown", h); window.addEventListener("keydown", k);
    return () => { document.removeEventListener("pointerdown", h); window.removeEventListener("keydown", k); };
  }, [info]);

  useEffect(() => {
    if (!un) { setUChk(null); return; }
    setUChk("busy");
    const k = ++seq.current;
    const t = window.setTimeout(async () => {
      try { const r = await api.usernameFree(un); if (k === seq.current) setUChk(r); } catch { if (k === seq.current) setUChk("net"); }
    }, 300);
    return () => window.clearTimeout(t);
  }, [un]);

  const finish = (kind: "in" | "up", token: string, user: Parameters<typeof setMe>[0]) => {
    auth.set(token); setMe(user); setDone(kind);
    doneTimer.current = window.setTimeout(onDone, 1400);
  };

  async function submitIn(e: FormEvent) {
    e.preventDefault();
    if (!id.trim() || !pw || inBusy) return;
    setInErr(""); setInBusy(true);
    try {
      const r = await api.login(id.trim(), pw);
      if (r.need_2fa && r.ticket) { setTicket(r.ticket); setTfv(""); setTfe(""); setTf("code"); }
      else if (r.token && r.user) finish("in", r.token, r.user);
    } catch (x) {
      if (isMany(x)) { setManyMsg((x as Error).message); setInErr("many"); }
      else setInErr(isNet(x) ? "conn" : "cred");
    }
    setInBusy(false);
  }

  const tfClean = tfv.replace(/[^A-Za-z0-9]/g, "");
  const canTf = tfClean.length === (tf === "backup" ? 8 : 6) && !inBusy && tfe !== "exp";
  function typeTf(v: string) {
    let x = v;
    if (tf === "code") { x = x.replace(/\D/g, "").slice(0, 6); x = x.length > 3 ? x.slice(0, 3) + " " + x.slice(3) : x; }
    else { x = x.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8); x = x.length > 4 ? x.slice(0, 4) + "-" + x.slice(4) : x; }
    setTfv(x); if (tfe === "bad") setTfe(""); if (inErr) setInErr("");
  }
  function backTf() { setTf(""); setTfv(""); setTfe(""); setTicket(""); setPw(""); setInErr(""); }
  async function submitTf(e: FormEvent) {
    e.preventDefault();
    if (!canTf) return;
    setInErr(""); setTfe(""); setInBusy(true);
    try {
      const r = await api.login2fa(ticket, tf === "backup" ? tfClean.slice(0, 4) + "-" + tfClean.slice(4) : tfClean);
      finish("in", r.token, r.user);
    } catch (x) {
      if (isMany(x)) { setManyMsg((x as Error).message); setInErr("many"); }
      else if (isExp(x)) setTfe("exp");
      else if (isNet(x)) setInErr("conn");
      else setTfe("bad");
    }
    setInBusy(false);
  }

  const st = typeof uChk === "object" && uChk ? uChk.state : "";
  const uBad = st === "taken" || st === "short" || st === "bad";
  const mism = cpw.length > 0 && cpw !== spw;
  const { lv: plv, why: pwhy } = pwLevel(spw, [name.trim(), un, mail.trim()]);
  const pon = plv === "short" ? (spw ? 1 : 0) : plv === "weak" ? 1 : plv === "mid" ? 2 : 3;
  const canUp = name.trim().length > 0 && st === "free" && EMAIL_OK.test(mail.trim()) && (plv === "mid" || plv === "strong") && cpw === spw && !upBusy;
  async function submitUp(e: FormEvent) {
    e.preventDefault();
    if (!canUp) return;
    setUpErr(null); setUpBusy(true);
    try {
      const r = await api.register(name.trim(), un, mail.trim(), spw);
      finish("up", r.token, r.user);
    } catch (x) {
      setUpErr(isNet(x) ? { t: "Não deu para falar com o servidor", b: "Sem internet, ou o servidor está fora do ar agora. Nada foi criado. Tente de novo em instantes." } : { t: "Não deu para criar a conta", b: "Confira os dados e tente de novo." });
    }
    setUpBusy(false);
  }
  function openForgot() {
    const v = id.trim();
    if (!fmail && v.includes("@") && !v.startsWith("@")) setFmail(v);
    setFErr(""); setFg("ask");
  }
  async function submitForgot(e?: FormEvent) {
    e?.preventDefault();
    if (!EMAIL_OK.test(fmail.trim()) || fBusy) return;
    setFErr(""); setFBusy(true);
    try { await api.forgot(fmail.trim()); setFg("sent"); setCool(60); }
    catch (x) { if (isMany(x)) { setManyMsg((x as Error).message); setFErr("many"); } else setFErr(isNet(x) ? "conn" : "many"); }
    setFBusy(false);
  }
  function leaveReset(to: "" | "ask") {
    onResetDone?.();
    setNpw(""); setNcp(""); setNErr(""); setRs("check");
    if (to === "") { setId(ru.username ? "@" + ru.username : id); setPw(""); setInErr(""); }
    setFg(to);
  }
  const { lv: nlv, why: nwhy } = pwLevel(npw, [ru.name, ru.username]);
  const non = nlv === "short" ? (npw ? 1 : 0) : nlv === "weak" ? 1 : nlv === "mid" ? 2 : 3;
  const nmism = ncp.length > 0 && ncp !== npw;
  const canNew = (nlv === "mid" || nlv === "strong") && ncp === npw && !nBusy;
  async function submitNew(e: FormEvent) {
    e.preventDefault();
    if (!canNew) return;
    setNErr(""); setNBusy(true);
    try { await api.resetPassword(reset, npw); setRs("done"); }
    catch (x) {
      const m = (x as Error).message || "";
      if (isNet(x)) setNErr("Sem internet, ou o servidor está fora do ar agora. A senha não mudou. Tente de novo em instantes.");
      else if (/^Esse link não vale/.test(m)) setRs("bad");
      else setNErr(m);
    }
    setNBusy(false);
  }
  const ptype = show ? "text" : "password";
  const eye = (
    <button type="button" aria-label={show ? "Esconder a senha" : "Mostrar a senha"} onClick={() => setShow(!show)}>{ic(show ? P.EYEOFF : P.EYE)} <span>{show ? "Esconder" : "Mostrar"}</span></button>
  );
  const sugg = typeof uChk === "object" && uChk ? uChk.suggestions : [];

  return (
    <div className="axw">
      <div className={"ax-card" + (up ? " on" : "")}>
        <div className="ax-fw">
          {fg === "new" ? (
          <form className="ax-fm ax-fin ax-tf" onSubmit={submitNew} noValidate>
            {rs === "done" ? (
              <div className="ax-ok" role="status">
                <span className="ck">{ic(P.CHK, 30)}</span>
                <h1 className="ax-h" style={{ fontSize: 26 }}>Senha nova salva</h1>
                <p className="ax-sub" style={{ margin: 0 }}>Por segurança, saímos de todos os aparelhos. Entre com a senha nova.</p>
                <button type="button" className="btn block" onClick={() => leaveReset("")}>Entrar</button>
              </div>
            ) : (<>
            <div className="ax-tfh"><button type="button" className="ax-back" aria-label="Voltar para entrar" onClick={() => leaveReset("")}>{ic(P.BACK, 20)}</button><h1 className="ax-h" style={{ fontSize: 26 }}>Senha nova</h1></div>
            {rs === "check" && <p className="ax-sub ax-wait" style={{ margin: 0 }}><Spin /> Conferindo o link...</p>}
            {rs === "bad" && <><Fbox title="Esse link não vale mais" body="Ele vence em 30 minutos e só funciona uma vez. Peça outro, que chega na hora." /><button type="button" className="btn block" onClick={() => leaveReset("ask")}>Pedir outro link</button></>}
            {rs === "conn" && <><Fbox title="Não deu para falar com o servidor" body="Sem internet, ou o servidor está fora do ar agora. Tente de novo em instantes." /><button type="button" className="btn block" onClick={checkReset}>Tentar de novo</button></>}
            {rs === "ok" && <>
              <p className="ax-sub" style={{ margin: 0 }}>Para a conta <b style={{ fontFamily: "var(--fm)" }}>@{ru.username}</b>.</p>
              <label className="axl"><span className="mono">SENHA NOVA</span>
                <div className="axf">{ic(P.LOCK)}<input aria-label="Senha nova" type={ptype} autoComplete="new-password" autoFocus placeholder={`${PW_MIN} caracteres ou mais`} value={npw} onChange={(e) => { setNpw(e.target.value); setNErr(""); }} />{eye}</div></label>
              <div className="stack ax-pq" style={{ gap: 6, marginTop: -6 }}>
                <div className="pqbar" aria-hidden="true">{[0, 1, 2].map((i) => <span key={i} className={i < non ? (nlv === "short" || nlv === "weak" ? "bad" : "on") : ""} />)}</div>
                <div className={"hnt" + ((nlv === "short" && npw) || nlv === "weak" ? " bd" : nlv === "strong" ? " gd" : "")} aria-live="polite">{nlv === "strong" && ic(P.CHK, 14)}{nlv === "weak" && ic(P.BADP, 14)}<span>{pwHint(npw, nlv, nwhy)}</span></div>
              </div>
              <label className="axl"><span className="mono">CONFIRMAR SENHA</span>
                <div className={"axf" + (nmism ? " er" : ncp && !nmism ? " gd" : "")}>{ic(P.LOCK)}<input aria-label="Confirmar senha nova" type={ptype} autoComplete="new-password" placeholder="Repita a senha" value={ncp} onChange={(e) => setNcp(e.target.value)} /></div></label>
              {nmism && <div className="hnt bd" style={{ marginTop: -8 }}>{ic(P.BADP, 14)}<span>As senhas não são iguais.</span></div>}
              {ncp && !nmism && <div className="hnt gd" style={{ marginTop: -8 }}>{ic(P.CHK, 14)}<span>Senhas iguais</span></div>}
              {nErr && <Fbox title="Não deu para salvar" body={nErr} />}
              <button className="btn block" disabled={!canNew}>{nBusy ? <><Spin /> Salvando...</> : "Salvar senha nova"}</button>
              <p className="mu ax-note">Ao salvar, você sai de todos os aparelhos.</p>
            </>}
            </>)}
          </form>
          ) : fg ? (
          <form className="ax-fm ax-fin ax-tf" onSubmit={submitForgot} noValidate>
            <div className="ax-tfh"><button type="button" className="ax-back" aria-label="Voltar para entrar" onClick={() => setFg("")}>{ic(P.BACK, 20)}</button><h1 className="ax-h" style={{ fontSize: 26 }}>{fg === "sent" ? "Confira seu e-mail" : "Esqueci a senha"}</h1></div>
            {fg === "ask" ? <>
              <p className="ax-sub" style={{ margin: 0 }}>Digite o e-mail da sua conta. Mandamos um link para criar uma senha nova.</p>
              <label className="axl"><span className="mono">E-MAIL</span>
                <div className="axf">{ic(MAIL)}<input ref={fmRef} aria-label="E-mail da conta" type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} placeholder="voce@email.com" value={fmail} onChange={(e) => { setFmail(e.target.value); setFErr(""); }} /></div></label>
              {fErr === "conn" && <Fbox title="Não deu para falar com o servidor" body="Sem internet, ou o servidor está fora do ar agora. Nada foi enviado. Tente de novo em instantes." />}
              {fErr === "many" && <Fbox title="Muitos pedidos seguidos" body={manyMsg || "Por segurança, espere alguns minutos e tente de novo."} />}
              <button className="btn block" disabled={!EMAIL_OK.test(fmail.trim()) || fBusy}>{fBusy ? <><Spin /> Enviando...</> : "Enviar link"}</button>
            </> : <>
              <div className="ax-sent"><span className="ck">{ic(MAIL, 26)}</span>
                <p>Se existir uma conta com <b>{fmail.trim()}</b>, o link chega em instantes. Ele vale 30 minutos.</p></div>
              <p className="mu ax-note">Não chegou? Olhe também o spam e a aba Promoções.</p>
              {fErr === "conn" && <Fbox title="Não deu para falar com o servidor" body="Sem internet, ou o servidor está fora do ar agora. Tente de novo em instantes." />}
              {fErr === "many" && <Fbox title="Muitos pedidos seguidos" body={manyMsg || "Por segurança, espere alguns minutos e tente de novo."} />}
              <button type="button" className="btn block" onClick={() => setFg("")}>Voltar para entrar</button>
              <div className="row ax-sentr">
                <button type="button" className="lk" disabled={cool > 0 || fBusy} onClick={() => submitForgot()}>{fBusy ? "Reenviando..." : cool > 0 ? `Reenviar em ${cool} s` : "Reenviar o link"}</button>
                <button type="button" className="lk" onClick={() => { setFErr(""); setFg("ask"); }}>Usar outro e-mail</button>
              </div>
            </>}
          </form>
          ) : tf ? (
          <form className="ax-fm ax-fin ax-tf" onSubmit={submitTf} noValidate>
            <div className="ax-tfh"><button type="button" className="ax-back" aria-label="Voltar para entrar" onClick={backTf}>{ic(P.BACK, 20)}</button><h1 className="ax-h" style={{ fontSize: 26 }}>Duas etapas</h1></div>
            <p className="ax-sub" style={{ margin: 0 }}>{tf === "backup" ? "Digite um dos seus códigos de reserva. Cada um vale uma vez." : "Abra o seu app autenticador e digite o código de 6 dígitos."}</p>
            <div className="axl"><span className="mono">{tf === "backup" ? "CÓDIGO DE RESERVA" : "CÓDIGO DO APP"}</span>
              <div className={"axf" + (tfe === "bad" ? " er" : "")}>{ic(P.LOCK)}<input ref={tfRef} aria-label="Código de segurança" type="text" inputMode={tf === "backup" ? "text" : "numeric"} autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} placeholder={tf === "backup" ? "XXXX-XXXX" : "000 000"} value={tfv} onChange={(e) => typeTf(e.target.value)} /></div>
              {tfe === "bad" && !inBusy && <div className="hnt bd">{ic(P.BADP, 14)}<span>{tf === "backup" ? "Esse código de reserva não vale. Confira e lembre que cada um só vale uma vez." : "Esse código não confere. Ele muda a cada 30 segundos, digite o que está aparecendo agora."}</span></div>}
            </div>
            {tfe === "exp" && <Fbox title="O tempo para digitar o código acabou" body="Por segurança, é preciso entrar de novo. Toque na seta para voltar." />}
            {inErr === "conn" && <Fbox title="Não deu para falar com o servidor" body="Sem internet, ou o servidor está fora do ar agora. Tente de novo em instantes." />}
            {inErr === "many" && <Fbox title="Entrar pausado por segurança" body={manyMsg} />}
            <button className="btn block" disabled={!canTf}>{inBusy ? <><Spin /> Confirmando...</> : "Confirmar"}</button>
            <button type="button" className="lk" style={{ alignSelf: "flex-start" }} onClick={() => { setTf(tf === "code" ? "backup" : "code"); setTfv(""); setTfe(""); setInErr(""); }}>{tf === "backup" ? "Usar o código do app" : "Usar um código de reserva"}</button>
          </form>
          ) : (
          <form className="ax-fm ax-fin" onSubmit={submitIn} noValidate>
              <h1 className="ax-h">Entrar</h1>
              <p className="ax-sub">Continue seus estudos de onde parou.</p>
              <label className="axl"><span className="mono">E-MAIL OU @USUÁRIO</span>
                <div className={"axf" + (inErr === "cred" ? " er" : "")}>{ic(MAIL)}<input aria-label="E-mail ou @usuário" autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="voce@email.com ou @usuario" value={id} onChange={(e) => { setId(e.target.value); setInErr(""); }} /></div></label>
              <label className="axl"><span className="mono">SENHA</span>
                <div className={"axf" + (inErr === "cred" ? " er" : "")}>{ic(P.LOCK)}<input aria-label="Senha" type={ptype} autoComplete="current-password" placeholder="Sua senha" value={pw} onChange={(e) => { setPw(e.target.value); setInErr(""); }} />{eye}</div></label>
              <button type="button" className="lk ax-fgl" onClick={openForgot}>Esqueci a senha</button>
              {inErr === "cred" && <Fbox title="E-mail, @usuário ou senha incorretos" body="Confira os dados e tente de novo. Por segurança, não dizemos qual dos dois está errado." />}
              {inErr === "conn" && <Fbox title="Não deu para falar com o servidor" body="Sem internet, ou o servidor está fora do ar agora. Seus dados não foram afetados. Tente de novo em instantes." />}
              {inErr === "many" && <Fbox title="Entrar pausado por segurança" body={manyMsg} />}
              <OfflineLoginNote />
              <button className="btn block" style={{ marginTop: 4 }} disabled={!id.trim() || !pw || inBusy}>{inBusy ? <><Spin /> Entrando...</> : "Entrar"}</button>
            </form>
          )}

          <form className="ax-fm ax-fup" style={{ gap: 12 }} onSubmit={submitUp} noValidate>
            <h1 className="ax-h">Criar conta</h1>
            <p className="ax-sub">Leva menos de um minuto.</p>
            <label className="axl"><span className="mono">NOME (COMO APARECE PARA OS OUTROS)</span>
              <div className="axf">{ic(USER)}<input aria-label="Nome" autoComplete="name" maxLength={60} placeholder="Como você quer ser chamado" value={name} onChange={(e) => setName(e.target.value)} /></div></label>
            <div className="axl">
              <div style={{ position: "relative" }}>
                <div className="lbr"><label className="mono" htmlFor="ax-un" style={{ letterSpacing: ".06em" }}>@USUÁRIO</label>
                  <button type="button" className="infob" aria-label="O que é o @usuário" aria-haspopup="dialog" aria-expanded={info} onClick={() => setInfo(!info)}>{ic(IC.info, 16)}</button></div>
                {info && (
                  <div className="pop" role="dialog" aria-label="O que é o @usuário" style={{ top: 30, width: "min(340px,100%)" }}>
                    <div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}><strong>O que é o @usuário</strong><button type="button" className="more" aria-label="Fechar" onClick={() => setInfo(false)}>{ic(IC.x, 16)}</button></div>
                    <div className="pi"><b>Seu identificador</b><span>É único e aparece ao lado do seu nome. Na Classe, as pessoas vão te encontrar e te convidar por ele.</span></div>
                    <div className="pi"><b>Seu e-mail fica privado</b><span>Ninguém vê o seu e-mail. Só o @usuário e o nome aparecem.</span></div>
                    <div className="pi"><b>Dá para trocar depois</b><span>Você muda o @usuário nas configurações do perfil.</span></div>
                  </div>
                )}
              </div>
              <div className={"axf" + (uBad ? " er" : st === "free" ? " gd" : "")}>{ic(AT)}<input id="ax-un" aria-label="@usuário" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={20} placeholder="seuusuario" value={un} onChange={(e) => setUn(e.target.value.toLowerCase().replace(/\s/g, ""))} /></div>
              <div className={"hnt" + (uBad || uChk === "net" ? " bd" : st === "free" ? " gd" : "")} aria-live="polite">
                {!uChk && <span>3 a 20 caracteres: letras minúsculas, números, _ ou .</span>}
                {uChk === "busy" && <><Spin /><span>Verificando se está livre...</span></>}
                {uChk === "net" && <>{ic(P.BADP, 14)}<span>Não deu para verificar agora. Sem internet, ou o servidor está fora do ar.</span></>}
                {st === "free" && <>{ic(P.CHK, 14)}<span>@{un} está livre</span></>}
                {st === "short" && <>{ic(P.BADP, 14)}<span>Use pelo menos 3 caracteres.</span></>}
                {st === "bad" && <>{ic(P.BADP, 14)}<span>Só letras minúsculas, números, _ e . (sem espaços, acentos ou hífen).</span></>}
                {st === "taken" && <>{ic(P.BADP, 14)}<span>@{un} já está em uso.{sugg.length ? " Que tal um destes?" : ""}</span></>}
              </div>
              {st === "taken" && sugg.length > 0 && <div className="chp">{sugg.map((s) => <button type="button" key={s} onClick={() => setUn(s)}>@{s}</button>)}</div>}
            </div>
            <label className="axl"><span className="mono">E-MAIL</span>
              <div className="axf">{ic(MAIL)}<input aria-label="E-mail" type="email" autoComplete="email" autoCapitalize="none" placeholder="voce@email.com" value={mail} onChange={(e) => setMail(e.target.value)} /></div></label>
            <label className="axl"><span className="mono">SENHA</span>
              <div className="axf">{ic(P.LOCK)}<input aria-label="Senha" type={ptype} autoComplete="new-password" placeholder={`${PW_MIN} caracteres ou mais`} value={spw} onChange={(e) => setSpw(e.target.value)} />{eye}</div></label>
            <div className="stack ax-pq" style={{ gap: 6, marginTop: -6 }}>
              <div className="pqbar" aria-hidden="true">{[0, 1, 2].map((i) => <span key={i} className={i < pon ? (plv === "short" || plv === "weak" ? "bad" : "on") : ""} />)}</div>
              <div className={"hnt" + ((plv === "short" && spw) || plv === "weak" ? " bd" : plv === "strong" ? " gd" : "")} aria-live="polite">{plv === "strong" && ic(P.CHK, 14)}{plv === "weak" && ic(P.BADP, 14)}<span>{pwHint(spw, plv, pwhy)}</span></div>
            </div>
            <label className="axl"><span className="mono">CONFIRMAR SENHA</span>
              <div className={"axf" + (mism ? " er" : cpw && !mism ? " gd" : "")}>{ic(P.LOCK)}<input aria-label="Confirmar senha" type={ptype} autoComplete="new-password" placeholder="Repita a senha" value={cpw} onChange={(e) => setCpw(e.target.value)} /></div></label>
            {mism && <div className="hnt bd" style={{ marginTop: -8 }}>{ic(P.BADP, 14)}<span>As senhas não são iguais.</span></div>}
            {cpw && !mism && <div className="hnt gd" style={{ marginTop: -8 }}>{ic(P.CHK, 14)}<span>Senhas iguais</span></div>}
            {upErr && <Fbox title={upErr.t} body={upErr.b} />}
            <button className="btn block" style={{ marginTop: 6 }} disabled={!canUp}>{upBusy ? <><Spin /> Criando a conta...</> : "Criar conta"}</button>
          </form>
        </div>

        <div className="ax-pn">
          {DECO}
          <div className="ax-br"><Mark s={26} /><span>Engram</span></div>
          <div className="ax-trk">
            <div className="ax-pc ax-pup"><h2>Que bom te ver de novo</h2><p>Já tem conta? Entre e continue exatamente de onde parou.</p><button type="button" className="axg" onClick={() => setUp(false)}>Entrar</button></div>
            <div className="ax-pc ax-pin"><h2>Novo por aqui?</h2><p>Crie sua conta e transforme suas fontes em cartões, questões e resumos para estudar melhor.</p><button type="button" className="axg" onClick={() => setUp(true)}>Criar conta</button></div>
          </div>
        </div>

        {done && (
          <div className="axdn" role="status">
            <span className="ck">{ic(P.CHK, 32)}</span>
            {done === "up" ? (
              <><h1 className="ax-h" style={{ fontSize: 26 }}>Conta criada</h1><p style={{ lineHeight: 1.55 }}>Bem-vindo, {name.trim()}. Seu @usuário é <b style={{ fontFamily: "var(--fm)" }}>@{un}</b>.</p><p className="mu" style={{ fontSize: 13, lineHeight: 1.5, maxWidth: 320 }}>Você pode ajustar o seu personagem e o perfil depois, em Configurações.</p></>
            ) : (
              <><h1 className="ax-h" style={{ fontSize: 26 }}>Bem-vindo de volta</h1><p className="mu" style={{ lineHeight: 1.55 }}>Abrindo os seus estudos...</p></>
            )}
            <span className="spin mu" style={{ display: "inline-flex" }}>{ic(P.SPIN, 20)}</span>
          </div>
        )}
      </div>
      <div className="ltw"><ThemePicker theme={theme} setTheme={setTheme} /></div>
    </div>
  );
}
