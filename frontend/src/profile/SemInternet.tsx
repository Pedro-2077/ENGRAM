import { savedLabel, syncNow, useNet, useProgress, useSummary } from "../offline";
import { useState } from "react";
import { Head, PI } from "./ui";
import { Confirm } from "../components";
import { DlRow, fmtBytes, removeDownload, useDownloads, useStorage } from "../downloads";

const CLOUD = "M7 18.5h10.5a4.25 4.25 0 0 0 .2-8.5h-.6A6 6 0 0 0 5.6 11.2 3.7 3.7 0 0 0 7 18.5z";
const OFF = "M3 3l18 18 M8.6 8.7A5 5 0 0 0 7 18h10.5 M20.5 16.6A4 4 0 0 0 17.5 11h-.7A6 6 0 0 0 11 6.1";
const SPIN = "M21 12a9 9 0 1 1-6.2-8.6";
const CHK = "M5 12.5l4.5 4.5L19 7.5";
const ALR = "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 8v5 M12 16v.01";
const TRASH = "M4 7h16 M10 11v6 M14 11v6 M6 7l1 13h10l1-13 M9 7V4h6v3";
const INFO = "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 11v5 M12 8v.01";
const ICO = {
  materias: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  cartoes: "M4 6h16v12H4z M4 11h16",
  ingles: "M4 5h7 M7.5 3v2 M5.5 9c1.5 3 3.5 5 6 6 M10 5c-.5 4-2.8 8-6 10 M13 20l4-9 4 9 M14.5 17h5",
  turmas: "M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1 M9.5 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z",
  imagens: "M4 5h16v14H4z M4 16l5-5 4 4 3-3 4 4 M15.5 9.5v.01",
  pdf: "M6 3h9l4 4v14H6z M14 3v5h5 M9 13h6 M9 17h4",
  arquivos: "M9 18V6l10-2v12 M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0z M19 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
};
const pl = (n: number, um: string, v: string) => `${n} ${n === 1 ? um : v}`;

/** Situação do caderno do aparelho, para o cartão do Hub das Configurações. */
export function useOfflineBadge(): { cls: string; t: string; s: string } {
  const { state, savedAt } = useNet();
  const p = useProgress();
  const sum = useSummary();
  if (p.running || state === "prep") return { cls: "ok", t: "Salvando…", s: `${p.done} de ${p.total} itens` };
  if (state === "falta" || (sum && sum.failed.length)) return { cls: "wn", t: "Faltou salvar", s: sum ? `${sum.nFail ?? sum.failed.length} de ${sum.total ?? "?"} itens` : "" };
  if (savedAt) return { cls: "okg", t: "Tudo salvo", s: savedLabel(savedAt) };
  return { cls: "wn", t: "Ainda não salvo", s: "abra com internet" };
}

