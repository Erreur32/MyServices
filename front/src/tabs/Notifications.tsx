// Réglages → Notifications : des messages que l'on compose soi-même (rapports de machines à heure fixe, événements en direct filtrés),
// envoyés sur les mêmes canaux que les alertes. Des exemples fonctionnels s'ajoutent d'un clic ; « Envoyer maintenant » envoie un vrai message.
import { BarChart3, CalendarClock, History, Pencil, Plus, Radio, Send } from "lucide-react";
import { useCallback, useEffect, useState, type SubmitEvent } from "react";
import { LOGIN, LoginRequired, read, send } from "../api";
import { Overlay } from "../components/Overlay";
import { Field, NoteLine } from "../components/form";
import { IconChoice } from "../components/IconChoice";
import { Badge, Card, Count, Dim } from "../components/ui";
import { dateTime } from "../lib/format";
import { act, input, linkBtn, primary, quiet, type Note } from "../lib/forms";
import { plural, tx } from "../lib/i18n";
import type { AlertChannel, NotificationItem, NotificationsState } from "../types";
import { AddTile, Fact, TileCard, TileGrid, tileButton } from "../components/TileCard";
import { CHANNEL_ICON, delayText, NO_SOURCE } from "./Alerts";
import { useOffKinds } from "../components/OffKinds";
import { linkedFirst } from "../lib/alertKinds";
import { InfoNote } from "../components/InfoNote";
import { styleName } from "../components/ChannelFormat";

export const DAYS = [tx("Lun"), tx("Mar"), tx("Mer"), tx("Jeu"), tx("Ven"), tx("Sam"), tx("Dim")];
const COOLDOWNS: [number, string][] = [[0, tx("aucun")], [5, "5 min"], [60, "1 h"], [360, "6 h"], [1440, "24 h"]];
const KIND_CHOICE = [
  { value: "report" as const, label: tx("Rapport de machines"), hint: tx("Un message à heure fixe avec les capteurs de votre choix"), icon: <BarChart3 size={26} className="text-link" aria-hidden /> },
  { value: "events" as const, label: tx("Événements en direct"), hint: tx("Chaque événement correspondant au filtre, dès qu'il arrive"), icon: <Radio size={26} className="text-warn" aria-hidden /> },
];

const chip = (on: boolean) => `inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${on ? "border-link bg-link/15 text-txt" : "border-line bg-bg2 text-muted hover:border-link hover:text-txt"}`;
const toggled = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

/** One part of the notifications, a sub-page of « Alertes » in the side menu: mine, the ready-made examples, or what was sent */
export function Notifications({ part }: Readonly<{ part: "notifications" | "examples" | "sent" }>) {
  const [st, setSt] = useState<NotificationsState | null>(null), [error, setError] = useState("");
  const reload = useCallback(() => {
    read<NotificationsState>("notifications").then((s) => { setSt(s); setError(""); })
      .catch((e) => (e instanceof LoginRequired ? location.replace(LOGIN) : setError(String(e.message || e))));
  }, []);
  useEffect(reload, [reload]);
  if (!st) return <p className="text-sm text-muted">{error ? `⚠ ${error}` : tx("Chargement…")}</p>;
  return (
    <div className="flex flex-col gap-4">
      {part === "notifications" && !st.channels.some((c) => c.enabled) && <InfoNote tone="warn" className="max-w-3xl">
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">{tx("Aucun canal actif : rien ne peut partir.")}
          <a href="#settings/alerts/channels" className={linkBtn}><Radio size={13} aria-hidden />{tx("Voir les canaux")}</a></span>
      </InfoNote>}
      {part === "notifications" && <List st={st} reload={reload} />}
      {part === "examples" && <Examples st={st} reload={reload} />}
      {part === "sent" && <Sent st={st} />}
    </div>
  );
}

