// Settings › Accounts › Sessions and proxy: the open sessions of every account, under their length. Closing one signs that browser out at
// once; the session in use has no button (« Sign out » is there for it).
import { Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { read, send } from "../api";
import { useSort } from "../lib/filter";
import { dateTime } from "../lib/format";
import { act, danger, quiet, type Note } from "../lib/forms";
import { tx } from "../lib/i18n";
import { NoteLine } from "./form";
import { Badge, Count, Loading, Td, Th } from "./ui";

export interface OpenSession { id: string; username: string; created: number; expires: number; ip: string | null; current: boolean }

export function sessionKey(s: OpenSession, k: string): string | number {
  if (k === "user") return s.username.toLowerCase();
  if (k === "ip") return s.ip ?? "";
  return k === "expires" ? s.expires : s.created;
}

const SMALL = "px-2.5 py-1 text-xs";

function SessionLine({ s, onClose }: Readonly<{ s: OpenSession; onClose: () => void }>) {
  const [sure, setSure] = useState(false), label = tx("Fermer la session de {0}", s.username);
  return (
    <tr className="border-b border-line/60 last:border-b-0 even:bg-bg/50 [&>td]:whitespace-nowrap [&>td]:!align-middle">
      <Td><b>{s.username}</b></Td>
      <Td className="font-mono text-xs">{s.ip || "?"}</Td>
      <Td className="text-muted">{dateTime(s.created * 1000)}</Td>
      <Td className="text-muted">{dateTime(s.expires * 1000)}</Td>
      <Td className="text-right">
        {s.current && <Badge tone="ok" outline>{tx("cette session")}</Badge>}
        {!s.current && !sure && <button type="button" className="rounded-md p-1.5 text-dim hover:bg-bad/10 hover:text-bad" onClick={() => setSure(true)} aria-label={label} title={label}><Trash2 size={15} aria-hidden /></button>}
        {sure && <span className="inline-flex gap-1.5">
          <button type="button" className={`${danger} ${SMALL}`} onClick={onClose}>{tx("Confirmer")}</button>
          <button type="button" className={`${quiet} ${SMALL}`} onClick={() => setSure(false)}>{tx("Annuler")}</button>
        </span>}
      </Td>
    </tr>
  );
}

export function SessionTable({ rows, onClose }: Readonly<{ rows: OpenSession[]; onClose: (s: OpenSession) => void }>) {
  const sort = useSort(rows, sessionKey, "created", false);
  return (
    <div className="max-h-80 overflow-auto rounded-xl border border-line">
      <table className="w-full border-collapse">
        <thead><tr><Th k="user" sort={sort}>{tx("Compte")}</Th><Th k="ip" sort={sort}>{tx("Adresse")}</Th><Th k="created" sort={sort}>{tx("Ouverte le")}</Th>
          <Th k="expires" sort={sort}>{tx("Valable jusqu'au")}</Th><Th /></tr></thead>
        <tbody>{sort.sorted.map((s) => <SessionLine key={s.id} s={s} onClose={() => onClose(s)} />)}</tbody>
      </table>
    </div>
  );
}

export function OpenSessions() {
  const [rows, setRows] = useState<OpenSession[] | null>(null), [error, setError] = useState(""), [note, setNote] = useState<Note>(null);
  const reload = useCallback(() => {
    read<{ sessions: OpenSession[] }>("security/sessions").then((r) => { setRows(r.sessions); setError(""); }).catch((e) => setError(String(e.message || e)));
  }, []);
  useEffect(reload, [reload]);
  if (!rows) return <Loading error={error} />;
  const close = (s: OpenSession) => void act(() => send("DELETE", `security/sessions/${s.id}`), tx("session de {0} fermée", s.username), setNote).then(reload);
  return (
    <>
      <h3 className="m-0 flex items-center gap-2 font-semibold">{tx("Sessions ouvertes")} <Count n={rows.length} /></h3>
      <SessionTable rows={rows} onClose={close} />
      {error && <p className="text-bad">⚠ {error}</p>}
      <NoteLine note={note} />
    </>
  );
}
