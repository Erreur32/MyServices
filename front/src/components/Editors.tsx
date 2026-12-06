// The editing window open over the page (lib/editors): mounted once in App, it closes when the address changes (a link, « Back »).
import { useEffect, useSyncExternalStore } from "react";
import { addressChanged, editorOf, subscribeEditor } from "../lib/editors";
import { FollowEditor, SetEditor } from "../tabs/BackupsSettings";
import type { Snapshot } from "../api";

export function Editors({ snap }: Readonly<{ snap: Snapshot }>) {
  const e = useSyncExternalStore(subscribeEditor, editorOf);
  useEffect(() => {
    const changed = () => addressChanged(location.hash);
    addEventListener("hashchange", changed);
    return () => removeEventListener("hashchange", changed);
  }, []);
  if (!e || snap.me.role !== "admin") return null;
  if (e.kind === "set") return <SetEditor key={e.id} id={e.id} machines={snap.data.machine_list} issues={snap.backups?.issues ?? []} />;
  return <FollowEditor key={`${e.ip}|${e.path}`} ip={e.ip} path={e.path} label={e.label} age={e.age} />;
}