/** What a report says: when it leaves, on which machines, with which readings */
function ReportFacts({ n, st }: Readonly<{ n: NotificationItem; st: NotificationsState }>) {
  const c = n.config, days = c.days.length === 7 ? tx("tous les jours") : c.days.map((d) => DAYS[d]).join(" ");
  const machines = c.machines.map((ip) => st.machines.find((m) => m.ip === ip)?.name ?? ip).join(", ") || tx("toutes");
  const sensors = c.sensors.map((id) => st.sensors.find((x) => x.id === id)?.label ?? id).join(", ");
  return <>
    <Fact label={tx("Départ")}>{days} · {c.at.join(", ")}</Fact>
    <Fact label={tx("Machines")} title={machines}>{machines}</Fact>
    <Fact label={tx("Capteurs")} title={sensors}>{sensors}</Fact>
  </>;
}

/** What a live message follows: the kinds of events, its filter, its delay */
function EventFacts({ n, st }: Readonly<{ n: NotificationItem; st: NotificationsState }>) {
  const c = n.config, only = [c.machine, c.match].filter(Boolean).map((x) => `« ${x} »`).join(" · ");
  const kinds = c.kinds.map((k) => st.kinds.find((x) => x.id === k)?.label ?? k).join(", ") || tx("tous les événements");
  return <>
    <Fact label={tx("Prévenir pour")} title={kinds}>{kinds}</Fact>
    {only && <Fact label={tx("Seulement")} title={only}>{only}</Fact>}
    <Fact label={tx("Au plus")}>{c.cooldown_min ? tx("une fois en {0}", delayText(c.cooldown_min)) : tx("sans délai")}</Fact>
  </>;
}

const KIND_ICON = { report: <CalendarClock className="text-link" aria-hidden />, events: <Radio className="text-warn" aria-hidden /> };
const kindName = (k: NotificationItem["kind"]) => (k === "report" ? tx("rapport à heure fixe") : tx("événements en direct"));

function MessageCard({ n, st, reload, onEdit }: Readonly<{ n: NotificationItem; st: NotificationsState; reload: () => void; onEdit: () => void }>) {
  const [note, setNote] = useState<Note>(null), [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    if (await act(fn, done, setNote)) reload();
    setBusy(false);
  };
  const names = n.channels.map((id) => st.channels.find((c) => c.id === id)?.name).filter(Boolean).join(", "), path = `notifications/${n.id}`;
  return (
    <TileCard icon={KIND_ICON[n.kind]} name={n.name} kind={kindName(n.kind)} on={n.enabled} busy={busy} note={note}
      toggle={{ label: n.enabled ? tx("Désactiver") : tx("Activer"), run: (on) => void run(() => send("PATCH", path, { enabled: on }), on ? tx("activée") : tx("désactivée")) }}
      remove={{ ask: tx("Supprimer ce message ?"), run: () => void run(() => send("DELETE", path), tx("notification supprimée")) }}
      facts={<>
        {n.kind === "report" ? <ReportFacts n={n} st={st} /> : <EventFacts n={n} st={st} />}
        <Fact label={tx("Canaux")} title={names || undefined}>{names || <span className="text-warn">{tx("aucun canal")}</span>}</Fact>
        {n.last_sent && <Fact label={tx("Dernier envoi")}>{dateTime(n.last_sent * 1000)}</Fact>}
      </>}
      actions={<>
        <button type="button" className={tileButton} disabled={busy} title={tx("Envoie un vrai message de cette notification, avec les valeurs du moment")}
          onClick={() => void run(() => send("POST", `${path}/send`), tx("message envoyé : vérifiez le canal"))}><Send size={13} aria-hidden />{tx("Envoyer maintenant")}</button>
        <button type="button" className={tileButton} onClick={onEdit}><Pencil size={13} aria-hidden />{tx("Modifier")}</button>
      </>} />
  );
}

function List({ st, reload }: Readonly<{ st: NotificationsState; reload: () => void }>) {
  const [editing, setEditing] = useState<NotificationItem | "new" | null>(null);
  return (
    <>
      <TileGrid label={tx("Mes notifications")}>
        {st.notifications.map((n) => <MessageCard key={n.id} n={n} st={st} reload={reload} onEdit={() => setEditing(n)} />)}
        <AddTile label={tx("Nouvelle notification")} hint={tx("rapport à heure fixe ou événements en direct")} onClick={() => setEditing("new")} />
      </TileGrid>
      {editing && <Overlay medium form title={editing === "new" ? <><Plus size={18} aria-hidden />{tx("Nouvelle notification")}</> : <><Pencil size={18} aria-hidden />{tx("Modifier « {0} »", editing.name)}</>} onClose={() => setEditing(null)}>
        <Form key={editing === "new" ? "new" : editing.id} st={st} item={editing === "new" ? undefined : editing} onDone={() => { setEditing(null); reload(); }} onCancel={() => setEditing(null)} />
      </Overlay>}
    </>
  );
}

