// The app's SSH key, a panel on top of Machines → SSH connections: its type, fingerprint and known hosts, a copy of the
// command to run on a machine, and, on demand, the steps to authorise it with the public keys (masked by default, copyable either way).
import { Check, ChevronDown, ChevronRight, Copy, Eye, EyeOff, KeyRound } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { SystemState } from "../types";
import { copyText } from "../lib/clipboard";
import { button, primary, quiet, type Note } from "../lib/forms";
import { NoteLine } from "./form";
import { FoldPanel } from "./FoldPanel";
import { tx } from "../lib/i18n";

/** Clé publique avec un début et une fin lisibles et le milieu masqué : « ssh-ed25519 AAAAC3Nz…kSLsU myservices » */
function maskKey(key: string): string {
  const [type, body, ...comment] = key.trim().split(/\s+/);
  if (!body) return "•".repeat(24);
  const tail = comment.length ? " " + comment.join(" ") : "";
  return `${type} ${body.slice(0, 8)}${"•".repeat(24)}${body.slice(-5)}${tail}`;
}
const maskCommand = (t: string) => t.replace(/'([^']*)'/g, (_, k: string) => `'${maskKey(k)}'`);

/** Copies a text, then tells for a while whether it worked */
function useCopy(): [Note, (text: string) => Promise<void>] {
  const [note, setNote] = useState<Note>(null);
  const copy = async (text: string) => {
    const ok = await copyText(text);
    setNote({ ok, text: ok ? tx("Copié dans le presse-papiers") : tx("Copie impossible : sélectionner le texte et le copier à la main") });
    setTimeout(() => setNote(null), ok ? 2500 : 6000);
  };
  return [note, copy];
}

/** Texte à copier, masqué par défaut : l'œil le montre, le bouton « copier » marche dans les deux cas */
function Secretish({ text, label, shown, mask }: Readonly<{ text: string; label: string; shown: boolean; mask: (t: string) => string }>) {
  const [note, copy] = useCopy();
  return (
    <div>
      <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-dim">{label}</div>
      <div className="flex items-start gap-2">
        <pre className="min-w-0 flex-1 overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-bg2 p-2.5 font-mono text-xs" aria-label={shown ? label : tx("{0} (masquée)", label)}>{shown ? text : mask(text)}</pre>
        <button type="button" onClick={() => void copy(text)} className={note?.ok ? `${button} border-ok bg-ok/15 text-ok` : quiet}>
          {note?.ok ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}{note?.ok ? tx("copié") : tx("copier")}
        </button>
      </div>
      <NoteLine note={note} />
    </div>
  );
}

/** Whether a machine signs in with the app's key (its fingerprint, « ED25519 SHA256:… », holds the app's « SHA256:… ») or its ESXi one */
export function keyOf(ssh: SystemState["ssh"] | null, identity?: string | null, fp?: string | null): "app" | "esxi" | "other" | "none" {
  if (!identity) return "none";
  if (identity.endsWith("_ecdsa")) return "esxi";
  return ssh?.fingerprint && fp?.includes(ssh.fingerprint) ? "app" : "other";
}

const maskFp = (fp: string) => fp.slice(0, 11) + "•".repeat(10) + fp.slice(-4);

function fingerprint({ fingerprint: fp }: SystemState["ssh"], shown: boolean): string {
  if (!fp) return "-";
  return shown ? fp : maskFp(fp);
}

function Info({ label, title, children }: Readonly<{ label: string; title?: string; children: ReactNode }>) {
  return <div className="min-w-0" title={title}><dt className="text-xs text-dim">{label}</dt><dd className="mt-0.5 truncate text-sm font-medium text-txt">{children}</dd></div>;
}

