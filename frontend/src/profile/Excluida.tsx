import { useState } from "react";
import { api } from "../api";
import { longDate, setMe } from "./me";
import { Spin, failText } from "./ui";

/** Tela única para conta em exclusão: restaurar ou sair. */
export function Excluida({ purgeAt, onLogout }: { purgeAt: string; onLogout: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const restore = async () => {
    setBusy(true); setErr("");
    try { setMe(await api.restoreAccount()); } catch (e) { setErr(failText(e).body); setBusy(false); }
  };
  return (
    <div className="pqcen" style={{ padding: 20 }}>
      <div className="panel stack" style={{ maxWidth: 440, width: "100%", gap: 14, textAlign: "left" }}>
        <span className="mono" style={{ color: "var(--dg)" }}>CONTA EM EXCLUSÃO</span>
        <h1 style={{ fontSize: 24 }}>Sua conta será apagada em {longDate(purgeAt)}</h1>
        <p style={{ lineHeight: 1.55 }}>Até lá, é só restaurar para voltar a usar tudo como estava: personagem, matérias, cartões e revisões. As chaves de IA foram apagadas e precisam ser colocadas de novo.</p>
        {err && <div className="fbox" role="alert"><p className="mono" style={{ color: "var(--dg)" }}>NÃO DEU CERTO</p><p style={{ fontSize: 14 }}>{err}</p></div>}
        <button className="btn block" disabled={busy} onClick={restore}>{busy ? <><Spin /> Restaurando...</> : "Restaurar minha conta"}</button>
        <button className="btn2 block" disabled={busy} onClick={onLogout}>Sair</button>
      </div>
    </div>
  );
}
