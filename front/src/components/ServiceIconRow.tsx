// The « Icône » line of a service page: the icon the collection read (on the service, or through NPM with its domain), or the one an
// admin chose; « Relire » reads it again at once (back to automatic), « Choisir une image » sets one by hand, kept until « Relire ».
import { ImageUp, RefreshCw } from "lucide-react";
import { useRef, useState, type ChangeEvent } from "react";
import { send } from "../api";
import { NoteLine } from "./form";
import { act, quiet, type Note } from "../lib/forms";
import { faviconUrl, serviceIcon } from "../lib/appIcons";
import { tx } from "../lib/i18n";
import type { Host } from "../types";

const MAX_BYTES = 256 * 1024;   // the limit of the server (msv/collect/favicons.py MAX_ICON)

/** The key of a service's icon on the server: its first domain, else « ip:port » (favicons.key_of) */
export const iconKey = (r: Host) => r.domains[0]?.toLowerCase() ?? `${r.ip}:${r.port}`;

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((ok, ko) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") ok(reader.result);
      else ko(new Error(tx("fichier illisible")));
    };
    reader.onerror = () => ko(new Error(tx("fichier illisible")));
    reader.readAsDataURL(file);
  });
}

export function ServiceIconRow({ r, admin }: Readonly<{ r: Host; admin: boolean }>) {
  const [file, setFile] = useState(r.favicon), [manual, setManual] = useState(!!r.favicon_manual), [note, setNote] = useState<Note>(null);
  const picker = useRef<HTMLInputElement>(null);
  const fallback = file ? null : serviceIcon(r);
  let source = tx("aucune trouvée : nouvel essai à la prochaine collecte");
  if (file) source = manual ? tx("choisie à la main") : tx("lue sur le service");
  else if (fallback) source = tx("aucune trouvée : logo de l'appli reconnue");

  const reread = () => act(async () => {
    const res = await send<{ ok: boolean; file: string | null; message: string | null }>("POST", "services/favicon/reread", { key: iconKey(r) });
    if (!res.file) throw new Error(res.message ?? tx("aucune icône trouvée"));
    setFile(res.file);
    setManual(false);
  }, tx("icône relue"), setNote);

  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (f.size > MAX_BYTES) {
      setNote({ ok: false, text: tx("image trop lourde : 256 Ko au plus") });
      return;
    }
    await act(async () => {
      const res = await send<{ ok: boolean; file: string }>("PUT", "services/favicon", { key: iconKey(r), data: await readAsDataUrl(f) });
      setFile(res.file);
      setManual(true);
    }, tx("icône enregistrée : gardée jusqu'à « Relire »"), setNote);
  };

  const src = file ? faviconUrl(file) : fallback;
  return (
    <span className="flex flex-wrap items-center gap-2">
      {src ? <img src={src} alt="" className="h-5 w-5 shrink-0 object-contain" /> : <span className="text-dim">-</span>}
      <span className="text-xs text-dim">{source}</span>
      {admin && (
        <>
          <button type="button" className={`${quiet} py-0.5 text-xs`} onClick={() => void reread()} title={tx("Relire l'icône sur le service maintenant (et revenir à l'automatique)")}><RefreshCw size={13} aria-hidden />{tx("Relire")}</button>
          <button type="button" className={`${quiet} py-0.5 text-xs`} onClick={() => picker.current?.click()} title={tx("Envoyer une image (PNG, ICO, SVG…, 256 Ko au plus) : elle reste jusqu'à « Relire »")}><ImageUp size={13} aria-hidden />{tx("Choisir une image")}</button>
          <input ref={picker} type="file" accept="image/png,image/x-icon,image/vnd.microsoft.icon,image/gif,image/jpeg,image/webp,image/svg+xml,.ico,.svg" className="hidden" onChange={(e) => void pick(e)} />
        </>
      )}
      <NoteLine note={note} />
    </span>
  );
}
