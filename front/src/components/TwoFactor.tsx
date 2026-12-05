// Profile › Two-factor sign-in: a code from an app (Google Authenticator, Aegis, 2FAS, a password manager) asked after the password.
// Turning it on: the password again, the key as a QR code (drawn here from its matrix, no HTML injected) or typed by hand, then a first
// code; ten recovery codes are shown once. Turning it off or renewing the recovery codes asks for the password and a code.
import { Copy, KeyRound, RefreshCw, ShieldCheck, ShieldOff } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { encode } from "uqr";
import { read, send } from "../api";
import { Field, NoteLine } from "./form";
import { Badge, Card } from "./ui";
import { copyText } from "../lib/clipboard";
import { act, danger, input, primary, quiet, type Note } from "../lib/forms";
import { plural, tx } from "../lib/i18n";

interface OtpState { on: boolean; pending: boolean; recovery_left: number }
interface Setup { secret: string; uri: string }

/** The QR code of an otpauth:// link, one SVG path of dark modules on a white square (scanners need the contrast) */
function QrCode({ text }: Readonly<{ text: string }>) {
  const { data, size } = encode(text, { ecc: "M", border: 2 });
  const d = data.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ""))).join("");
  return (
    <svg viewBox={`0 0 ${size} ${size}`} width={192} height={192} role="img" aria-label={tx("QR code de la clé")} className="rounded-lg bg-white" shapeRendering="crispEdges">
      <path d={d} fill="#000" />
    </svg>
  );
}

/** One « Copy » button for what is shown just above (no second copy of the text) */
function CopyButton({ text }: Readonly<{ text: string }>) {
  const [done, setDone] = useState<boolean | null>(null);
  const copy = async () => { setDone(await copyText(text)); setTimeout(() => setDone(null), 2500); };
  return (
    <span className="flex items-center gap-2">
      <button type="button" className={quiet} onClick={() => void copy()}><Copy size={14} aria-hidden />{tx("Copier")}</button>
      {done !== null && <span className={`text-xs ${done ? "text-ok" : "text-warn"}`}>{done ? tx("Copié dans le presse-papiers") : tx("Copie impossible : sélectionner le texte et le copier à la main")}</span>}
    </span>
  );
}

/** The key in groups of four, easier to type in an app */
const grouped = (s: string) => s.replace(/(.{4})/g, "$1 ").trim();

function RecoveryCodes({ codes }: Readonly<{ codes: string[] }>) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-semibold text-warn">{tx("Codes de secours, montrés une seule fois : garde-les à l'abri (gestionnaire de mots de passe, papier). Chacun ouvre une session une fois si le téléphone est perdu.")}</p>
      <ul className="grid grid-cols-2 gap-1 font-mono text-sm sm:grid-cols-5">{codes.map((c) => <li key={c} className="rounded bg-bg2 px-2 py-1 text-center">{c}</li>)}</ul>
      <div><CopyButton text={codes.join("\n")} /></div>
    </div>
  );
}

