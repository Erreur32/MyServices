// Machines › Agents, at the foot: the HTTPS port of the agents (MYSERVICES_AGENT_PORT), for an installation without a domain. MyServices
// makes its own certificate and each install command carries its fingerprint. The compose file wins: what it sets is shown, not editable.
import { LockKeyhole, Save } from "lucide-react";
import { useEffect, useState } from "react";
import { read, send } from "../api";
import { act, input, primary, type Note } from "../lib/forms";
import { tx } from "../lib/i18n";
import { NoteLine, Switch } from "./form";
import { InfoNote } from "./InfoNote";
import { Panel, PanelNotes, PanelRow } from "./Panel";
import { Badge, Dim, Loading } from "./ui";

interface PortState { port: number; open: boolean; error: string; fixed: boolean; sha256: string | null; page_port: number }

function PortBadge({ st }: Readonly<{ st: PortState }>) {
  if (st.error) return <Badge tone="bad">{tx("ne s'ouvre pas")}</Badge>;
  return st.open ? <Badge tone="ok">{tx("ouvert")}</Badge> : <Badge tone="off">{tx("fermé")}</Badge>;
}

export function AgentPort() {
  const [st, setSt] = useState<PortState | null>(null), [on, setOn] = useState(false), [port, setPort] = useState("");
  const [error, setError] = useState(""), [note, setNote] = useState<Note>(null), [busy, setBusy] = useState(false);
  const show = (s: PortState) => { setSt(s); setOn(s.port > 0); setPort(String(s.port || s.page_port + 1)); };
  useEffect(() => { read<PortState>("agents/https").then(show).catch((e) => setError(String(e.message || e))); }, []);
  const head = { icon: LockKeyhole, title: tx("Port https des agents") };
  if (!st) return <Panel {...head}><PanelNotes><Loading error={error} /></PanelNotes></Panel>;
  const wanted = on ? Number(port) : 0, unchanged = wanted === st.port && st.open === on;
  const save = async (e: { preventDefault: () => void }) => {
    e.preventDefault();
    setBusy(true);
    await act(async () => show(await send<PortState>("PUT", "agents/https", { port: wanted })), tx("enregistré"), setNote);
    setBusy(false);
  };
  return (
    <Panel {...head} onSubmit={save} right={<PortBadge st={st} />}
      foot={<button type="submit" className={primary} disabled={busy || unchanged || st.fixed}><Save size={14} aria-hidden />{tx("Enregistrer")}</button>}>
      <PanelRow label={tx("Ouvrir ce port")}>
        <Switch on={on} onChange={setOn} label={tx("Ouvrir ce port")} disabled={st.fixed} />
        {st.fixed ? <Badge tone="off" outline title={tx("Réglé dans le fichier compose, qui a la priorité : retirer sa ligne pour le régler ici")}>{tx("fixé par le compose")}</Badge>
          : <Dim>{tx("utile sans nom de domaine")}</Dim>}
      </PanelRow>
      <PanelRow label={tx("Numéro du port")} field>
        <input className={`${input} max-w-32`} type="number" min={1024} max={65535} required={on} value={port} disabled={!on || st.fixed} onChange={(e) => setPort(e.target.value)} />
      </PanelRow>
      {st.sha256 && <PanelRow label={tx("Empreinte du certificat")}><code className="min-w-0 truncate font-mono text-xs" title={st.sha256}>{st.sha256}</code></PanelRow>}
      <PanelNotes>
        {st.error && <InfoNote tone="warn">{tx("Le port {0} ne s'ouvre pas : {1}", st.port, st.error)}</InfoNote>}
        {st.open && !unchanged && <InfoNote tone="warn">{tx("Les agents installés par ce port n'enverront plus rien : il faudra refaire leur commande.")}</InfoNote>}
        <InfoNote>{tx("MyServices fabrique son propre certificat, et chaque commande d'installation porte son empreinte : le jeton et les relevés sont chiffrés, et la machine n'accepte que ce serveur. Ce port ne répond qu'aux agents, jamais à la page. Ouvrez-le dans le pare-feu de cette machine. Un agent déjà installé en http change avec une « Nouvelle commande ». Avec un nom de domaine et un certificat, ce port est inutile.")}</InfoNote>
        <NoteLine note={note} />
      </PanelNotes>
    </Panel>
  );
}
