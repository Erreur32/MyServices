// Agent, SSH or connector: which one to choose for a machine. The same rule as the server's (access_advice.py) and the README; shown in
// First steps (Read each machine) and in Settings › Machines (Access).
import { tx } from "../lib/i18n";

export function AccessChoice({ className = "" }: Readonly<{ className?: string }>) {
  return (
    <div className={`rounded-lg border border-line bg-bg2/40 px-3 py-2.5 text-sm text-muted ${className}`}>
      <dl className="grid gap-x-4 gap-y-1.5 sm:grid-cols-[7rem_minmax(0,1fr)]">
        <dt className="font-semibold text-txt">{tx("Agent")}</dt>
        <dd>{tx("La machine, et elle seule : disques, mémoire, services, mises à jour, Docker. Pour un PC Windows ou une machine Linux, sans clé SSH.")}</dd>
        <dt className="font-semibold text-txt">{tx("Connecteur")}</dt>
        <dd>{tx("Une application (AdGuard Home, Nginx Proxy Manager, Proxmox…) ou un appareil où rien ne s'installe (box, NAS, ESXi). Un compte ou un jeton en lecture seule suffit.")}</dd>
        <dt className="font-semibold text-txt">SSH</dt>
        <dd>{tx("En dernier recours : un Mac, un ESXi sans API, ou une machine où l'agent ne peut pas être installé. Un accès déjà en place continue de marcher.")}</dd>
      </dl>
    </div>
  );
}
