import { faviconUrl, serviceIcon } from "../lib/appIcons";
import type { Host } from "../types";
import { LetterAvatar } from "./LetterAvatar";

/** The icon of a site: its favicon, else the logo of its service, else its first letter */
export function SiteIcon({ site, host }: Readonly<{ site: string; host?: Host }>) {
  const src = host?.favicon ? faviconUrl(host.favicon) : host && serviceIcon(host);
  return src ? <img src={src} alt="" className="size-4 shrink-0 object-contain" loading="lazy" /> : <LetterAvatar domain={site} size={16} />;
}