function ChannelPick({ channels, value, onChange }: Readonly<{ channels: AlertChannel[]; value: number[]; onChange: (v: number[]) => void }>) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {channels.map((c) => (
        <button key={c.id} type="button" aria-pressed={value.includes(c.id)} onClick={() => onChange(toggled(value, c.id))} className={chip(value.includes(c.id))}>
          <span className="grid h-4 w-4 place-items-center [&>*]:h-4 [&>*]:w-4">{CHANNEL_ICON[c.type]}</span>{c.name}{!c.enabled && <Dim> {tx("(coupé)")}</Dim>}
        </button>
      ))}
      {channels.length === 0 && <Dim>{tx("Aucun canal : à créer dans l'onglet Alertes.")}</Dim>}
    </div>
  );
}

/** Where the look of the messages is set: on each channel (Alerts › Channels), the same for its alerts, events and reports */
function FormatHint({ channels }: Readonly<{ channels: AlertChannel[] }>) {
  const styled = channels.filter((c) => c.type !== "webhook");
  if (!styled.length) return null;
  return (
    <p className="mt-1.5 text-xs text-muted">
      {tx("Mise en forme : celle du canal")} ({styled.map((c) => `${c.name} : ${styleName(c.format?.style)}`).join(", ")}).{" "}
      <a href="#settings/alerts/channels" className={linkBtn}>{tx("Modifier dans Canaux")}</a>
    </p>
  );
}