/** Configurações › Usar sem internet: o que está salvo neste aparelho e o botão para salvar tudo agora. */
export function SemInternet() {
  const { state, savedAt } = useNet();
  const p = useProgress();
  const sum = useSummary();
  const running = p.running || state === "prep" || state === "sinc";
  const failed = sum?.failed || [];
  const off = state === "off" || state === "erro";
  const c = sum?.counts || {};
  const dl = useDownloads();
  const st = useStorage();
  const [rm, setRm] = useState<DlRow | null>(null);
  const mat = (name: string) => failed.some((f) => f === name);
  const rows: { k: keyof typeof ICO; t: string; s: string; ok: boolean }[] = [
    { k: "materias", t: "Matérias", s: pl(c.materias ?? 0, "matéria", "matérias") + ", com resumo, Tutor e questões", ok: !failed.some((f) => f === "Matérias") },
    { k: "cartoes", t: "Cartões", s: pl(c.cartoes ?? 0, "cartão", "cartões") + " para revisar", ok: !failed.some((f) => f === "Cartões para revisar") },
    { k: "ingles", t: "Textos do inglês", s: pl(c.textos ?? 0, "texto", "textos") + " e as frases para revisar", ok: !failed.some((f) => f.endsWith("do inglês")) },
    { k: "turmas", t: "Turmas", s: pl(c.turmas ?? 0, "turma", "turmas") + " (o mural, sem os arquivos)", ok: !mat("Turmas") },
  ];
  const head = running
    ? { cls: "", ic: SPIN, b: "Salvando neste aparelho…", s: `${p.done} de ${p.total} itens`, btn: "" }
    : failed.length
      ? { cls: "wn", ic: OFF, b: `Faltou salvar ${sum?.nFail ?? failed.length} de ${sum?.total ?? "?"} itens`, s: "A internet caiu no meio. O resto já está salvo.", btn: "Tentar de novo" }
      : savedAt
        ? { cls: "ok", ic: CLOUD, b: "Tudo salvo neste aparelho", s: savedLabel(savedAt).replace(/^./, (x) => x.toUpperCase()) + " · pronto para usar sem internet", btn: "Salvar tudo agora" }
        : { cls: "wn", ic: OFF, b: "Ainda não foi salvo", s: "Com internet, toque em Salvar tudo agora.", btn: "Salvar tudo agora" };
  return (
    <div className="rdset">
      <Head title="Usar sem internet" back="/config" backLabel="Voltar para Configurações" />
      <div className="stack" style={{ gap: 10 }}>
        <div className={"offst " + head.cls} role="status">
          <span className="ib"><PI d={head.ic} s={22} /></span>
          <div className="tx"><b>{head.b}</b><span>{head.s}</span></div>
          {head.btn && <button type="button" className="btn2" disabled={off} title={off ? "Precisa de internet" : undefined} onClick={() => syncNow()}>{head.btn}</button>}
        </div>
        {rows.map((r) => (
          <div key={r.k} className="pqlk offrow">
            <span className="pqli"><PI d={ICO[r.k]} s={18} /></span>
            <span className="pqlt"><b>{r.t}</b><span>{sum ? r.s : "—"}</span></span>
            {sum && <span className={"ck" + (r.ok ? "" : " wn")}><PI d={r.ok ? CHK : ALR} s={18} /></span>}
          </div>
        ))}
        {failed.length > 0 && <div className="hnt"><PI d={ALR} s={14} /><span>Faltou: {Array.from(new Set(failed)).slice(0, 5).join(", ")}{failed.length > 5 ? "…" : ""}.</span></div>}
        <div className="pqlk offrow">
          <span className="pqli"><PI d={ICO.imagens} s={18} /></span>
          <span className="pqlt"><b>Imagens e áudios dos cartões</b><span>Baixam sozinhos com o resto{dl.autoCount ? " · " + fmtBytes(dl.autoBytes) : ""}</span></span>
          {sum && <span className={"ck" + (mat("Áudios e imagens") ? " wn" : "")}><PI d={mat("Áudios e imagens") ? ALR : CHK} s={18} /></span>}
        </div>
        <div className="offsec">Baixados por você</div>
        {dl.packs.length === 0 && <div className="offempty">Nada baixado ainda.</div>}
        {dl.packs.map((x) => (
          <div key={x.key} className="pqlk offrow">
            <span className="pqli"><PI d={x.kind === "col" ? ICO.arquivos : ICO.pdf} s={18} /></span>
            <span className="pqlt"><b>{x.name}</b><span>{x.kind === "col" ? pl(x.count, "áudio", "áudios") + " das lições" : x.pdfs ? pl(x.count, "PDF", "PDFs") : pl(x.count, "arquivo", "arquivos")} · {fmtBytes(x.bytes)}</span></span>
            <button type="button" className="rmb" onClick={() => setRm(x)}><PI d={TRASH} s={15} />Remover</button>
          </div>
        ))}
        {st && <div className="offspace"><span>Ocupando <b>{fmtBytes(st.used)}</b> neste aparelho · <b>{fmtBytes(st.free)}</b> livres</span>
          <span className="sbar"><span style={{ width: Math.max(1, Math.min(100, Math.round((st.used / Math.max(1, st.used + st.free)) * 100))) + "%" }} /></span></div>}
        <div className="hnt" style={{ marginTop: 4 }}><PI d={INFO} s={14} /><span>Para baixar, toque em ↓ nos áudios de uma coleção do inglês ou no topo de uma turma. Fica salvo só neste aparelho e é apagado quando você sai da conta. Seus dados continuam na nuvem.</span></div>
      </div>
      {rm && <Confirm title={`Remover o download de ${rm.name}?`} cta="Remover" danger
        body={`Libera ${fmtBytes(rm.bytes)} neste aparelho. ${rm.kind === "col" ? "Os áudios continuam na nuvem: só deixam de tocar sem internet." : "Os arquivos continuam na nuvem: só deixam de abrir sem internet."} Dá para baixar de novo quando quiser.`}
        onCancel={() => setRm(null)} onConfirm={() => { void removeDownload(rm.kind, rm.id); setRm(null); }} />}
    </div>
  );
}
