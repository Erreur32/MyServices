// Profil (tout compte, admin ou lecture seule), en sous-onglets : Compte (avatar, e-mail), Sécurité (mot de passe, double authentification),
// Sessions (appareils connectés), Apparence. Le sous-onglet est dans l'adresse (#profile/security) : il survit à un rechargement.
// Affiché par #profile (menu du compte), hors des onglets et des Réglages : un compte en lecture seule n'a pas accès aux Réglages.
import { IdCard, ImagePlus, KeyRound, LogOut, Mail, MonitorSmartphone, Palette, Send, ShieldCheck, Trash2, UserRound } from "lucide-react";
import { Avatar, setAvatarVersion } from "../components/Avatar";
import { useCallback, useEffect, useState } from "react";
import { LOGIN, LoginRequired, read, send } from "../api";
import { Badge, Count, Loading, Td, Th } from "../components/ui";
import { Appearance, type Look } from "../components/Appearance";
import { NoteLine } from "../components/form";
import { PageHead } from "../components/PageHead";
import { Panel, PanelNotes, PanelRow } from "../components/Panel";
import { PasswordRules } from "../components/PasswordRules";
import { ViewTabs, type TabDef } from "../components/ViewTabs";
import { dateTime } from "../lib/format";
import { act, danger, input, primary, quiet, type Note } from "../lib/forms";
import { tx } from "../lib/i18n";
import { checkPassword, okField, PASSWORD_MIN } from "../lib/password";
import { InfoNote } from "../components/InfoNote";
import { TwoFactor } from "../components/TwoFactor";

interface MySession { created: number; expires: number; ip: string | null; current: boolean }
interface MySessions { sessions: MySession[]; days: number }
type View = "account" | "security" | "sessions" | "look";

const VIEWS: readonly TabDef<View>[] = [
  ["account", tx("Compte"), IdCard], ["security", tx("Sécurité"), ShieldCheck], ["sessions", tx("Sessions"), MonitorSmartphone], ["look", tx("Apparence"), Palette],
];
const PAIR = "grid gap-4 xl:grid-cols-2";   // two frames side by side, the same height

/** The sub-tab of an address: #profile/security; the first one for #profile or an unknown name */
export const profileView = (route: string): View => VIEWS.find(([id]) => route === `#profile/${id}`)?.[0] ?? "account";

export function Profile({ route, username, role, email, mailReady, mailError, avatar, look }: Readonly<{ route: string; username: string; role: "admin" | "viewer"; email: string; mailReady: boolean; mailError: string; avatar: string | null; look: Look }>) {
  const view = profileView(route), admin = role === "admin";
  const [mine, setMine] = useState<MySessions | null>(null), [error, setError] = useState("");
  const load = useCallback(() => {
    read<MySessions>("me/sessions")
      .then((r) => { setMine(r); setError(""); })
      .catch((e) => (e instanceof LoginRequired ? location.replace(LOGIN) : setError(String(e.message || e))));
  }, []);
  useEffect(load, [load]);
  return (
    <div className="flex flex-col gap-4 py-4">{/* full width, the title line of every page */}
      <PageHead icon={UserRound} title={tx("Mon profil")} tags={
        <span className="flex min-w-0 items-center gap-2 text-sm text-muted">
          <Avatar username={username} version={avatar} size={24} /><b className="truncate text-txt">{username}</b>
          <Badge tone="off">{admin ? "admin" : tx("lecture seule")}</Badge>
        </span>} />
      <ViewTabs label={tx("Mon profil")} views={VIEWS} view={view} onPick={(v) => { location.hash = `#profile/${v}`; }}
        dots={!mailReady || mailError ? { account: "warn" } : {}} marks={mine ? { sessions: <Count n={mine.sessions.length} /> } : {}} />
      {/* hidden, not removed: recovery codes shown once, a QR code being scanned or a saved address outlive a look at another tab */}
      <div className={view === "account" ? PAIR : "hidden"}><MyAvatar username={username} role={role} initial={avatar} /><MyEmail initial={email} admin={admin} mailReady={mailReady} mailError={mailError} /></div>
      <div className={view === "security" ? PAIR : "hidden"}><MyPassword /><TwoFactor onChange={load} /></div>
      {view === "sessions" && <Sessions mine={mine} error={error} reload={load} />}
      {view === "look" && <Appearance look={look} />}
    </div>
  );
}

