// The Network tab of a machine's page: its local address, the DNS servers it really asks, its public address, its gateways and interfaces
// (hostinfo.ADDR_SH, read over SSH or by the Linux agent 17), then every DNS name that leads to it (NPM, Cloudflare, AdGuard rewrites, vhosts,
// its own name, PTR).
import type { CloudflareName, Dns, Host, Machine, MachineNet } from "../types";
import { ISSUE } from "./dnsState";
import { tx } from "./i18n";

export type NetTone = "ok" | "info" | "warn" | "bad";
export const TONE_ORDER: NetTone[] = ["bad", "warn", "ok", "info"];   // the notes last: nothing to do about them

const PRIVATE_V4 = /^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/;
const PRIVATE_V6 = /^(f[cd]|fe[89ab]|::1$)/i;

/** A LAN, loopback, link-local or CGNAT address: not reachable from the Internet */
export const isPrivateIp = (ip: string): boolean => PRIVATE_V4.test(ip) || (ip.includes(":") && PRIVATE_V6.test(ip));
const bare = (cidr: string) => cidr.split("/")[0];

export interface IfaceRow { name: string; up: boolean | null; mac: string | null; kind: "hw" | "wifi" | "sw"; virtual: boolean; v4: string[]; v6: string[]; speed: number | null }

/** The interfaces of the machine with the negotiated speed of its wired cards; an agent older than 17 gives its cards only */
export function ifaceRows(m: Machine): IfaceRow[] {
  const nics = m.info?.nics ?? [], net = m.info?.net;
  const speed = (name: string) => nics.find((n) => n.name === name)?.speed ?? null;
  if (!net) return nics.map((n) => ({ name: n.name, up: n.up, mac: n.mac ?? null, kind: "hw", virtual: false, v4: [], v6: [], speed: n.speed ?? null }));
  return net.ifaces.map((i) => ({ ...i, speed: speed(i.name) }));
}

/** The address the machine is known by on its network, with the interface that holds it: its followed address when an interface carries it,
 *  else the first IPv4 of the interface of its default route */
export function localIp(m: Machine): { ip: string; dev: string | null } | null {
  const net = m.info?.net;
  if (!net) return isPrivateIp(m.ip) ? { ip: m.ip, dev: null } : null;
  const owner = net.ifaces.find((i) => i.v4.some((a) => bare(a) === m.ip));
  if (owner) return { ip: m.ip, dev: owner.name };
  const out = net.ifaces.find((i) => i.name === net.gw4?.dev && i.v4.length) ?? net.ifaces.find((i) => !i.virtual && i.v4.length);
  return out ? { ip: bare(out.v4[0]), dev: out.name } : null;
}

export type PublicSource = "machine" | "freebox" | "unifi";

/** The public address: the machine's own when it has one (a server outside the LAN), else the Internet link's when the Freebox or UniFi gives it;
 *  none asked to the Internet */
export function publicIp(m: Machine, wan?: { ip: string; source: "freebox" | "unifi" } | null): { ip: string; source: PublicSource } | null {
  if (!isPrivateIp(m.ip)) return { ip: m.ip, source: "machine" };
  const own = (m.info?.net?.ifaces ?? []).flatMap((i) => i.v4.map(bare)).find((a) => !isPrivateIp(a));
  if (own) return { ip: own, source: "machine" };
  return wan ? { ip: wan.ip, source: wan.source } : null;
}

export interface ResolverRow { ip: string; link: string | null; stub: boolean; name: string | null; tool: boolean }

/** The DNS servers the machine asks, each named when it is a DNS server MyServices reads (AdGuard…) or a followed machine */
export function resolverRows(net: MachineNet | null | undefined, dns: Dns | undefined, machines: { ip: string; name: string }[]): ResolverRow[] {
  return (net?.resolvers ?? []).map((r) => {
    const server = dns?.servers[r.ip];
    return { ...r, name: server?.name ?? machines.find((x) => x.ip === r.ip)?.name ?? null, tool: !!server && !server.resolver };
  });
}

/** True when a machine of the LAN asks none of the DNS servers MyServices reads (its names then skip the rewrites); never for a machine outside
 *  the LAN, nor when only systemd-resolved's local relay is known */
export function resolverAlert(m: Machine, rows: ResolverRow[], dns: Dns | undefined): boolean {
  const tools = Object.values(dns?.servers ?? {}).some((s) => !s.resolver);
  return isPrivateIp(m.ip) && tools && rows.some((r) => !r.stub) && !rows.some((r) => r.tool);
}

