// The icon of a site named in the security pages (a finding, a domain banned addresses went after): the service's favicon, else its app
// logo, else a letter. The page puts the index of its sites in SiteHosts once; a name is matched on every alias, then on its parent.
import { createContext, useContext } from "react";
import { hostOfSite } from "../lib/siteHost";
import type { Host } from "../types";
import { SiteIcon } from "./WebTraffic";

export const SiteHosts = createContext<ReadonlyMap<string, Host>>(new Map());

export function SiteFavicon({ name }: Readonly<{ name: string }>) {
  const index = useContext(SiteHosts);
  return <SiteIcon site={name} host={hostOfSite(index, name)} />;
}
