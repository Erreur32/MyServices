// Settings › Accounts and access, in sub-tabs: the accounts (a sortable table; « Manage » unfolds the actions of a line, a new account is made in a
// window) and how one signs in (session length, reverse proxy). The sub-tab is in the address (#settings/accounts/signin).
import { ArrowRight, Eye, KeyRound, LogIn, Plus, Settings2, ShieldCheck, ShieldOff, Timer, Trash2, UserCheck, UserPlus, Users, UserX } from "lucide-react";
import { Fragment, useCallback, useEffect, useState } from "react";
import { LOGIN, LoginRequired, read, send } from "../api";
import { Field, NoteLine } from "../components/form";
import { IconChoice, type IconOption } from "../components/IconChoice";
import { InfoNote } from "../components/InfoNote";
import { Overlay } from "../components/Overlay";
import { Panel, PanelNotes, PanelRow } from "../components/Panel";
import { PasswordRules } from "../components/PasswordRules";
import { ProxySettings } from "../components/ProxySettings";
import { Badge, Count, Dim, Loading, Td, Th } from "../components/ui";
import { ViewTabs, type TabDef } from "../components/ViewTabs";
import { useSort } from "../lib/filter";
import { dateTime } from "../lib/format";
import { act, danger, input, primary, quiet, type Note } from "../lib/forms";
import { tx } from "../lib/i18n";
import { checkPassword, okField, PASSWORD_MIN } from "../lib/password";
import { useRoute } from "../lib/route";
import type { User } from "../types";

type Role = User["role"];
type View = "members" | "signin";
interface Submitted { preventDefault: () => void }

const ROLE: Record<Role, string> = { admin: "admin", viewer: tx("lecture seule") };
const ROLE_CHOICE: IconOption<Role>[] = [
  { value: "viewer", label: tx("Lecture seule"), hint: tx("Voit la page et peut demander un passage (⟳)"), icon: <Eye size={26} className="text-ok" aria-hidden /> },
  { value: "admin", label: tx("Admin"), hint: tx("Tout, réglages compris"), icon: <ShieldCheck size={26} className="text-link" aria-hidden /> },
];
const VIEWS: readonly TabDef<View>[] = [["members", tx("Comptes"), Users], ["signin", tx("Sessions et proxy"), LogIn]];
const DAYS = [1, 7, 14, 30, 90];

/** The sub-tab of an address: #settings/accounts/signin; the accounts for any other one */
export const accountsView = (route: string): View => (route.split("/")[2] === "signin" ? "signin" : "members");

const sortKey = (u: User, k: string): string | number => {
  if (k === "role") return u.role;
  if (k === "state") return u.disabled;
  if (k === "otp") return u.otp ?? 0;
  if (k === "last") return u.last_login ?? 0;
  return k === "created" ? u.created : u.username.toLowerCase();
};

export function AccountsSettings({ me }: Readonly<{ me: string }>) {
  const view = accountsView(useRoute());
  const [users, setUsers] = useState<User[] | null>(null), [error, setError] = useState("");
  const reload = useCallback(() => {
    read<{ users: User[] }>("users")
      .then((u) => { setUsers(u.users); setError(""); })
      .catch((e) => (e instanceof LoginRequired ? location.replace(LOGIN) : setError(String(e.message || e))));
  }, []);
  useEffect(reload, [reload]);
  return (
    <>
      <ViewTabs label={tx("Comptes et accès")} views={VIEWS} view={view} marks={users ? { members: <Count n={users.length} /> } : {}}
        onPick={(v) => { location.hash = v === "members" ? "#settings/accounts" : `#settings/accounts/${v}`; }} />
      {view === "members" && (users ? <Members users={users} me={me} error={error} reload={reload} /> : <Loading error={error} />)}
      {view === "signin" && <div className="grid gap-4 xl:grid-cols-2"><SessionDays /><ProxySettings /></div>}
    </>
  );
}

