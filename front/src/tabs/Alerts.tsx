// Notifications, sur le modèle de GpuViewR : canaux (Discord, Telegram, webhook ; bouton Essayer),
// règles (genres d'événements, machine, texte, canaux, délai, retours à la normale), préréglages ajoutés
// désactivés, et les derniers envois. Les secrets ne reviennent jamais du serveur : champ vide = inchangé.
import { Bell, ChevronDown, ChevronUp, History, ListChecks, Pencil, Plus, Send, Trash2, Webhook } from "lucide-react";
import { useCallback, useEffect, useState, type SubmitEvent } from "react";
import { LOGIN, LoginRequired, read, send } from "../api";
import { Field, NoteLine, Switch } from "../components/form";
import { IconChoice } from "../components/IconChoice";
import { act, danger, input, linkBtn, primary, quiet, type Note } from "../lib/forms";
import { Badge, Card, ChipButton, Count, Dim, Table, Td, Th } from "../components/ui";
import { useSort } from "../lib/filter";
import { dateTime } from "../lib/format";
import type { AlertChannel, AlertRule, AlertSent, AlertsState, ChannelType } from "../types";
import { tx } from "../lib/i18n";
import { InfoNote } from "../components/InfoNote";
import { useOffKinds } from "../components/OffKinds";
import { linkedFirst } from "../lib/alertKinds";
import { Overlay } from "../components/Overlay";
import { FORMAT_DEFAULT, FormatEditor, FormatPreview } from "../components/ChannelFormat";

/** Logo de chaque type de canal (public/icons, simple-icons) ; le webhook générique n'a pas de marque : icône d'objet */
export const CHANNEL_ICON: Record<ChannelType, React.ReactNode> = {
  discord: <img src={`${import.meta.env.BASE_URL}icons/discord.svg`} alt="" className="h-7 w-7" />,
  telegram: <img src={`${import.meta.env.BASE_URL}icons/telegram.svg`} alt="" className="h-7 w-7" />,
  webhook: <Webhook size={26} className="text-muted" aria-hidden />,
};

export const TYPES: Record<ChannelType, { label: string; fields: { k: string; label: string; secret?: boolean; hint: string }[] }> = {
  discord: { label: tx("Discord"), fields: [
    { k: "url", label: tx("URL du webhook"), secret: true, hint: tx("Salon → Modifier → Intégrations → Webhooks → Copier l'URL") },
  ] },
  telegram: { label: tx("Telegram"), fields: [
    { k: "token", label: tx("Jeton du bot"), secret: true, hint: tx("donné par @BotFather") },
    { k: "chat_id", label: tx("Conversation (chat_id)"), hint: tx("écrire d'abord au bot ; un groupe commence par -") },
  ] },
  webhook: { label: tx("Webhook"), fields: [
    { k: "url", label: tx("URL (POST JSON)"), secret: true, hint: tx("ntfy, Home Assistant, n8n, Gotify (via relais)…") },
    { k: "token", label: tx("Jeton Bearer (facultatif)"), secret: true, hint: tx("envoyé dans l'en-tête Authorization") },
  ] },
};

/** What the engine does with the channels: a word when it works, what is missing when nothing can leave */
function Status({ active }: Readonly<{ active: boolean }>) {
  if (active) return <div><Badge tone="ok" title={tx("Chaque nouvel événement (panne, machine hors ligne, santé…) passe par vos règles, puis part sur ces canaux. Une panne est confirmée sur plusieurs passages avant d'être envoyée.")}><Bell size={12} aria-hidden />{tx("alertes actives")}</Badge></div>;
  return (
    <InfoNote tone="warn" className="max-w-3xl">
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">{tx("Les règles d'alerte n'envoient rien : il faut une règle active et un canal actif.")}
        <a href="#settings/alerts/rules" className={linkBtn}><ListChecks size={13} aria-hidden />{tx("Voir les règles")}</a></span>
    </InfoNote>
  );
}

/** One part of the alerts, a sub-page of « Alertes » in the side menu: the channels (with the state), the rules, or what was sent */
/** Why a kind is greyed in a rule form */
export const NO_SOURCE = () => tx("Rien de relié ne produit ce genre d'événement pour l'instant : la règle attendra sa source.");

