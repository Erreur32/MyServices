// The cameras are on the Video and cameras page, not on the Domotique pages: there, one line counts them and leads to it.
import { Video } from "lucide-react";
import { plural, tx } from "../lib/i18n";

export function CamerasLink({ n }: Readonly<{ n: number }>) {
  if (!n) return null;
  return (
    <a href="#stream/cameras" className="inline-flex items-center gap-2 self-start text-sm font-semibold text-link hover:underline">
      <Video size={15} aria-hidden />{tx("{0} : voir Vidéo et caméras", plural(n, "caméra"))}
    </a>
  );
}
