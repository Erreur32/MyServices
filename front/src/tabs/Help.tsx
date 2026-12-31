// Help (account menu): a search over the whole page, then where to start, what each group of the menu holds, how MyServices reads the network, good habits
// and what to do when something is wrong. Text and direct links; the settings, admins only, are left out for the other accounts.
import { Bell, BookOpen, Bot, Boxes, ChevronDown, ChevronRight, Cpu, Gauge, HardDrive, KeyRound, LifeBuoy, ListChecks, Monitor, PanelLeft, Plug, Radar, ScrollText, Search, Server, Settings, Shield, ShieldCheck, Smartphone, Wrench, X, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { GithubIcon } from "../components/GithubIcon";
import { PageHead } from "../components/PageHead";
import { Badge, Empty } from "../components/ui";
import { fieldFrame, fieldText, linkBtn } from "../lib/forms";
import { tx } from "../lib/i18n";
import { GITHUB } from "../lib/links";

/** One piece of help: what it says and, when a page goes with it, the way there (named as in the side menu) */
interface Entry { icon?: LucideIcon; title: string; text: string; href?: string; go?: string; app?: boolean; advised?: boolean }

const STEPS: Entry[] = [
  { icon: Monitor, title: tx("Déclarer les machines"), text: tx("Ajoutez vos serveurs et PC à la main, ou laissez la recherche réseau les trouver. En mode automatique, celles qui ont une appli reconnue ou un service utile s'ajoutent seules ; en mode manuel, vous choisissez. Le mode se règle dans Découverte."), href: "#machines", go: tx("Machines") },
  { icon: Cpu, title: tx("Installer l'agent"), text: tx("Sur Linux comme sur Windows, un petit agent envoie la santé de la machine toutes les 5 minutes, sans clé SSH ni port à ouvrir. Il s'installe depuis la fenêtre de réglages de la machine, onglet Agent."), href: "#settings/machines/agents", go: tx("Agents et SSH › Agents") },
  { icon: KeyRound, title: tx("Garder le SSH en dernier recours"), text: tx("Seulement pour un Mac, un ESXi sans API, ou une machine où l'agent ne peut pas être installé. Autorisez-y la clé de l'app, en lecture seule."), href: "#settings/machines/ssh", go: tx("Agents et SSH › Connexions SSH") },
  { icon: Plug, title: tx("Relier vos outils"), text: tx("Nginx Proxy Manager, AdGuard Home, Home Assistant, Beszel, Proxmox, Veeam… « Détectés à relier » montre ce que MyServices a reconnu sur vos machines : le bouton « Activer » ouvre le connecteur déjà rempli. Donnez-lui toujours une clé ou un compte en lecture seule."), href: "#settings/connectors/detected", go: tx("Connecteurs › Détectés à relier") },
  { icon: HardDrive, title: tx("Suivre les sauvegardes"), text: tx("Dossiers trouvés par l'agent ou par SSH, jobs Veeam, Proxmox Backup, Synology, sauvegarde Home Assistant : cochez ce qui compte et fixez l'âge au-delà duquel une alerte part."), href: "#settings/backups/add", go: tx("Sauvegardes › Ajouter des sauvegardes") },
  { icon: Bell, title: tx("Être prévenu"), text: tx("Discord, Telegram, e-mail ou un webhook : choisissez les événements qui méritent un message (machine éteinte, sauvegarde en retard, nouveau service…)."), href: "#settings/alerts/channels", go: tx("Notifications › Canaux") },
];

/** The groups of the side menu, in its order; `app`: on the tinted zone of the settings */
const MENU: Entry[] = [
  { icon: Gauge, title: tx("En bref"), text: tx("Le tableau de bord, les événements et la disponibilité. « À traiter maintenant » n'apparaît que s'il y a un souci."), href: "#home", go: tx("Tableau de bord") },
  { icon: Server, title: tx("Infrastructure"), text: tx("Les machines, le réseau, le DNS, le trafic web, Cloudflare et la virtualisation. Une page sans source reste cachée."), href: "#machines", go: tx("Machines") },
  { icon: Boxes, title: tx("Applications"), text: tx("Vos services, en cartes ou en tableau, puis la vidéo, la domotique et l'IA."), href: "#services/all", go: tx("Tous les services") },
  { icon: Shield, title: tx("Protection"), text: tx("Ce qui est exposé, les accès SSH, les certificats, les bannissements, et l'âge de chaque sauvegarde."), href: "#security/overview", go: tx("Sécurité") },
  { icon: Plug, app: true, title: tx("Sources de données"), text: tx("D'où viennent les données : connecteurs, agents et SSH, ce qui vient d'être trouvé, et les horaires de lecture."), href: "#settings/connectors", go: tx("Mes connecteurs") },
  { icon: Settings, app: true, title: tx("Administration"), text: tx("Les notifications, les comptes, l'API et le MCP, les mises à jour, l'export et les journaux."), href: "#settings/updates", go: tx("Mises à jour") },
];

const READ_WAYS: Entry[] = [
  { icon: Cpu, advised: true, title: tx("Agent"), text: tx("Sur Linux et Windows, un script envoie lui-même la santé toutes les 5 minutes. Rien à ouvrir côté machine, et une machine souvent éteinte se signale dès qu'elle se rallume.") },
  { icon: Plug, title: tx("Connecteur"), text: tx("Pour un outil qui a une API : MyServices lit ses données avec une clé ou un compte en lecture seule (certificats, DNS, sauvegardes, machines virtuelles…).") },
  { icon: Radar, title: tx("Recherche réseau"), text: tx("Un balayage du réseau local trouve les machines et leurs applis, au démarrage puis toutes les 6 heures. La fréquence, les réseaux et le mode discret se règlent dans Tâches et horaires.") },
  { icon: KeyRound, title: "SSH", text: tx("En dernier recours (Mac, ESXi sans API, agent impossible) : MyServices s'y connecte avec sa propre clé, en lecture seule. Agents et SSH › Connexions SSH dit, machine par machine, s'il sert encore.") },
];

const HABITS: { icon: LucideIcon; title: string; items: string[] }[] = [
  { icon: ShieldCheck, title: tx("Rester en sécurité"), items: [
    tx("Un compte ou un jeton dédié et en lecture seule pour chaque outil : MyServices ne modifie rien et n'en a pas besoin."),
    tx("Ne l'exposez pas sur Internet : gardez-le sur votre réseau local ou derrière un VPN ou un proxy avec authentification."),
    tx("Protégez chaque compte par la double authentification (Mon profil › Double authentification) : un code donné par une appli après le mot de passe. Gardez les codes de secours à l'abri."),
  ] },
  { icon: Bell, title: tx("Garder des alertes utiles"), items: [
    tx("Une suggestion qui ne vous sert pas ? « Oublier » la range, et vous la retrouvez dans Sources de données › Découverte (une appli : Connecteurs › Détectés à relier)."),
    tx("Un service connu en panne, ou que vous ne voulez plus suivre ? L'œil, sur la page de ce service, le retire des alertes et du point du menu."),
    tx("Pour ne plus lire un connecteur sans le supprimer, coupez son interrupteur « Collecte » : ses réglages sont gardés."),
  ] },
  { icon: Bot, title: tx("Aller plus loin"), items: [
    tx("Stade précoce : gardez une copie des dossiers config/ et data/ avant chaque mise à jour. Application › Mises à jour vous prévient d'une nouvelle version, dans l'en-tête aussi."),
    tx("Un assistant IA peut lire MyServices par son serveur MCP avec un jeton de lecture. Pour le laisser régler l'appli, il faut un jeton admin : Intégrations › API et MCP."),
    tx("Le menu se réduit en icônes par la petite flèche de son bord droit, et un clic sur le titre d'un groupe le plie. Le thème et sa couleur principale se choisissent dans Mon profil › Apparence."),
  ] },
];

const FIXES: Entry[] = [
  { icon: Plug, title: tx("Un connecteur est en rouge ou « périmé »"), text: tx("Cliquez sur « Tester » sur sa carte : le message dit si c'est l'adresse, la clé ou le certificat. « Modifier » corrige les réglages."), href: "#settings/connectors", go: tx("Mes connecteurs") },
  { icon: Server, title: tx("Une machine n'est pas lue"), text: tx("Pour un agent, vérifiez dans Agents et SSH › Agents qu'il a envoyé un premier relevé. Pour SSH, autorisez la clé de l'app sur la machine (Agents et SSH › Connexions SSH) et vérifiez le compte et le port."), href: "#settings/machines/agents", go: tx("Agents et SSH › Agents") },
  { icon: Gauge, title: tx("Les chiffres ne bougent pas"), text: tx("La collecte passe à heures fixes. Pour ne pas attendre, lancez la tâche à la main avec son bouton « Lancer »."), href: "#settings/tasks", go: tx("Tâches et horaires") },
  { icon: PanelLeft, title: tx("Une page manque dans le menu"), text: tx("C'est voulu : une page n'apparaît que si une source la remplit. Reliez l'outil qui donne ces données et elle revient d'elle-même. Les réglages, eux, ne sont visibles que des admins."), href: "#settings/connectors/available", go: tx("Disponibles") },
  { icon: Boxes, title: tx("Un service apparaît ou disparaît"), text: tx("C'est normal : les nouveautés et les disparitions sont notées dans les événements, gardés un an."), href: "#history/events", go: tx("Événements") },
  { icon: Smartphone, title: tx("Téléphone perdu (double authentification)"), text: tx("Connectez-vous avec un code de secours à la place du code de l'appli, puis, dans Mon profil, coupez-la (mot de passe et un autre code de secours) et rallumez-la avec le nouveau téléphone. Plus de code de secours : un admin la coupe pour ce compte dans Comptes et accès."), href: "#profile", go: tx("Mon profil") },
  { icon: ScrollText, title: tx("Qui a changé quoi ?"), text: tx("Application › Journal d'audit liste chaque action des comptes (et des jetons MCP), filtrable et exportable en CSV. Application › Journaux montre ce que le conteneur écrit."), href: "#settings/requests/audit", go: tx("Journal d'audit") },
];

const plain = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** What a search keeps: every word typed is in the text, accents and capitals aside */
export function helpMatches(query: string, ...texts: string[]): boolean {
  const all = plain(texts.join(" "));
  return plain(query).split(/\s+/).every((w) => all.includes(w));
}

const CARD = "flex min-w-0 flex-col rounded-2xl border bg-card p-4 shadow-sm";
const TILES = "grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,19rem),1fr))]";

function Section({ icon: Icon, title, children }: Readonly<{ icon: LucideIcon; title: string; children: ReactNode }>) {
  return <section className="flex flex-col gap-3"><h2 className="flex items-center gap-2 text-base font-bold"><Icon size={17} className="text-link" aria-hidden />{title}</h2>{children}</section>;
}

/** The way to the page an entry speaks of; the settings open for admins only */
function Go({ e, admin }: Readonly<{ e: Entry; admin: boolean }>) {
  if (!e.href || (!admin && e.href.startsWith("#settings"))) return null;
  return <a className={linkBtn} href={e.href}>{e.go}<ChevronRight size={14} aria-hidden /></a>;
}

/** One entry as a tile: its icon (with its number for a step), its text, its link at the foot so that a row of tiles lines up */
function Tile({ e, n, admin }: Readonly<{ e: Entry; n?: number; admin: boolean }>) {
  const Icon = e.icon!;
  return (
    <li className={`${CARD} ${e.app ? "zone-head" : "border-line"}`}>
      <div className="flex items-center gap-3">
        <span className="relative grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-link/15 text-link">
          <Icon size={20} strokeWidth={1.75} aria-hidden />
          {n !== undefined && <span className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1 text-[11px] font-bold text-white">{n}</span>}
        </span>
        <h3 className="min-w-0 truncate font-bold" title={e.title}>{e.title}</h3>
        {e.advised && <span className="ml-auto"><Badge tone="ok" outline>{tx("Conseillé")}</Badge></span>}
      </div>
      <p className="mb-3 mt-2.5 text-sm leading-relaxed text-muted">{e.text}</p>
      <div className="mt-auto"><Go e={e} admin={admin} /></div>
    </li>
  );
}

/** A trouble and its answer: a card of its own, folded, with an « Open » pill that says it unfolds; a search opens the ones it finds */
function Fix({ e, open, admin }: Readonly<{ e: Entry; open: boolean; admin: boolean }>) {
  const Icon = e.icon!;
  return (
    <details open={open} className="group min-w-0 overflow-hidden rounded-2xl border border-line bg-card shadow-sm hover:border-link/60 open:border-link/60">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 text-sm hover:bg-link/10 [&::-webkit-details-marker]:hidden">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-link/15 text-link"><Icon size={17} strokeWidth={1.75} aria-hidden /></span>
        <span className="min-w-0 flex-1 truncate font-semibold" title={e.title}>{e.title}</span>
        <span className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-link/50 bg-link/10 px-2.5 py-0.5 text-xs font-semibold text-link">
          <span className="group-open:hidden">{tx("Ouvrir")}</span><span className="hidden group-open:inline">{tx("Fermer")}</span>
          <ChevronDown size={14} className="transition-transform group-open:rotate-180" aria-hidden />
        </span>
      </summary>
      <div className="flex flex-col items-start gap-2.5 border-t border-line/60 px-4 py-3.5 text-sm leading-relaxed text-muted"><p>{e.text}</p><Go e={e} admin={admin} /></div>
    </details>
  );
}

function SearchField({ query, onChange }: Readonly<{ query: string; onChange: (q: string) => void }>) {
  return (
    <span className={`inline-flex h-9 w-full items-center gap-2 pl-3 sm:w-72 ${fieldFrame}`}>
      <Search size={15} className="shrink-0 text-field-txt/75" aria-hidden />
      <input type="search" value={query} onChange={(e) => onChange(e.target.value)} placeholder={tx("Rechercher dans l'aide")} aria-label={tx("Rechercher dans l'aide")}
        className={`min-w-0 flex-1 bg-transparent [&::-webkit-search-cancel-button]:hidden ${fieldText}`} />
      {query && <button type="button" onClick={() => onChange("")} className="px-2 text-field-txt/75 hover:text-field-txt" title={tx("Fermer la recherche")} aria-label={tx("Fermer la recherche")}><X size={14} aria-hidden /></button>}
    </span>
  );
}

export function Help({ admin }: Readonly<{ admin: boolean }>) {
  const [query, setQuery] = useState("");
  const q = query.trim();
  const find = (list: Entry[]) => list.filter((e) => helpMatches(q, e.title, e.text, e.go ?? ""));
  const steps = admin ? find(STEPS) : [];
  const menu = find(MENU).filter((e) => admin || !e.app), ways = find(READ_WAYS), fixes = find(FIXES);
  const habits = HABITS.map((h) => ({ ...h, items: h.items.filter((x) => helpMatches(q, h.title, x)) })).filter((h) => h.items.length);
  const found = steps.length + menu.length + ways.length + fixes.length + habits.length;
  return (
    <div className="flex flex-col gap-7 py-4">
      <PageHead icon={BookOpen} title={tx("Aide")} tags={null} actions={<SearchField query={query} onChange={setQuery} />} />
      {found === 0 && <Empty>{tx("Rien dans l'aide pour cette recherche.")}</Empty>}
      {steps.length > 0 && <Section icon={ListChecks} title={tx("Par où commencer")}><ol className={TILES}>{steps.map((e) => <Tile key={e.title} e={e} n={STEPS.indexOf(e) + 1} admin={admin} />)}</ol></Section>}
      {menu.length > 0 && <Section icon={PanelLeft} title={tx("Se repérer dans le menu")}><ul className={TILES}>{menu.map((e) => <Tile key={e.title} e={e} admin={admin} />)}</ul></Section>}
      {ways.length > 0 && (
        <Section icon={Wrench} title={tx("Comment MyServices lit votre réseau")}>
          <ul className={TILES}>{ways.map((e) => <Tile key={e.title} e={e} admin={admin} />)}</ul>
          {!q && <p className="text-sm text-muted">{tx("Une machine peut avoir plusieurs sources : la première qui répond fait foi, les suivantes complètent.")}</p>}
        </Section>
      )}
      {fixes.length > 0 && (
        <Section icon={LifeBuoy} title={tx("Si ça ne marche pas")}>
          <div className="grid items-start gap-3 lg:grid-cols-2">{fixes.map((e) => <Fix key={`${e.title}/${q !== ""}`} e={e} open={q !== ""} admin={admin} />)}</div>
        </Section>
      )}
      {habits.length > 0 && (
        <Section icon={ShieldCheck} title={tx("Bons réflexes")}>
          <div className={TILES}>
            {habits.map(({ icon: Icon, title, items }) => (
              <div key={title} className={`${CARD} border-line`}>
                <h3 className="flex items-center gap-2 font-bold"><Icon size={17} className="text-link" aria-hidden />{title}</h3>
                <ul className="mt-1 divide-y divide-line/60 text-sm leading-relaxed text-muted">{items.map((x) => <li key={x} className="py-2.5 last:pb-0">{x}</li>)}</ul>
              </div>
            ))}
          </div>
        </Section>
      )}
      <footer className="flex flex-wrap items-center gap-2 border-t border-line pt-4 text-sm text-muted">
        <span className="mr-1">{tx("Pas trouvé ?")}</span>
        <a className={linkBtn} href="#about"><ScrollText size={14} aria-hidden />{tx("Journal des changements")}</a>
        <a className={linkBtn} href={`${GITHUB}/issues`} target="_blank" rel="noopener noreferrer"><GithubIcon size={14} aria-hidden />{tx("Signaler un problème")}</a>
      </footer>
    </div>
  );
}