export function Alerts({ part }: Readonly<{ part: "channels" | "rules" | "sent" }>) {
  const [st, setSt] = useState<AlertsState | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(() => {
    read<AlertsState>("alerts")
      .then((s) => { setSt(s); setError(""); })
      .catch((e) => (e instanceof LoginRequired ? location.replace(LOGIN) : setError(String(e.message || e))));
  }, []);
  useEffect(reload, [reload]);

  if (!st) return <p className="text-sm text-muted">{error ? `⚠ ${error}` : tx("Chargement…")}</p>;
  return (
    <div className="flex flex-col gap-4">
      {part === "channels" && <><Status active={st.active} /><Channels st={st} reload={reload} /></>}
      {part === "rules" && <Rules st={st} reload={reload} />}
      {part === "sent" && <Sent st={st} reload={reload} />}
    </div>
  );
}

// ── Canaux ──

/** Cards of a fixed width, side by side: a channel says little, a line across the page would be mostly empty */
const CHANNEL_GRID = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,19rem),23rem))] gap-4";

function Channels({ st, reload }: Readonly<{ st: AlertsState; reload: () => void }>) {
  const [adding, setAdding] = useState(false);
  return (
    <>
      <ul className={CHANNEL_GRID} aria-label={tx("Canaux")}>
        {st.channels.map((c) => <ChannelCard key={c.id} c={c} st={st} reload={reload} />)}
        <li>
          <button type="button" onClick={() => setAdding(true)}
            className="flex h-full min-h-[11rem] w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line p-4 text-sm text-muted transition-colors hover:border-link hover:bg-link/5 hover:text-txt">
            <Plus size={20} aria-hidden /><b>{tx("Ajouter un canal")}</b><span className="text-xs text-dim">{Object.values(TYPES).map((x) => x.label).join(" · ")}</span>
          </button>
        </li>
      </ul>
      {adding && <Overlay wide form title={<><Plus size={18} aria-hidden />{tx("Ajouter un canal")}</>} onClose={() => setAdding(false)}>
        <ChannelForm onDone={() => { setAdding(false); reload(); }} onCancel={() => setAdding(false)} />
      </Overlay>}
    </>
  );
}

/** What a channel still needs to work, or where it writes */
function channelTarget(c: AlertChannel): string {
  if (c.type === "telegram") return tx("conversation {0}", c.config.chat_id);
  return c.set.url ? tx("URL renseignée") : tx("URL manquante");
}

function LastSent({ s }: Readonly<{ s?: AlertSent }>) {
  if (!s) return <Dim>{tx("aucun récent")}</Dim>;
  return <span title={s.info} className={s.ok ? "" : "text-bad"}>{s.ok ? "" : "⚠ "}{dateTime(s.ts * 1000)}</span>;
}