export type DnsSource = "npm" | "cloudflare" | "adguard" | "vhost" | "machine" | "ptr";
export const DNS_SOURCE: Record<DnsSource, string> = { npm: "NPM", cloudflare: "Cloudflare", adguard: tx("AdGuard"), vhost: tx("vhost"), machine: tx("nom de la machine"), ptr: tx("PTR") };

export interface DnsRow { key: string; name: string; source: DnsSource; answer: string; tone: NetTone; note: string }

const answersOf = (r: Host, name: string): string[] => [...new Set(Object.values(r.dns?.answers?.[name] ?? {}).flatMap((v) => v ?? []))];

/** The tone of an NPM name from the problems of the DNS check: not resolving is red, any other problem orange */
function issueTone(kinds: string[]): NetTone {
  if (!kinds.length) return "ok";
  return kinds.includes("absent") ? "bad" : "warn";
}

/** One NPM name of a host, with the DNS answers and problems found for it */
function npmRow(r: Host, name: string, ips: string[]): DnsRow {
  const kinds = (r.dns?.issues ?? []).filter((i) => i[1] === name).map((i) => String(i[0]));
  const answer = ips.length ? ips.join(", ") : tx("aucune réponse");
  return { key: `npm/${r.type}${r.id}/${name}`, name, source: "npm", answer, tone: issueTone(kinds), note: kinds.map((k) => ISSUE[k] ?? k).join(" · ") };
}

/** The NPM names that lead to the machine: its NPM holds them, or the DNS servers answer its address */
function npmRows(m: Machine, hosts: Host[], dns: Dns | undefined): DnsRow[] {
  const out: DnsRow[] = [];
  for (const r of hosts.filter((x) => x.enabled && x.dns)) {
    const here = !!r.npm && dns?.npm_ips?.[r.npm] === m.ip;
    for (const name of (r.domains ?? []).map((d) => d.toLowerCase())) {
      const ips = answersOf(r, name);
      if (here || ips.includes(m.ip)) out.push(npmRow(r, name, ips));
    }
  }
  return out;
}

/** Whether Cloudflare hides the address behind the name: proxied (orange cloud), or DNS only with a public or a local address */
function cloudNote(c: CloudflareName, local: boolean): string {
  if (c.proxied) return tx("Cloudflare : proxied, adresse cachée");
  return local ? tx("Cloudflare : DNS seul, adresse locale") : tx("Cloudflare : DNS seul, adresse visible");
}

/** The NPM behind the box: those on a local address (an NPM on a server outside the LAN never gets the box's traffic) */
function homeNpm(dns: Dns | undefined): Record<string, string> {
  return Object.fromEntries(Object.entries(dns?.npm_ips ?? {}).filter(([, ip]) => isPrivateIp(ip)));
}

/** An enabled host of one of these NPM answers this Cloudflare name: the name itself, or one of its names under a wildcard record */
function npmOf(name: string, hosts: Host[], npm: Record<string, string>): Host | undefined {
  const under = name.startsWith("*.") ? name.slice(1) : null;
  return hosts.find((h) => h.enabled && h.npm && h.npm in npm && (h.domains ?? []).some((d) => {
    const low = d.toLowerCase();
    return low === name || (under !== null && low.endsWith(under));
  }));
}

/** The machine a Cloudflare name leads to: its own address, else for the box the machine of the NPM behind it that answers the name, or the
 *  only NPM behind the box for a name none of its hosts answers (the box sends 80 and 443 there) */
function cloudMachine(c: CloudflareName, hosts: Host[], dns: Dns | undefined): { ip: string | null; orphan: boolean } {
  if (c.to !== "wan") return { ip: c.to, orphan: false };
  const npm = homeNpm(dns), host = npmOf(c.name, hosts, npm);
  if (host) return { ip: npm[host.npm as string], orphan: false };
  const ips = [...new Set(Object.values(npm))];
  return { ip: ips.length === 1 ? ips[0] : null, orphan: true };
}

/** What the Cloudflare record answers: the target of a CNAME, the box for the Internet link, else the machine's address */
function cloudAnswer(c: CloudflareName, ip: string): string {
  if (c.via) return `CNAME ${c.via}`;
  return c.to === "wan" ? tx("IP de la box") : ip;
}

/** The note of a Cloudflare line: a redirect made by Cloudflare, or the missing NPM host, before the cloud */
function cloudLineNote(c: CloudflareName, stray: boolean, cloud: string): string {
  if (c.redirect) return `${tx("redirigé par Cloudflare vers {0}", c.redirect)} · ${cloud}`;
  return stray ? `${tx("aucun host NPM actif pour ce nom")} · ${cloud}` : cloud;
}

