// Administration › Integrations › Home Assistant (MQTT): MyServices publishes its state to a MQTT broker after each pass, and Home Assistant creates the devices
// and their entities by itself (MQTT Discovery). Read only for Home Assistant: nothing it does reaches MyServices.
import { Radio, RefreshCw, Send, Trash2, Upload } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { read, send } from "../api";
import { DetailRow, DetailSection } from "./DetailSection";
import { NoteLine, Switch } from "./form";
import { InfoNote } from "./InfoNote";
import { SecretInput } from "./SecretInput";
import { Badge, ChipButton, Empty, Table, Td, Th } from "./ui";
import { useSort } from "../lib/filter";
import { dateTime } from "../lib/format";
import { act, input, primary, quiet, type Note } from "../lib/forms";
import { plural, tx } from "../lib/i18n";

export interface MqttRun { at: number; trigger: string; sent: number; changed: number; result: string; ok: boolean }
export interface MqttState {
  enabled: boolean; host: string; port: number; tls: boolean; user: string; password_set: boolean; prefix: string; base: string;
  groups: string[]; groups_all: string[]; entities: number; runs: MqttRun[];
}

const GROUP_LABEL: Record<string, string> = {
  collector: tx("MyServices"), machines: tx("Machines"), services: tx("Services"), tools: tx("Installés à la main"), backups: tx("Sauvegardes"), agents: tx("Agents"), security: tx("Sécurité"),
};
const GROUP_TIP: Record<string, string> = {
  collector: tx("Dernier passage, collecte programmée, santé du réseau, total des mises à jour, version de MyServices"),
  machines: tx("Un appareil par machine : en ligne, processeur, mémoire, disque, température, conteneurs (en marche, malades, arrêtés, qui redémarrent), paquets, services en marche et tombés, services système en échec, échecs SSH sur 24 h, redémarrage requis, adresse IP, dernière lecture"),
  services: tx("Services en ligne et tombés"),
  tools: tx("Une entité « mise à jour » par logiciel installé à la main, sur l'appareil de sa machine"),
  backups: tx("Sauvegardes en retard"),
  agents: tx("Agents MyServices à mettre à jour, et une entité « mise à jour » par agent"),
  security: tx("Fail2ban : bannissements sur 24 h, menaces actives et problèmes du pare-feu (BanviewR), chaque fail2ban compté une fois"),
};

const runKey = (r: MqttRun, k: string): string | number => (k === "trigger" ? r.trigger : r.at);

/** The last publications: when, why, how many messages, how many changed, the result */
function Runs({ runs }: Readonly<{ runs: MqttRun[] }>) {
  const sort = useSort(runs, runKey, "at", false);
  if (!runs.length) return <Empty>{tx("Rien publié pour l'instant.")}</Empty>;
  return (
    <Table head={<><Th k="at" sort={sort}>{tx("Heure")}</Th><Th k="trigger" sort={sort}>{tx("Déclencheur")}</Th><Th>{tx("Messages")}</Th><Th>{tx("Changés")}</Th><Th>{tx("Résultat")}</Th></>}>
      {sort.sorted.map((r) => (
        <tr key={r.at} className="even:bg-bg/50">
          <Td className="whitespace-nowrap">{dateTime(r.at * 1000)}</Td>
          <Td className="whitespace-nowrap">{r.trigger}</Td>
          <Td className="tabular-nums">{r.sent}</Td>
          <Td className="tabular-nums">{r.changed}</Td>
          <Td className={r.ok ? "text-ok" : "text-warn"}>{r.result}</Td>
        </tr>
      ))}
    </Table>
  );
}

