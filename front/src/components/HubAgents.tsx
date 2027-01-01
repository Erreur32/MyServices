// A server's agents on its page (Services › a service): PatchMon, Pulse, Beszel, Dockhand… one row per machine, installed by hand (version read) or
// only seen as a service (container, process). Its version is compared with its server's when it must follow it, else with GitHub.
import { Badge, Table, Td, Th } from "./ui";
import { useSort } from "../lib/filter";
import { hubCounts, type HubAgent } from "../lib/hubAgents";
import { plural, tx } from "../lib/i18n";
import { stateRank } from "../lib/toolGroups";
import { RUN, STATE } from "../tabs/ServicesInstalled";
import { linkBtn } from "../lib/forms";

const INSTALLED_PAGE = "#services/installed";

const sortKey = (a: HubAgent, k: string): string | number => {
  if (k === "machine") return a.machine.toLowerCase();
  return a.state ? stateRank(a.state) : 9;
};

function StateCell({ a }: Readonly<{ a: HubAgent }>) {
  if (!a.state) return <span className="text-muted">{tx("vu comme service")}</span>;
  const [tone, label] = STATE[a.state];
  return <Badge tone={tone}>{label}</Badge>;
}

export function HubAgents({ agents }: Readonly<{ agents: HubAgent[] }>) {
  const sort = useSort(agents, sortKey, "state");
  const { updates } = hubCounts(agents);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted">
        {plural(agents.length, "agent")}{updates ? tx(", dont {0} à mettre à jour.", updates) : "."}{" "}
        <a href={INSTALLED_PAGE} className={linkBtn}>{tx("Voir dans Binaires système")}</a>
      </p>
      <Table head={<><Th k="machine" sort={sort}>{tx("Machine")}</Th><Th>{tx("Agent")}</Th><Th>{tx("Installé")}</Th><Th>{tx("Comparé à")}</Th>
        <Th k="state" sort={sort}>{tx("État")}</Th><Th>{tx("Marche")}</Th></>}>
        {sort.sorted.map((a) => (
          <tr key={a.id} className="even:bg-bg/50">
            <Td className="whitespace-nowrap font-semibold">{a.machine}</Td>
            <Td className="whitespace-nowrap">{a.label}{!a.hand && <span className="text-muted"> · {tx("conteneur ou process")}</span>}</Td>
            <Td className="whitespace-nowrap font-mono">{a.version ?? "-"}</Td>
            <Td className="whitespace-nowrap text-muted"><span className="font-mono">{a.latest ?? "-"}</span>{a.latest && <span> · {a.server ? tx("version du serveur") : "GitHub"}</span>}</Td>
            <Td><StateCell a={a} /></Td>
            <Td>{a.run && <Badge tone={RUN[a.run][0]} outline>{RUN[a.run][1]}</Badge>}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