/** The Cloudflare names that lead to the machine: a name NPM already shows gets the Cloudflare note, the others get their own line */
function cloudRows(m: Machine, cf: CloudflareName[], hosts: Host[], dns: Dns | undefined, npm: DnsRow[]): DnsRow[] {
  const out: DnsRow[] = [];
  for (const c of cf) {
    const { ip, orphan } = cloudMachine(c, hosts, dns);
    if (ip !== m.ip) continue;
    const note = cloudNote(c, c.to !== "wan" && isPrivateIp(m.ip));
    const same = npm.find((r) => r.name === c.name);
    if (same) {
      same.note = [same.note, note].filter(Boolean).join(" · ");
      continue;
    }
    const stray = orphan && !c.redirect;   // a name Cloudflare redirects itself never reaches NPM: nothing missing there
    out.push({ key: `cloudflare/${c.name}/${c.type}`, name: c.name, source: "cloudflare", answer: cloudAnswer(c, m.ip), tone: stray ? "warn" : "ok", note: cloudLineNote(c, stray, note) });
  }
  return out;
}

/** The server names Apache and nginx declare on the machine (« _ » and localhost left out), but those already in the table through NPM */
function vhostRows(m: Machine, known: Set<string>): DnsRow[] {
  const list = [...(m.info?.vhosts ?? []), ...(m.info?.nginx_vhosts ?? [])] as { names?: string[]; port?: number }[];
  const seen = new Set<string>(known), out: DnsRow[] = [];
  for (const v of list) {
    for (const name of (v.names ?? []).map((n) => n.toLowerCase())) {
      if (name === "_" || name === "localhost" || seen.has(name)) continue;
      seen.add(name);
      out.push({ key: `vhost/${name}`, name, source: "vhost", answer: "-", tone: "info", note: v.port ? tx("port {0}", v.port) : "" });
    }
  }
  return out;
}

/** The machine's own name as the DNS servers answer it: elsewhere or unknown to every server is a warning (the author's choice, 2026-12-12) */
function machineRows(m: Machine, dns: Dns | undefined): DnsRow[] {
  return (dns?.machines ?? []).filter((x) => x.ip === m.ip).map((x) => {
    const tone: NetTone = { ok: "ok", ailleurs: "warn", absent: "warn" }[x.state] as NetTone;
    const note = { ok: "", ailleurs: tx("résout vers {0}, pas vers {1}", x.answer.join(", "), m.ip), absent: tx("aucun serveur DNS ne le connaît") }[x.state];
    return { key: `machine/${x.name}`, name: x.name, source: "machine", answer: x.answer.join(", ") || "-", tone, note };
  });
}

/** Every DNS name that leads to the machine, the problems first */
export function dnsRows(m: Machine, hosts: Host[], dns: Dns | undefined, cf: CloudflareName[] = []): DnsRow[] {
  const rewrites: DnsRow[] = (dns?.rewrites_to?.[m.ip] ?? []).map((x) => ({ key: `adguard/${x.domain}`, name: x.domain, source: "adguard", answer: m.ip, tone: "ok", note: tx("réécriture sur {0}", x.on.join(", ")) }));
  const ptr: DnsRow[] = Object.entries(m.ptr ?? {}).map(([ip, name]) => ({ key: `ptr/${ip}`, name: name ?? tx("aucun nom"), source: "ptr", answer: ip, tone: name ? "ok" : "info", note: name ? "" : tx("pas d'enregistrement inverse pour cette adresse") }));
  const npm = npmRows(m, hosts, dns), cloud = cloudRows(m, cf, hosts, dns, npm);
  return [...npm, ...cloud, ...rewrites, ...vhostRows(m, new Set([...npm, ...cloud].map((r) => r.name))), ...machineRows(m, dns), ...ptr]
    .sort((a, b) => TONE_ORDER.indexOf(a.tone) - TONE_ORDER.indexOf(b.tone) || a.name.localeCompare(b.name));
}

/** What each column of the DNS table sorts on */
export function dnsKey(r: DnsRow, key: string): string | number {
  switch (key) {
    case "source": return DNS_SOURCE[r.source];
    case "answer": return r.answer;
    case "tone": return TONE_ORDER.indexOf(r.tone);
    default: return r.name;
  }
}

/** What each column of the interfaces table sorts on */
export function ifaceKey(r: IfaceRow, key: string): string | number {
  switch (key) {
    case "up": return r.up ? 0 : 1;
    case "v4": return r.v4[0] ?? "~";
    case "v6": return r.v6[0] ?? "~";
    case "mac": return r.mac ?? "~";
    case "speed": return r.speed ?? -1;
    default: return r.name;
  }
}

/** The worst tone of the rows, for the card's colour */
export const worstTone = (rows: { tone: NetTone }[]): NetTone => TONE_ORDER.find((t) => rows.some((r) => r.tone === t)) ?? "ok";
