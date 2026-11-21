import { useEffect, useState } from "react";
import { DL_NEEDS_NET, fmtBytes, keepUpToDate, notify, PackKind, planOf, PlanItem, removeDownload, startDownload, useDownload } from "./downloads";
import { isOffline, useNet } from "./offline";

export const DL = "M12 4v11 M7.5 10.5L12 15l4.5-4.5 M5 20h14";
export const DLOK = "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M8 12.5l2.8 2.8L16 9.5";
const TRASH = "M4 7h16 M10 11v6 M14 11v6 M6 7l1 13h10l1-13 M9 7V4h6v3";

export function DIco({ d, s = 20 }: { d: string; s?: number }) {
  return <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
}

/** Círculo que enche enquanto baixa. */
function Ring({ pct, s = 22 }: { pct: number; s?: number }) {
  const r = 9, c = 2 * Math.PI * r;
  return (
    <svg className="dlring" width={s} height={s} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r={r} fill="none" stroke="var(--bd)" strokeWidth="2.4" />
      <circle cx="12" cy="12" r={r} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeDasharray={`${(c * pct) / 100} ${c}`} transform="rotate(-90 12 12)" />
      <path d="M12 8.5v6 M9.5 12.2 12 14.6l2.5-2.4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const pl = (n: number, um: string, v: string) => `${n} ${n === 1 ? um : v}`;
function what(kind: PackKind, list: { type: string }[]): string {
  if (kind === "col") return pl(list.length, "áudio", "áudios");
  if (list.length && list.every((x) => x.type === "pdf")) return pl(list.length, "PDF", "PDFs");
  return pl(list.length, "arquivo", "arquivos");
}

/**
 * Botão ↓ "Baixar para usar sem internet" de uma coleção do inglês (ao lado de "Ouvir tudo") ou de uma turma (no cartão roxo).
 * Tocar mostra o tamanho antes de baixar; baixado, vira ✓ verde e tocar mostra "Remover download".
 */
export function DlButton({ kind, id, name, keys, hero }: { kind: PackKind; id: number; name: string; keys?: string[]; hero?: boolean }) {
  useNet();
  const d = useDownload(kind, id, keys);
  const off = isOffline();
  const [pop, setPop] = useState<"" | "ask" | "menu">("");
  const [plan, setPlan] = useState<PlanItem[] | null>(null);
  const [err, setErr] = useState("");
  const col = kind === "col";

  // baixado e entrou arquivo novo: baixa sozinho quando tem internet
  useEffect(() => { if (d.state === "new" && !off) keepUpToDate(kind, id); }, [d.state, off, kind, id]);
  useEffect(() => {
    if (!pop) return;
    const h = (e: PointerEvent) => { if (!(e.target as Element).closest(".dlw")) setPop(""); };
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setPop(""); };
    document.addEventListener("pointerdown", h); window.addEventListener("keydown", k);
    return () => { document.removeEventListener("pointerdown", h); window.removeEventListener("keydown", k); };
  }, [pop]);

  const click = () => {
    if (pop) { setPop(""); return; }
    if (d.state === "nd") {
      if (off) { notify(DL_NEEDS_NET); return; }
      setPop("ask"); setPlan(null); setErr("");
      planOf(kind, id).then(setPlan).catch((e) => setErr((e as Error).message || "Não deu para ver o tamanho."));
      return;
    }
    setPop("menu");
  };
  const go = () => {
    setPop("");
    startDownload(kind, id, name).then((ok) => {
      if (!ok) notify({ title: "O download parou no meio", text: "O que já baixou fica salvo. O resto baixa sozinho quando a internet voltar." });
    });
  };

  const label = d.state === "ing" ? `Baixando · ${d.pct}%` : d.state === "ok" ? "Baixado neste aparelho" : d.state === "new" ? "Tem arquivo novo para baixar"
    : col ? "Baixar para ouvir sem internet" : "Baixar materiais para abrir sem internet";
  const cls = "dlb" + (hero ? "" : " bx") + (d.state === "ok" ? " ok" : d.state === "ing" ? " ing" : "") + (pop ? " on" : "") + (off && d.state === "nd" ? " dim" : "");
  const icon = d.state === "ing" ? <Ring pct={d.pct} /> : d.state === "ok" ? <DIco d={DLOK} /> : <><DIco d={DL} />{d.state === "new" && <span className="dot" />}</>;
  const total = plan ? plan.reduce((a, x) => a + x.size, 0) : 0;

  const btn = (
    <span className="dlw">
      <button type="button" className={cls} title={label} aria-label={label} aria-expanded={!!pop} onClick={click}>{icon}</button>
      {pop === "ask" && (
        <div className="dlpop" role="dialog" aria-label={col ? "Baixar coleção" : "Baixar materiais"}>
          <h3><DIco d={DL} s={18} />{col ? "Baixar para ouvir sem internet" : "Baixar materiais da turma"}</h3>
          {err ? <p className="err">{err}</p> : !plan ? <p>Vendo o tamanho…</p> : plan.length === 0
            ? <p>{col ? "Nenhum áudio nesta coleção ainda." : "Nenhum arquivo nesta turma ainda."}</p>
            : <div className="big"><b>{what(kind, plan)}</b>{col ? " das lições" : ""} · <b>{fmtBytes(total)}</b></div>}
          {plan && plan.length > 0 && <>
            <p>{col ? "Os textos e as frases já ficam salvos sozinhos. Áudio novo que entrar nesta coleção baixa sozinho depois."
              : "O mural já fica salvo sozinho. Material novo que entrar na turma baixa sozinho depois."}</p>
            <p>Baixa no Wi-Fi ou nos dados móveis.</p>
          </>}
          <div className="acts">
            <button type="button" className="btn2" onClick={() => setPop("")}>{plan && plan.length ? "Agora não" : "Fechar"}</button>
            {plan && plan.length > 0 && <button type="button" className="btn" onClick={go}>Baixar</button>}
          </div>
        </div>
      )}
      {pop === "menu" && (
        <div className={"dlpop" + (d.state === "ing" ? "" : " ok")} role="dialog" aria-label="Download">
          {d.state === "ing" ? <>
            <h3><DIco d={DL} s={18} />Baixando · {d.pct}%</h3>
            <p>{d.live ? `${d.live.done} de ${d.live.total} ${col ? "áudios" : "arquivos"}.` : ""} Pode continuar usando o app.</p>
          </> : <>
            <h3><DIco d={DLOK} s={18} />Baixado neste aparelho</h3>
            <div className="big"><b>{pl(d.count, col ? "áudio" : "arquivo", col ? "áudios" : "arquivos")}</b> · <b>{fmtBytes(d.bytes)}</b>{d.state === "ok" ? " · em dia" : ""}</div>
            <p>{d.state === "new" ? "Tem arquivo novo: baixa sozinho quando tiver internet." : col ? "Toca sem internet. Áudio novo desta coleção baixa sozinho." : "Abre sem internet. Material novo desta turma baixa sozinho."}</p>
            <div className="acts"><button type="button" className="btn2 rm" onClick={() => { setPop(""); void removeDownload(kind, id); }}><DIco d={TRASH} s={16} /> Remover download</button></div>
          </>}
        </div>
      )}
    </span>
  );
  return hero ? <span className="tm-dl">{btn}</span> : btn;
}

/** Marquinha na linha do arquivo: "Baixado", "Baixando 45%", "na fila", "Novo" ou o tamanho antes de baixar. */
export function DlMark({ m, pct, size, fresh }: { m: "ok" | "ing" | "fila" | ""; pct?: number; size?: number; fresh?: boolean }) {
  if (m === "ok") return <> · <span className="dlm ok"><DIco d={DLOK} s={12} /> Baixado</span></>;
  if (m === "ing") return <> · <span className="dlm ing">Baixando {pct || 0}%</span></>;
  if (m === "fila") return <> · <span>na fila</span></>;
  if (fresh) return <> · <span className="dlm nw">Novo · baixa sozinho quando tiver internet</span></>;
  if (size) return <> · {fmtBytes(size)}</>;
  return null;
}
