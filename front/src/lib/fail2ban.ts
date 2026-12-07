// Fail2ban is read by BanviewR (and on the machines themselves); LogviewR reads only logs since 2026-12-07, so a LogviewR card without jails is
// no Fail2ban source. An older LogviewR that still reads Fail2ban, beside BanviewR, is marked by the collection (f2b_shadow, msv/core/fail2ban.py):
// its figures leave the totals, the statistics and the findings, nothing is counted twice.
import { tx } from "./i18n";
import type { SecurityConnector } from "../types";

/** The connectors that read a Fail2ban (BanviewR; LogviewR only while it still reads one) */
export const f2bSources = (sources: readonly SecurityConnector[] | undefined): SecurityConnector[] => (sources ?? []).filter((c) => c.connector !== "logviewr" || c.jails !== undefined);

/** The fail2ban sources whose figures count */
export const counted = (sources: readonly SecurityConnector[] | undefined): SecurityConnector[] => f2bSources(sources).filter((c) => !c.f2b_shadow);

/** What each problem BanviewR finds means, in a few words */
export const ISSUE_TEXT: Record<string, string> = {
  "target-missing": tx("Jail sans sa chaîne ou son ensemble"), "not-hooked": tx("Chaîne ou ensemble branché sur aucune règle"),
  "ip-missing": tx("Adresse bannie absente du pare-feu"), "ip-orphan": tx("Adresse au pare-feu inconnue de fail2ban"),
  "orphan-set": tx("Ensemble ipset utilisé par aucune règle"), "dangling-rule": tx("Règle qui vise un ensemble absent"),
};
