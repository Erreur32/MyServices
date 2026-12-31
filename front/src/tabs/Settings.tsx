// Réglages (admins) : une section à la fois, ouverte depuis le menu de gauche (Administration, ou le sujet qu'elle règle).
// Chaque section a son fichier dans tabs/.
import { useEffect, useState } from "react";
import { type Snapshot } from "../api";
import { AccountsSettings } from "./AccountsSettings";
import { NotificationsHub } from "./NotificationsHub";
import { MqttSettings } from "../components/MqttSettings";
import { Connectors, connectorsPart } from "./Connectors";
import { MachinesSection } from "./MachinesSection";
import { Discovery, discoveryMoved } from "./NetworkSettings";
import { UpdatesSettings } from "./UpdatesSettings";
import { ActivityHub } from "./ActivityHub";
import { ApiMcp } from "./ApiMcp";
import { seenApps } from "../lib/seenApps";
import { BackupsSettings } from "./BackupsSettings";
import { SystemSettings } from "./SystemSettings";
import { lastSettingsSection, normalizeSection, rememberSettingsSection, showInUrl } from "../lib/settingsNav";
import { navTrail } from "../lib/tabs";

/** The sections, reached from the side menu (#settings/<section>[/<part>]); their place in the menu: lib/tabs.ts (NAV) */
const SECTIONS = new Set(["machines", "connectors", "discovery", "backups", "alerts", "accounts", "api", "tasks", "updates", "requests", "mail", "export", "mqtt"]);

/** Where a section id read from the address or from memory leads; the old #settings/network[/<part>] goes to Automatic discovery,
 *  or to the new page of a part that moved (the machines found, the apps) */
const sectionTarget = (id: string) => id === "network" ? { redirect: discoveryMoved(location.hash) } : normalizeSection(id);

/** The panel of the open section; Tasks and schedules is the fallback */
function SectionPanel({ section, snap }: Readonly<{ section: string; snap: Snapshot }>) {
  switch (section) {
    case "accounts": return <AccountsSettings me={snap.me.username} />;
    case "alerts": return <NotificationsHub snap={snap} />;
    case "connectors": return <Connectors snap={snap} part={connectorsPart(location.hash.split("/")[2])} />;
    case "machines": return <MachinesSection snap={snap} />;
    case "discovery": return <Discovery snap={snap} />;   // Data sources › Discovery
    case "updates": return <UpdatesSettings />;
    case "requests": return <ActivityHub />;
    case "api": return <ApiMcp />;
    case "mqtt": return <MqttSettings />;   // Integrations › Home Assistant (MQTT)
    case "mail": return <SystemSettings part="mail" snap={snap} />;
    case "export": return <SystemSettings part="export" snap={snap} />;
    case "backups": return <BackupsSettings machines={snap.data.machine_list} backups={snap.backups} seen={seenApps(snap.data)} />;
    default: return <SystemSettings part="tasks" snap={snap} />;
  }
}

/** The section wanted by an id read from the address or from memory: follows a redirect (an old section, now a page apart), else a known section, else the fallback */
function sectionFromId(id: string): string {
  const norm = sectionTarget(id);
  if (norm.redirect) { location.hash = norm.redirect; return "accounts"; }
  return SECTIONS.has(norm.section!) ? norm.section! : "accounts";
}

export function Settings({ snap }: Readonly<{ snap: Snapshot }>) {
  const [section, setSection] = useState(() => {
    const s = location.hash.split("/")[1]; // lien direct : #settings/<section> (menu du compte)
    if (s === "look") { location.hash = "profile"; return "accounts"; }   // Appearance moved to the profile (old link)
    return sectionFromId(s || lastSettingsSection());
  });
  useEffect(() => {
    rememberSettingsSection(section);
    // The address follows the section; a deeper part already there (#settings/machines/<ip>, #settings/discovery/suggestions) is kept;
    // Machines, Notifications and Requests write their own sub-tab
    // A section may have left Settings already (MachinesSection's redirect): the address is then not ours to rewrite
    const s = location.hash.split("/")[1];
    if (location.hash.startsWith("#settings") && s !== section && !(section === "machines" && s === "agents")) showInUrl(`settings/${section}`, !s);   // first opening of #settings: replaced, not one more step back
  }, [section]);
  useEffect(() => {   // a link to another section (#settings/connectors from Discovery…) while Settings is open: follow it
    const go = () => {
      if (!location.hash.startsWith("#settings/")) return;
      const s = location.hash.split("/")[1];
      const norm = sectionTarget(s);
      if (norm.redirect) { location.hash = norm.redirect; return; }
      if (SECTIONS.has(norm.section!)) setSection(norm.section!);
    };
    addEventListener("hashchange", go);
    return () => removeEventListener("hashchange", go);
  }, []);
  if (section === "backups") return <SectionPanel section={section} snap={snap} />;   // on the common page frame, with its own head
  const { item, sub } = navTrail(location.hash);
  return (
    <div className="flex flex-col gap-4 py-4">
      {item && <h1 className="zone-head rounded-xl px-4 py-2.5 text-xl font-bold">{sub ? <><span className="font-normal text-muted">{item.label} ›</span> {sub.label}</> : item.label}</h1>}
      <SectionPanel section={section} snap={snap} />
    </div>
  );
}
