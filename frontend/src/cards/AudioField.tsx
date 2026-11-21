import { useEffect, useRef, useState } from "react";
import { AUDIO_NEEDS_NET, isOffline, notify, useNet } from "../offline";
import { MediaRef, uploadMedia } from "../api";
import { Ico } from "../components";
import { AudioPlayer, mmss } from "./CardMedia";

const MIC = "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z M5 11a7 7 0 0 0 14 0 M12 18v3";
const UPL = "M12 16V4 M7.5 8.5L12 4l4.5 4.5 M5 20h14";
const BAD = "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 8v5 M12 16v.01";
const X = "M6 6l12 12 M18 6L6 18";
const MAX_REC = 120;
const LIM = 10 * 1024 * 1024;

/** Campo de áudio (gravar agora ou enviar arquivo), igual ao do editor de cartão. */
export function AudioField({ value, onChange, onBusy, hint }: { value?: MediaRef; onChange: (v?: MediaRef) => void; onBusy?: (b: boolean) => void; hint?: string }) {
  useNet();
  const [menu, setMenu] = useState(false);
  const [rec, setRec] = useState<{ t: number; lv: number[] } | null>(null);
  const [up, setUp] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const recRef = useRef<{ mr: MediaRecorder; stream: MediaStream; chunks: Blob[]; cancel: boolean; timer: number; ctx?: AudioContext } | null>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  useEffect(() => { onBusy?.(!!rec || up !== null); /* eslint-disable-next-line */ }, [rec, up]);
  useEffect(() => () => { const r = recRef.current; if (r) { r.cancel = true; if (r.mr.state !== "inactive") r.mr.stop(); } }, []);
  useEffect(() => {
    if (!menu) return;
    const h = (e: PointerEvent) => { if (!(e.target as Element).closest(".en-afw")) setMenu(false); };
    document.addEventListener("pointerdown", h);
    return () => document.removeEventListener("pointerdown", h);
  }, [menu]);

  async function send(file: Blob, name: string) {
    setErr(""); setMenu(false);
    if (file.size > LIM) { setErr(`O áudio "${name}" passa do limite de 10 MB.`); return; }
    setUp(0);
    try { onChange(await uploadMedia("aud", file, name, (p) => setUp(p))); } catch (e) { setErr((e as Error).message); } finally { setUp(null); }
  }
  async function startRec() {
    setMenu(false); setErr("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") { setErr("Este navegador não grava áudio. Envie um arquivo de áudio no lugar."); return; }
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch (e) {
      const n = (e as DOMException).name;
      setErr(n === "NotAllowedError" || n === "SecurityError" ? "O navegador bloqueou o microfone. Toque no cadeado ao lado do endereço do site, libere o microfone e tente de novo." : "Não achamos um microfone neste aparelho.");
      return;
    }
    const mr = new MediaRecorder(stream);
    const r = { mr, stream, chunks: [] as Blob[], cancel: false, timer: 0, ctx: undefined as AudioContext | undefined };
    recRef.current = r;
    let an: AnalyserNode | null = null;
    try { const ctx = new AudioContext(); r.ctx = ctx; an = ctx.createAnalyser(); an.fftSize = 256; ctx.createMediaStreamSource(stream).connect(an); } catch { /* sem medidor */ }
    const buf = new Uint8Array(128);
    const t0 = Date.now();
    setRec({ t: 0, lv: [] });
    r.timer = window.setInterval(() => {
      let lv = 0.3;
      if (an) { an.getByteTimeDomainData(buf); let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v - 128)); lv = Math.min(1, m / 64); }
      const t = (Date.now() - t0) / 1000;
      setRec((x) => (x ? { t, lv: [...x.lv.slice(-21), lv] } : x));
      if (t >= MAX_REC) stopRec();
    }, 150);
    mr.ondataavailable = (e) => { if (e.data.size) r.chunks.push(e.data); };
    mr.onstop = () => {
      window.clearInterval(r.timer); stream.getTracks().forEach((x) => x.stop()); r.ctx?.close().catch(() => {});
      recRef.current = null; setRec(null);
      if (r.cancel) return;
      const type = mr.mimeType || "audio/webm";
      const ext = type.includes("ogg") ? "ogg" : type.includes("mp4") ? "m4a" : "webm";
      send(new Blob(r.chunks, { type }), "gravacao." + ext);
    };
    mr.start(250);
  }
  const stopRec = () => { const r = recRef.current; if (r && r.mr.state !== "inactive") r.mr.stop(); };
  const cancelRec = () => { const r = recRef.current; if (r) { r.cancel = true; if (r.mr.state !== "inactive") r.mr.stop(); } };

  return (
    <>
      <div className="field en-af en-afw">
        <input ref={fileIn} type="file" accept="audio/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) send(f, f.name); e.target.value = ""; }} />
        {rec ? (
          <div className="aud rec" role="status" aria-live="polite">
            <span className="dot" /><span className="rt">Gravando {mmss(rec.t)}</span>
            <span className="wv" aria-hidden="true">{Array.from({ length: 22 }, (_, i) => rec.lv[i] ?? 0).map((v, i) => <i key={i} className="p" style={{ height: 4 + Math.round(v * 22) }} />)}</span>
            <button type="button" className="st" onClick={stopRec}>Parar</button>
            <button type="button" className="ax" aria-label="Cancelar a gravação" title="Cancelar" onClick={cancelRec}><Ico d={X} s={15} /></button>
          </div>
        ) : up !== null ? (
          <div className="aud" role="status"><span className="rt" style={{ color: "var(--mu)", marginLeft: 6 }}>Enviando áudio... {Math.round(up * 100)}%</span><span className="bar3"><i style={{ width: Math.round(up * 100) + "%" }} /></span></div>
        ) : value ? (
          <AudioPlayer src={value.url} label="Ouvir o áudio da frase" onRemove={() => onChange(undefined)} />
        ) : (
          <>
            <span style={{ position: "relative", display: "inline-flex" }}>
              <button type="button" className={"btn2 en-ab" + (isOffline() ? " dimx" : "")} aria-haspopup="menu" aria-expanded={menu} onClick={() => (isOffline() ? notify(AUDIO_NEEDS_NET) : setMenu(!menu))}><Ico d={MIC} s={16} />Adicionar áudio</button>
              {menu && (
                <div className="apop rtb-pop en-apop" role="menu" aria-label="Adicionar áudio">
                  <button type="button" role="menuitem" onClick={startRec}><Ico d={MIC} s={16} /><span>Gravar agora<small>Usa o microfone deste aparelho (até 2 min)</small></span></button>
                  <button type="button" role="menuitem" onClick={() => { setMenu(false); fileIn.current?.click(); }}><Ico d={UPL} s={16} /><span>Enviar arquivo de áudio<small>MP3, M4A, WAV ou OGG, até 10 MB</small></span></button>
                </div>
              )}
            </span>
            {(hint || isOffline()) && <span className="mu en-ah">{isOffline() ? "Adicionar áudio precisa de internet. " : ""}{hint}</span>}
          </>
        )}
      </div>
      {err && <div className="hnt2" role="alert"><Ico d={BAD} s={14} /><span>{err}</span></div>}
    </>
  );
}
