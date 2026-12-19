import { describe, expect, it } from "vitest";
import { npmTodo, npmWaiting } from "./npmScript";
import type { AgentInfo, NpmScriptState } from "../types";

const n = (o: Partial<NpmScriptState>): NpmScriptState => ({ version: "3.6.9", latest: "3.7.2", own: true, auto: true, outdated: true, ...o });
const agent = (id: number, npm: NpmScriptState | null, revoked: number | null = null) => ({ id, name: `m${id}`, npm, revoked }) as unknown as AgentInfo;

describe("npm-api.sh d'un agent", () => {
  it("dit qui le met à jour", () => {
    expect(npmTodo(n({ outdated: false, version: "3.7.2" }))).toBe("ok");
    expect(npmTodo(n({ version: null, outdated: false }))).toBe("unknown");
    expect(npmTodo(n({}))).toBe("auto");
    expect(npmTodo(n({ auto: false }))).toBe("ask");
    expect(npmTodo(n({ own: false, auto: false }))).toBe("hand");
    expect(npmTodo(n({ auto: false, refused: true }))).toBe("refused");
  });
  it("le bandeau ne compte que ce qui attend quelqu'un", () => {
    const list = [agent(1, n({})), agent(2, n({ auto: false })), agent(3, n({ own: false, auto: false })), agent(4, null), agent(5, n({ own: false }), 1), agent(6, n({ auto: false, refused: true }))];
    expect(npmWaiting(list).map((a) => a.id)).toEqual([2, 3, 6]);
  });
});
