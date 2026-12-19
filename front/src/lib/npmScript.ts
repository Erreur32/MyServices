// npm-api.sh of a Linux agent (agents.npm_state): what to show and who acts. Kept apart from the components so that it can be tested.
import type { AgentInfo, NpmScriptState } from "../types";

/** ok: up to date; unknown: the agent cannot read its version; auto: the agent replaces it at its next report; ask: installed by the agent
 *  with its update off, a click asks for it once; hand: a copy set by hand, to update on the machine;
 *  refused: the machine takes no script from the server, its install command is to be run again */
export type NpmTodo = "ok" | "unknown" | "auto" | "ask" | "hand" | "refused";

export function npmTodo(n: NpmScriptState): NpmTodo {
  if (!n.version) return "unknown";
  if (!n.outdated) return "ok";
  if (!n.own) return "hand";
  if (n.refused) return "refused";
  return n.auto ? "auto" : "ask";
}

/** Live agents whose npm-api.sh waits for someone (ask or hand): the dashboard says so; an automatic one does not need anybody */
export function npmWaiting(agents: AgentInfo[]): AgentInfo[] {
  return agents.filter((a) => !a.revoked && a.npm && ["ask", "hand", "refused"].includes(npmTodo(a.npm)));
}