function TurnOn({ onDone }: Readonly<{ onDone: (codes: string[]) => void }>) {
  const [pw, setPw] = useState(""), [setup, setSetup] = useState<Setup | null>(null), [code, setCode] = useState("");
  const [note, setNote] = useState<Note>(null), [busy, setBusy] = useState(false);
  const start = async (e: { preventDefault: () => void }) => {
    e.preventDefault();
    setBusy(true);
    await act(async () => { setSetup(await send<Setup>("POST", "me/otp/setup", { password: pw })); setPw(""); }, tx("scanne le QR code, puis saisis le code"), setNote);
    setBusy(false);
  };
  const confirm = async (e: { preventDefault: () => void }) => {
    e.preventDefault();
    setBusy(true);
    let codes: string[] = [];
    const ok = await act(async () => { codes = (await send<{ recovery: string[] }>("POST", "me/otp/enable", { code })).recovery; }, tx("double authentification allumée"), setNote);
    setBusy(false);
    if (ok) onDone(codes);
  };
  if (!setup) {
    return (
      <form onSubmit={start} className="flex flex-col gap-3">
        <p className="text-sm text-muted">{tx("Après le mot de passe, la connexion demandera un code à 6 chiffres donné par une appli : Google Authenticator, Aegis, 2FAS ou un gestionnaire de mots de passe.")}</p>
        <Field label={tx("Mot de passe actuel")}>
          <input className={input} type="password" autoComplete="current-password" required value={pw} onChange={(e) => setPw(e.target.value)} />
        </Field>
        <div><button type="submit" className={primary} disabled={busy || !pw}><ShieldCheck size={14} aria-hidden />{tx("Activer")}</button></div>
        <NoteLine note={note} />
      </form>
    );
  }
  return (
    <form onSubmit={confirm} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start gap-4">
        <QrCode text={setup.uri} />
        <div className="flex min-w-0 flex-1 flex-col gap-2 text-sm">
          <p className="text-muted">{tx("1. Dans l'appli, ajoute un compte en scannant ce QR code, ou en saisissant la clé :")}</p>
          <code className="break-all font-mono text-txt">{grouped(setup.secret)}</code>
          <div><CopyButton text={setup.secret} /></div>
          <p className="text-muted">{tx("2. Saisis le code à 6 chiffres qu'elle affiche :")}</p>
          <input className={`${input} !w-40 font-mono tracking-widest`} inputMode="numeric" autoComplete="one-time-code" maxLength={8} required
            aria-label={tx("Code à 6 chiffres")} value={code} onChange={(e) => setCode(e.target.value)} />
        </div>
      </div>
      <div><button type="submit" className={primary} disabled={busy || code.replace(/\D/g, "").length !== 6}><KeyRound size={14} aria-hidden />{tx("Confirmer")}</button></div>
      <NoteLine note={note} />
    </form>
  );
}

function WhenOn({ st, onCodes, onOff }: Readonly<{ st: OtpState; onCodes: (codes: string[]) => void; onOff: () => void }>) {
  const [pw, setPw] = useState(""), [code, setCode] = useState(""), [note, setNote] = useState<Note>(null), [busy, setBusy] = useState(false);
  const run = async (path: "recovery" | "disable", done: string) => {
    setBusy(true);
    let codes: string[] = [];
    const ok = await act(async () => { codes = (await send<{ recovery?: string[] }>("POST", `me/otp/${path}`, { password: pw, code })).recovery ?? []; }, done, setNote);
    setBusy(false);
    if (!ok) return;
    setPw(""); setCode("");
    if (path === "recovery") onCodes(codes);
    else onOff();
  };
  const ready = !!pw && !!code && !busy;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted">{plural(st.recovery_left, "code de secours restant", "codes de secours restants")}</p>
      {st.recovery_left < 3 && <p className="text-sm text-warn">{tx("Il reste peu de codes de secours : en créer de nouveaux.")}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={tx("Mot de passe actuel")}>
          <input className={input} type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
        </Field>
        <Field label={tx("Code de l'appli ou de secours")}>
          <input className={`${input} font-mono`} autoComplete="one-time-code" maxLength={16} value={code} onChange={(e) => setCode(e.target.value)} />
        </Field>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={quiet} disabled={!ready} onClick={() => void run("recovery", tx("nouveaux codes de secours"))}><RefreshCw size={14} aria-hidden />{tx("Nouveaux codes de secours")}</button>
        <button type="button" className={danger} disabled={!ready} onClick={() => void run("disable", tx("double authentification coupée"))}><ShieldOff size={14} aria-hidden />{tx("Couper")}</button>
      </div>
      <NoteLine note={note} />
    </div>
  );
}

export function TwoFactor() {
  const [st, setSt] = useState<OtpState | null>(null), [codes, setCodes] = useState<string[]>([]);
  const load = useCallback(() => { read<OtpState>("me/otp").then(setSt).catch(() => undefined); }, []);
  useEffect(load, [load]);
  if (!st) return null;
  const shown = (c: string[]) => { setCodes(c); load(); };
  return (
    <Card>
      <h2 className="mb-3 flex items-center gap-2 font-bold">
        <ShieldCheck size={16} aria-hidden />{tx("Double authentification")}
        <Badge tone={st.on ? "ok" : "off"}>{st.on ? tx("allumée") : tx("coupée")}</Badge>
      </h2>
      {codes.length > 0 && <RecoveryCodes codes={codes} />}
      {st.on ? <WhenOn st={st} onCodes={shown} onOff={() => { setCodes([]); load(); }} /> : <TurnOn onDone={shown} />}
    </Card>
  );
}
