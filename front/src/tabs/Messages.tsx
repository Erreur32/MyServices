// Notifications › Messages: everything that is sent, in two parts. As soon as something happens: the rules, and the live messages made before
// they shared this page. At a set time: the reports. The ready-made ones are models, offered in the window of a new one.
import { CalendarClock, Pencil, Plus, Radio, Zap, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { LOGIN, LoginRequired, read } from "../api";
import { InfoNote } from "../components/InfoNote";
import { Overlay } from "../components/Overlay";
import { AddTile, TileGrid } from "../components/TileCard";
import { Count, Loading } from "../components/ui";
import { linkBtn } from "../lib/forms";
import { tx } from "../lib/i18n";
import type { AlertsState, NotificationItem, NotificationsState } from "../types";
import { RuleCard, RuleForm, type RuleModel } from "./Alerts";
import { MessageCard, MessageForm } from "./Notifications";

/** The models of a new rule: the presets, then the live examples that follow every event (the others say the same as a preset) */
export function ruleModels(st: AlertsState, more: NotificationsState): RuleModel[] {
  const have = new Set(st.rules.map((r) => r.name)), all = st.kinds.map((k) => k.id);
  const live = more.examples.filter((e) => e.kind === "events" && !e.config.kinds?.length).map(({ name, config }) => ({
    name, kinds: all, resolved: config.resolved ?? true, cooldown_min: config.cooldown_min ?? 0,
    machine: config.machine === "@first" ? more.machines[0]?.name ?? "" : config.machine,
  }));
  return [...st.presets, ...live].filter((m) => !have.has(m.name));
}

function Part({ icon: Icon, title, n, children }: Readonly<{ icon: LucideIcon; title: string; n: number; children: ReactNode }>) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="m-0 flex items-center gap-2 font-bold"><Icon size={16} className="text-link" aria-hidden />{title} <Count n={n} /></h2>
      <TileGrid label={title}>{children}</TileGrid>
    </section>
  );
}

type Opened = NotificationItem | "rule" | "report" | null;

function MessageWindow({ open, st, more, onClose, onDone }: Readonly<{ open: NonNullable<Opened>; st: AlertsState; more: NotificationsState; onClose: () => void; onDone: () => void }>) {
  if (open === "rule") return (
    <Overlay medium form title={<><Plus size={18} aria-hidden />{tx("Nouvelle alerte")}</>} onClose={onClose}>
      <RuleForm st={st} models={ruleModels(st, more)} onDone={onDone} onCancel={onClose} />
    </Overlay>
  );
  const item = open === "report" ? undefined : open;
  return (
    <Overlay medium form title={item ? <><Pencil size={18} aria-hidden />{tx("Modifier « {0} »", item.name)}</> : <><Plus size={18} aria-hidden />{tx("Nouveau rapport")}</>} onClose={onClose}>
      <MessageForm st={more} item={item} onDone={onDone} onCancel={onClose} />
    </Overlay>
  );
}

export function Messages() {
  const [st, setSt] = useState<AlertsState | null>(null), [more, setMore] = useState<NotificationsState | null>(null);
  const [error, setError] = useState(""), [open, setOpen] = useState<Opened>(null);
  const reload = useCallback(() => {
    Promise.all([read<AlertsState>("alerts"), read<NotificationsState>("notifications")])
      .then(([a, n]) => { setSt(a); setMore(n); setError(""); })
      .catch((e) => (e instanceof LoginRequired ? location.replace(LOGIN) : setError(String(e.message || e))));
  }, []);
  useEffect(reload, [reload]);
  if (!st || !more) return <Loading error={error} />;
  const live = more.notifications.filter((n) => n.kind === "events"), reports = more.notifications.filter((n) => n.kind === "report");
  const none = !st.channels.length, first = tx("ajouter d'abord un canal");
  const card = (n: NotificationItem) => <MessageCard key={n.id} n={n} st={more} reload={reload} onEdit={() => setOpen(n)} />;
  return (
    <div className="flex flex-col gap-6">
      {!st.channels.some((c) => c.enabled) && <InfoNote tone="warn" className="max-w-3xl">
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">{tx("Aucun canal actif : rien ne peut partir.")}
          <a href="#settings/alerts/channels" className={linkBtn}><Radio size={13} aria-hidden />{tx("Voir les canaux")}</a></span>
      </InfoNote>}
      <Part icon={Zap} title={tx("Dès qu'il se passe quelque chose")} n={st.rules.length + live.length}>
        {st.rules.map((r) => <RuleCard key={r.id} r={r} st={st} reload={reload} />)}
        {live.map(card)}
        <AddTile label={tx("Nouvelle alerte")} hint={none ? first : tx("vide ou depuis un modèle")} disabled={none} onClick={() => setOpen("rule")} />
      </Part>
      <Part icon={CalendarClock} title={tx("À heure fixe")} n={reports.length}>
        {reports.map(card)}
        <AddTile label={tx("Nouveau rapport")} hint={none ? first : tx("l'état des machines, aux heures choisies")} disabled={none} onClick={() => setOpen("report")} />
      </Part>
      {open && <MessageWindow open={open} st={st} more={more} onClose={() => setOpen(null)} onDone={() => { setOpen(null); reload(); }} />}
    </div>
  );
}