function Form({ st, item, onDone, onCancel }: Readonly<{ st: NotificationsState; item?: NotificationItem; onDone: () => void; onCancel: () => void }>) {
  const off = useOffKinds();   // kinds with no linked source: greyed, last
  const [kind, setKind] = useState<"report" | "events">(item?.kind ?? "report");
  const [name, setName] = useState(item?.name ?? "");
  const [channels, setChannels] = useState<number[]>(item?.channels ?? st.channels.filter((c) => c.enabled).map((c) => c.id));
  const c0 = item?.config;
  const [machines, setMachines] = useState<string[]>(c0?.machines ?? []);
  const [sensors, setSensors] = useState<string[]>(c0?.sensors ?? ["level", "cpu", "mem", "disk"]);
  const [at, setAt] = useState<string[]>(c0?.at ?? ["08:00"]);
  const [days, setDays] = useState<number[]>(c0?.days ?? [0, 1, 2, 3, 4, 5, 6]);
  const [kinds, setKinds] = useState<string[]>(c0?.kinds ?? []);
  const [machine, setMachine] = useState(c0?.machine ?? ""), [match, setMatch] = useState(c0?.match ?? "");
  const [resolved, setResolved] = useState(c0?.resolved ?? true), [cooldown, setCooldown] = useState(c0?.cooldown_min ?? 0);
  const [note, setNote] = useState<Note>(null), [busy, setBusy] = useState(false);
  const config = kind === "report" ? { machines, sensors, at: at.filter(Boolean), days } : { kinds, machine, match, resolved, cooldown_min: cooldown };
  const submit = async (e: SubmitEvent) => {
    e.preventDefault(); setBusy(true);
    const body = { name, kind, channels, config };
    const ok = await act(() => (item ? send("PATCH", `notifications/${item.id}`, body) : send("POST", "notifications", { ...body, enabled: true })), item ? tx("notification enregistrée") : tx("notification ajoutée : « Envoyer maintenant » pour l'essayer"), setNote);
    setBusy(false);
    if (ok) onDone();
  };
  return (
    <form onSubmit={submit} className="mt-3 flex flex-col gap-4 rounded-xl border border-line bg-bg2/50 p-4">
      {!item && <Field label={tx("Type")}><IconChoice label={tx("Type de notification")} value={kind} onPick={setKind} options={KIND_CHOICE} /></Field>}
      <Field label={tx("Nom")}><input className={input} maxLength={80} placeholder={kind === "report" ? tx("ex. Rapport du matin") : tx("ex. Pannes de mes services")} value={name} onChange={(e) => setName(e.target.value)} /></Field>

      {kind === "report" ? (
        <>
          <fieldset>
            <legend className="mb-1.5 text-sm text-muted">{tx("Machines")} <Dim>· {machines.length ? plural(machines.length, "choisie") : tx("toutes")}</Dim></legend>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" aria-pressed={machines.length === 0} onClick={() => setMachines([])} className={chip(machines.length === 0)}>{tx("Toutes")}</button>
              {st.machines.map((m) => <button key={m.ip} type="button" aria-pressed={machines.includes(m.ip)} onClick={() => setMachines(toggled(machines, m.ip))} className={chip(machines.includes(m.ip))} title={m.ip}>{m.name}</button>)}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-1.5 text-sm text-muted">{tx("Capteurs affichés")}</legend>
            <div className="flex flex-wrap gap-1.5">
              {st.sensors.map((s) => <button key={s.id} type="button" aria-pressed={sensors.includes(s.id)} onClick={() => setSensors(toggled(sensors, s.id))} className={chip(sensors.includes(s.id))}><span aria-hidden>{s.icon}</span>{s.label}</button>)}
            </div>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <fieldset>
              <legend className="mb-1.5 text-sm text-muted">{tx("Heures d'envoi")}</legend>
              <div className="flex flex-wrap items-center gap-2">
                {at.map((t, i) => (
                  <span key={i} className="inline-flex items-center gap-1"><input type="time" className={`${input} !w-28 py-1`} value={t} onChange={(e) => setAt(at.map((x, j) => (j === i ? e.target.value : x)))} aria-label={tx("Heure {0}", i + 1)} />
                    {at.length > 1 && <button type="button" className="text-dim hover:text-bad" onClick={() => setAt(at.filter((_, j) => j !== i))} aria-label={tx("Retirer cette heure")}>×</button>}</span>
                ))}
                {at.length < 6 && <button type="button" className={quiet} onClick={() => setAt([...at, "18:00"])}><Plus size={13} aria-hidden />{tx("heure")}</button>}
              </div>
            </fieldset>
            <fieldset>
              <legend className="mb-1.5 text-sm text-muted">{tx("Jours")}</legend>
              <div className="flex flex-wrap gap-1.5">{DAYS.map((d, i) => <button key={d} type="button" aria-pressed={days.includes(i)} onClick={() => setDays(toggled(days, i).sort((x, y) => x - y))} className={chip(days.includes(i))}>{d}</button>)}</div>
            </fieldset>
          </div>
        </>
      ) : (
        <>
          <fieldset>
            <legend className="mb-1.5 text-sm text-muted">{tx("Événements")} <Dim>· {kinds.length ? plural(kinds.length, "genre") : tx("tous")}</Dim></legend>
            <div className="flex flex-wrap items-start gap-x-5 gap-y-3">
              <button type="button" aria-pressed={kinds.length === 0} onClick={() => setKinds([])} className={chip(kinds.length === 0)}>{tx("Tous (flux en direct)")}</button>
              {Object.entries(st.groups).map(([g, gl]) => (
                <div key={g} className="flex flex-col gap-1"><span className="text-[11px] font-semibold uppercase tracking-wide text-dim">{gl}</span>
                  <div className="flex flex-wrap gap-1.5">{linkedFirst(st.kinds.filter((k) => k.group === g), off).map((k) => <button key={k.id} type="button" aria-pressed={kinds.includes(k.id)} onClick={() => setKinds(toggled(kinds, k.id))} title={off.has(k.id) ? NO_SOURCE() : undefined} className={`${chip(kinds.includes(k.id))} ${off.has(k.id) ? "opacity-50" : ""}`}>{k.label}</button>)}</div></div>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={tx("Machine (nom ou IP, facultatif)")}><input className={input} list="notif-machines" maxLength={120} placeholder={tx("toutes")} value={machine} onChange={(e) => setMachine(e.target.value)} />
              <datalist id="notif-machines">{st.machines.map((m) => <option key={m.ip} value={m.name} />)}</datalist></Field>
            <Field label={tx("Service ou texte (facultatif)")}><input className={input} maxLength={120} placeholder={tx("ex. plex, nginx")} value={match} onChange={(e) => setMatch(e.target.value)} /></Field>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[rgb(var(--link))]" checked={resolved} onChange={(e) => setResolved(e.target.checked)} />{tx("Envoyer aussi les retours à la normale (rétabli, en ligne, santé OK…)")}</label>
          <fieldset>
            <legend className="mb-1.5 text-sm text-muted">{tx("Même événement, au plus une fois en")}</legend>
            <div className="flex flex-wrap gap-1.5">{COOLDOWNS.map(([v, l]) => <button key={v} type="button" aria-pressed={cooldown === v} onClick={() => setCooldown(v)} className={chip(cooldown === v)}>{l}</button>)}</div>
          </fieldset>
        </>
      )}

      <fieldset><legend className="mb-1.5 text-sm text-muted">{tx("Envoyer sur")}</legend><ChannelPick channels={st.channels} value={channels} onChange={setChannels} />
        <FormatHint channels={st.channels.filter((c) => channels.includes(c.id))} /></fieldset>
      <div className="flex gap-2"><button type="submit" className={primary} disabled={busy}>{item ? tx("Enregistrer") : tx("Ajouter")}</button><button type="button" className={quiet} onClick={onCancel}>{tx("Annuler")}</button></div>
      <NoteLine note={note} />
    </form>
  );
}

function Examples({ st, reload }: Readonly<{ st: NotificationsState; reload: () => void }>) {
  const have = new Set(st.notifications.map((n) => n.name));
  const todo = st.examples.filter((e) => !have.has(e.name));
  const [note, setNote] = useState<Note>(null);
  const add = (names: string[], done: string) => void act(() => send("POST", "notifications/examples", { names }), done, setNote).then(reload);
  if (!todo.length) return <Dim>{tx("Tous les exemples sont déjà dans Mes notifications.")}</Dim>;
  return (
    <>
      <InfoNote className="max-w-3xl">{tx("Ajoutés désactivés, sur vos canaux actifs : relisez-les, essayez-les avec « Envoyer maintenant », puis activez-les.")}</InfoNote>
      <TileGrid label={tx("Exemples prêts à l'emploi")}>
        {todo.map((e) => (
          <TileCard key={e.name} icon={KIND_ICON[e.kind]} name={e.name} kind={kindName(e.kind)}
            facts={<dd className="col-span-2 text-muted">{KIND_CHOICE.find((k) => k.value === e.kind)?.hint}</dd>}
            actions={<button type="button" className={tileButton} onClick={() => add([e.name], tx("exemple ajouté (désactivé)"))}><Plus size={13} aria-hidden />{tx("Ajouter")}</button>} />
        ))}
      </TileGrid>
      {todo.length > 1 && <div><button type="button" className={quiet} onClick={() => add(todo.map((e) => e.name), tx("exemples ajoutés (désactivés)"))}><Plus size={14} aria-hidden />{tx("Tout ajouter")}</button></div>}
      <NoteLine note={note} />
    </>
  );
}

function Sent({ st }: Readonly<{ st: NotificationsState }>) {
  if (!st.sent.length) return null;
  return (
    <Card>
      <h2 className="mb-2 flex items-center gap-2 font-bold"><History size={16} aria-hidden />{tx("Notifications envoyées")} <Count n={st.sent.length} /></h2>
      <ul className="flex flex-col divide-y divide-line/60 text-sm">
        {st.sent.map((s, i) => (
          <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            <span className="font-mono text-xs text-dim">{dateTime(s.ts * 1000)}</span>
            <b className="min-w-0 flex-1 truncate">{s.rule.replace(/^🔔\s*/, "")}</b>
            <Badge tone="off">{s.channel}</Badge>
            <Badge tone={s.ok ? "ok" : "bad"} title={s.info}>{s.ok ? tx("envoyé") : tx("échec")}</Badge>
          </li>
        ))}
      </ul>
    </Card>
  );
}
