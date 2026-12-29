import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { sessionKey, SessionTable, type OpenSession } from "./OpenSessions";

const session = (over: Partial<OpenSession>): OpenSession => ({ id: "a", username: "admin", created: 10, expires: 20, ip: "10.0.0.2", current: false, ...over });

describe("the open sessions of the accounts", () => {
  it("the session in use is marked and has no bin, the others have one", () => {
    const html = renderToStaticMarkup(<SessionTable rows={[session({ current: true }), session({ id: "b", username: "lecteur" })]} onClose={() => undefined} />);
    expect(html).toContain("cette session");
    expect(html).toContain("Fermer la session de lecteur");
    expect(html).not.toContain("Fermer la session de admin");
  });
  it("sorts on the account, the address and the dates", () => {
    const s = session({ username: "Zoe", ip: null });
    expect(["user", "ip", "created", "expires"].map((k) => sessionKey(s, k))).toEqual(["zoe", "", 10, 20]);
  });
});
