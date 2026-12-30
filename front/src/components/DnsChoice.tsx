// Which way each local DNS is read, said once and in one place (the assistant): by its own connector when it has an API, else by the agent of
// its machine, through the connector « Local DNS ».
import { Bot, Plug } from "lucide-react";
import { appIcon } from "../lib/appIcons";
import { quiet } from "../lib/forms";
import { tx } from "../lib/i18n";
import { Badge } from "./ui";

interface Way { type: string; name: string; how: string; agent?: boolean }

const dnsWays = (): Way[] => [
  { type: "adguard", name: "AdGuard Home", how: tx("Par son connecteur, avec le compte de son interface. Rien à installer.") },
  { type: "technitium", name: "Technitium DNS", how: tx("Par son connecteur, avec un jeton. Rien à installer.") },
  { type: "dns-agent", name: "Pi-hole, dnsmasq, Unbound, BIND, CoreDNS", agent: true,
    how: tx("Par l'agent de la machine : le connecteur « DNS local » donne la commande à coller.") },
];

/** `linked`: the connector types already in service */
export function DnsChoice({ linked, onOpen }: Readonly<{ linked: string[]; onOpen: (type: string, name: string) => void }>) {
  return (
    <section className="mt-5">
      <h3 className="text-sm font-semibold text-txt">{tx("Votre DNS local : lequel avez-vous ?")}</h3>
      <p className="mt-0.5 text-xs text-muted">{tx("MyServices compare ses noms à vos sites. Pas de DNS chez vous, ou seulement celui de la box : rien à faire.")}</p>
      <ul className="mt-2 divide-y divide-line/60 rounded-lg border border-line">
        {dnsWays().map((w) => {
          const icon = appIcon([w.name]), Fallback = w.agent ? Bot : Plug;
          return (
            <li key={w.type} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="grid h-6 w-6 shrink-0 place-items-center">{icon ? <img src={icon} alt="" className="h-5 w-5 object-contain" /> : <Fallback size={16} className="text-dim" aria-hidden />}</span>
              <span className="min-w-0 flex-1"><b className="block font-medium text-txt">{w.name}</b><span className="block text-xs text-muted">{w.how}</span></span>
              {linked.includes(w.type) ? <Badge tone="ok" outline>{tx("activé")}</Badge>
                : <button type="button" className={`${quiet} shrink-0 px-2.5 py-1 text-xs`} onClick={() => onOpen(w.type, w.agent ? tx("DNS local") : w.name)}>{tx("Activer")}</button>}
            </li>
          );
        })}
      </ul>
      <p className="mt-1.5 text-xs text-dim">{tx("Pi-hole a aussi son propre connecteur, pour ses statistiques (version 6).")}</p>
    </section>
  );
}