function Sessions({ mine, error, reload }: Readonly<{ mine: MySessions | null; error: string; reload: () => void }>) {
  const [note, setNote] = useState<Note>(null);
  if (!mine) return <Loading error={error} />;
  const others = mine.sessions.filter((x) => !x.current).length;
  return (
    <Panel icon={MonitorSmartphone} title={tx("Mes sessions")} right={<Count n={mine.sessions.length} />} foot={
      <button type="button" className={quiet} disabled={others === 0}
        onClick={() => void act(() => send("POST", "me/sessions/revoke-others"), tx("autres sessions fermées"), setNote).then(() => reload())}>
        <LogOut size={14} aria-hidden />{tx("Fermer les autres sessions")}
      </button>}>
      <PanelNotes>
        <InfoNote>{tx("Navigateurs et appareils connectés à ce compte. Une session dure {0} jours et se prolonge à l'usage.", mine.days)}</InfoNote>
        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="w-full border-collapse">
            <thead><tr><Th>{tx("Adresse")}</Th><Th>{tx("État")}</Th><Th>{tx("Ouverte le")}</Th><Th>{tx("Valable jusqu'au")}</Th></tr></thead>
            <tbody className="[&>tr]:border-b [&>tr]:border-line/60">
              {mine.sessions.map((x) => (
                <tr key={`${x.created}-${x.ip}`} className="even:bg-bg/50">
                  <Td className="whitespace-nowrap font-mono">{x.ip || "?"}</Td>
                  <Td className="whitespace-nowrap"><Badge tone={x.current ? "ok" : "off"} outline>{x.current ? tx("cette session") : tx("autre appareil")}</Badge></Td>
                  <Td className="whitespace-nowrap text-muted">{dateTime(x.created * 1000)}</Td>
                  <Td className="whitespace-nowrap text-muted">{dateTime(x.expires * 1000)}</Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {error && <p className="text-bad">⚠ {error}</p>}
        <NoteLine note={note} />
      </PanelNotes>
    </Panel>
  );
}

const AVATAR_TYPES = "image/png,image/jpeg,image/webp,image/gif,image/svg+xml";
const AVATAR_MAX = 512 * 1024;

/** A photo is cut square and shrunk to 256 px here (lighter, and its EXIF data, place and device, goes); a GIF or an SVG is sent as is */
async function avatarData(file: File): Promise<string> {
  const asUrl = (b: Blob) => new Promise<string>((ok, ko) => {
    const r = new FileReader();
    r.onload = () => ok(typeof r.result === "string" ? r.result : "");
    r.onerror = () => ko(r.error ?? new Error(tx("image illisible")));
    r.readAsDataURL(b);
  });
  if (file.type === "image/svg+xml" || file.type === "image/gif") return asUrl(file);
  const img = await createImageBitmap(file);
  const side = Math.min(img.width, img.height), out = Math.min(256, side);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = out;
  canvas.getContext("2d")!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, out, out);
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/webp", 0.9));
  return asUrl(blob ?? file);
}

/** Picture shown in the header and the menu: PNG, JPEG, WebP, GIF or SVG */
function MyAvatar({ username, role, initial }: Readonly<{ username: string; role: "admin" | "viewer"; initial: string | null }>) {
  const [version, setVersion] = useState(initial), [note, setNote] = useState<Note>(null), [busy, setBusy] = useState(false);
  const pick = async (file?: File) => {
    if (!file) return;
    if (file.size > AVATAR_MAX && (file.type === "image/svg+xml" || file.type === "image/gif")) return setNote({ ok: false, text: tx("image trop lourde : 512 Ko au plus") });
    setBusy(true);
    const before = version;
    await act(async () => {
      const image = await avatarData(file);
      setVersion("new"); setAvatarVersion(username, "new", image);   // shown everywhere now; the server's answer only confirms
      try {
        const r = await send<{ avatar: string }>("PUT", "me/avatar", { image });
        setVersion(r.avatar); setAvatarVersion(username, r.avatar, image);
      } catch (e) {
        setVersion(before); setAvatarVersion(username, before);   // refused (format, size): the previous picture comes back
        throw e;
      }
    }, tx("avatar enregistré"), setNote);
    setBusy(false);
  };
  const remove = async () => {
    setBusy(true);
    const ok = await act(() => send("DELETE", "me/avatar"), tx("avatar retiré"), setNote);
    if (ok) { setVersion(null); setAvatarVersion(username, null); }
    setBusy(false);
  };
  return (
    <Panel icon={IdCard} title={tx("Mon compte")} foot={<>
      <label className={`${primary} cursor-pointer ${busy ? "pointer-events-none opacity-50" : ""}`}>
        <ImagePlus size={14} aria-hidden />{version ? tx("Changer d'image") : tx("Ajouter une image")}
        <input type="file" accept={AVATAR_TYPES} className="sr-only" disabled={busy} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
      </label>
      {version && <button type="button" className={danger} disabled={busy} onClick={() => void remove()}><Trash2 size={14} aria-hidden />{tx("Retirer")}</button>}
    </>}>
      <PanelRow label={tx("Nom du compte")}><b>{username}</b></PanelRow>
      <PanelRow label={tx("Rôle")}><Badge tone="off">{role === "admin" ? "admin" : tx("lecture seule")}</Badge></PanelRow>
      <PanelRow label={tx("Avatar")}><Avatar username={username} version={version} size={64} /></PanelRow>
      <PanelNotes>
        <InfoNote>{tx("PNG, JPEG, WebP, GIF ou SVG, 512 Ko au plus. Une photo est recadrée en carré ; un SVG doit être un simple dessin (sans script ni lien vers l'extérieur).")}</InfoNote>
        <NoteLine note={note} />
      </PanelNotes>
    </Panel>
  );
}

/** What is wrong with the e-mail, if anything: sending not set up, the latest sending failed, or no address to send to (nothing when all is well) */
function MailWarning({ email, admin, ready, error }: Readonly<{ email: string; admin: boolean; ready: boolean; error: string }>) {
  const settings = admin && <> <a href="#settings/mail" className="underline">{tx("Régler l'envoi")}</a></>;
  if (!ready) {
    const text = email ? tx("Votre adresse est enregistrée, mais l'envoi d'e-mails n'est pas réglé : le lien « Mot de passe oublié ? » ne partira pas.") : tx("L'envoi d'e-mails n'est pas réglé : le lien « Mot de passe oublié ? » ne partira pas.");
    return <InfoNote tone="warn">{text}{admin ? settings : ` ${tx("Demandez à un administrateur.")}`}</InfoNote>;
  }
  if (error) return <InfoNote tone="warn">{tx("Le dernier envoi d'e-mail a échoué.")} {admin ? error : tx("Demandez à un administrateur de vérifier le réglage.")}{settings}</InfoNote>;
  if (!email) return <InfoNote>{tx("Sans adresse e-mail, vous ne pourrez pas recevoir de lien si vous oubliez votre mot de passe.")}</InfoNote>;
  return null;
}

/** Address that receives the link of « Forgot your password? » on the sign-in page */
function MyEmail({ initial, admin, mailReady, mailError }: Readonly<{ initial: string; admin: boolean; mailReady: boolean; mailError: string }>) {
  const [email, setEmail] = useState(initial), [saved, setSaved] = useState(initial), [cur, setCur] = useState("");
  const [note, setNote] = useState<Note>(null), [busy, setBusy] = useState(false);
  const submit = async (e: { preventDefault: () => void }) => {
    e.preventDefault();
    setBusy(true);
    const ok = await act(() => send("PUT", "me/email", { email: email.trim(), current: cur }), email.trim() ? tx("adresse enregistrée") : tx("adresse retirée"), setNote);
    setBusy(false);
    if (ok) {
      setSaved(email.trim());
      setCur("");
    }
  };
  const test = async () => {
    setBusy(true);
    await act(() => send("POST", "system/mail/test"), tx("e-mail de test envoyé : regardez votre boîte (et les indésirables)"), setNote);
    setBusy(false);
  };
  return (
    <Panel icon={Mail} title={tx("Mon adresse e-mail")} onSubmit={submit} foot={<>
      <button type="submit" className={primary} disabled={busy || email.trim() === saved || !cur}><Mail size={14} aria-hidden />{tx("Enregistrer")}</button>
      {admin && saved !== "" && (
        <button type="button" className={quiet} disabled={busy} onClick={() => void test()} title={tx("Envoie un message à cette adresse pour vérifier que l'envoi fonctionne")}><Send size={14} aria-hidden />{tx("Envoyer un e-mail de test")}</button>
      )}
    </>}>
      <PanelRow label={tx("Adresse e-mail")} field>
        <input className={input} type="email" autoComplete="email" maxLength={254} value={email} placeholder="nom@exemple.fr" onChange={(e) => setEmail(e.target.value)} />
      </PanelRow>
      <PanelRow label={tx("Mot de passe actuel")} field>
        <input className={input} type="password" autoComplete="current-password" maxLength={256} disabled={email.trim() === saved} placeholder={email.trim() === saved ? tx("demandé pour changer l'adresse") : ""} value={cur} onChange={(e) => setCur(e.target.value)} />
      </PanelRow>
      <PanelNotes>
        <MailWarning email={saved} admin={admin} ready={mailReady} error={mailError} />
        <InfoNote>{tx("Sert seulement à recevoir un lien si vous oubliez votre mot de passe (« Mot de passe oublié ? » sur la page de connexion).")}</InfoNote>
        <NoteLine note={note} />
      </PanelNotes>
    </Panel>
  );
}

function MyPassword() {
  const [cur, setCur] = useState(""), [pw, setPw] = useState(""), [pw2, setPw2] = useState("");
  const [note, setNote] = useState<Note>(null), [busy, setBusy] = useState(false);
  const submit = async (e: { preventDefault: () => void }) => {
    e.preventDefault();
    if (pw !== pw2) return setNote({ ok: false, text: tx("les deux saisies diffèrent") });
    setBusy(true);
    const ok = await act(() => send("POST", "me/password", { current: cur, new: pw }), tx("mot de passe changé : reconnexion…"), setNote);
    setBusy(false);
    if (ok) setTimeout(() => location.replace(LOGIN), 1500); // toutes ses sessions sont fermées par le serveur
  };
  return (
    <Panel icon={KeyRound} title={tx("Mon mot de passe")} onSubmit={submit}
      foot={<button type="submit" className={primary} disabled={busy || !cur || !checkPassword(pw, pw2).ok}><KeyRound size={14} aria-hidden />{tx("Changer le mot de passe")}</button>}>
      <PanelRow label={tx("Mot de passe actuel")} field>
        <input className={input} type="password" autoComplete="current-password" required value={cur} onChange={(e) => setCur(e.target.value)} />
      </PanelRow>
      <PanelRow label={tx("Nouveau mot de passe")} field>
        <input className={`${input} ${okField(pw)}`} type="password" autoComplete="new-password" required minLength={PASSWORD_MIN} value={pw} onChange={(e) => setPw(e.target.value)} />
      </PanelRow>
      <PanelRow label={tx("Confirmation")} field>
        <input className={`${input} ${pw2 && pw2 === pw ? "!border-ok/70" : ""}`} type="password" autoComplete="new-password" required minLength={PASSWORD_MIN} value={pw2} onChange={(e) => setPw2(e.target.value)} />
      </PanelRow>
      <PanelNotes>
        <PasswordRules pw={pw} again={pw2} />
        <InfoNote tone="warn">{tx("Toutes tes sessions (autres navigateurs compris) seront fermées.")}</InfoNote>
        <NoteLine note={note} />
      </PanelNotes>
    </Panel>
  );
}
