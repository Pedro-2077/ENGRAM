import { useEffect, useMemo, useState } from "react";
import qrcode from "qrcode-generator";
import { SecurityInfo, api } from "../api";
import { Dots } from "../components";
import { go } from "../router";
import { P } from "./icons";
import { setMe, useMe } from "./me";
import { EmailGate } from "./EmailConfirm";
import { Dlg, Head, LoadFail, PI, Skel, Spin, failText } from "./ui";

function Qr({ text }: { text: string }) {
  const svg = useMemo(() => {
    const q = qrcode(0, "M"); q.addData(text); q.make();
    const n = q.getModuleCount(), m = 2; let d = "";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`;
    return { d, s: n + m * 2 };
  }, [text]);
  return (
    <svg className="pqqr" viewBox={`0 0 ${svg.s} ${svg.s}`} role="img" aria-label="QR code para o app autenticador" shapeRendering="crispEdges">
      <rect width={svg.s} height={svg.s} fill="#fff" /><path d={svg.d} fill="#000" />
    </svg>
  );
}

async function copyText(t: string) {
  try { await navigator.clipboard.writeText(t); } catch {
    const a = document.createElement("textarea"); a.value = t; document.body.appendChild(a); a.select(); try { document.execCommand("copy"); } catch { /* */ } a.remove();
  }
}
const group4 = (s: string) => s.replace(/\s/g, "").replace(/(.{4})/g, "$1 ").trim();
const digits = (s: string) => s.replace(/\D/g, "").slice(0, 6);

function Codes({ codes, onDone, cta, busy, err }: { codes: string[]; onDone: () => void; cta: string; busy: boolean; err: string }) {
  const [ok, setOk] = useState(false);
  const [copied, setCopied] = useState(false);
  const txt = codes.join("\n");
  const dl = () => {
    const b = new Blob(["Engram - códigos de reserva\nCada código vale uma vez.\n\n" + txt + "\n"], { type: "text/plain" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = "engram-codigos-de-reserva.txt"; a.click(); URL.revokeObjectURL(a.href);
  };
  return (
    <div className="panel stack" style={{ gap: 16 }}>
      <div className="pqhd"><span className="pqli"><PI d={P.KEYI} s={26} /></span><div className="pqct2"><b style={{ fontSize: 17 }}>Guarde os códigos de reserva</b><span>Se perder o celular, cada código deixa você entrar uma vez. Eles não aparecem de novo.</span></div></div>
      <div className="pqcodes">{codes.map((c) => <span key={c}>{c}</span>)}</div>
      <div className="row" style={{ gap: 8 }}>
        <button className="btn2" onClick={async () => { await copyText(txt); setCopied(true); window.setTimeout(() => setCopied(false), 2500); }}><PI d={copied ? P.CHK : P.COPYI} s={18} /> {copied ? "Copiados" : "Copiar todos"}</button>
        <button className="btn2" onClick={dl}><PI d={P.DLI} s={18} /> Baixar</button>
      </div>
      <label className="pqck">
        <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} /><span className="pqcb2" />
        <span className="pqct2"><b>Guardei os códigos num lugar seguro</b><span>Fora do celular, por exemplo no gerenciador de senhas.</span></span>
      </label>
      {err && <div className="fbox" role="alert"><p className="mono" style={{ color: "var(--dg)" }}>NÃO DEU CERTO</p><p style={{ fontSize: 14 }}>{err}</p></div>}
      <button className="btn block" disabled={!ok || busy} onClick={onDone}>{busy ? "Aguarde..." : cta}</button>
    </div>
  );
}

type Phase = "load" | "off" | "setup" | "codes" | "on" | "regen";

export function DuasEtapas({ onDone }: { onDone: (m: string) => void }) {
  const { me } = useMe();
  const [phase, setPhase] = useState<Phase>("load");
  const [sec, setSec] = useState<SecurityInfo | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  const [pw, setPw] = useState("");
  const [pwErr, setPwErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = useState("");
  const [codeErr, setCodeErr] = useState("");
  const [codes, setCodes] = useState<string[]>([]);
  const [fin, setFin] = useState("");
  const [leave, setLeave] = useState(false);
  const [off, setOff] = useState(false);
  const [regen, setRegen] = useState(false);
  const [dcode, setDcode] = useState("");
  const [dfail, setDfail] = useState<{ title: string; body: string } | null>(null);
  const [kcopied, setKcopied] = useState(false);

  const load = async () => {
    setLoadErr(false); setPhase("load");
    try { const s = await api.security(); setSec(s); setPhase(s.tfa ? "on" : "off"); } catch { setLoadErr(true); }
  };
  useEffect(() => { load(); }, []);

  const start = async () => {
    setBusy(true); setPwErr("");
    try { setKey(await api.tfaStart(pw)); setPw(""); setCode(""); setCodeErr(""); setPhase("setup"); }
    catch (e) { setPwErr(/senha/i.test((e as Error).message) ? "Essa não é a sua senha. Confira e tente de novo." : failText(e).body); }
    setBusy(false);
  };
  const confirm = async () => {
    setBusy(true); setCodeErr("");
    try { const r = await api.tfaConfirm(code); setCodes(r.codes); setPhase("codes"); }
    catch (e) { setCodeErr(/^Sem conexão/.test((e as Error).message) ? "Sem internet, ou o servidor está fora do ar. Tente de novo." : "Esse código não confere. Ele muda a cada 30 segundos, digite o que está aparecendo agora."); }
    setBusy(false);
  };
  const finish = async () => {
    setBusy(true); setFin("");
    try { setMe(await api.tfaFinish()); onDone("Duas etapas ligadas"); await load(); }
    catch (e) { setFin(failText(e).body); }
    setBusy(false);
  };
  const cancel = async () => { try { await api.tfaCancel(); } catch { /* o servidor limpa na próxima tentativa */ } setLeave(false); go("/config/seguranca"); };
  const onBack = () => { if (phase === "setup" || phase === "codes") setLeave(true); else go("/config/seguranca"); };

  const runRegen = async () => {
    setBusy(true); setDfail(null);
    try { const r = await api.tfaRegenerate(); setCodes(r.codes); setRegen(false); setPhase("regen"); }
    catch (e) { setDfail(failText(e)); }
    setBusy(false);
  };
  const runOff = async () => {
    setBusy(true); setDfail(null);
    try { setMe(await api.tfaDisable(dcode)); setOff(false); setDcode(""); onDone("Duas etapas desligadas"); await load(); }
    catch (e) { setDfail(/^Sem conexão/.test((e as Error).message) ? failText(e) : { title: "Esse código não confere", body: "Digite o código que o app mostra agora, ou um código de reserva." }); }
    setBusy(false);
  };

  const menu = phase === "on" ? <Dots label="Mais opções das duas etapas" boxed items={[{ label: "Desligar as duas etapas...", danger: true, onClick: () => { setDfail(null); setDcode(""); setOff(true); } }]} /> : undefined;
  return (
    <div className="rdset">
      <Head title="Duas etapas" onBack={onBack} backLabel="Voltar para a segurança" right={menu} />
      {loadErr && <LoadFail title="Não deu para abrir as duas etapas" onRetry={load} />}
      {phase === "load" && !loadErr && <div aria-busy="true"><Skel h={200} /></div>}

      {phase === "off" && me?.email_ok === false && <EmailGate me={me} title="Confirme seu e-mail antes de ligar as duas etapas" />}
      {phase === "off" && me?.email_ok !== false && (
        <form className="panel stack" style={{ gap: 16 }} onSubmit={(e) => { e.preventDefault(); if (pw && !busy) start(); }}>
          <div className="pqhd"><span className="pqli"><PI d={P.SHIELDI} s={26} /></span><div className="pqct2"><b style={{ fontSize: 17 }}>Proteja a sua conta com um segundo passo</b><span>Ao entrar, além da senha, você digita um código do app autenticador no celular.</span></div></div>
          <label className="stack" style={{ gap: 6 }}>
            <span className="mono">CONFIRME A SUA SENHA</span>
            <div className={"fld" + (pwErr ? " er" : "")}><input aria-label="Sua senha" type="password" autoComplete="current-password" placeholder="Sua senha" value={pw} onChange={(e) => { setPw(e.target.value); setPwErr(""); }} /></div>
          </label>
          {pwErr && <div className="hnt bd" role="alert"><PI d={P.BADP} s={14} /><span>{pwErr}</span></div>}
          <button className="btn block" disabled={!pw || busy}>{busy ? <><Spin /> Aguarde...</> : "Continuar"}</button>
        </form>
      )}

      {phase === "setup" && key && (
        <form className="panel stack" style={{ gap: 18 }} onSubmit={(e) => { e.preventDefault(); if (code.length === 6 && !busy) confirm(); }}>
          <div className="pqstp"><span className="pqn">1</span><div className="pqct2"><b>Instale um app autenticador</b><span>Google Authenticator, Microsoft Authenticator, Authy ou 1Password.</span></div></div>
          <div className="pqstp"><span className="pqn">2</span><div className="pqct2"><b>Escaneie o QR code</b><span>No app, toque em adicionar conta e aponte a câmera.</span></div></div>
          <div className="pqqrw">
            <Qr text={key.uri} />
            <div className="pqkey"><span className="mono">OU DIGITE A CHAVE</span><b>{group4(key.secret)}</b>
              <button type="button" className="lkb" onClick={async () => { await copyText(key.secret); setKcopied(true); window.setTimeout(() => setKcopied(false), 2500); }}><PI d={kcopied ? P.CHK : P.COPYI} s={16} /> {kcopied ? "Chave copiada" : "Copiar a chave"}</button></div>
          </div>
          <div className="pqstp"><span className="pqn">3</span><div className="pqct2"><b>Digite o código de 6 dígitos</b><span>É o número que o app mostra agora.</span></div></div>
          <div style={{ paddingLeft: 38 }} className="stack">
            <label className="stack" style={{ gap: 6 }}>
              <span className="mono">CÓDIGO DO APP</span>
              <div className={"fld" + (codeErr ? " er" : "")}><input aria-label="Código do app" inputMode="numeric" autoComplete="one-time-code" placeholder="000 000" value={code.length > 3 ? code.slice(0, 3) + " " + code.slice(3) : code} onChange={(e) => { setCode(digits(e.target.value)); setCodeErr(""); }} /></div>
            </label>
            {codeErr && <div className="hnt bd" role="alert"><PI d={P.BADP} s={14} /><span>{codeErr}</span></div>}
            <div className="row" style={{ gap: 10 }}>
              <button className="btn" disabled={code.length !== 6 || busy}>{busy ? <><Spin /> Confirmando...</> : "Confirmar"}</button>
              <button type="button" className="btn2" onClick={() => setLeave(true)}>Cancelar</button>
            </div>
          </div>
        </form>
      )}

      {phase === "codes" && <Codes codes={codes} cta="Concluir" busy={busy} err={fin} onDone={finish} />}
      {phase === "regen" && <Codes codes={codes} cta="Fechar" busy={false} err="" onDone={() => { setCodes([]); load(); }} />}

      {phase === "on" && sec && (
        <div className="stack" style={{ gap: 10 }}>
          <div className="panel pqcd" style={{ padding: 16 }}>
            <span className="pqli"><PI d={P.SHIELDCI} s={28} /></span>
            <div className="pqcn"><b>Ligada</b><span>Ao entrar, pedimos o código do seu app autenticador.</span></div>
          </div>
          <button className="pqlk" onClick={() => { setDfail(null); setRegen(true); }}>
            <span className="pqli"><PI d={P.KEYI} s={22} /></span>
            <span className="pqlt"><b>Códigos de reserva</b><span>{sec.backup_left} {sec.backup_left === 1 ? "restante" : "restantes"} · gerar novos</span></span>
            <PI d={P.RIGHT} s={18} />
          </button>
        </div>
      )}

      {leave && (
        <Dlg title="Sair sem ligar as duas etapas?" cta="Sair" busy={false} onCancel={() => setLeave(false)} onOk={cancel}>
          <p style={{ lineHeight: 1.55 }}>A configuração não foi concluída e a conta continua só com a senha. Você pode começar de novo quando quiser.</p>
        </Dlg>
      )}
      {regen && (
        <Dlg title="Gerar novos códigos de reserva?" cta="Gerar novos" danger busy={busy} err={dfail} onCancel={() => setRegen(false)} onOk={runRegen}>
          <p style={{ lineHeight: 1.55 }}>Os códigos de reserva de hoje deixam de valer. Os novos aparecem uma vez só.</p>
        </Dlg>
      )}
      {off && (
        <Dlg title="Desligar as duas etapas?" cta="Desligar" danger busy={busy} disabled={dcode.replace(/\s/g, "").length < 6} err={dfail} onCancel={() => setOff(false)} onOk={runOff}>
          <p style={{ lineHeight: 1.55 }}>A conta volta a depender só da senha. Os seus códigos de reserva deixam de valer.</p>
          <label className="stack" style={{ gap: 6 }}>
            <span className="mono">CÓDIGO DO APP PARA CONFIRMAR</span>
            <div className="fld"><input aria-label="Código do app" autoComplete="one-time-code" placeholder="000 000" value={dcode} onChange={(e) => setDcode(e.target.value.slice(0, 12))} onKeyDown={(e) => { if (e.key === "Enter" && !busy && dcode.replace(/\s/g, "").length >= 6) runOff(); }} /></div>
          </label>
        </Dlg>
      )}
    </div>
  );
}
