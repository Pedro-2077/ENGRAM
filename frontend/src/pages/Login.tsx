import { FormEvent, useEffect, useRef, useState } from "react";
import { UserState, api, auth } from "../api";
import { Ico, IC } from "../components";
import { P } from "../profile/icons";
import { setMe } from "../profile/me";
import { Theme } from "../theme";

type Props = {
  onDone: () => void;
  theme: Theme;
  setTheme: (t: Theme) => void;
  ThemePicker: (p: { theme: Theme; setTheme: (t: Theme) => void }) => JSX.Element;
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
const Spin = () => <span className="spin" style={{ display: "inline-flex" }}>{ic(P.SPIN, 16)}</span>;

export function Login({ onDone, theme, setTheme, ThemePicker }: Props) {
  const [up, setUp] = useState(false);
  const [done, setDone] = useState<"" | "in" | "up">("");
  const [show, setShow] = useState(false);
  // entrar
  const [id, setId] = useState("");
  const [pw, setPw] = useState("");
  const [inErr, setInErr] = useState<"" | "cred" | "conn" | "2fa">("");
  const [inBusy, setInBusy] = useState(false);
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
      if (r.need_2fa) setInErr("2fa");
      else if (r.token && r.user) finish("in", r.token, r.user);
    } catch (x) { setInErr(isNet(x) ? "conn" : "cred"); }
    setInBusy(false);
  }

  const st = typeof uChk === "object" && uChk ? uChk.state : "";
  const uBad = st === "taken" || st === "short" || st === "bad";
  const mism = cpw.length > 0 && cpw !== spw;
  const canUp = name.trim().length > 0 && st === "free" && EMAIL_OK.test(mail.trim()) && spw.length >= 6 && cpw === spw && !upBusy;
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
  const ptype = show ? "text" : "password";
  const eye = (
    <button type="button" aria-label={show ? "Esconder a senha" : "Mostrar a senha"} onClick={() => setShow(!show)}>{ic(show ? P.EYEOFF : P.EYE)} <span>{show ? "Esconder" : "Mostrar"}</span></button>
  );
  const sugg = typeof uChk === "object" && uChk ? uChk.suggestions : [];

  return (
    <div className="axw">
      <div className={"ax-card" + (up ? " on" : "")}>
        <div className="ax-fw">
          <form className="ax-fm ax-fin" onSubmit={submitIn} noValidate>
            <h1 className="ax-h">Entrar</h1>
            <p className="ax-sub">Continue seus estudos de onde parou.</p>
            <label className="axl"><span className="mono">E-MAIL OU @USUÁRIO</span>
              <div className={"axf" + (inErr === "cred" ? " er" : "")}>{ic(MAIL)}<input aria-label="E-mail ou @usuário" autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="voce@email.com ou @usuario" value={id} onChange={(e) => { setId(e.target.value); setInErr(""); }} /></div></label>
            <label className="axl"><span className="mono">SENHA</span>
              <div className={"axf" + (inErr === "cred" ? " er" : "")}>{ic(P.LOCK)}<input aria-label="Senha" type={ptype} autoComplete="current-password" placeholder="Sua senha" value={pw} onChange={(e) => { setPw(e.target.value); setInErr(""); }} />{eye}</div></label>
            {inErr === "cred" && <Fbox title="E-mail, @usuário ou senha incorretos" body="Confira os dados e tente de novo. Por segurança, não dizemos qual dos dois está errado." />}
            {inErr === "conn" && <Fbox title="Não deu para falar com o servidor" body="Sem internet, ou o servidor está fora do ar agora. Seus dados não foram afetados. Tente de novo em instantes." />}
            {inErr === "2fa" && <Fbox title="Esta conta usa duas etapas" body="O passo do código ainda não está disponível nesta versão do Engram. Ele chega na próxima atualização." />}
            <button className="btn block" style={{ marginTop: 4 }} disabled={!id.trim() || !pw || inBusy}>{inBusy ? <><Spin /> Entrando...</> : "Entrar"}</button>
          </form>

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
              <div className="axf">{ic(P.LOCK)}<input aria-label="Senha" type={ptype} autoComplete="new-password" placeholder="Mínimo 6 caracteres" value={spw} onChange={(e) => setSpw(e.target.value)} />{eye}</div></label>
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
      <div style={{ maxWidth: 300, width: "100%" }}><ThemePicker theme={theme} setTheme={setTheme} /></div>
    </div>
  );
}
