import { describe, expect, it } from "vitest";
import { accountsView } from "./AccountsSettings";
import { profileView } from "./Profile";

describe("the sub-tab is read from the address", () => {
  it("profile", () => {
    expect(["#profile", "#profile/security", "#profile/look", "#profile/unknown"].map(profileView)).toEqual(["account", "security", "look", "account"]);
  });
  it("accounts and access", () => {
    expect(["#settings/accounts", "#settings/accounts/signin", "#settings/accounts/unknown"].map(accountsView)).toEqual(["members", "signin", "members"]);
  });
});
