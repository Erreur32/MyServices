// Réglages → API et MCP, sur le modèle de MynetworK : jetons d'API (REST) et MCP (assistants IA), séparés.
// Sous-onglets : jetons MCP, jetons API, outils MCP, se connecter. Un jeton se crée dans une fenêtre dont la sorte est celle de
// l'onglet (formulaire, puis le jeton montré une seule fois avec la configuration à copier). Révoqué ou expiré, un jeton est effacé.
// Trois niveaux (lecture, lecture + passages, admin). Gérés seulement depuis une session admin.
import { Bot, BookOpen, Copy, KeyRound, Plus, Trash2, Webhook, Wrench, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode, type SubmitEvent } from "react";
import { LOGIN, LoginRequired, read, ROOT, send } from "../api";
import { Field, NoteLine, Switch } from "../components/form";
import { Overlay } from "../components/Overlay";
import { act, danger, input, primary, quiet, type Note } from "../lib/forms";
import { Badge, Card, Count, Dim, Empty, Th } from "../components/ui";
import { copyText } from "../lib/clipboard";
import { dateTime } from "../lib/format";
import { useSort } from "../lib/filter";
import type { ApiToken, TokensState } from "../types";
import { tx } from "../lib/i18n";
import { InfoNote } from "../components/InfoNote";

type Kind = ApiToken["kind"];
type Level = ApiToken["level"];
type SubTab = "mcp" | "api" | "tools" | "help";
type Created = { token: string; info: ApiToken };

const LEVEL: Record<Level, [string, string]> = {
  read: ["lecture", tx("voir l'état, les machines, les services, l'historique")],
  runs: [tx("lecture + passages"), tx("en plus : demander un passage de la collecte ou une relecture des logiciels installés")],
  admin: ["admin", tx("en plus : réglages (alertes, connecteurs, machines) ; jamais les comptes ni les jetons")],
};
const LEVEL_RANK: Record<Level, number> = { read: 0, runs: 1, admin: 2 };
const DAYS: [number | null, string][] = [[30, tx("30 jours")], [90, tx("90 jours")], [365, tx("1 an")], [null, tx("sans fin")]];
const KIND_LABEL: Record<Kind, string> = { mcp: "MCP", api: "API" };
const KIND_USE: Record<Kind, () => string> = {
  mcp: () => tx("Pour un assistant IA (Claude, Cursor…) : le jeton commence par msv_mcp_."),
  api: () => tx("Pour un script ou un tableau de bord (REST) : le jeton commence par msv_api_."),
};
const chip = (on: boolean) => `whitespace-nowrap rounded-full border px-3 py-1.5 text-sm font-medium ${on ? "border-link bg-link/15 text-txt" : "border-line bg-bg2 text-muted hover:border-link hover:text-txt"}`;

export function ApiMcp() {
  const [st, setSt] = useState<TokensState | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<SubTab>("mcp");
  const [making, setMaking] = useState<Kind | null>(null);
  const reload = useCallback(() => {
    read<TokensState>("tokens")
      .then((s) => { setSt(s); setError(""); })
      .catch((e) => (e instanceof LoginRequired ? location.replace(LOGIN) : setError(String(e.message || e))));
  }, []);
  useEffect(reload, [reload]);
  if (!st) return <p className="text-sm text-muted">{error ? `⚠ ${error}` : tx("Chargement…")}</p>;
  const count = (k: Kind) => st.tokens.filter((t) => t.kind === k).length;
  const on = st.tools.filter((t) => t.enabled).length;
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <h2 className="flex items-center gap-2 font-bold"><KeyRound size={16} />{tx("API et MCP")}</h2>
        <InfoNote className="mt-1">
          {tx("Deux sortes de jetons, chacune refusée chez l'autre. Réseau local et Tailscale seulement. Un jeton est montré")} <b className="text-txt">{tx("une seule fois")}</b>{" "}
          {tx("; seule son empreinte est gardée. Révoqué ou expiré, il est effacé aussitôt.")}
        </InfoNote>
      </Card>
      <SubTabs tab={tab} setTab={setTab} marks={{ mcp: <Count n={count("mcp")} />, api: <Count n={count("api")} />, tools: <Count n={`${on}/${st.tools.length}`} tone="off" /> }} />
      {(tab === "mcp" || tab === "api") && <TokenList kind={tab} tokens={st.tokens.filter((t) => t.kind === tab)} reload={reload} onNew={() => setMaking(tab)} />}
      {tab === "tools" && <Tools st={st} reload={reload} />}
      {tab === "help" && <Connect st={st} />}
      {making && <NewToken kind={making} mcpPath={st.mcp_path} onCreated={reload} onClose={() => setMaking(null)} />}
    </div>
  );
}

