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
  if (todo === "ask") return (
    <button type="button" disabled={busy} onClick={onRequest} title={tx("Mise à jour automatique de npm-api.sh coupée à l'installation : un clic la demande une fois, au prochain relevé")}
      className="inline-flex h-7 w-fit items-center gap-1 whitespace-nowrap rounded-lg border border-link/60 bg-link/10 px-2 text-xs font-semibold text-link hover:bg-link/20 disabled:opacity-40">
      <ArrowUpCircle size={13} aria-hidden />{name} v{n.latest}
    </button>
  );
  return <Badge tone="warn" title={tx("Copie posée à la main ({0}) : remplacez-la sur la machine par la v{1}, au même chemin. Son npm-api.conf reste valable.", path ?? name, n.latest)}>⚠ {name} v{n.version} → v{n.latest}</Badge>;
}

/** In the agent's frame (Access tab of the machine): a npm-api.sh set by hand (MSV_NPM=<path>) that MyServices cannot keep up to date, and the
 *  way out: a new command with the NPM path left empty, so that the agent sets its own copy and updates it */
export function NpmHandNotice({ n, path }: Readonly<{ n?: NpmScriptState | null; path?: string }>) {
  if (!n || n.own) return null;
  return (
    <div role="alert" className="rounded-lg border border-bad/50 bg-bad/10 px-3 py-2 text-sm text-txt">
      <b className="text-bad">{tx("npm-api.sh pas tenu à jour par MyServices")}</b>
      <p className="mt-1 text-muted">{tx("Cet agent lit NPM avec une copie posée à la main ({0}) : MyServices ne la remplace jamais.", path ?? "npm-api.sh")}{" "}
        {tx("Pour qu'il la tienne à jour : le bouton à clé « Nouvelle commande » ci-dessous, case Nginx Proxy Manager cochée, chemin du script effacé (champ vide), « Mettre à jour npm-api.sh automatiquement » cochée, puis lancez la commande sur la machine (le compte NPM est demandé une fois). Ensuite, l'ancienne copie ne sert plus.")}</p>
    </div>
  );
}