function Members({ users, me, error, reload }: Readonly<{ users: User[]; me: string; error: string; reload: () => void }>) {
  const sort = useSort(users, sortKey, "name");
  const [open, setOpen] = useState(""), [adding, setAdding] = useState(false), [note, setNote] = useState<Note>(null);
  const gone = (text: string) => { setNote({ ok: true, text }); reload(); };
  return (
    <Panel icon={Users} title={tx("Comptes")} right={<Count n={users.length} />} foot={<>
      <button type="button" className={primary} onClick={() => { setNote(null); setAdding(true); }}><UserPlus size={14} aria-hidden />{tx("Ajouter un compte")}</button>
      <a href="#profile/security" className="ml-auto inline-flex items-center gap-1 whitespace-nowrap font-semibold text-link hover:underline">{tx("Mon mot de passe et mes sessions")}<ArrowRight size={14} aria-hidden /></a>
    </>}>
      <PanelNotes>
        <InfoNote>
          <b className="text-txt">{tx("Admin")}</b> {tx(": tout, réglages compris.")} <b className="text-txt">{tx("Lecture seule")}</b> {tx(": voit la page et peut demander un passage (⟳). Un admin ne peut pas se retirer ses droits, et il reste toujours au moins un admin actif.")}
        </InfoNote>
        {error && <p className="text-bad">⚠ {error}</p>}
        <NoteLine note={note} />
        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="w-full border-collapse">
            <thead><tr>
              <Th k="name" sort={sort}>{tx("Compte")}</Th><Th k="role" sort={sort}>{tx("Rôle")}</Th><Th k="state" sort={sort}>{tx("État")}</Th><Th k="otp" sort={sort}>2FA</Th>
              <Th k="last" sort={sort}>{tx("Dernière connexion")}</Th><Th k="created" sort={sort}>{tx("Créé le")}</Th><Th className="!text-right">{tx("Actions")}</Th>
            </tr></thead>
            <tbody>
              {sort.sorted.map((u, i) => {
                const self = u.username.toLowerCase() === me.toLowerCase(), shown = open === u.username;
                return (
                  <Fragment key={u.username}>
                    <UserLine u={u} self={self} striped={i % 2 === 1} open={shown} onToggle={() => setOpen(shown ? "" : u.username)} />
                    {shown && !self && <tr className="border-b border-line/60"><td colSpan={7} className="p-3"><Manage u={u} reload={reload} onGone={gone} /></td></tr>}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </PanelNotes>
      {adding && <AddUser onClose={() => setAdding(false)} onMade={(text) => { setAdding(false); gone(text); }} />}
    </Panel>
  );
}

function initialTone(u: User): string {
  if (u.disabled) return "bg-bg2 text-dim";
  return u.role === "admin" ? "bg-link/20 text-link" : "bg-ok/15 text-ok";
}

function UserLine({ u, self, striped, open, onToggle }: Readonly<{ u: User; self: boolean; striped: boolean; open: boolean; onToggle: () => void }>) {
  return (
    <tr className={`border-b border-line/60 [&>td]:whitespace-nowrap [&>td]:!align-middle ${striped ? "bg-bg/50" : ""}`}>
      <Td><span className="flex items-center gap-2.5">
        <span aria-hidden className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-bold uppercase ${initialTone(u)}`}>{u.username.slice(0, 1)}</span>
        <b className={u.disabled ? "text-dim line-through" : ""}>{u.username}</b>{self && <Dim>{tx("· toi")}</Dim>}
      </span></Td>
      <Td><Badge tone={u.role === "admin" ? "info" : "off"} outline>{ROLE[u.role]}</Badge></Td>
      <Td><Badge tone={u.disabled ? "warn" : "ok"} outline>{u.disabled ? tx("désactivé") : tx("actif")}</Badge></Td>
      <Td><Badge tone={u.otp ? "ok" : "off"} outline>{u.otp ? tx("allumée") : tx("coupée")}</Badge></Td>
      <Td className="text-muted">{u.last_login ? dateTime(u.last_login * 1000) : tx("jamais")}</Td>
      <Td className="text-muted">{dateTime(u.created * 1000)}</Td>
      <Td className="text-right">{self
        ? <a href="#profile" className={quiet}>{tx("Mon profil")}</a>
        : <button type="button" className={quiet} aria-expanded={open} onClick={onToggle}><Settings2 size={14} aria-hidden />{open ? tx("Replier") : tx("Gérer")}</button>}</Td>
    </tr>
  );
}

/** Everything that can be done to the account of someone else, one line each */
function Manage({ u, reload, onGone }: Readonly<{ u: User; reload: () => void; onGone: (text: string) => void }>) {
  const [note, setNote] = useState<Note>(null), [pw, setPw] = useState(""), [sure, setSure] = useState(false);
  const path = `users/${encodeURIComponent(u.username)}`;
  const run = async (fn: () => Promise<unknown>, done: string) => { if (await act(fn, done, setNote)) reload(); };
  const cut2fa = () => {
    if (confirm(tx("Couper la double authentification de {0} ? Il se connectera avec son seul mot de passe jusqu'à ce qu'il la rallume.", u.username)))
      void run(() => send("POST", `${path}/otp/reset`), tx("double authentification de {0} coupée", u.username));
  };
  const newPassword = async (e: Submitted) => {
    e.preventDefault();
    if (await act(() => send("POST", `${path}/password`, { password: pw }), tx("nouveau mot de passe pour {0}, ses sessions fermées", u.username), setNote)) setPw("");
  };
  const remove = async () => {
    const done = tx("compte « {0} » supprimé", u.username);
    if (await act(() => send("DELETE", path), done, setNote)) onGone(done);
  };
  return (
    <div className="overflow-hidden rounded-xl border border-link/50 bg-card">
      <PanelRow label={tx("Rôle")}>
        {ROLE_CHOICE.map((o) => (
          <button key={o.value} type="button" aria-pressed={u.role === o.value} title={o.hint} disabled={u.role === o.value} onClick={() => void run(() => send("PATCH", path, { role: o.value }), `${u.username} : ${ROLE[o.value]}`)}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 font-semibold [&>svg]:h-4 [&>svg]:w-4 ${u.role === o.value ? "border-link bg-link/15 text-txt" : "border-line bg-bg2 text-muted hover:border-link hover:text-txt"}`}>{o.icon}{o.label}</button>
        ))}
      </PanelRow>
      <PanelRow label={tx("Mot de passe")}>
        <form className="flex w-full flex-wrap items-center gap-2" onSubmit={newPassword}>
          <input className={`${input} max-w-xs ${okField(pw)}`} type="password" autoComplete="new-password" required minLength={PASSWORD_MIN} aria-label={tx("Nouveau mot de passe")}
            placeholder={tx("nouveau mot de passe ({0} min.)", PASSWORD_MIN)} value={pw} onChange={(e) => setPw(e.target.value)} />
          <button type="submit" className={quiet} disabled={!checkPassword(pw).ok}><KeyRound size={14} aria-hidden />{tx("Enregistrer")}</button>
        </form>
      </PanelRow>
      {!!u.otp && (
        <PanelRow label={tx("Double authentification")}>
          <button type="button" className={quiet} onClick={cut2fa} title={tx("Téléphone perdu : le compte se connecte avec son seul mot de passe, puis la rallume dans son profil")}><ShieldOff size={14} aria-hidden />{tx("Couper la 2FA")}</button>
        </PanelRow>
      )}
      <PanelRow label={tx("Accès")}>
        <button type="button" className={quiet} onClick={() => void run(() => send("PATCH", path, { disabled: !u.disabled }), u.disabled ? tx("{0} réactivé", u.username) : tx("{0} désactivé, ses sessions fermées", u.username))}>
          {u.disabled ? <><UserCheck size={14} aria-hidden />{tx("Réactiver")}</> : <><UserX size={14} aria-hidden />{tx("Désactiver")}</>}
        </button>
        {sure
          ? <><button type="button" className={danger} onClick={() => void remove()}><Trash2 size={14} aria-hidden />{tx("Confirmer la suppression")}</button><button type="button" className={quiet} onClick={() => setSure(false)}>{tx("Annuler")}</button></>
          : <button type="button" className={danger} onClick={() => setSure(true)}><Trash2 size={14} aria-hidden />{tx("Supprimer")}</button>}
      </PanelRow>
      {note && <PanelNotes><NoteLine note={note} /></PanelNotes>}
    </div>
  );
}

