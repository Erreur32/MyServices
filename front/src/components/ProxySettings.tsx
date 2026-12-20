// Settings › Accounts › Behind a reverse proxy: the proxy to believe (MYSERVICES_TRUSTED_PROXIES) and cookies over https only
// (MYSERVICES_COOKIE_SECURE). The compose file wins: what it sets is shown here, not editable. The server refuses a setting that would
// lock out the one who saves it.
import { Save, Waypoints } from "lucide-react";
import { useEffect, useState } from "react";
import { read, send } from "../api";
import { act, input, primary, quiet, type Note } from "../lib/forms";
import { tx } from "../lib/i18n";
import { NoteLine, Switch } from "./form";
import { InfoNote } from "./InfoNote";
import { Panel, PanelNotes, PanelRow } from "./Panel";
import { Badge, Dim, Loading } from "./ui";

interface ProxyState { proxies: string; proxies_unread: boolean; proxies_fixed: boolean; cookie_secure: boolean; cookie_fixed: boolean; peer: string; visitor: string; forwarded: boolean; https: boolean }

const EXAMPLE = "192.168.1.10";   // NOSONAR S1313: sample address shown in the empty field

const Fixed = () => <Badge tone="off" outline title={tx("Réglé dans le fichier compose, qui a la priorité : retirer sa ligne pour le régler ici")}>{tx("fixé par le compose")}</Badge>;

function ProxyBadge({ st }: Readonly<{ st: ProxyState }>) {
  if (st.proxies_unread) return <Badge tone="warn">{tx("illisible")}</Badge>;
  return st.proxies ? <Badge tone="ok">{tx("déclaré")}</Badge> : <Badge tone="off">{tx("aucun")}</Badge>;
}

export function ProxySettings() {
  const [st, setSt] = useState<ProxyState | null>(null), [proxies, setProxies] = useState(""), [secure, setSecure] = useState(false);
  const [error, setError] = useState(""), [note, setNote] = useState<Note>(null), [busy, setBusy] = useState(false);
  const show = (s: ProxyState) => { setSt(s); setProxies(s.proxies); setSecure(s.cookie_secure); };
  useEffect(() => { read<ProxyState>("security/proxy").then(show).catch((e) => setError(String(e.message || e))); }, []);
  const head = { icon: Waypoints, title: tx("Derrière un proxy inverse") };
  if (!st) return <Panel {...head}><PanelNotes><Loading error={error} /></PanelNotes></Panel>;
  const save = async (e: { preventDefault: () => void }) => {
    e.preventDefault();
    setBusy(true);
    await act(async () => show(await send<ProxyState>("PUT", "security/proxy", { proxies, cookie_secure: secure })), tx("enregistré"), setNote);
    setBusy(false);
  };
  const unchanged = proxies.trim() === st.proxies && secure === st.cookie_secure;
  const found = st.forwarded && st.visitor === st.peer && !st.proxies_fixed && !proxies.includes(st.peer);   // this very page came through a proxy not declared yet
  return (
    <Panel {...head} onSubmit={save} right={<ProxyBadge st={st} />}
      foot={<button type="submit" className={primary} disabled={busy || unchanged}><Save size={14} aria-hidden />{tx("Enregistrer")}</button>}>
      <PanelRow label={tx("Adresse du proxy")} field>
        <input className={input} value={proxies} maxLength={500} disabled={st.proxies_fixed} placeholder={EXAMPLE} onChange={(e) => setProxies(e.target.value)} />
        {st.proxies_fixed && <Fixed />}
      </PanelRow>
      <PanelRow label={tx("Cookies en https seul")}>
        <Switch on={secure} onChange={setSecure} label={tx("Cookies en https seul")} disabled={st.cookie_fixed} />
        {st.cookie_fixed ? <Fixed /> : <Dim>{tx("la connexion en http ne marchera plus")}</Dim>}
      </PanelRow>
      <PanelRow label={tx("Votre adresse vue ici")}>
        <span className="font-mono">{st.visitor}</span>
        <Badge tone={st.https ? "ok" : "off"} outline>{st.https ? "https" : "http"}</Badge>
      </PanelRow>
      <PanelNotes>
        {st.proxies_unread && <InfoNote tone="warn">{tx("Cette adresse n'est pas comprise, aucun proxy n'est pris en compte : il faut une adresse IP ou un réseau, pas un nom.")}</InfoNote>}
        {found && (
          <div className="flex flex-wrap items-center gap-2">
            <span>{tx("Cette page passe par un proxy non déclaré : {0}.", st.peer)}</span>
            <button type="button" className={quiet} onClick={() => setProxies([proxies.trim(), st.peer].filter(Boolean).join(", "))}>{tx("Utiliser cette adresse")}</button>
          </div>
        )}
        <InfoNote>{tx("Avec NPM, Caddy ou un autre proxy devant MyServices : déclarez son adresse pour que chaque visiteur soit compté à part quand il se trompe de mot de passe. Sans proxy, laissez vide. Un réseau entier ne doit contenir que des proxys. Par un proxy déclaré, les cookies sont déjà réservés au https sans cocher la case.")}</InfoNote>
        <NoteLine note={note} />
      </PanelNotes>
    </Panel>
  );
}
