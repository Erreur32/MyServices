// The page of one Smart home brand (Netatmo, Home Assistant, Tapo, the next ones): the common page frame with the logo and name of the brand,
// the number of its devices, one tab per kind of device it has, and the way to the Video page for its cameras. A brand gives its tabs.
import { House, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { Snapshot } from "../api";
import { appIcon } from "../lib/appIcons";
import { plural, tx } from "../lib/i18n";
import { CamerasLink } from "./CamerasLink";
import { HeadTags } from "./HeadTags";
import { PageFrame, type Issue } from "./PageFrame";
import { ConnectorsLink, PageHead } from "./PageHead";
import { Count } from "./ui";
import { ViewTabs, type TabDef } from "./ViewTabs";

/** One kind of device: its tab (shown when there is something in it) and its content */
export interface BrandTab { id: string; label: string; icon: LucideIcon; n: number; body: () => ReactNode }

export function BrandPage({ snap, name, logo, connector, base, part, devices, cameras, issues, figures, tabs, empty }: Readonly<{
  snap: Snapshot; name: string; logo: string; connector: string; base: string; part: string;   // base/part: the address of the page and of its tab
  devices: number; cameras: number; issues: Issue[]; figures?: ReactNode; tabs: BrandTab[]; empty: ReactNode;
}>) {
  const shown = tabs.filter((t) => t.n > 0), tab = shown.find((t) => t.id === part) ?? shown[0];
  const views = shown.map((t): TabDef<string> => [t.id, t.label, t.icon]), marks = Object.fromEntries(shown.map((t) => [t.id, <Count key={t.id} n={t.n} tone="off" />]));
  return (
    <PageFrame issues={issues} figures={figures}
      head={<PageHead icon={House} logo={appIcon([logo])} title={name} tags={<HeadTags counts={[plural(devices, "appareil")]} at={snap.data.generated} />} actions={snap.me.role === "admin" ? <ConnectorsLink types={[connector]} /> : undefined} />}
      tabs={shown.length > 1 && <ViewTabs label={tx("Rubriques de {0}", name)} views={views} view={tab.id} marks={marks} onPick={(v) => { location.hash = `${base}/${v}`; }} />}>
      {tab ? tab.body() : empty}
      <CamerasLink n={cameras} />
    </PageFrame>
  );
}