function AddUser({ onClose, onMade }: Readonly<{ onClose: () => void; onMade: (text: string) => void }>) {
  const [name, setName] = useState(""), [pw, setPw] = useState(""), [role, setRole] = useState<Role>("viewer");
  const [note, setNote] = useState<Note>(null), [busy, setBusy] = useState(false);
  const submit = async (e: Submitted) => {
    e.preventDefault();
    setBusy(true);
    const done = tx("compte « {0} » créé ({1})", name, ROLE[role]);
    const ok = await act(() => send("POST", "users", { username: name, password: pw, role }), done, setNote);
    setBusy(false);
    if (ok) onMade(done);
  };
  return (
    <Overlay form title={<><UserPlus size={16} aria-hidden />{tx("Ajouter un compte")}</>} onClose={onClose}>
      <form onSubmit={submit} className="mt-3 flex flex-col gap-4 text-sm">
        <Field label={tx("Nom (lettres, chiffres, . _ @ -)")}>
          <input className={input} autoComplete="off" autoFocus required minLength={2} maxLength={64} pattern="[a-zA-Z0-9._@\-]+" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={tx("Rôle")}>
          <IconChoice label={tx("Rôle")} value={role} onPick={setRole} options={ROLE_CHOICE} />
        </Field>
        <Field label={tx("Mot de passe ({0} caractères min., à lui transmettre)", PASSWORD_MIN)}>
          <input className={`${input} ${okField(pw)}`} type="password" autoComplete="new-password" required minLength={PASSWORD_MIN} value={pw} onChange={(e) => setPw(e.target.value)} />
        </Field>
        <PasswordRules pw={pw} />
        <NoteLine note={note} />
        <div className="flex justify-end gap-2 border-t border-line pt-3">
          <button type="button" className={quiet} onClick={onClose}>{tx("Annuler")}</button>
          <button type="submit" className={primary} disabled={busy || !checkPassword(pw).ok}><Plus size={14} aria-hidden />{tx("Créer")}</button>
        </div>
      </form>
    </Overlay>
  );
}

