// Connecteurs qui se relient de plusieurs façons (NPM : API directe, API par SSH, script npm-api.sh) : le mode choisi décide des champs
// montrés, de ceux qui sont requis et de ce qui est envoyé. Même règle que le serveur (connectors/npm.py : mode_of).
import type { AgentInfo, ConnectorType, SshAlias } from "../types";
import type { AgentOptions } from "./agentCommand";

type ConnectorValue = string | number | boolean;

/** Mode d'après les réglages enregistrés : agent, puis script si le chemin est donné, puis SSH si une machine l'est, sinon direct */
export function modeOf(type: ConnectorType, config: Record<string, unknown> | undefined): string {
  const modes = type.modes ?? [];
  if (!modes.length) return "";
  const has = (k: string) => !!config?.[k];
  const id = ([["agent", "agent"], ["api", "script"], ["ssh", "ssh"]] as const).find(([key]) => has(key))?.[1] ?? "direct";
  return modes.some((m) => m.id === id) ? id : modes[0].id;
}

/** Réglages à envoyer : seulement les champs du mode (les autres, d'un mode abandonné, ne doivent pas rester enregistrés) */
export function configFor(type: ConnectorType, mode: string, conf: Record<string, ConnectorValue>): Record<string, ConnectorValue> {
  const def = (type.modes ?? []).find((m) => m.id === mode);
  if (!def) return conf;
  return Object.fromEntries(Object.entries(conf).filter(([k]) => def.fields.includes(k)));
}

/** What the agent's install must read, by connector type, for its « Agent Machine » mode */
const AGENT_OPTION: Record<string, (o: AgentOptions) => boolean> = { npm: (o) => o.npm !== undefined, adguard: (o) => o.dns === true };

/** The machine whose agent reads a connector set this way, "" when no agent does (or none is chosen yet) */
export function readByAgent(type: string, mode: string, conf: Record<string, ConnectorValue>): string {
  if (type === "dns-agent") return String(conf.ip ?? "");
  return mode === "agent" ? String(conf.agent ?? "") : "";
}

export const hasAgentMode = (type: string): boolean => type in AGENT_OPTION;

/** The agent, among those in use, that already reads this service: on the machine named by the address, the SSH alias or the IP of the connector */
export function readingAgent(type: string, agents: AgentInfo[], conf: Record<string, ConnectorValue>, aliases: SshAlias[]): AgentInfo | undefined {
  const alias = aliases.find((a) => a.alias === conf.ssh);
  const ips = new Set([conf.ip, conf.agent, /^https?:\/\/([^:/]+)/.exec(String(conf.url ?? ""))?.[1], alias?.ip ?? alias?.host]);
  return agents.find((a) => ips.has(a.ip) && !!a.options && AGENT_OPTION[type]?.(a.options));
}
