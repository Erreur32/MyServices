// The cameras have their own page, apart from the ones of a brand (Netatmo, Tapo): there, one line counts them and leads to it.
import { Video } from "lucide-react";
import { plural, tx } from "../lib/i18n";
import { linkBtn } from "../lib/forms";

export function CamerasLink({ n }: Readonly<{ n: number }>) {
  if (!n) return null;
  return (
    <a href="#stream/cameras" className={`${linkBtn} self-start`}>
      <Video size={15} aria-hidden />{tx("{0} : voir Caméras", plural(n, "caméra"))}
    </a>
  );
}