function SessionDays() {
  const [days, setDays] = useState(""), [note, setNote] = useState<Note>(null), [cur, setCur] = useState<number | null>(null);
  useEffect(() => { read<{ days: number }>("me/sessions").then((r) => { setCur(r.days); setDays(String(r.days)); }).catch(() => undefined); }, []);
  const n = Number(days), valid = Number.isInteger(n) && n >= 1 && n <= 90;
  const save = async (e: Submitted) => {
    e.preventDefault();
    if (valid && await act(() => send("PUT", "security/session-days", { days: n }), tx("enregistré : {0} jours", n), setNote)) setCur(n);
  };
  return (
    <Panel icon={Timer} title={tx("Durée des sessions")} onSubmit={save} foot={<button type="submit" className={primary} disabled={!valid || n === cur}>{tx("Enregistrer")}</button>}>
      <PanelRow label={tx("Jours")}>
        {DAYS.map((d) => <button key={d} type="button" aria-pressed={n === d} onClick={() => setDays(String(d))}
          className={`rounded-full border px-2.5 py-1 text-xs font-medium ${n === d ? "border-link bg-link/15 text-txt" : "border-line bg-bg2 text-muted hover:border-link hover:text-txt"}`}>{d}</button>)}
        <input className={`${input} !w-20 py-1`} type="number" min={1} max={90} value={days} onChange={(e) => setDays(e.target.value)} aria-label={tx("Jours")} />
      </PanelRow>
      <PanelNotes>
        <InfoNote>{tx("Combien de temps un navigateur reste connecté sans que l'on redemande le mot de passe (de 1 à 90 jours). Vaut pour les prochaines connexions ; les sessions déjà ouvertes gardent leur échéance jusqu'à leur prochaine prolongation.")}</InfoNote>
        <NoteLine note={note} />
      </PanelNotes>
    </Panel>
  );
}