export function MqttSettings() {
  const [st, setSt] = useState<MqttState | null>(null), [pw, setPw] = useState(""), [note, setNote] = useState<Note>(null), [busy, setBusy] = useState(false);
  const load = useCallback(() => { read<MqttState>("system/mqtt").then(setSt).catch(() => undefined); }, []);
  useEffect(load, [load]);
  if (!st) return null;
  const set = (k: Partial<MqttState>) => setSt({ ...st, ...k });
  const payload = () => ({ enabled: st.enabled, host: st.host, port: st.port, tls: st.tls, user: st.user, password: pw || null, prefix: st.prefix, base: st.base, groups: st.groups });
  const run = async (fn: () => Promise<void>, done: string) => { setBusy(true); await act(fn, done, setNote); setBusy(false); };
  const save = (e: { preventDefault: () => void }) => {
    e.preventDefault();
    void run(async () => { setSt(await send<MqttState>("PUT", "system/mqtt", payload())); setPw(""); }, tx("enregistré"));
  };
  /** Tries what is typed, before saving anything: the broker's own answer is the note */
  const test = async () => {
    setBusy(true);
    try {
      const r = await send<{ ok: boolean; message: string }>("POST", "system/mqtt/test", payload());
      setNote({ ok: r.ok, text: r.message });
    } catch (e) {
      setNote({ ok: false, text: (e as Error).message });
    }
    setBusy(false);
  };
  /** The switch saves at once (with what is typed): the server publishes only an export saved as on */
  const turn = (on: boolean) => void run(async () => { setSt(await send<MqttState>("PUT", "system/mqtt", { ...payload(), enabled: on })); setPw(""); },
    on ? tx("export allumé") : tx("export coupé"));
  /** Saves what is typed first, then publishes: what is sent is what the page shows */
  const publish = () => void run(async () => {
    await send<MqttState>("PUT", "system/mqtt", payload());
    setPw("");
    const r = await send<{ message: string; page: MqttState }>("POST", "system/mqtt/publish");
    setSt(r.page);
  }, tx("publié"));
  const remove = () => {
    if (!confirm(tx("Retirer de Home Assistant tous les appareils et entités publiés par MyServices ? Ils reviennent au prochain passage si l'export reste allumé."))) return;
    void run(async () => { const r = await send<{ message: string; page: MqttState }>("POST", "system/mqtt/remove"); setSt(r.page); }, tx("retiré de Home Assistant"));
  };
  const toggle = (g: string) => set({ groups: st.groups.includes(g) ? st.groups.filter((x) => x !== g) : [...st.groups, g] });
  const last = st.runs[0];
  const badge = !st.enabled ? <Badge tone="off">{tx("coupé")}</Badge>
    : <Badge tone={last?.ok === false ? "warn" : "ok"}>{last ? tx("publié {0}", dateTime(last.at * 1000)) : tx("allumé")}</Badge>;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex items-center gap-2 font-bold"><Radio size={16} aria-hidden />{tx("Home Assistant (MQTT)")}</h2>{badge}
        {st.entities > 0 && <Badge tone="info" outline>{plural(st.entities, "entité")}</Badge>}
      </div>
      <InfoNote>{tx("MyServices publie son état sur votre broker MQTT (Mosquitto…) après chaque passage de la collecte, de la santé et des sauvegardes. Home Assistant crée tout seul les appareils et les capteurs (MQTT Discovery), sans YAML. Lecture seule : Home Assistant ne pilote rien dans MyServices, et les mises à jour n'y ont pas de bouton « Installer ».")}</InfoNote>
      <form onSubmit={save} className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <DetailSection icon={Radio} title={tx("Broker")} tone="link" right={<Switch on={st.enabled} disabled={busy} onChange={turn} label={tx("Publier vers Home Assistant")} />}>
          <DetailRow k={tx("Adresse")}>
            <input className={`${input} min-w-0 flex-1 font-mono`} value={st.host} placeholder="homeassistant.local" aria-label={tx("Adresse")} onChange={(e) => set({ host: e.target.value })} />
            <input className={`${input} !w-24 shrink-0 font-mono`} type="number" min={1} max={65535} value={st.port} aria-label={tx("Port")} onChange={(e) => set({ port: Number(e.target.value) })} />
          </DetailRow>
          <DetailRow k={tx("Chiffrement")}>
            <ChipButton on={!st.tls} label={tx("aucun")} onClick={() => set({ tls: false, port: st.port === 8883 ? 1883 : st.port })} />
            <ChipButton on={st.tls} label="TLS" onClick={() => set({ tls: true, port: st.port === 1883 ? 8883 : st.port })} />
          </DetailRow>
          <DetailRow k={tx("Compte")}><input className={`${input} min-w-0 flex-1`} autoComplete="off" value={st.user} aria-label={tx("Compte")} onChange={(e) => set({ user: e.target.value })} /></DetailRow>
          <DetailRow k={tx("Mot de passe")}>
            <span className="min-w-0 flex-1"><SecretInput value={pw} onChange={setPw} kept={st.password_set} placeholder={st.password_set ? tx("déjà renseigné : laisser vide pour garder") : ""} /></span>
          </DetailRow>
          <DetailRow k={tx("Préfixe Discovery")}><input className={`${input} !w-48 font-mono`} value={st.prefix} aria-label={tx("Préfixe Discovery")} onChange={(e) => set({ prefix: e.target.value })} /><span className="text-xs text-muted">{tx("celui de Home Assistant, rarement changé")}</span></DetailRow>
          <DetailRow k={tx("Sujet de base")}><input className={`${input} !w-48 font-mono`} value={st.base} aria-label={tx("Sujet de base")} onChange={(e) => set({ base: e.target.value })} /></DetailRow>
          <div className="-mx-3 -mb-3 mt-2 flex flex-wrap gap-2 border-t border-line/60 px-3 py-3">
            <button type="submit" className={primary} disabled={busy}>{tx("Enregistrer")}</button>
            <button type="button" className={quiet} disabled={busy || !st.host} onClick={() => void test()} title={tx("Essaie ce qui est saisi, sans l'enregistrer : connexion, puis un message relu sur le sujet de base")}><Send size={14} aria-hidden />{tx("Tester la connexion")}</button>
            <button type="button" className={quiet} disabled={busy || !st.enabled} onClick={publish}><Upload size={14} aria-hidden />{tx("Publier maintenant")}</button>
            <button type="button" className={quiet} disabled={busy || !st.entities} onClick={remove}><Trash2 size={14} aria-hidden />{tx("Retirer de Home Assistant")}</button>
          </div>
        </DetailSection>
        <DetailSection icon={Upload} title={tx("Ce qui est publié")} tone="violet">
          <div className="flex flex-wrap gap-1.5 py-1">
            {st.groups_all.map((g) => <ChipButton key={g} on={st.groups.includes(g)} label={GROUP_LABEL[g] ?? g} title={GROUP_TIP[g]} onClick={() => toggle(g)} />)}
          </div>
          <p className="text-xs text-muted">{tx("Un groupe décoché est retiré de Home Assistant à la publication suivante. Une machine disparue de MyServices aussi.")}</p>
          <p className="text-xs text-muted">{tx("Dans Home Assistant : Paramètres › Appareils et services › MQTT, appareil « MyServices » et un appareil par machine.")}</p>
        </DetailSection>
      </form>
      <NoteLine note={note} />
      <DetailSection icon={RefreshCw} title={tx("Dernières publications")} tone="ok"><Runs runs={st.runs} /></DetailSection>
    </div>
  );
}
