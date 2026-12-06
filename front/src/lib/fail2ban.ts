// LogviewR and BanviewR often read the same fail2ban: when BanviewR is read, the collection marks LogviewR's card (f2b_shadow, msv/core/fail2ban.py).
// Its figures stay on its card but leave the totals, the statistics and the findings: nothing is counted twice.
import { tx } from "./i18n";
import type { SecurityConnector } from "../types";

/** The fail2ban sources whose figures count */
export const counted = (sources: readonly SecurityConnector[] | undefined): SecurityConnector[] => (sources ?? []).filter((c) => !c.f2b_shadow);

/** What each problem BanviewR finds means, in a few words */
export const ISSUE_TEXT: Record<string, string> = {
  "target-missing": tx("Jail sans sa chaîne ou son ensemble"), "not-hooked": tx("Chaîne ou ensemble branché sur aucune règle"),
  "ip-missing": tx("Adresse bannie absente du pare-feu"), "ip-orphan": tx("Adresse au pare-feu inconnue de fail2ban"),
  "orphan-set": tx("Ensemble ipset utilisé par aucune règle"), "dangling-rule": tx("Règle qui vise un ensemble absent"),
};