function ChannelCard({ c, st, reload }: Readonly<{ c: AlertChannel; st: AlertsState; reload: () => void }>) {
  const [note, setNote] = useState<Note>(null);
  const [edit, setEdit] = useState(false), [confirm, setConfirm] = useState(false), [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, done: string, again = true) => {
    setBusy(true);
    if (await act(fn, done, setNote) && again) reload();
    setBusy(false);
  };
  const rules = st.rules.filter((r) => r.enabled && r.channels.includes(c.id));
  const last = st.sent.filter((s) => s.channel === c.name).reduce<AlertSent | undefined>((a, s) => (a && a.ts > s.ts ? a : s), undefined);
  return (
    <li className="flex min-h-[11rem] flex-col overflow-hidden rounded-2xl border border-line bg-card shadow-sm">
      <div className="flex items-center gap-3 border-b border-line/60 bg-bg px-4 py-3">
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-bg2 [&>*]:h-5 [&>*]:w-5 ${c.enabled ? "" : "opacity-50 grayscale"}`}>{CHANNEL_ICON[c.type]}</span>
        <div className="min-w-0 flex-1"><b className="block truncate" title={c.name}>{c.name}</b><span className="block text-xs text-dim">{TYPES[c.type].label}</span></div>
        <Switch on={c.enabled} disabled={busy} label={c.enabled ? tx("Couper ce canal") : tx("Réactiver ce canal")}
          onChange={(on) => void run(() => send("PATCH", `alerts/channels/${c.id}`, { enabled: on }), on ? tx("canal réactivé") : tx("canal coupé"))} />
      </div>
      <dl className="grid flex-1 grid-cols-[auto_minmax(0,1fr)] content-start gap-x-4 gap-y-1.5 px-4 py-3 text-sm">
        <dt className="text-dim">{tx("Envoi vers")}</dt><dd className="truncate" title={channelTarget(c)}>{channelTarget(c)}</dd>
        <dt className="text-dim">{tx("Règles actives")}</dt><dd title={rules.map((r) => r.name).join("\n") || undefined}>{rules.length || <span className="text-warn">{tx("aucune")}</span>}</dd>
        <dt className="text-dim">{tx("Dernier envoi")}</dt><dd className="truncate"><LastSent s={last} /></dd>
      </dl>
      <div className="flex items-center gap-1.5 border-t border-line/60 px-4 py-2.5">
        {confirm ? <>
          <span className="mr-auto text-sm">{tx("Supprimer ce canal ?")}</span>
          <button type="button" className={`${danger} px-2.5 py-1 text-xs`} disabled={busy} onClick={() => void run(() => send("DELETE", `alerts/channels/${c.id}`), tx("canal supprimé"))}>{tx("Supprimer")}</button>
          <button type="button" className={`${quiet} px-2.5 py-1 text-xs`} onClick={() => setConfirm(false)}>{tx("Annuler")}</button>
        </> : <>
          <button type="button" className={`${quiet} px-2.5 py-1 text-xs`} disabled={busy} onClick={() => void run(() => send("POST", `alerts/channels/${c.id}/test`), tx("message d'essai envoyé : vérifier qu'il est arrivé"), false)}><Send size={13} aria-hidden />{tx("Essayer")}</button>
          <button type="button" className={`${quiet} px-2.5 py-1 text-xs`} onClick={() => setEdit(true)}><Pencil size={13} aria-hidden />{tx("Modifier")}</button>
          <button type="button" className="ml-auto rounded-md p-1.5 text-dim hover:bg-bad/10 hover:text-bad" onClick={() => setConfirm(true)} aria-label={tx("Supprimer {0}", c.name)} title={tx("Supprimer {0}", c.name)}><Trash2 size={15} aria-hidden /></button>
        </>}
      </div>
      {note && <div className="px-4 pb-2.5"><NoteLine note={note} /></div>}
      {edit && <Overlay wide form title={<><Pencil size={18} aria-hidden />{tx("Modifier « {0} »", c.name)}</>} onClose={() => setEdit(false)}>
        <ChannelForm channel={c} onDone={() => { setEdit(false); reload(); }} onCancel={() => setEdit(false)} />
      </Overlay>}
    </li>
  );
}

export function ChannelForm({ channel, onDone, onCancel }: Readonly<{ channel?: AlertChannel; onDone: () => void; onCancel: () => void }>) {
  const [type, setType] = useState<ChannelType>(channel?.type || "discord");
  const [name, setName] = useState(channel?.name || "");
  const [conf, setConf] = useState<Record<string, string>>(channel?.config || {});
  const [format, setFormat] = useState(channel?.format ?? FORMAT_DEFAULT);
  const [note, setNote] = useState<Note>(null), [busy, setBusy] = useState(false);
  const styled = type !== "webhook";   // the webhook keeps its JSON body
  const submit = async (e: SubmitEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await act(() => channel
      ? send("PATCH", `alerts/channels/${channel.id}`, { name, config: conf, ...(styled && { format }) })
      : send("POST", "alerts/channels", { name: name || TYPES[type].label, type, config: conf, ...(styled && { format }) }),
    channel ? tx("canal enregistré") : tx("canal ajouté : l'essayer"), setNote);
    setBusy(false);
    if (ok) onDone();
  };
  return (
    <form onSubmit={submit} className="mt-3 flex flex-col gap-3 rounded-xl border border-line bg-bg2/50 p-3">
      {!channel && (
        <Field label={tx("Type")}>
          <IconChoice label={tx("Type de canal")} value={type} onPick={(v) => { setType(v); setConf({}); }}
            options={(Object.keys(TYPES) as ChannelType[]).map((k) => ({ value: k, label: TYPES[k].label, icon: CHANNEL_ICON[k] }))} />
        </Field>
      )}
      <div className="max-w-xs">
        <Field label={tx("Nom")}>
          <input className={input} maxLength={80} placeholder={TYPES[type].label} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      </div>
      {TYPES[type].fields.map((f) => {
        const kept = channel && f.secret && channel.set[f.k];
        return (
          <div key={f.k} className="max-w-xl">
          <Field label={f.label}>
            <input className={input} type={f.secret ? "password" : "text"} autoComplete="off" value={conf[f.k] || ""}
              placeholder={kept ? tx("déjà renseigné : laisser vide pour garder") : ""} onChange={(e) => setConf({ ...conf, [f.k]: e.target.value })} />
            <span className="text-xs text-dim">{f.hint}</span>
          </Field>
          </div>
        );
      })}
      {styled && (
        <section className="flex flex-col gap-3 border-t border-line pt-3">
          <h3 className="m-0 text-sm font-bold">{tx("Mise en forme des messages")}</h3>
          <div className="grid gap-5 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
            <FormatEditor type={type} value={format} onChange={setFormat} />
            <FormatPreview type={type} value={format} />
          </div>
        </section>
      )}
      <div className="flex gap-2">
        <button type="submit" className={primary} disabled={busy}>{channel ? tx("Enregistrer") : tx("Ajouter")}</button>
        <button type="button" className={quiet} onClick={onCancel}>{tx("Annuler")}</button>
      </div>
      <NoteLine note={note} />
    </form>
  );
}

// ── Règles ──

function Rules({ st, reload }: Readonly<{ st: AlertsState; reload: () => void }>) {
  const [adding, setAdding] = useState(false);
  return (
    <Card>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-bold"><ListChecks size={16} aria-hidden />{tx("Règles")} <Count n={st.rules.length} /></h2>
        {!adding && <button type="button" className={quiet} onClick={() => setAdding(true)} disabled={!st.channels.length} title={st.channels.length ? undefined : tx("ajouter d'abord un canal")}><Plus size={14} />{tx("Nouvelle règle")}</button>}
      </div>
      {st.rules.length === 0 && !adding && <p className="text-sm text-muted">{tx("Aucune règle : « Nouvelle règle » propose des modèles prêts à relire.")}</p>}
      <ul className="flex flex-col gap-2">
        {st.rules.map((r) => <RuleRow key={r.id} r={r} st={st} reload={reload} />)}
      </ul>
      {adding && <Overlay medium form title={<><Plus size={18} aria-hidden />{tx("Nouvelle règle")}</>} onClose={() => setAdding(false)}>
        <RuleForm st={st} onDone={() => { setAdding(false); reload(); }} onCancel={() => setAdding(false)} />
      </Overlay>}
    </Card>
  );
}

const kindLabel = (st: AlertsState, k: string) => st.kinds.find((x) => x.id === k)?.label || k;

function RuleRow({ r, st, reload }: Readonly<{ r: AlertRule; st: AlertsState; reload: () => void }>) {
  const [note, setNote] = useState<Note>(null), [edit, setEdit] = useState(false), [confirm, setConfirm] = useState(false);
  const run = async (fn: () => Promise<unknown>, done: string) => { if (await act(fn, done, setNote)) reload(); };
  const names = r.channels.map((id) => st.channels.find((c) => c.id === id)?.name).filter(Boolean);
  return (
    <li className={`rounded-xl border bg-bg2/30 px-3 py-2.5 ${r.enabled ? "border-line" : "border-line/60 opacity-75"}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-bg2"><Bell size={17} className={r.enabled ? "text-link" : "text-dim"} aria-hidden /></span>
        <div className="min-w-[220px] flex-1">
          <b>{r.name}</b>
          <div className="mt-0.5 text-xs text-muted">{r.kinds.map((k) => kindLabel(st, k)).join(" · ")}</div>
          <div className="mt-0.5 text-xs text-dim">
            → {names.length ? names.join(", ") : tx("aucun canal")}
            {r.machine && tx(" · machine « {0} »", r.machine)}{r.match && tx(" · contient « {0} »", r.match)}
            {` · ${r.cooldown_min ? tx("pas plus d'une fois en {0}", r.cooldown_min >= 60 ? `${r.cooldown_min / 60} h` : `${r.cooldown_min} min`) : tx("sans délai")}`}
            {r.resolved && tx(" · retours à la normale")}
          </div>
        </div>
        <Badge tone={r.enabled ? "ok" : "off"}>{r.enabled ? tx("active") : tx("désactivée")}</Badge>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <button type="button" className={quiet} onClick={() => void run(() => send("PATCH", `alerts/rules/${r.id}`, { enabled: !r.enabled }), r.enabled ? tx("règle désactivée") : tx("règle activée"))}>
            {r.enabled ? tx("Désactiver") : tx("Activer")}
          </button>
          <button type="button" className={quiet} onClick={() => setEdit(!edit)} aria-expanded={edit}><Pencil size={14} />{tx("Modifier")}</button>
          {confirm ? <>
            <button type="button" className={danger} onClick={() => void run(() => send("DELETE", `alerts/rules/${r.id}`), tx("règle supprimée"))}>{tx("Confirmer")}</button>
            <button type="button" className={quiet} onClick={() => setConfirm(false)}>{tx("Annuler")}</button>
          </> : <button type="button" className={danger} onClick={() => setConfirm(true)}><Trash2 size={14} />{tx("Supprimer")}</button>}
        </div>
      </div>
      {edit && <Overlay medium form title={<><Pencil size={18} aria-hidden />{tx("Modifier « {0} »", r.name)}</>} onClose={() => setEdit(false)}>
        <RuleForm st={st} rule={r} onDone={() => { setEdit(false); reload(); }} onCancel={() => setEdit(false)} />
      </Overlay>}
      <NoteLine note={note} />
    </li>
  );
}

