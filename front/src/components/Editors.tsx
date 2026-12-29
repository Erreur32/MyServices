// The editing window open over the page (lib/editors): mounted once in App, it closes when the address changes (a link, « Back »).
import { SlidersHorizontal } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";
import type { Snapshot } from "../api";
import { addressChanged, askClose, editorOf, subscribeEditor, type MachineTab } from "../lib/editors";
import { tx } from "../lib/i18n";
import { FollowEditor, SetEditor } from "../tabs/BackupsSettings";
import { ConnectorEditor } from "../tabs/Connectors";
import { MachineModal } from "../tabs/MachinesSettings";
import { NewSshEditor } from "./NewSsh";
import { MachineIcon } from "./MachineIcon";
import { Overlay } from "./Overlay";
import { linkBtn } from "../lib/forms";

/** The settings of one machine (identity, options, SSH, agent, connectors), opened on one access tab when asked */
function MachineEditor({ ip, tab, snap }: Readonly<{ ip: string; tab?: MachineTab; snap: Snapshot }>) {
  const m = snap.data.machine_list.find((x) => x.ip === ip);
  const title = <>{m ? <MachineIcon m={m} reserve /> : <SlidersHorizontal size={18} aria-hidden />}{m?.name ?? ip}<span className="font-mono text-sm font-normal text-dim">{ip}</span></>;
  return (
    <Overlay title={title} onClose={askClose} wide
      actions={<a href={`#machines/${ip}`} className={linkBtn}>{tx("Page de la machine")}</a>}>
      <p className="mt-1 text-sm text-muted">{tx("Identité, options et accès (SSH, agent, connecteurs) : chaque réglage s'enregistre à la saisie, « Enregistrer » ne sert qu'au nom et aux champs libres.")}</p>
      <MachineModal ip={ip} snap={snap} focusTab={tab} />
    </Overlay>
  );
}

export function Editors({ snap }: Readonly<{ snap: Snapshot }>) {
  const e = useSyncExternalStore(subscribeEditor, editorOf, editorOf);
  useEffect(() => {
    const changed = () => addressChanged(location.hash);
    addEventListener("hashchange", changed);
    return () => removeEventListener("hashchange", changed);
  }, []);
  if (!e || snap.me.role !== "admin") return null;
  switch (e.kind) {
    case "set": return <SetEditor key={e.id} id={e.id} machines={snap.data.machine_list} issues={snap.backups?.issues ?? []} />;
    case "follow": return <FollowEditor key={`${e.ip}|${e.path}`} ip={e.ip} path={e.path} label={e.label} age={e.age} />;
    case "machine": return <MachineEditor key={`${e.ip}|${e.tab ?? ""}`} ip={e.ip} tab={e.tab} snap={snap} />;
    case "connector": return <ConnectorEditor key={`${e.type}/${e.name}`} type={e.type} name={e.name} snap={snap} />;
    default: return <NewSshEditor snap={snap} />;
  }
}
