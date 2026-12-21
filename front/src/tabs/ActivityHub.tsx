// Activité : trois sous-pages du menu, choisies par l'adresse. « Requêtes » compte les appels aux connecteurs ; « Journal d'audit » liste les actions
// des comptes ; « Journaux » montre ce que le conteneur écrit. Les anciennes pages à part #audit et #logs mènent ici.
import { RequestsSettings } from "../components/RequestStats";
import { useRoute } from "../lib/route";
import { AuditLog } from "./AuditLog";
import { Logs } from "./Logs";

type Part = "requests" | "audit" | "logs";
const PARTS: readonly Part[] = ["requests", "audit", "logs"];
const isPart = (v: string | null | undefined): v is Part => (PARTS as readonly string[]).includes(v ?? "");

export function ActivityHub() {
  const inUrl = useRoute().split("/")[2];   // each part is a sub-page of the menu: #settings/requests, …/audit, …/logs; followed on every click
  const part: Part = isPart(inUrl) ? inUrl : "requests";
  return (
    <div className="flex flex-col gap-4">
      {part === "requests" && <RequestsSettings />}
      {part === "audit" && <AuditLog />}
      {part === "logs" && <Logs />}
    </div>
  );
}