const TABS: [SubTab, () => string, LucideIcon][] = [
  ["mcp", () => tx("Jetons MCP"), Bot], ["api", () => tx("Jetons API"), Webhook], ["tools", () => tx("Outils MCP"), Wrench], ["help", () => tx("Se connecter"), BookOpen],
];

function SubTabs({ tab, setTab, marks }: Readonly<{ tab: SubTab; setTab: (t: SubTab) => void; marks: Partial<Record<SubTab, ReactNode>> }>) {
  return (
    <div role="tablist" aria-label={tx("API et MCP")} className="flex gap-1 overflow-x-auto border-b border-line">
      {TABS.map(([id, label, Icon]) => (
        <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
          className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-t-lg px-3.5 py-2 text-sm font-semibold transition-colors ${tab === id ? "bg-card text-txt shadow-[inset_0_-1.5px_0_rgb(var(--link))]" : "text-muted hover:bg-bg2 hover:text-txt"}`}>
          <Icon size={15} strokeWidth={1.75} aria-hidden />{label()}{marks[id]}
        </button>
      ))}
    </div>
  );
}

/* ---- Tokens of one kind ---- */

const tokenKey = (t: ApiToken, k: string): string | number => {
  if (k === "level") return LEVEL_RANK[t.level];
  if (k === "expires") return t.expires ?? Number.MAX_SAFE_INTEGER;
  if (k === "used") return t.last_used ?? 0;
  if (k === "created") return t.created;
  return t.name.toLowerCase();
};

function TokenList({ kind, tokens, reload, onNew }: Readonly<{ kind: Kind; tokens: ApiToken[]; reload: () => void; onNew: () => void }>) {
  const sort = useSort(tokens, tokenKey, "name");
  const cs = { key: sort.key, asc: sort.asc, by: sort.by };
  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted">{KIND_USE[kind]()}</span>
        <button type="button" className={`${primary} ml-auto whitespace-nowrap`} onClick={onNew}><Plus size={14} />{tx("Nouveau jeton {0}", KIND_LABEL[kind])}</button>
      </div>
      {tokens.length === 0 ? <Empty>{tx("Aucun jeton {0}.", KIND_LABEL[kind])}</Empty> : (
        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="w-full border-collapse text-sm">
            <thead><tr>
              <Th k="name" sort={cs}>{tx("Nom")}</Th><Th k="level" sort={cs}>{tx("Niveau")}</Th><Th k="created" sort={cs}>{tx("Créé")}</Th>
              <Th k="expires" sort={cs}>{tx("Expire")}</Th><Th k="used" sort={cs}>{tx("Dernier usage")}</Th><Th />
            </tr></thead>
            <tbody className="[&>tr]:border-b [&>tr]:border-line/60">{sort.sorted.map((t) => <TokenRow key={t.id} t={t} reload={reload} />)}</tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function TokenRow({ t, reload }: Readonly<{ t: ApiToken; reload: () => void }>) {
  const [confirm, setConfirm] = useState(false), [note, setNote] = useState<Note>(null);
  const erase = () => void act(() => send("DELETE", `tokens/${t.id}`), tx("révoqué et effacé"), setNote).then((ok) => ok && reload());
  return (
    <tr className="align-top">
      <td className="whitespace-nowrap px-3 py-2.5"><b>{t.name}</b><div className="font-mono text-xs text-dim">msv_{t.kind}_…{t.hint}</div><NoteLine note={note} /></td>
      <td className="px-3 py-2.5"><Badge tone={t.level === "admin" ? "warn" : "off"}>{LEVEL[t.level][0]}</Badge></td>
      <td className="whitespace-nowrap px-3 py-2.5 text-muted">{dateTime(t.created * 1000)}{t.created_by && <Dim> · {t.created_by}</Dim>}</td>
      <td className="whitespace-nowrap px-3 py-2.5 text-muted">{t.expires ? dateTime(t.expires * 1000) : tx("sans fin")}</td>
      <td className="whitespace-nowrap px-3 py-2.5 text-muted">{t.last_used ? `${dateTime(t.last_used * 1000)} · ${t.last_ip}` : tx("jamais utilisé")}</td>
      <td className="whitespace-nowrap px-3 py-2.5 text-right">
        {confirm ? <span className="inline-flex items-center gap-1.5">
          <span className="text-xs text-bad">{tx("Révoquer et effacer ?")}</span>
          <button type="button" className={danger} onClick={erase}>{tx("Confirmer")}</button>
          <button type="button" className={quiet} onClick={() => setConfirm(false)}>{tx("Annuler")}</button>
        </span> : <button type="button" className={danger} onClick={() => setConfirm(true)}><Trash2 size={14} />{tx("Révoquer")}</button>}
      </td>
    </tr>
  );
}

/* ---- New token: a window, the form then the token to copy ---- */

function NewToken({ kind, mcpPath, onCreated, onClose }: Readonly<{ kind: Kind; mcpPath: string; onCreated: () => void; onClose: () => void }>) {
  const [made, setMade] = useState<Created | null>(null);
  const title = made ? tx("Jeton « {0} » créé", made.info.name) : tx("Nouveau jeton {0}", KIND_LABEL[kind]);
  return (
    <Overlay form title={<><KeyRound size={16} aria-hidden />{title}<Badge tone={kind === "mcp" ? "info" : "off"}>{KIND_LABEL[kind]}</Badge></>} onClose={onClose}>
      {made ? <Made c={made} mcpPath={mcpPath} onClose={onClose} /> : <TokenForm kind={kind} onCancel={onClose} onMade={(c) => { setMade(c); onCreated(); }} />}
    </Overlay>
  );
}

function TokenForm({ kind, onCancel, onMade }: Readonly<{ kind: Kind; onCancel: () => void; onMade: (c: Created) => void }>) {
  const [name, setName] = useState(""), [level, setLevel] = useState<Level>("read");
  const [days, setDays] = useState<number | null>(90), [pw, setPw] = useState("");
  const [note, setNote] = useState<Note>(null), [busy, setBusy] = useState(false);
  const admin = level === "admin";
  const pick = (l: Level) => { setLevel(l); if (l === "admin" && days === null) setDays(90); };
  const submit = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true); setNote(null);
    try {
      onMade(await send<Created>("POST", "tokens", { kind, name, level, days, password: admin ? pw : null }));
    } catch (err) {
      if (err instanceof LoginRequired) location.replace(LOGIN);
      else setNote({ ok: false, text: (err as Error).message });
    }
    setBusy(false);
  };
  return (
    <form onSubmit={submit} className="mt-3 flex flex-col gap-4">
      <Field label={tx("Nom (qui l'utilise)")}>
        <input className={input} required minLength={2} maxLength={64} placeholder={tx("ex. Claude Code portable")} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1 text-sm text-muted">{tx("Niveau")}</legend>
        {(Object.keys(LEVEL) as Level[]).map((l) => (
          <button key={l} type="button" aria-pressed={level === l} onClick={() => pick(l)}
            className={`flex flex-col items-start gap-0.5 rounded-xl border px-3 py-2 text-left ${level === l ? "border-link bg-link/10" : "border-line bg-bg2 hover:border-link"}`}>
            <b className="whitespace-nowrap text-sm">{LEVEL[l][0]}</b><span className="text-xs text-muted">{LEVEL[l][1]}</span>
          </button>
        ))}
      </fieldset>
      <Field label={tx("Durée de validité")}>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={tx("Durée de validité")}>
          {DAYS.filter(([d]) => !(admin && d === null)).map(([d, l]) => (
            <button key={String(d)} type="button" aria-pressed={days === d} onClick={() => setDays(d)} className={chip(days === d)}>{l}</button>
          ))}
        </div>
      </Field>
      {admin && (
        <Field label={tx("Ton mot de passe (requis pour un jeton admin)")}>
          <input className={`${input} max-w-xs`} type="password" required autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
        </Field>
      )}
      <NoteLine note={note} />
      <div className="flex justify-end gap-2 border-t border-line pt-3">
        <button type="button" className={quiet} onClick={onCancel}>{tx("Annuler")}</button>
        <button type="submit" className={primary} disabled={busy}><Plus size={14} />{tx("Créer le jeton")}</button>
      </div>
    </form>
  );
}

function CopyBlock({ text, label }: Readonly<{ text: string; label: string }>) {
  const [done, setDone] = useState(false);
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs text-dim">
        <span>{label}</span>
        <button type="button" className="inline-flex items-center gap-1 text-link hover:underline"
          onClick={() => void copyText(text).then((ok) => { setDone(ok); setTimeout(() => setDone(false), 1500); })}>
          <Copy size={12} />{done ? tx("copié") : tx("copier")}
        </button>
      </div>
      <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-bg2 p-2.5 font-mono text-xs">{text}</pre>
    </div>
  );
}

const mcpUrl = (mcpPath: string) => `${location.origin}${mcpPath}`;
const claudeLine = (url: string, token: string) => `claude mcp add --transport http myservices ${url} --header "Authorization: Bearer ${token}"`;
const curlLine = (token: string) => `curl -H "Authorization: Bearer ${token}" ${location.origin}${ROOT}api/v1/status`;

function Made({ c, mcpPath, onClose }: Readonly<{ c: Created; mcpPath: string; onClose: () => void }>) {
  const url = mcpUrl(mcpPath);
  return (
    <div className="mt-3 flex flex-col gap-3">
      <p className="rounded-lg border border-ok/40 bg-ok/10 px-3 py-2 text-sm text-ok">{tx("À copier maintenant : il ne sera plus jamais affiché.")}</p>
      <CopyBlock label={tx("Jeton")} text={c.token} />
      {c.info.kind === "mcp" ? <>
        <CopyBlock label={tx("Claude Code")} text={claudeLine(url, c.token)} />
        <CopyBlock label={tx("Configuration JSON (Claude Desktop, Cursor… : mcpServers)")}
          text={JSON.stringify({ mcpServers: { myservices: { type: "http", url, headers: { Authorization: `Bearer ${c.token}` } } } }, null, 2)} />
      </> : <CopyBlock label={tx("Essai")} text={curlLine(c.token)} />}
      <div className="flex justify-end border-t border-line pt-3">
        <button type="button" className={primary} onClick={onClose}>{tx("C'est copié, fermer")}</button>
      </div>
    </div>
  );
}

/* ---- MCP tools ---- */

const toolKey = (t: TokensState["tools"][number], k: string): string | number => {
  if (k === "level") return LEVEL_RANK[t.level as Level] ?? 9;
  if (k === "on") return t.enabled ? 0 : 1;
  return t.name;
};

function Tools({ st, reload }: Readonly<{ st: TokensState; reload: () => void }>) {
  const [note, setNote] = useState<Note>(null);
  const sort = useSort(st.tools, toolKey, "name");
  const cs = { key: sort.key, asc: sort.asc, by: sort.by };
  return (
    <Card>
      <InfoNote className="mb-3">{tx("Ce qu'un assistant peut faire avec un jeton MCP. Un outil coupé n'est plus proposé ni accepté, quel que soit le jeton.")}</InfoNote>
      <div className="overflow-x-auto rounded-xl border border-line">
        <table className="w-full border-collapse text-sm">
          <thead><tr><Th k="on" sort={cs}>{tx("Actif")}</Th><Th k="name" sort={cs}>{tx("Outil")}</Th><Th k="level" sort={cs}>{tx("Niveau")}</Th><Th>{tx("Ce qu'il fait")}</Th></tr></thead>
          <tbody className="[&>tr]:border-b [&>tr]:border-line/60">
            {sort.sorted.map((t) => (
              <tr key={t.name} className="align-top">
                <td className="px-3 py-2.5">
                  <Switch on={t.enabled} label={`${t.enabled ? tx("Couper") : tx("Activer")} ${t.name}`}
                    onChange={(v) => void act(() => send("PATCH", `tokens/tools/${t.name}`, { enabled: v }), v ? `${t.name} activé` : `${t.name} coupé`, setNote).then((ok) => ok && reload())} />
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs">{t.name}</td>
                <td className="px-3 py-2.5"><Badge tone={t.level === "read" ? "off" : "warn"}>{LEVEL[t.level as Level]?.[0] || t.level}</Badge></td>
                <td className="px-3 py-2.5 text-xs text-dim">{t.description}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <NoteLine note={note} />
    </Card>
  );
}

/* ---- How to connect ---- */

function Connect({ st }: Readonly<{ st: TokensState }>) {
  const url = mcpUrl(st.mcp_path);
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card>
        <h3 className="mb-1 font-bold">{tx("Adresse du MCP")}</h3>
        <p className="mb-2 text-sm text-muted">{tx("À donner à l'assistant IA, avec un jeton MCP.")}</p>
        <CopyBlock label="URL" text={url} />
      </Card>
      <Card>
        <h3 className="mb-1 font-bold">{tx("Claude Code")}</h3>
        <p className="mb-2 text-sm text-muted">{tx("Une ligne, le jeton à la place des points.")}</p>
        <CopyBlock label={tx("Commande")} text={claudeLine(url, "msv_mcp_…")} />
      </Card>
      <Card>
        <h3 className="mb-1 font-bold">{tx("API REST")}</h3>
        <p className="mb-2 text-sm text-muted">
          {tx("Sous")} <code className="font-mono text-xs">{st.api_path}/</code>{tx(", documentation")}{" "}
          <a className="text-link hover:underline" href={`${ROOT}api/v1/docs`} target="_blank" rel="noopener">{tx("OpenAPI")}</a>.
        </p>
        <CopyBlock label={tx("Essai")} text={curlLine("msv_api_…")} />
      </Card>
      <Card>
        <h3 className="mb-1 font-bold">{tx("Le bon jeton")}</h3>
        <p className="text-sm text-muted">{tx("Chaque sorte est refusée chez l'autre : un jeton API sur le MCP répond TOKEN_WRONG_KIND. msv_mcp_… pour le MCP, msv_api_… pour l'API.")}</p>
      </Card>
    </div>
  );
}