const COOLDOWNS: [number, string][] = [[0, tx("sans délai")], [15, tx("15 min")], [60, "1 h"], [180, "3 h"], [360, "6 h"], [720, "12 h"], [1440, "24 h"]];

function RuleForm({ st, rule, onDone, onCancel }: Readonly<{ st: AlertsState; rule?: AlertRule; onDone: () => void; onCancel: () => void }>) {
  const off = useOffKinds();   // kinds with no linked source: greyed, last
  const [r, setR] = useState<Omit<AlertRule, "id">>(rule || {
    name: "", kinds: [], machine: "", match: "", channels: st.channels.filter((c) => c.enabled).map((c) => c.id),
    cooldown_min: 60, resolved: true, enabled: true,
  });
  const [note, setNote] = useState<Note>(null), [busy, setBusy] = useState(false);
  const toggle = <K extends "kinds" | "channels">(k: K, v: AlertRule[K][number]) =>
    setR({ ...r, [k]: (r[k] as unknown[]).includes(v) ? (r[k] as unknown[]).filter((x) => x !== v) : [...r[k], v] });
  const submit = async (e: SubmitEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await act(() => rule ? send("PATCH", `alerts/rules/${rule.id}`, r) : send("POST", "alerts/rules", r),
      rule ? tx("règle enregistrée") : tx("règle ajoutée"), setNote);
    setBusy(false);
    if (ok) onDone();
  };
  const check = "h-4 w-4 accent-[rgb(var(--link))]";
  const have = new Set(st.rules.map((x) => x.name)), models = rule ? [] : st.presets.filter((p) => !have.has(p.name));
  return (
    <form onSubmit={submit} className="mt-3 flex flex-col gap-4 rounded-xl border border-line bg-bg2/50 p-3">
      {models.length > 0 && (   // a new rule starts empty or from a model, which only ticks the boxes below: read them, then Ajouter
        <fieldset>
          <legend className="mb-1.5 text-sm text-muted">{tx("Partir de")}</legend>
          <div className="flex flex-wrap gap-1.5">
            <ChipButton on={!r.kinds.length && !r.name} label={tx("Règle vide")} onClick={() => setR({ ...r, name: "", kinds: [] })} />
            {models.map((p) => <ChipButton key={p.name} on={r.name === p.name} label={p.name} title={p.kinds.map((k) => kindLabel(st, k)).join(", ")}
              onClick={() => setR({ ...r, name: p.name, kinds: p.kinds, resolved: p.resolved, cooldown_min: p.cooldown_min })} />)}
          </div>
        </fieldset>
      )}
      <Field label={tx("Nom (facultatif)")}>
        <input className={input} maxLength={80} placeholder={tx("ex. Pannes NAS")} value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} />
      </Field>
      <fieldset>
        <legend className="mb-2 text-sm text-muted">{tx("Prévenir pour")}</legend>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Object.entries(st.groups).map(([g, gl]) => (
            <div key={g}>
              <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-dim">{gl}</div>
              {linkedFirst(st.kinds.filter((k) => k.group === g), off).map((k) => (
                <label key={k.id} className={`flex items-center gap-2 py-0.5 text-sm ${off.has(k.id) ? "text-dim" : ""}`} title={off.has(k.id) ? NO_SOURCE() : undefined}>
                  <input type="checkbox" className={check} checked={r.kinds.includes(k.id)} onChange={() => toggle("kinds", k.id)} />{k.label}
                </label>
              ))}
            </div>
          ))}
        </div>
      </fieldset>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className={check} checked={r.resolved} onChange={(e) => setR({ ...r, resolved: e.target.checked })} />
        {tx("Prévenir aussi du retour à la normale (rétabli, en ligne, santé OK…)")}
      </label>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={tx("Machine (nom ou IP, facultatif)")}>
          <input className={input} maxLength={120} placeholder={tx("toutes")} value={r.machine} onChange={(e) => setR({ ...r, machine: e.target.value })} />
        </Field>
        <Field label={tx("Contient le texte (facultatif)")}>
          <input className={input} maxLength={120} placeholder={tx("ex. nas, plex")} value={r.match} onChange={(e) => setR({ ...r, match: e.target.value })} />
        </Field>
        <Field label={tx("Même alerte, au plus une fois en")}>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={tx("Même alerte, au plus une fois en")}>
            {COOLDOWNS.map(([v, l]) => <button key={v} type="button" aria-pressed={r.cooldown_min === v} onClick={() => setR({ ...r, cooldown_min: v })}
              className={`rounded-full border px-2.5 py-1 text-xs font-medium ${r.cooldown_min === v ? "border-link bg-link/15 text-txt" : "border-line bg-bg2 text-muted hover:border-link hover:text-txt"}`}>{l}</button>)}
          </div>
        </Field>
      </div>
      <fieldset>
        <legend className="mb-1 text-sm text-muted">{tx("Canaux")}</legend>
        <div className="flex flex-wrap gap-x-4">
          {st.channels.map((c) => (
            <label key={c.id} className="flex items-center gap-2 py-0.5 text-sm">
              <input type="checkbox" className={check} checked={r.channels.includes(c.id)} onChange={() => toggle("channels", c.id)} />
              {c.name}{!c.enabled && <Dim> {tx("(coupé)")}</Dim>}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex gap-2">
        <button type="submit" className={primary} disabled={busy}>{rule ? tx("Enregistrer") : tx("Ajouter")}</button>
        <button type="button" className={quiet} onClick={onCancel}>{tx("Annuler")}</button>
      </div>
      <NoteLine note={note} />
    </form>
  );
}

// ── Envois ──

type SentRow = AlertSent;

const sentKey = (s: SentRow, k: string): string | number => {
  if (k === "rule") return s.rule.toLowerCase();
  if (k === "channel") return s.channel.toLowerCase();
  if (k === "ok") return s.ok ? 1 : 0;
  if (k === "n") return s.n;
  return s.ts;
};

/** What a sending answered: ✓ or ⚠ and the channel's words, on one line (the full text in the tooltip) */
function SentResult({ s }: Readonly<{ s: SentRow }>) {
  return <span title={s.info} className={`block truncate ${s.ok ? "text-ok" : "text-bad"}`}>{s.ok ? "✓" : "⚠"} {s.info}</span>;
}

/** « Clear all » of the sendings, with a confirmation: rules, channels and the history of events stay */
function ClearSent({ reload }: Readonly<{ reload: () => void }>) {
  const [confirm, setConfirm] = useState(false), [note, setNote] = useState<Note>(null);
  const clear = async () => {
    if (await act(() => send("DELETE", "alerts/sent"), tx("liste effacée"), setNote)) reload();
    setConfirm(false);
  };
  return (
    <span className="ml-auto inline-flex items-center gap-1.5 text-sm font-normal">
      {confirm ? <>
        <button type="button" className={danger} onClick={() => void clear()}>{tx("Confirmer")}</button>
        <button type="button" className={quiet} onClick={() => setConfirm(false)}>{tx("Annuler")}</button>
      </> : <button type="button" className={quiet} onClick={() => setConfirm(true)} title={tx("Efface la liste des envois ; les règles, les canaux et l'historique des événements restent")}><Trash2 size={14} />{tx("Tout effacer")}</button>}
      <NoteLine note={note} />
    </span>
  );
}

function Sent({ st, reload }: Readonly<{ st: AlertsState; reload: () => void }>) {
  const [open, setOpen] = useState<number | null>(null), [doc, setDoc] = useState(false);
  const sort = useSort(st.sent, sentKey, "ts", false);
  const events = (n: number) => `${n} ${tx("événement")}${n > 1 ? "s" : ""}`;
  return (
    <Card>
      <h2 className="mb-2 flex items-center gap-2 font-bold"><History size={16} aria-hidden />{tx("Alertes envoyées")} <Count n={st.sent.length} />{st.sent.length > 0 && <ClearSent reload={reload} />}</h2>
      {st.sent.length === 0 ? <p className="text-sm text-muted">{tx("Rien envoyé pour l'instant.")}</p> : (<>
        <div className="max-h-[420px] overflow-y-auto">
          <Table fixed head={<><Th k="ts" sort={sort} className="w-40">{tx("Date")}</Th><Th k="rule" sort={sort} className="w-56">{tx("Règle")}</Th>
            <Th k="channel" sort={sort} className="w-40">{tx("Canal")}</Th><Th k="ok" sort={sort}>{tx("Résultat")}</Th>
            <Th k="n" sort={sort} className="w-32 text-right">{tx("Événements")}</Th></>}>
            {sort.sorted.map((s) => {
              const i = st.sent.indexOf(s);
              return [
                <tr key={i} className="cursor-pointer even:bg-bg/50 hover:bg-bg2/60" onClick={() => setOpen(open === i ? null : i)} title={tx("Voir le message envoyé")}>
                  <Td className="whitespace-nowrap tabular-nums text-dim">{dateTime(s.ts * 1000)}</Td>
                  <Td className="truncate font-medium">{s.rule}</Td>
                  <Td className="truncate text-muted">{s.channel}</Td>
                  <Td><SentResult s={s} /></Td>
                  <Td className="whitespace-nowrap text-right tabular-nums text-muted">{events(s.n)}</Td>
                </tr>,
                open === i && <tr key={`${i}-msg`}><td colSpan={5} className="px-3 pb-2.5"><pre className="whitespace-pre-wrap rounded-lg bg-bg2 p-2 font-mono text-xs text-muted">{s.summary}</pre></td></tr>,
              ];
            })}
          </Table>
        </div>
        <ul className="flex max-h-[420px] flex-col divide-y divide-line/60 overflow-y-auto text-sm md:hidden">
          {sort.sorted.map((s) => {
            const i = st.sent.indexOf(s);
            return (
              <li key={i} className="py-1.5">
                <button type="button" className="flex w-full flex-wrap items-center gap-x-3 text-left" onClick={() => setOpen(open === i ? null : i)}>
                  <span className="whitespace-nowrap text-dim">{dateTime(s.ts * 1000)}</span>
                  <span className="font-medium">{s.rule}</span>
                  <Dim>→ {s.channel}</Dim>
                  <SentResult s={s} />
                  <Dim>{events(s.n)}</Dim>
                </button>
                {open === i && <pre className="mt-1 whitespace-pre-wrap rounded-lg bg-bg2 p-2 font-mono text-xs text-muted">{s.summary}</pre>}
              </li>
            );
          })}
        </ul>
      </>)}
      <button type="button" className={`${linkBtn} mt-3`} onClick={() => setDoc(!doc)}>
        {doc ? <ChevronUp size={12} /> : <ChevronDown size={12} />}{tx("Ce que reçoit un webhook")}
      </button>
      {doc && (
        <pre className="mt-2 overflow-x-auto rounded-lg bg-bg2 p-3 font-mono text-xs text-muted">{tx("POST <URL>   Content-Type: application/json   (Authorization: Bearer <jeton>)\n{\n  \"source\": \"myservices\", \"test\": false, \"rule\": \"Pannes de services\",\n  \"message\": \"texte prêt à afficher\",\n  \"sent_at\": \"2026-10-10T12:00:00+02:00\",\n  \"events\": [{ \"state\": \"firing\" | \"resolved\", \"kind\": \"panne\", \"title\": \"Service en panne\",\n               \"label\": \"nas.lan\", \"machine\": \"Dev\", \"target\": \"192.168.1.5\",\n               \"detail\": \"injoignable ou erreur 5xx\", \"ts\": 1791640800 }]\n}")}</pre>
      )}
    </Card>
  );
}