/** Unfolded: the three steps to authorise the key, the public keys and the command (masked unless shown), the advice */
function AuthorizeSteps({ ssh, shown }: Readonly<{ ssh: SystemState["ssh"]; shown: boolean }>) {
  const step = "flex gap-3 text-sm text-muted";
  const num = "grid h-6 w-6 shrink-0 place-items-center rounded-full bg-link/15 text-xs font-bold text-link";
  return (
    <div className="mt-3 flex flex-col gap-3">
      <ol className="flex flex-col gap-2.5">
        <li className={step}><span className={num}>1</span><span>{tx("Copiez la commande (le bouton « copier » fonctionne même clé masquée).")}</span></li>
        <li className={step}><span className={num}>2</span><span>{tx("Collez-la dans un terminal de la machine, connecté avec le compte que MyServices doit utiliser. Elle ajoute la clé à")} <code className="font-mono text-xs">~/.ssh/authorized_keys</code>.</span></li>
        <li className={step}><span className={num}>3</span><span>{tx("Sur la ligne de la machine ci-dessous, « Réglages SSH » teste la connexion.")}</span></li>
      </ol>
      <Secretish text={ssh.public!} label={tx("Clé publique")} shown={shown} mask={maskKey} />
      <Secretish text={ssh.authorize!} label={tx("Commande à lancer sur la machine, avec le compte visé")} shown={shown} mask={maskCommand} />
      {ssh.public_esxi && <Secretish text={ssh.public_esxi} label={tx("Clé publique ECDSA, pour VMware ESXi (à mettre dans /etc/ssh/keys-root/authorized_keys)")} shown={shown} mask={maskKey} />}
      <p className="rounded-lg bg-bg2/60 px-3 py-2 text-xs text-muted">{tx("La clé privée reste dans /config/ssh et ne quitte jamais le conteneur. Le plus sûr : un compte dédié, dans les groupes docker et adm, plutôt que root (voir le README). Pour retirer l'accès, supprimez cette ligne de authorized_keys sur la machine.")}</p>
    </div>
  );
}

/** What the key is, then its two gestures: copy the command that authorises it, or see how (steps and keys) */
function KeyBody({ ssh }: Readonly<{ ssh: SystemState["ssh"] }>) {
  const [shown, setShown] = useState(false), [open, setOpen] = useState(false), [note, copy] = useCopy();
  const algo = ssh.public?.split(/\s+/)[0]?.replace(/^ssh-/, "").toUpperCase();
  return <>
    <p className="text-sm text-muted">{tx("MyServices se connecte aux machines avec cette clé. Pour lui ouvrir une machine, collez-y la commande une fois.")}</p>
    <dl className="mt-3 grid gap-x-6 gap-y-3 rounded-lg border border-line bg-bg2/40 px-4 py-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
      <Info label={tx("Type de clé")}>{algo || "-"}</Info>
      <Info label={tx("Empreinte")} title={tx("Empreinte (SHA256) : sert à reconnaître la clé sans la montrer")}><span className="font-mono text-xs">{fingerprint(ssh, shown)}</span></Info>
      <Info label={tx("Machines connues")}>{ssh.known_hosts ?? 0}</Info>
    </dl>
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => void copy(ssh.authorize!)} className={note?.ok ? `${button} border-ok bg-ok/15 text-ok` : primary}>
        {note?.ok ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}{note?.ok ? tx("copiée") : tx("Copier la commande")}
      </button>
      <button type="button" className={quiet} onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}{tx("Autoriser la clé sur une machine")}
      </button>
      <button type="button" className={quiet} onClick={() => setShown(!shown)} aria-pressed={shown}>
        {shown ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}{shown ? tx("Masquer la clé") : tx("Afficher la clé")}
      </button>
    </div>
    <NoteLine note={note} />
    {(open || shown) && <AuthorizeSteps ssh={ssh} shown={shown} />}
  </>;
}

/** The app's key on Machines → SSH connections: its header holds the title only, everything else is in the frame */
export function AppKeyPanel({ ssh }: Readonly<{ ssh: SystemState["ssh"] }>) {
  return (
    <FoldPanel id="ssh-key" icon={KeyRound} title={tx("Clé de l'app")}>
      {ssh.public ? <KeyBody ssh={ssh} /> : <p className="text-sm text-warn">{tx("Pas encore créée : elle l'est au démarrage du conteneur.")}</p>}
    </FoldPanel>
  );
}
