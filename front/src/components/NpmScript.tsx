// npm-api.sh of a Linux agent, under its update state: its version, and when it is older than the one of MyServices, who updates it.
import { ArrowUpCircle } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "./ui";
import { npmTodo } from "../lib/npmScript";
import { tx } from "../lib/i18n";
import type { NpmScriptState } from "../types";

const Quiet = ({ title, children }: Readonly<{ title: string; children: ReactNode }>) => <span title={title} className="whitespace-nowrap text-xs text-dim">{children}</span>;

export function NpmScript({ n, path, busy, onRequest }: Readonly<{ n: NpmScriptState; path?: string; busy: boolean; onRequest: () => void }>) {
  const todo = npmTodo(n), name = "npm-api.sh";
  if (todo === "unknown") return <Quiet title={tx("Version illisible par le compte de l'agent : la copie est dans un dossier qui lui est fermé.")}>{name} ?</Quiet>;
  if (todo === "ok") return <Quiet title={tx("À jour : la version que MyServices installe")}>{name} v{n.version}</Quiet>;
  if (todo === "auto") return <Quiet title={tx("L'agent la remplace à son prochain relevé, garde l'ancienne à côté et la remet si NPM ne répond plus")}>{name} v{n.version} → v{n.latest}</Quiet>;
  if (todo === "refused") return <Badge tone="warn" title={tx("Cette machine refuse les scripts du serveur : relancez sa commande d'installation pour passer à la v{0}.", n.latest)}>⚠ {name} v{n.version} → v{n.latest}</Badge>;
  if (todo === "ask") return (
    <button type="button" disabled={busy} onClick={onRequest} title={tx("Mise à jour automatique de npm-api.sh coupée à l'installation : un clic la demande une fois, au prochain relevé")}
      className="inline-flex h-7 w-fit items-center gap-1 whitespace-nowrap rounded-lg border border-link/60 bg-link/10 px-2 text-xs font-semibold text-link hover:bg-link/20 disabled:opacity-40">
      <ArrowUpCircle size={13} aria-hidden />{name} v{n.latest}
    </button>
  );
  return <Badge tone="warn" title={tx("Copie posée à la main ({0}) : remplacez-la sur la machine par la v{1}, au même chemin. Son npm-api.conf reste valable.", path ?? name, n.latest)}>⚠ {name} v{n.version} → v{n.latest}</Badge>;
}
