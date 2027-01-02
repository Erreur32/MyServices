import type { AgentOptions } from "./lib/agentCommand";
// Fichiers produits par les tâches (data.json, health/stats.json, backups.json, events.json) : seulement les
// champs lus par le front. Source : myservices.py, health.py, backups.py, watcher.py.

export interface Probe {
  code?: number;
  err?: string;
  errno?: number;    // a failed name lookup: -2 the name is unknown, -3 no answer in time
  dns_ok?: boolean;  // the lookup failed although the DNS servers of the page answer for this name
  ms?: number;
  cert_ok?: boolean;
}

export interface Backend {
  up?: boolean;
  ms?: number;
  err?: string;
  internal?: boolean;
}

export interface WebCheck {
  cert_valid?: boolean;
  cert_days?: number | null;
}

export interface Service {
  kind: string;
  stale?: boolean;  // identification gardée du passage précédent : le backend ne répond plus
  name?: string;
  image?: string;
  version?: string;
  state?: string;
  compose?: string;
  title?: string;
  description?: string;
  url?: string;
  match?: string;
  inner?: number | null;
  logs_url?: string;
  vhost?: string;
  docroot?: string;
  conf?: string;
  target?: string;   // relay (Anubis): the host:port it forwards to (its TARGET)
  behind?: { kind: string | null; name: string | null; addr: string; image?: string } | null;   // what runs at that target
}

/** A Cloudflare record that leads to a followed machine (its address) or to the Internet link (« wan »); via: the CNAME target;
 *  redirect: where Cloudflare itself redirects a name of the box that no NPM host carries (a redirect rule: nothing reaches the box) */
export interface CloudflareName { name: string; type: string; proxied: boolean; to: string; via?: string; redirect?: string }

export interface Host {
  id: string | number;
  forward_declared?: string | null;   // NPM forward target, when the advanced config sends the traffic elsewhere (the real target is ip:port)
  vhost_domains?: string[];   // domain names declared by Apache / nginx on the machine for this port
  vhost_server?: "apache" | "nginx";
  npm?: string;
  scheme?: string;
  category?: string;
  app?: { key: string; label: string; confidence: "sure" | "probable" | "possible"; connector: string | null; agent_of?: string; hub?: string; hand?: boolean };
  tags?: string[];
  description?: string;
  display_name?: string;   // set by hand on the service page (services-meta « name »)
  icon?: string;           // a key of MACHINE_ICONS, set by hand
  open_url?: string;       // where « Open » and the name lead, set by hand
  alerts?: "down" | "none";   // alerts level set by hand; absent: every alert
  hand?: string[];         // the fields of services-meta.json set by hand for this service
  page_title?: string;
  favicon?: string;        // file of the icon read on the service (api/v1/favicon/<file>)
  favicon_manual?: boolean;   // that icon was chosen by hand on the service page: never read again until « Relire »
  machine_role?: string;
  manual?: boolean;
  hsts?: boolean;
  http2?: boolean;
  websocket?: boolean;
  cloudflare?: boolean;
  lan_only?: boolean | null;
  block_exploits?: boolean;
  nginx_err?: string;
  created?: string;
  modified?: string;
  type: "proxy" | "redirect" | "dead" | "stream" | "local";
  enabled: boolean;
  domains: string[];
  name?: string;
  ip?: string;
  port?: number;
  host_ip?: string;
  target?: string;
  target_ip?: string;
  incoming_port?: number;
  listen_addr?: string;
  machine?: string;
  machine_off?: boolean;
  stopped?: string;   // docker status of its container when that one is stopped on purpose (not probed, never an alert)
  paused?: string;
  secondary?: boolean;   // secondary port, by the rule or by hand: silent, it is a warning (msv/collect/side_ports.py)
  port_role?: "essential" | "secondary";   // set by hand; absent: automatic
  public?: Probe;
  backend?: Backend;
  follow?: { code?: number };
  service?: Service;
  closes_root?: boolean;
  acl?: string;
  acl_adv?: boolean;
  public_ok?: boolean;
  public_ignored?: boolean;   // every domain matches the « ignored » list: not asked « public? »
  dns_lan?: "private" | "none";   // Cloudflare: every name points to a private address, or has no record: not reachable from the Internet
  accepted?: string[];        // « to check » points said normal by an admin, while the host stays the same
  ssl?: boolean;
  ssl_forced?: boolean;
  nginx_online?: boolean;
  webcheck?: WebCheck & { hsts?: boolean; headers_ok?: number; headers_total?: number; checked?: number };
  uptime?: { name?: string; status: string; response_ms?: number | null; cert_days?: number | null }[];
  dns?: { issues: [string, ...unknown[]][]; waiting?: string[]; rewrites?: unknown[]; answers?: Record<string, Record<string, string[] | null>> };
  web?: string;
  by_agent?: boolean;   // silent port (no web page) whose state comes from the agent report: followed live without any connection
  direct_ok?: boolean;
  target_changed?: string;   // ISO date: the target (ip:port) changed less than 7 days ago
  target_before?: string;    // the previous target
}

/** A web server of a machine (webservers.py): how it runs, where it listens, what it forwards to */
export interface WebServer {
  key: string; label: string; mode: "docker" | "service" | "binary"; name: string; ports: number[]; up: boolean; host_net: boolean;
  target: string | null; behind: Service["behind"]; vhosts?: number; vhosts_unreadable?: number;
}

/** Every container of a machine, with or without a service (webservers.container_list) */
export interface MachineContainer {
  name: string; image: string; status: string; up: boolean; host_net: boolean; ports: number[]; local_ports: number[]; compose: string | null;
}

export interface Machine {
  ip: string;
  name: string;
  role?: string;
  ping: boolean;
  off: boolean;
  icon?: string | null;  // icône choisie dans Machines (clé de lib/machineIcons.ts) ; absent = automatique
  detected?: string[];  // réglages confirmés par la détection (gateway, vm, npm, off) : les autres interrupteurs sont grisés
  ttl?: number | null;  // TTL du ping : 128 = Windows probable, 255 = matériel réseau
  disabled?: boolean;  // machine non suivie (Machines) : ni ping, ni SSH, ni santé
  local?: boolean;
  gateway?: boolean;
  services: number;
  npm: number;
  down: number;
  ssh?: { alias: string; port: number; user?: string; identity?: string | null; key_fp?: string | null; host_key?: string | null; methods?: string[] | null; note?: string | null } | null;
  links?: MachineLinks | null;   // matching layer: MAC, other names, one badge per tool that sees it
  api?: { type: string; name: string; label: string; ok: boolean; stale?: boolean; version?: string | null; message?: string; host?: { cpu?: number; mem_pct?: number; temp?: number; boot?: string } | null }[];   // connecteurs API (Home Assistant…) qui lisent cette machine
  os_hint?: string | null;   // system name known only by Wazuh (no SSH, no agent)
  agent?: { os: string; kernel?: string | null; uptime_s?: number | null; hardware?: AgentHardware | null; docker?: number | null; apps?: { key: string; label: string }[]; via: "agent"; kind?: "linux" | "windows" } | null;  // system read by the agent (Windows or Linux)
  info?: {
    via?: "agent";   // read by the Linux agent (absent: over SSH)
    units?: { name: string; own: boolean }[] | null;   // running systemd services, own = not from a package; null: agent too old to send them
    os?: string; kernel?: string; uptime_s?: number; gpus?: string[]; apache?: boolean; nginx?: boolean; docker?: number; docker_installed?: boolean;
    sshd?: { permitrootlogin?: string; passwordauthentication?: string };
    vhosts?: unknown[]; vhosts_unreadable?: string[];
    nginx_vhosts?: unknown[];
    nics?: { name: string; mac?: string | null; up: boolean; speed?: number | null; duplex?: string | null; max?: number | null }[];   // wired cards: negotiated speed
    net?: MachineNet | null;   // interfaces, addresses, gateways and DNS servers (null: Linux agent older than 17)
  } | null;
  ptr?: Record<string, string | null>;   // reverse DNS of its main address and its global ones (null: no name)
  web?: WebServer[];   // web servers: Docker, service or binary
  containers?: MachineContainer[] | null;   // null: Docker not readable; absent: no Docker reading for this machine
}

/** What hostinfo.ADDR_SH reads of a machine's network (SSH or Linux agent 17) */
export interface MachineNet {
  ifaces: { name: string; up: boolean | null; mac: string | null; kind: "hw" | "wifi" | "sw"; virtual: boolean; v4: string[]; v6: string[] }[];
  gw4: { ip: string; dev: string | null } | null;
  gw6: { ip: string; dev: string | null } | null;
  resolvers: { ip: string; link: string | null; stub: boolean }[];
  resolver_source: "resolved" | "resolv.conf" | null;
}

export interface DnsServer {
  name: string;
  readable: boolean;
  rewrites: number | null;
  silent: number;
  refused?: boolean;   // it answers only to refuse (REFUSED), whatever the name
  resolver?: boolean;   // a resolver of the container itself (no DNS tool wired): it answers, but holds no configuration to read
  tool?: "adguard" | "dns-agent" | "technitium";   // the connector that reads it; absent before 0.48 (then AdGuard)
  found?: string[] | null;   // read by the agent: the tools it found there (pihole, unbound, coredns…)
  via?: "agent" | "api" | "ssh";   // how its records are read
  set?: { type: string; name: string } | null;   // the connector that holds its settings; null: the machine declares it
  ms?: number | null;   // time it took to answer a real query
}

export interface Rewrite {
  domain: string;
  answer: string;
  why?: string;
  rule?: string;
  only?: string;
  waiting?: boolean;   // difference between two AdGuard: adguardhome-sync has not had a full turn since it appeared
  since?: number;      // when it was first seen (epoch s)
  enabled?: boolean;
}

export interface DnsRecord { domain: string; answer: string; on: string[]; state: "npm" | "direct" | "diff" | "waiting" | "orphan" | "invalid" | "off" }

export interface Dns {
  records?: DnsRecord[];   // every record of the servers read (off: switched off there); absent from an older collection
  npm_ips?: Record<string, string>;   // NPM connector name -> address of its machine
  zones?: Record<string, string>;   // domain -> who runs its DNS, read from its NS
  resolver?: { servers: string[]; search: string[] } | null;   // set when no DNS tool is wired: the resolvers asked and the search domains
  machines?: { ip: string; name: string; state: "ok" | "ailleurs" | "absent"; answer: string[] }[];   // each followed machine's name asked to the servers
  rewrites_to?: Record<string, { domain: string; on: string[] }[]>;   // active AdGuard rewrites pointing to a followed machine, by its address
  servers: Record<string, DnsServer & { container?: string; user_rules?: number }>;
  sync?: Record<string, { container: string; origin?: string; last_done?: Record<string, string>; errors_24h?: number; errors_open?: number; last_error?: string | null; interval_min?: number; unreadable?: boolean }>;
  rewrites_diff: Rewrite[];
  user_rules_diff: Rewrite[];
  orphans: Rewrite[];
  invalid?: Rewrite[];
  direct?: Rewrite[];
}

export interface Connector {
  type: string;
  name: string;
  ok: boolean;
  message: string;
  stale?: boolean;   // the last good reading kept: the tool no longer answers
  warning?: string;   // read fine but incomplete
  ip?: string;  // machine visée (connecteurs SSH : Docker, process, AdGuard)
  host?: string;   // the host of its URL (an address or a name): which machine or service it reads
  host_ip?: string;   // that name resolved by the DNS of the collector, only when it is a known machine and NPM does not carry the name
  found?: { name: string; count: number }[];
}

/** Une machine trouvée par la recherche réseau (netscan.py) */
export interface NetHost {
  ip: string;
  name: string;
  ports: number[];
  ssh_port?: number | null;
  hints: string[];
  apps: string[];
  title?: string | null;  // titre de la page web (port 80 ou 443)
  known?: boolean;        // machine déjà déclarée dans MyServices
  os?: "windows" | "linux" | "macos" | "ios" | "network" | null;  // système probable (suggestion)
  os_how?: string | null;  // indice qui le dit : SSH, ports, TTL, MAC…
}

export interface NetScan {
  phase: "idle" | "ping" | "identify" | "done";
  net: string | null;
  total: number;
  done: number;
  up: number;
  described: number;
  found: NetHost[];
  previous?: string[];
  previous_ended?: number | null;
  gone?: string[];
  ignored?: string[];  // appareils que l'auteur ne veut plus voir proposés
  started: number | null;
  ended: number | null;
  error: string | null;
  stopped: boolean;
}

/** État d'un service lu par son API (connecteur « status » : Home Assistant) */
export interface CloudflareRecord { name: string; type: string; proxied: boolean }
export interface CloudflareZone {
  name: string; status: string; paused: boolean; plan?: string | null;
  settings: Record<string, string | boolean | null>;
  dns: { total: number; proxied: number; records: CloudflareRecord[] } | null;
  live?: { https: boolean | null; hsts: boolean | null } | null;   // what its proxied names really answer, asked when a setting is off; null: not proved
  traffic: { requests: number; cached: number; bytes: number; threats: number; page_views: number; visitors: number; days: { date: string; requests: number }[]; periods?: Record<CloudflarePeriodKey, CloudflarePeriod> } | null;
}

export type CloudflarePeriodKey = "24h" | "7d" | "30d";
export interface CloudflareTotals { requests: number; cached: number; bytes: number; cached_bytes: number; threats: number; errors: number; visitors: number }
export interface CloudflareLine { name: string; requests: number; threats?: number; bytes?: number }
export interface CloudflarePoint extends CloudflareTotals { at: string }
export interface CloudflareSecurity { events: number; points: { at: string; events: number }[]; sample: number; actions: CloudflareLine[]; sources: CloudflareLine[]; targets: CloudflareLine[]; countries: CloudflareLine[] }
export interface CloudflareDnsQueries { total: number; names: CloudflareLine[]; types: CloudflareLine[]; codes: CloudflareLine[] }
export interface CloudflareDetail { visits: number; page_views: number; paths: CloudflareLine[]; agents: CloudflareLine[]; methods: CloudflareLine[]; cache: CloudflareLine[]; origin: CloudflareLine[]; security: CloudflareSecurity; dns: CloudflareDnsQueries }
/** The details are missing from a reading made before them */
export interface CloudflarePeriod extends CloudflareTotals, Partial<CloudflareDetail> {
  previous: CloudflareTotals; points: CloudflarePoint[]; status: { code: number; requests: number }[];
  countries: CloudflareLine[]; content: CloudflareLine[]; tls: CloudflareLine[]; http: CloudflareLine[]; browsers: CloudflareLine[]; hosts: { name: string; code: number; requests: number }[];
}

/** A site as Rybbit or Umami counts it over a period; null = not known (no visit, or an older tool) */
export interface SiteVisits { id: string; name: string; domain?: string | null; visitors: number; sessions: number; pageviews: number; bounce: number | null; duration: number | null; before: number | null }

export interface ServiceStatus {
  connector: string;
  name: string;
  label: string;
  ok: boolean;
  stale: boolean;
  message: string;
  version?: string | null;
  url?: string | null;
  entities?: number;
  facts?: { label: string; value: string; tone?: "ok" | "warn" | "bad" }[];  // connecteurs « état d'un service » : chiffres clés
  problems?: string[];                                                       // et ce qui est à regarder
  cloudflare?: { days: number; zones: CloudflareZone[] };
  box?: BoxReading | null;               // Internet box connectors: what the box tells
  modules?: NetatmoModule[];             // Netatmo only: every device of the account
  visits?: SiteVisits[];                 // Rybbit and Umami only: each site over the last 24 hours
  rooms?: { name: string; temperature: number | null; setpoint: number | null }[];   // Netatmo only: the heated rooms
  devices?: TapoDevice[];                // Tapo only: every device found on the network
  netatmo?: HouseRead | null;            // Home Assistant only: the Netatmo devices it reads
  home?: HouseRead | null;               // Home Assistant only: the other sensors, shutters and heating of the house
  updates?: { name: string; installed?: string | null; latest?: string | null; group?: "core" | "addon" | "other" }[];
  instance?: string;                     // connector instance name (« name » can be the app's own, Home Assistant's place)
  machines?: Record<string, WazuhMachine>;   // Wazuh only: what it knows of each machine, by the IP of its agent
  agents?: { active: number; disconnected: number; never: number; total: number };   // Wazuh only: its agents
  alerts?: { total: number; serious: number; level: number; rules: { name: string; count: number; level: number }[]; hours: { t: number; n: number; serious: number }[] };   // Wazuh with the indexer: 24 h
  // Home Assistant only
  addons?: { name: string; slug: string; version?: string | null; latest?: string | null }[];   // add-ons installed
  system?: { method?: string; core?: string | null; supervisor?: string; os?: string };            // what Home Assistant runs on
  state?: string | null;                 // RUNNING, NOT_RUNNING, STARTING
  unavailable?: number; unavailable_names?: string[]; batteries_low?: string[];
  automations?: { on: number; total: number };
  mcp?: HaMcp | null;   // advanced mode (ha-mcp add-on): backups, apps, integrations, configuration check
  host?: { cpu?: number | null; mem_pct?: number | null; temp?: number | null; disks?: { mount: string; used_pct: number; size_gb?: number; used_gb?: number }[]; ips?: string[]; boot?: string | null };
  ai?: AiBlock;   // AI connectors (connectors/homelab_ai.py): what the « IA et agents » page shows
  frigate?: FrigateSystem;   // Frigate's own load (connectors/homelab_media.py): the « Frigate » sub-page of Smart home and cameras
  stream?: StreamBlock;   // video connectors (connectors/homelab_stream.py, Frigate): what the camera pages show
}

/** CPU and memory (% of the machine) of one Frigate process */
export interface FrigateProc { cpu?: number | null; mem?: number | null }
/** What Frigate says about its own load: detectors, GPUs, the processes of each camera, storage (Mo) and temperatures */
export interface FrigateSystem {
  detectors: (FrigateProc & { name: string; ms?: number | null; pid?: number | null })[];
  gpus: { name: string; gpu?: number | null; mem?: number | null; enc?: number | null; dec?: number | null }[];
  cameras: { name: string; fps?: number | null; process_fps?: number | null; detection_fps?: number | null; skipped_fps?: number | null; ffmpeg: FrigateProc; capture: FrigateProc; detect: FrigateProc }[];
  storage: { path: string; total?: number | null; used?: number | null; free?: number | null }[];
  temperatures: Record<string, number>;
  uptime?: number | null; latest_version?: string | null; version?: string | null;
}
/** One model of an AI connector: only what the server said (size and vram in bytes) */
export interface AiModel { name: string; size?: number; quant?: string; family?: string; params?: string; context?: number; loaded?: boolean; vram?: number; cloud?: boolean }
/** One camera of a recorder (Frigate, Shinobi): its name only, never its address */
/** What an Internet box tells (connectors/box_kit.py): each connector fills what its protocol gives, the rest stays null and is not shown */
export interface BoxReading {
  model: string | null; line: "fibre" | "dsl" | "cable" | "mobile" | "satellite" | null; connected: boolean | null;
  down_bps: number | null; up_bps: number | null; line_down_bps: number | null; line_up_bps: number | null;
  public_ip: string | null; uptime_s: number | null; firmware: string | null; update_available: boolean | null; latest_firmware: string | null;
  devices: number | null; wifi: boolean | null; temperature: number | null;
}

/** One Netatmo device (connectors/netatmo.py) */
export interface NetatmoModule {
  id?: string | null; name: string; type?: string | null; group?: string; room?: string | null; reachable: boolean;
  battery: number | null; low: boolean; last_seen?: number | null; values: Record<string, number | string>;
  entities?: Record<string, string>;              // read through Home Assistant: its entity of each measure
  source?: { connector: string; name: string };   // where the curves are read from, set by the page
}
export interface HouseRead { modules: NetatmoModule[]; rooms: { name: string; temperature: number | null; setpoint: number | null }[]; problems: string[] }
/** One device read by the Tapo connector (connectors/tapo.py) */
export interface TapoDevice {
  id: string; name: string; model: string; kind: "plug" | "light" | "hub" | "camera" | "sensor" | "other"; online: boolean;
  ip?: string; mac?: string | null; fw?: string | null; rssi?: number | null; on?: boolean | null; brightness?: number | null;
  power_w?: number | null; today_wh?: number | null; month_wh?: number | null; peak_w?: number | null; series?: [number, number][];   // plugs with an energy meter
  temperature?: number; humidity?: number; battery_low?: boolean; parent?: string;                                                 // hub sensors
  error?: string;
}
/** A sensor's last 24 hours by measure: [seconds, value] */
export type HouseCurves = Record<string, [number, number][]>;
export interface StreamCamera { name: string; ip?: string | null; place?: "int" | "ext"; up: boolean | null; fps?: number | null; detect?: boolean | null; record?: boolean | null; events?: number | null; last?: number | null; labels?: Record<string, number> }
/** One stream of a relay (go2rtc, MediaMTX) */
export interface StreamFlow { name: string; ready: boolean | null; codec?: string | null; readers: number; kinds: string[] }
/** The « stream » block of a video connector, the same shape for all (connectors/homelab_stream.py) */
export interface StreamBlock {
  role: "nvr" | "relay" | "live"; engine: string;
  cameras?: StreamCamera[]; streams?: StreamFlow[];
  storage?: { used: number; total: number } | null;
  events?: number | null; labels?: Record<string, number>; detector_ms?: number | null;
  hourly?: number[] | null;   // events per hour over the last 24 h, the oldest first
  recent?: { camera: string; label: string; t: number | null }[];   // the latest events (object, camera, time): never a picture
  live?: { online: boolean; viewers: number; since?: string | null; last?: string | null };
  snapshot?: boolean;   // an admin may ask for the picture of a camera (never kept)
}

/** The « ai » block of an AI connector, the same shape for all (connectors/homelab_ai.py) */
export interface AiBlock {
  role: "engine" | "agent" | "interface";
  engine: string;
  models?: AiModel[];
  platforms?: { name: string; state: string; error?: string }[];   // Hermes: its gateway's platforms
  uses?: ({ model: string; provider?: string; context?: number } | { url: string; kind: "ollama" | "openai" | "mcp" | "tools" })[];   // the model an agent uses, the servers an interface talks to
  sessions?: number;
  partial?: boolean;   // the address gives less than it could (Hermes gateway, Open WebUI without an admin key)
}
/** One GPU read by GpuViewR, and what takes it */
export interface GpuRead {
  name?: string; temp?: number | null; util?: number | null; mem_used?: number | null; mem_total?: number | null; power?: number | null;
  index?: number; driver?: string; fan?: number; power_limit?: number; temp_limit?: number; shared?: boolean;   // shared: an APU, the memory is VRAM + system memory
  day?: { temp_max?: number; util_avg?: number; util_max?: number; mem_max?: number; pow_avg?: number };   // last 24 h
}
export interface GpuModel { model?: string; alias?: string | null; port?: number | null; runtime?: string | null; state?: string | null; gpu?: number | null; mem_mb?: number }
export interface GpuProcess { name: string; gpu?: number | null; mem_mb: number; runtime?: string; model?: string }
/** One machine of GpuViewR (the « machines » of its connector row) */
export interface GpuMachine { name: string; hostname?: string | null; online: boolean; ips: string[]; gpus: GpuRead[]; models: GpuModel[]; processes?: GpuProcess[] }

/** What Wazuh knows of one machine: its agent, SCA scores, syscollector inventory, vulnerabilities (with the indexer) */
export interface WazuhMachine {
  agent?: string | null;
  status?: string | null;   // active, disconnected, never_connected, pending
  sca?: { name: string; score: number; pass: number; fail: number }[];
  hardware?: { cpu?: string | null; cores?: number | null; ram_gb?: number | null } | null;
  packages?: number | null;
  ports?: { port: number; proto: string; process?: string | null; local?: boolean }[];   // local: listening on 127.0.0.1 / ::1 only
  vulns?: { critical: number; high: number; medium: number; low: number; worst: { id: string; severity: string | null; package: string | null }[] };
}

/** What the ha-mcp add-on gives about a Home Assistant (read-only calls); each part is absent when its call failed (see errors) */
export interface HaMcp {
  server?: { name?: string; version?: string };
  errors?: Record<string, string>;
  backups?: { total: number; items: { id: string; name: string; date: number; size: number; protected?: boolean; database?: boolean; ha_version?: string; auto?: boolean; locations: string[]; offsite?: boolean }[] };
  overview?: { version?: string; state?: string; notifications?: { title: string; created: number }[]; repairs?: number };
  health?: { config_ok?: boolean; config_errors?: string[]; repairs?: unknown[]; repairs_count?: number; components?: number };
  apps?: { total: number; running: number; stopped: number; updates: number; items: { name: string; slug: string; version?: string; state: string; update?: boolean }[] };
  integrations?: { total: number; states: Record<string, number>; problems: { domain: string; title?: string; state: string }[] };
}

/** Connecteur à proposer : appli reconnue sur une machine, pas encore réglée (known_apps.py) */
export interface Proposal {
  connector: string;
  label: string;
  confidence: "sure" | "probable" | "possible";
  ip: string;
  port: number | null;
  url: string;
  machine?: string | null;
  service?: string | null;
  linked?: boolean;                      // detected_apps seulement : un connecteur est déjà réglé pour cette machine
  running?: boolean | null;              // its container (or process) runs; false = stopped (docker ps -a), null = unknown
  state?: string;                        // docker state as read: « Up 2 days », « Exited (0) 3 weeks ago »
}

export interface Data {
  generated: string;
  page: { health_url: string; backups_url: string; stale_min: number; map: boolean; links: { url: string; label: string }[] };
  npm_instances: Record<string, string>;
  connectors?: Connector[];
  proposals?: Proposal[];
  detected_apps?: Proposal[];
  services_status?: ServiceStatus[];
  network?: NetworkConnector[];
  security?: SecurityConnector[];
  security_ignore?: string[];   // findings of the Security page the admin no longer wants (keys: lib/securityFindings)
  containers?: ContainersConnector[];
  virtualization?: VirtualizationConnector[];
  sheets?: Record<string, AddressSheet>;   // address -> sheet, from the fast reads (live.json), not from data.json
  hosts: Host[];
  dns?: Dns;
  cloudflare_names?: CloudflareName[];   // Cloudflare records leading to a followed machine or to the Internet link (matched by fingerprint)
  wan?: { ip: string; source: "freebox" | "unifi" } | null;   // public address of the Internet link (Freebox through MynetworK, else UniFi)
  machine_list: Machine[];
  unlinked?: Unlinked[];   // seen by a tool (MynetworK, Proxmox, Dockhand, Beszel), not followed here
}

/** One tool that sees a machine, and how it was tied to it (address is sure, name is a guess) */
export interface LinkSource { source: string; label: string; instance: string; by: "ip" | "mac" | "name"; ok: boolean; vmid?: number | string; node?: string; environment?: string; containers?: number; kind?: string;
  gpus?: GpuRead[];   // GpuViewR
  models?: GpuModel[] }   // AI models running (GpuViewR)
/** Matching layer (matching.py): the same machine as seen by the other tools */
export interface MachineLinks {
  mac: string | null; vendor: string | null; names: string[]; sources: LinkSource[];
  guest: { vmid?: number | string; type?: string; node?: string; status?: string; instance: string; source?: string } | null;
  hypervisor: { node?: string; instance: string; source?: string } | null;
}
export interface Unlinked { source: string; label: string; instance: string; ip?: string; mac?: string; name?: string; online?: boolean; vmid?: number | string; type?: string; node?: string }

export type Level = "ok" | "warn" | "crit" | "down";

/** One site of the web traffic read in the NPM logs (health.py collect_web, tile_history.web_trend): h = [hour start, requests, 5xx] over 24 h,
 *  dip / dreq = addresses under the Fail2ban limits and their requests, m10 = [requests, 5xx] of the last 10 minutes */
export interface WebSite {
  h: [number, number, number][]; ips: number; dip: number; dreq: number; bots: number; m10: [number, number];
  usual?: number | null; total?: number; diffuse?: boolean; errors?: boolean;
}
/** The web traffic of a machine's Nginx Proxy Manager over 24 h; last / now: requests of the last complete hour and of the current one so far */
export interface WebTraffic {
  at: number; sites: Record<string, WebSite>; ips: number; top: [string, string, number][]; dirs?: string[];
  usual?: number | null; last?: number; now?: number; rising?: boolean;
}

export interface HealthHost {
  id: string;
  name: string; // « Nom · IP »
  read_at?: string;   // ISO 8601: when this machine was last read (health.py)
  os?: string;
  reachable: boolean;
  level: Level | "na";
  reboot_required?: boolean;
  disks?: { mount: string; used_pct: number; size_gb?: number; avail_gb?: number; warning?: boolean; critical?: boolean }[];
  systemd?: { failed: { unit: string }[] };
  docker?: { accessible: boolean; total?: number; stopped?: number; unhealthy?: number; restarting?: number; exited?: number; issues?: (DockerIssue | string)[]; loops?: { name: string; restarts: number }[] };
  apt?: { upgradable: number; sample?: string[]; available?: boolean; security?: number | null; firmware?: boolean };   // packages (apt) or Windows updates; sample: up to 30 named
  kernel?: { has_errors: boolean; samples?: string[]; known?: number; hours?: number };   // hours: the window read (machine setting kernel_hours, 6 by default)   // known: lines hidden as known, harmless messages (Machines › Options)
  load?: { load_1: number; ncpu: number; available: boolean; cpu_pct?: number | null };   // cpu_pct: Windows, instant CPU instead of a load average
  check_s?: Record<string, number>;   // seconds each of those controls has been in warn or crit (health.py track_checks)
  checks?: Record<string, string>;   // the controls not « ok » (disk, systemd, docker, kernel, load, ssh_auth, smart, temp, res, pm2, raid, zfs, mounts, ntp, timers, auto_upd -> warn | crit), from health.py host_checks
  web?: WebTraffic;   // web traffic of its Nginx Proxy Manager logs (agent or SSH)
  system?: HostSystem;   // services and storage of a Linux machine (SSH or Linux agent); a part not on the machine has available false
  tools?: { available: boolean; items: ToolItem[]; read_at?: number | null };   // programs installed by hand (health.py, msv/collect/installed.py); available false: its agent does not read them yet; read_at: when they were read (epoch s, the machine's clock; absent from an agent older than 15)
  res?: { available: boolean; cpu_pct?: number; iowait_pct?: number; mem_pct?: number; mem_total_mb?: number; mem_used_mb?: number; swap_total_mb?: number; swap_used_mb?: number };  // CPU et mémoire
  gpu?: { available: boolean; gpus: { name: string; util: number | null; temp: number | null; mem_used: number | null; mem_total: number | null; power: number | null }[] };   // nvidia-smi / rocm-smi (SSH or Linux agent)
  temp?: { available: boolean; celsius?: number; source?: string; virt?: string; sensors?: { name: string; celsius: number }[];
    level?: "ok" | "warn" | "crit" | "na"; warn_c?: number; crit_c?: number; hot_since?: number; hot_s?: number };  // processor temperature (machine sensor or Beszel); level by health.py: the machine's thresholds, and only once it stays hot
  ssh_auth?: { failed_24h: number; available: boolean };
  logs?: { available: boolean; files: { path: string; mb: number }[]; journal_mb: number | null };   // biggest files of /var/log and the systemd journal
  smart?: { accessible: boolean; disks: SmartDisk[]; vm?: boolean; reason?: "tool" | "right"; unread?: string[] };   // reason: why no disk was read (smartctl missing, no sudo rule); unread: the disks without their rule
  source?: "ssh" | "agent" | "beszel" | "ha";  // source retenue pour la santé de la machine
  sources?: string[];                    // toutes celles qui ont servi (la retenue, puis celles qui ont complété)
  vmem?: { used_mb: number; total_mb: number; pct: number };
  drives?: { model: string | null; state: string | null; temperature: number | null; smart_ok: boolean | null; wear?: number; level?: string }[];   // Freebox: its internal disks (the partitions are in `disks`)
  fans?: { name: string; rpm: number }[];       // Freebox: its fans
  vms?: { running: number; total: number };   // Freebox: its virtual machines, how many run   // Freebox: memory given to its virtual machines (the box itself reports no load)
  api_name?: string;                     // source « ha » : the service whose API was read (Glances, Home Assistant)
}

/** One physical disk (msv/collect/smart.py): its verdict, and when its attributes could be read its wear (% of its life used), its unreadable and
 *  replaced sectors; days_left only when it wears fast. Beszel and Windows give the verdict alone */
export interface SmartDisk { device: string; healthy: boolean; failed?: boolean; level?: "ok" | "warn" | "crit"; wear_pct?: number; days_left?: number; bad_sectors?: number; replaced?: number; hours?: number; temp?: number | null }

/** A container that is stopped, restarting or unhealthy (health.py collect_docker): its name, status and image */
export interface DockerIssue { name: string; status: string; image?: string }

/** Services and storage read in one command (health.py collect_system): PM2 read without the pm2 command, RAID, ZFS, network shares, clock,
 *  timers, automatic updates, Snap, open sessions */
export interface HostSystem {
  pm2?: { available: boolean; daemons?: string[]; units?: { unit: string; enabled: boolean; active: boolean }[]; home?: string | null; running?: boolean | null; apps?: { name: string; up: boolean; saved: boolean }[] };
  raid?: { available: boolean; arrays?: { name: string; state: string; level: string; degraded: boolean; members?: string; rebuild?: { kind: string; pct: number } }[] };
  zfs?: { available: boolean; pools?: { name: string; health: string }[] };
  mounts?: { available: boolean; shares?: { path: string; ok: boolean; state: "ok" | "hang" | "error" | "missing" }[] };
  ntp?: { available: boolean; synced?: boolean; service?: boolean };
  timers?: { available: boolean; total?: number; failed?: string[]; ignored?: string[] };   // ignored: failures the user chose not to hear about (task_ignore)
  auto_upd?: { available: boolean; enabled?: boolean; days?: number | null; errors?: string[] };
  snap?: { available: boolean; pending?: number; names?: string[] };
  sessions?: { available: boolean; sessions?: { user: string; tty: string; from: string }[] };
  // need root: read through one exact sudo rule; access false = the rule is missing, `rule` is the sudoers line to add
  needrestart?: { available: boolean; access?: boolean; rule?: string; services?: string[]; kernel_pending?: boolean };
  fail2ban?: { available: boolean; elsewhere?: boolean; access?: boolean; down?: boolean; rule?: string; jails?: { name: string; banned: number }[]; total?: number;
    peak?: number; usual?: number | null; rising?: boolean };   // trend set by the health pass (tile_history.fail2ban_trend): peak of 24 h, usual level, goes up   // down: allowed, but fail2ban did not answer (service stopped)
}

/** Poste « souvent éteint » qui ne répond pas : fiche grisée, sans alerte (last_seen : dernier relevé de son agent, en secondes) */
export interface AsleepHost { id: string; name: string; ip: string; os?: string; last_seen: number | null; ping?: boolean }

/** A program installed by hand on a machine (curl | bash, a downloaded binary), read by its agent or over SSH, with the latest stable release of its
 *  repository. read: 1 (its version was asked), owner (not run: another account can change it), absent (listed on the machine, not there).
 *  unit_state: active, failed, stopped (enabled but not running), disabled (off on purpose), absent (no such unit) */
export interface ToolItem {
  key: string; label: string; path: string; src: "c" | "l"; kind: "outil" | "continu"; repo: string; update: string; note: string;
  unit: string | null; unit_state: "active" | "failed" | "stopped" | "disabled" | "absent" | null; version: string | null; raw: string; read: string;
  latest?: string | null; latest_url?: string | null; state?: "ok" | "maj" | "err" | "absent" | "owner" | "unknown";
  hub?: string | null; hub_label?: string | null; hub_connector?: string | null;   // the server this agent reports to (installed.py HUBS)
  follows_hub?: boolean; latest_from?: "github" | "hub";   // « hub »: latest is its server's version, which it must follow
  version_from?: "hub";   // the version its hub reports (a Beszel agent whose file belongs to its own account is never run)
  owner_uid?: number; others_write?: boolean;   // read « owner » (not run): the account that owns the file, and whether others can write it
}

export interface Health {
  timestamp: string;
  hosts: HealthHost[];
  asleep?: AsleepHost[];
  tools_latest?: Record<string, { version: string | null; url: string | null }>;   // latest stable release per GitHub repository (installed.py)
  tools_github?: GithubStatus | null;   // what GitHub answered at the last pass that asked it (installed.github_status)
}

export interface BackupLocation {
  host: string;
  label: string;
  level: string;
  age?: number | null;
  via?: string;
  vzdump?: string | null;   // « qemu/101 »: dump of this Proxmox guest
  role?: string;   // « source » where the set is produced, « copie » for a copy of it
  path?: string;
  refused?: string;         // folder the agent of this machine may not read yet: a command on the machine allows it
  waiting?: boolean;        // folder just followed or allowed, that its agent has not read yet
  detail?: string;          // what the server says of this place (« à jour avec la source », « dossier absent : … »)
  count?: number;
  size?: number | null;
  encrypted?: boolean;
  newest?: { name: string; mtime: number; size?: number } | null;   // the latest archive found there
  job?: string;             // Veeam job followed at this place
  repository?: string;      // Veeam repository the job writes to
  objects?: VeeamObject[];  // what the Veeam job backs up, with the machine each one is
}

/** A VM or computer backed up by a Veeam job. machine: the machine it is (chosen in the wizard, or by name); runs_on: the hypervisor it runs on. */
export interface VeeamObject {
  name: string;
  host: string;             // host (ESXi, Hyper-V) as Veeam names it: address or name
  type: string;
  size: number | null;      // VM size, not the backup's
  points: number | null;    // restore points kept
  machine: string | null;
  machine_by: "chosen" | "ip" | "name" | null;
  runs_on: string | null;
}

export interface BackupSet {
  id: string;
  label: string;
  origin: string;
  schedule: string;
  level: string;
  archived: boolean;
  offsite: number;
  expect_offsite?: boolean;  // false : jeu décrit depuis la page, aucune copie ailleurs n'est exigée
  locations: BackupLocation[];
  origin_label?: string;     // the machine that produces the set, as shown
  why?: string[];            // what the server holds against the set (empty when ok)
  size?: number;             // size of the source archive(s)
  retention?: string;
  max_age_days?: number;
  cadence_days?: number | null;
  mode?: string;
}

export interface BackupHost {
  id: string;
  label: string;
  ip: string;
  kind: string;
  reachable: boolean;
  stopped?: boolean;   // read by a connector switched off in Settings: level « off », no alert
  level: string;
  storage?: boolean;
  disks: { mount: string; pct: number; avail: number; size: number; level: string }[];
  sets: string[];
  last_local: { age: number; mtime: number; set: string; level: string } | null;
  copies: { host: string; label: string; vias: string[]; sets: number; level: string; age: number | null; encrypted: boolean }[];
  crons: { line?: string; src?: string }[];
  local: { path: string; size: number | null; covered: string[]; age: number | null; readable?: boolean; newest_name?: string }[];
}

export interface Backups {
  generated: string;
  summary: { ok: number; warn: number; crit: number; sets: number; hosts: number; volume: number; no_offsite: number; offsite_unknown?: number; local_dirs?: number; local_unlisted?: number };
  issues: { level: Level; set: string; text: string; set_id?: string; host_id?: string; ip?: string | null; kind?: "disk" }[];   // set_id: a followed set (editable in Settings → Backups); host_id: a machine, ip + kind « disk »: its disk filling up
  hosts?: BackupHost[];
  sets?: BackupSet[];
}

export interface Event {
  ts?: string;
  at?: string;
  kind: string;
  key?: string;   // what the event is about: a failure and its return share it
  label?: string;
  machine?: string;
  target?: string;
  detail?: string;
}

/** Événement de l'historique SQLite (API v1 /events) */
export interface StoredEvent {
  ts: number;
  source: string;
  kind: string;
  key: string;
  label?: string;
  machine?: string;
  target?: string;
  detail?: string;
}

export interface Events {
  labels: Record<string, string>;
  severity: Record<string, number>;
  events: Event[];
}

export interface Me {
  username: string;
  role: "admin" | "viewer";
  git?: string;      // dev image: « branch|commit|ahead|tag|dirty » from scripts/git-rev.sh (build-arg GIT_REV)
  released?: string | null;  // last release written in this build's changelog (shown for images built from a branch)
  update?: { available: boolean; tag?: string | null; url?: string | null } | null;   // newer release published (last check kept); null: header notice off
  planned?: string | null;  // version prévue (journal des changements : section Unreleased + dernière publiée + 1)
  version?: string;  // version de l'application (tag de l'image, puis empreinte du commit) ; « dev » pour une image construite sur place
  email?: string | null;  // address for a forgotten password link (Profile)
  mail_error?: string;    // why the latest e-mail sending failed (empty when it worked or none was sent)
  mail_ready?: boolean;   // the e-mail sending is set up (a forgotten password link can be sent)
  avatar?: string | null;  // fingerprint of the account's avatar (api/v1/users/<name>/avatar?v=…); null: its initial
}

/** Compte (api/v1/users) ; dates en secondes. */
export interface User {
  username: string;
  role: "admin" | "viewer";
  created: number;
  last_login: number | null;
  disabled: number;
  otp?: number;   // two-factor sign-in on (1)
}

/** Notifications (api/v1/alerts) ; secrets jamais renvoyés (« set » dit s'ils sont renseignés). */
export type ChannelType = "discord" | "telegram" | "webhook";
/** How a channel's alerts look (msv/alerts/render.py): Discord and Telegram; the webhook keeps its JSON */
export type FormatStyle = "detailed" | "compact" | "plain";
export type FormatShow = "machine" | "target" | "detail" | "time" | "link" | "duration";
export type FormatTone = "bad" | "warn" | "ok" | "info";
export interface ChannelFormat {
  style: FormatStyle;
  show: Record<FormatShow, boolean>;
  colors: Record<FormatTone, string>;
  silent_returns: boolean;   // Telegram: returns to normal without a sound
  mention: string;           // Discord: in front of a critical problem (@here, <@&role id>)
}
export interface AlertChannel {
  id: number;
  name: string;
  type: ChannelType;
  enabled: boolean;
  config: Record<string, string>;
  set: Record<string, boolean>;
  format?: ChannelFormat;   // absent from a server older than 0.56
}
export interface AlertRule {
  id: number;
  name: string;
  kinds: string[];
  machine: string;
  match: string;
  channels: number[];
  cooldown_min: number;
  resolved: boolean;
  enabled: boolean;
}
export interface AlertSent {
  ts: number;
  rule: string;
  channel: string;
  ok: number;
  n: number;
  info: string;
  summary: string;
}
export interface AlertsState {
  channels: AlertChannel[];
  rules: AlertRule[];
  sent: AlertSent[];
  active: boolean;
  kinds: { id: string; label: string; group: string }[];
  groups: Record<string, string>;
  presets: { name: string; kinds: string[]; resolved: boolean; cooldown_min: number }[];
}

/** Sources de données › Connecteurs (api/v1/connectors/settings) */
export interface ConnectorField {
  name: string;
  label: string;
  kind: "text" | "url" | "password" | "number" | "bool" | "choice" | "accounts";   // accounts: one row per camera (CameraAccounts)
  required: boolean;
  secret: boolean;
  default: unknown;
  help: string;
  choices: string[];
  group?: string;   // title of the frame that holds the field (Wazuh: its API, its indexer); empty: « required » or « optional »
}
/** Façon de relier un service quand elle demande d'autres champs (NPM : API directe, API par SSH, script) */
export interface ConnectorMode { id: string; label: string; help: string; fields: string[]; required: string[]; legacy?: boolean; recommended?: boolean }   // legacy: only for a connector already set this way
export interface ConnectorType {
  type: string;
  label: string;
  category?: string;   // grouping in the « add » picker (Monitoring, Médias…)
  kinds: string[];
  tested: string[];
  guide?: string[];
  fields: ConnectorField[];
  modes?: ConnectorMode[];
}
/** Conseil sur le chemin de npm-api.sh (vert / orange / rouge) */
export interface ScriptTip { level: "ok" | "warn" | "bad"; text: string }
export interface ConnectorStatus {
  via?: string; label?: string;   // read over SSH without a connector (Proxmox by pvesh…): « Already read over SSH »
  type: string;
  name: string;
  ok: boolean;
  message: string;
  version: string | null;
  version_tested: boolean | null;
  stale: boolean;
  failures: number;
  standby?: string;   // in reserve: who already reads the same data
  direct?: string[];   // read although it may stay in reserve: why, in short sentences
  warning?: string;   // read fine but incomplete (ss without root): orange, not a failure
  found?: { name: string; count: number }[];
  pending?: boolean;   // saved or switched on after the last collection: being read again
}
export interface ConnectorInstance {
  type: string;
  label: string;
  name: string;
  config: Record<string, string | number | boolean>;
  set: Record<string, boolean>;
  enabled: boolean;
  status: ConnectorStatus | null;
}
export interface ConnectorsState {
  types: ConnectorType[];
  instances: ConnectorInstance[];
  others: ConnectorStatus[];
}

/** Ligne du journal d'audit (api/v1/audit) */
export interface AuditEntry {
  ts: number;
  username: string | null;
  ip: string | null;
  action: string;
  detail: string | null;
}

/** Machines (api/v1/machines/…) : entrée de services-meta.json */
export interface MachineConf {
  name: string;
  role?: string;
  ssh?: string | null | false;   // false : SSH coupé à la main (jamais réactivé seul) ; null / absent : jamais réglé
  os?: string;
  health?: string | boolean | Record<string, unknown>;
  off?: boolean;
  disabled?: boolean;
  gateway?: boolean;
  npm?: boolean;
  npm_only?: boolean;
  vm?: boolean;
  adguard?: string;
  adguard_sync?: string;
  disk_warn_pct?: number; disk_crit_pct?: number; mem_warn_pct?: number; mem_crit_pct?: number;   // this machine's disk and memory limits (% used); absent: health.py's defaults
  temp_warn_c?: number;          // processor warning threshold of this machine (°C); absent: health.py's default
  agent_ports?: "all" | "reachable" | "none";   // its agent's open ports -> services: all, only those the collector reaches (default), or none
  agent_ignore?: string[];       // program names (agent's report) that never become a service, whatever agent_ports says
  kernel_ignore?: string[];      // known, harmless kernel messages of this machine (patterns: no time, numbers as #)
  task_ignore?: string[];        // scheduled tasks (Windows) or timers (Linux) whose failure is not said
  kernel_hours?: number;         // kernel errors kept for this many hours (1 to 12); absent: health.py's KERNEL_HOURS (6)
  [k: string]: unknown;
}
export interface SshAlias { alias: string; host: string; ip: string | null; user?: string; port?: number }
export interface MachinesSettings {
  machines: Record<string, MachineConf>;
  process_hosts: Record<string, string>;
  aliases: SshAlias[];
  ssh_conf: string;
  ssh_uses?: Record<string, string[]>;   // per IP, what needs SSH beyond what an agent reads (backups, npm, adguard, proxmox…)
}
export interface Detection {
  ip: string;
  alias: string | null;
  up: boolean;
  dns: string;
  hints: string[];
  known: boolean;
  machine: MachineConf;
  notes: string[];
  detected?: string[];  // réglages cochés d'après la détection (gateway, npm, vm, off), à confirmer
  connectors: { type: string; label: string; container: string; proposed: Record<string, string> }[];
  web: { port: number; scheme: string; label: string }[];
}

/** Redétection des machines enregistrées (POST machines/redetect) : écarts proposés, rien n'est écrit */
export interface RedetectItem {
  ip: string;
  name: string;
  verifiable: boolean;
  note: string | null;  // « injoignable : non vérifiable », « rien à changer » ; null = des écarts à confirmer
  flags_on: string[];   // réglages détectés mais éteints
  flags_off: string[];  // réglages allumés mais plus confirmés (détection fiable seulement)
  os: string | null;    // système probable quand il manque
  process: boolean;     // lire aussi les services hors Docker
  ports: { port: number; name: string }[];
  role_add?: string[];     // étiquettes du rôle vues par la détection (applis, ports par défaut joignables)
  role_remove?: string[];  // étiquettes automatiques périmées (« port 5000 »…)
}
export interface Redetection { machines: RedetectItem[]; changes: number }

/** Integrations › API and MCP (api/v1/tokens) */
export interface ApiToken {
  id: number;
  kind: "api" | "mcp";
  name: string;
  level: "read" | "runs" | "admin";
  hint: string;
  created: number;
  created_by: string | null;
  expires: number | null;
  revoked: number | null;
  last_used: number | null;
  last_ip: string | null;
  state: string;
}
export interface McpTool { name: string; level: string; description: string; enabled: boolean }
export interface TokensState { tokens: ApiToken[]; tools: McpTool[]; mcp_path: string; api_path: string }

/** Matériel lu par l'agent Windows (champs absents = non lisibles) */
export interface AgentHardware {
  maker?: string | null; model?: string | null; bios?: string | null; cpu?: string | null; cores?: number | null; threads?: number | null;
  ram_gb?: number | null; domain?: string | null; last_update?: string | null;
  gpu?: { name: string; res?: string | null }[]; net?: { name: string; ip: string }[];
}

/** Machines › Agents (api/v1/agents) */
export interface AgentInfo {
  kind?: "windows" | "linux";  // type d'agent : script PowerShell ou Python
  hostname?: string | null;     // nom de poste retenu au premier relevé
  host_pending?: string | null; // autre nom de poste vu : relevés refusés jusqu'à confirmation de l'admin
  auto_update?: boolean;       // mise à jour automatique : l'agent récupère le script du serveur s'il est plus ancien
  update_requested?: boolean;  // « mettre à jour maintenant » demandé, pas encore pris en compte
  updates?: boolean | null;     // false: the machine refuses the scripts of the server (MSV_UPDATES=0); null: no report yet
  update_stuck?: boolean;      // update offered two reports ago and the agent still in its old version (agents._public)
  latest_version?: string;     // version du script d'agent servi par cette installation
  outdated?: boolean;          // l'agent est plus ancien que le script servi
  gaps?: string[];             // what its fresh report lacks to replace SSH (agents.inventory_gaps)
  rights?: string[];           // what it cannot read for lack of sudo, SSH or not (agents.rights_gaps)
  options?: AgentOptions;      // what its install reads (agents.options_of): ticks the boxes of its next command
  npm?: NpmScriptState | null; // the npm-api.sh it reads NPM with (agents.npm_state, agent 18+); null: no NPM or older agent
  unused?: string[];           // root rights kept for an application no connector asks for (agent_needs.unused)
  redo?: boolean;              // its install is older than install.sh (agents.install_behind): run the command again
  vm?: boolean;                // the machine says it is virtual (agents.is_vm): no disk health to add
  url?: string | null;         // MyServices address its last report came through: a new command starts from it
  id: number;
  ip: string;
  name: string;
  hint: string;
  created: number;
  created_by: string | null;
  revoked: number | null;
  last_seen: number | null;
  last_ip: string | null;
  interval: number;
  version: string | null;
  os: string | null;
  state: "actif" | "silencieux" | "en attente" | "révoqué";
}
/** Méthode de lecture recommandée pour une machine (GET machines/advice, access_advice.py) */
export interface Advice {
  kind: string; method: "ssh" | "agent" | "connector" | "ping"; why: string; current: string[]; alternatives: string[];
  agent_possible: boolean; agent_kind: "windows" | "linux" | null;
  agent_state: "actif" | "silencieux" | "en attente" | null;   // état de l'agent installé, s'il y en a un
}
/** npm-api.sh of a Linux agent: own = installed by the agent (it may replace it), auto = it does so by itself; version null: unreadable */
export interface NpmScriptState { version: string | null; latest: string; own: boolean; auto: boolean; outdated: boolean; refused?: boolean }

export interface AgentsState { agents: AgentInfo[]; report_path: string; tls?: import("./lib/agentCommand").AgentTls | null }   // tls: the HTTPS port of the agents, while it is open

/** Tasks and schedules, Application and the app's SSH key (api/v1/system) */
export interface SystemTask {
  name: string; label: string; at: string; default: string; fixed: boolean; enabled: boolean; running: boolean;
  started: number | null; ended: number | null; result: string | null; timeout_s: number;
  next?: number | null;  // prochain passage (epoch), null si coupée
  why?: string | null;  // pourquoi la tâche est coupée et comment l'allumer
}
export interface SystemState {
  ssh: { public: string | null; fingerprint?: string | null; known_hosts?: number; authorize?: string; public_esxi?: string | null };
  tasks: SystemTask[];
  scheduler?: { beat: number | null };  // dernier tour du planificateur (epoch) : vivant s'il est récent
  netscan?: { every_h: number; enabled: boolean; running: boolean; next: number | null; started: number | null; ended: number | null };
  host_docker?: { present: boolean; containers: number; networks: number };
  info: {
    version: string; python: string; started: number; uptime_s: number; port: number; allow: string[]; auth: boolean;
    cookie_secure: boolean; docker: boolean; sizes: { data: number; db: number; config: number }; paths: { config: string; data: string };
  };
}

/** Connecteurs d'infrastructure : état de l'instance, puis les données propres à chaque type (data.json) */
export interface InfraConnector { connector: string; name: string; label: string; ok: boolean; stale: boolean; message: string; version?: string | null; url?: string | null }
/** Fiche d'une adresse lue par MynetworK (ip-details, 0.10.74+) : scanner, où UniFi la voit branchée, bail et redirections de la Freebox */
export interface AddressSheet {
  scan?: { status?: string; ping_ms?: number | null; ports: number[]; ports_at?: string | null };
  unifi?: { name?: string; wired?: boolean; wireless?: boolean; switch_name?: string; switch_ip?: string; switch_model?: string; switch_port?: number; ap_name?: string; ap_model?: string };
  freebox?: { dhcp?: { ip?: string; hostname?: string; mac?: string; static?: boolean }; forwards?: Record<string, unknown>[]; name?: string; active?: boolean; type?: string };
}
export interface NetDevice { ip: string; mac?: string | null; hostname?: string | null; vendor?: string | null; status: string; ping_ms?: number | null; first_seen?: string | null; last_seen?: string | null; ports: number[]; ports_at?: string | null }
/** MynetworK : inventaire du réseau (scanner, UniFi) */
export interface NetworkConnector extends InfraConnector {
  devices?: NetDevice[]; online?: number;
  unifi?: { clients: { name?: string; ip?: string; mac?: string; wired?: boolean; essid?: string }[]; devices: UnifiDevice[]; system?: UnifiSystem | null } | null;
  freebox?: FreeboxInfo | null;
}
/** The Freebox as MynetworK relays it (no address given: matched to the machine whose name contains « Freebox ») */
export interface FreeboxInfo {
  connection?: { state?: string; media?: string; ipv4?: string | null; rate_down?: number; rate_up?: number; bandwidth_down?: number; bandwidth_up?: number } | null;
  system?: { model?: string; firmware?: string; latest_firmware?: string | null; update_available?: boolean | null; uptime?: number; lan_ip?: string | null;
    sensors?: { id?: string; name?: string; value: number }[]; fans?: { id?: string; name?: string; value: number }[] } | null;
  // MynetworK 0.10.69+: null = the paired app lacks the right (see missing_rights), absent = the box does not have it
  storage?: { disks: { model: string | null; state: string | null; smart_ok: boolean | null; temperature: number | null; total_bytes: number | null }[];
    partitions: { label: string | null; fstype: string | null; total_bytes: number | null; used_bytes: number | null; free_bytes: number | null; used_pct: number | null }[] } | null;
  ftth?: { sfp_present: boolean | null; sfp_has_signal: boolean | null; link: boolean | null; sfp_pwr_rx: number | null; sfp_pwr_tx: number | null; sfp_model?: string | null; sfp_vendor?: string | null; sfp_alim_ok?: boolean | null } | null;
  wifi?: { enabled: boolean | null; aps: { name: string | null; state: string | null; band: string | null; channel: number | null; width?: string | null }[]; stations_count: number | null;
    networks?: { ssid: string | null; enabled: boolean | null; hidden: boolean | null; state: string | null; band: string | null }[] } | null;
  vms?: { id: number | null; name: string | null; status: string | null; vcpus: number | null; memory_mb: number | null; os: string | null }[] | null;
  // memory_pct and cpu_pct: the share allocated to the virtual machines, not the box's real load (MynetworK announces them; computed from the totals until then)
  vm_system?: { total_memory_mb: number | null; used_memory_mb: number | null; total_cpus: number | null; used_cpus: number | null; memory_pct?: number | null; cpu_pct?: number | null } | null;
  firmware_update?: { server?: { installed: string | null; latest: string | null; update_available: boolean | null; date: string | null; changelog: string | null; url: string | null } | null } | null;   // MynetworK 0.10.72+
  dhcp?: { enabled: boolean | null; ip_range_start: string | null; ip_range_end: string | null; gateway: string | null; netmask: string | null; dns: string[] } | null;   // MynetworK 0.10.72+
  missing_rights?: string[];
  hosts?: number | null; hosts_active?: number | null;   // devices the box has seen, and the ones active now
}
/** BanviewR: fail2ban; LogviewR: its logs (log_sources, big_logs), and Fail2ban only in an older LogviewR */
export interface SecurityConnector extends InfraConnector {
  jails?: string[]; bans_24h?: number; banned_now?: number;   // banned_now: BanviewR only
  bans?: { ip: string; jail: string; time: number; failures?: number }[]; threat_count?: number; log_sources?: number;
  big_logs?: { plugin: string; path: string; size: number; modified: string | null }[];   // biggest log files LogviewR reads (size only)
  log_watch?: LogWatch;   // LogviewR with the dashboard tools; absent from an older one
  stats?: Fail2banStats | null;   // 7 days of bans, worked out by the connector (connectors/logviewr.py ban_stats)
  f2b_shadow?: string;   // LogviewR when BanviewR (named here) reads the same fail2ban: its figures stay on its card, out of the totals and alerts
  firewall?: FirewallHost[]; firewall_error?: string;   // BanviewR: the firewall of each instance (every 15 min), or why it could not be read
  alerts?: BanviewrAlert[]; alerts_error?: string;   // BanviewR: its own alerts, or why they could not be read
  alerts_reserved?: number;   // how many more alerts only BanviewR's admins can read
  summary?: BanviewrSummary; summary_error?: string;   // BanviewR after 0.74.1, like attempts
  attempts?: BanviewrAttempt[]; attempts_unread?: string[];   // addresses about to be banned, the closest first; the instances that could not say
  threats?: { domains?: string[]; key: string; kind: "ip_escalation" | "asn_campaign" | "autre"; ips: string[]; ip_count: number; jails: string[]; bans: number | null; first: number | null; last: number | null; severity: number | null; asn: string | null }[];
}
/** LogviewR's dashboard tools (connectors/logviewr.py watch): a part is absent when its tool failed, the reason in `problems` */
export interface LogMachine { id: string; name: string; status: string; last_seen: number | null; agent: string | null; services: string[]; mute: boolean }
export interface LogErrors { machine: string; plugin: string; path: string; errors: number; warnings: number; s4xx: number; s5xx: number }
export interface ApacheDay { machine: string; partial: boolean; requests: number; ips: number; s4xx: number; s5xx: number }   // a UTC day, never added to the NPM traffic
export interface LogWatch {
  problems?: string[]; machines?: LogMachine[]; apache?: ApacheDay[];
  errors?: { enabled: boolean; lines?: number; files: LogErrors[] };   // over the last `lines` lines of each file, not a period
}
/** One alert of BanviewR (connectors/banviewr.py alert_row): `count` has them all, `names` and `ips` the first ones; host null: BanviewR itself */
export interface BanviewrAlert { kind: string; level: "danger" | "warn"; host: string | null; count: number; names: string[]; ips: string[];
  since?: number | null; path?: string | null }   // after 0.74.1: first seen (seconds), and the page to put after BanviewR's address (starts with one « / »)
export interface BanviewrPeriod { bans: number; ips: number; previous: number | null; change: number | null }   // null: the history does not reach back that far
/** BanviewR's own summary (connectors/banviewr.py summary_of): the day in one word, its trend, the state of each instance */
export interface BanviewrSummary {
  verdict: "calm" | "rising" | "busy" | null; day: BanviewrPeriod; week: BanviewrPeriod;
  levels: Record<"info" | "low" | "medium" | "high" | "critical", number>;
  hosts: { name: string; answers: boolean; banned_now: number | null; jails: { running: number; total: number } | null; bans_24h: number; bans_7d: number;
    last_ban: number | null; agent: { online: boolean; version: string | null } | null }[];
}
/** An address whose failures are being counted: banned at `max` within `findtime` seconds */
export interface BanviewrAttempt { ip: string; jail: string; count: number; max: number; findtime: number; last: number | null; country: string | null; asn: string | null; org: string | null }
/** The firewall of one BanviewR instance: what it can read, how each jail bans, the problems it finds, its ipset and nft sets */
export interface FirewallHost {
  host: string; error?: string; checked_at?: number | null;   // when BanviewR made the audit it kept; null: read just now
  readable?: { iptables: boolean; ipset: boolean; nftables: boolean };
  jails?: { jail: string; banned: number; kinds: string[] }[];
  issues?: { severity: "critical" | "warning"; kind: string; jail: string | null; target: string | null; ip: string | null; fix: string | null }[];
  sets?: { name: string; source: "ipset" | "nft"; table: string | null; family: "ipv4" | "ipv6" | null; entries: number; hooked: boolean; allows: boolean; owner: "banviewr" | "fail2ban" | "docker" | "other"; owner_label: string | null }[];
}
/** BanviewR's own statistics over a longer window (/all/stats): totals, countries, network owners, places, jails with their failures */
export interface Fail2banWide {
  days: number; bans: number; ips: number; first_ban: number | null;
  countries: { country: string; bans: number; ips: number }[]; orgs: { org: string; bans: number; ips: number }[];
  places: { city: string | null; country: string | null; bans: number; ips: number }[]; jails: { jail: string; bans: number; failures: number }[];
}
/** Bans of one domain: `hits` (bans) and `ips` over 7 days; BanviewR 0.54.0+ adds the 1, 7 and 30-day counts and the details */
export interface DomainBans {
  domain: string; hits: number; ips: number;
  bans_1d?: number; bans_7d?: number; bans_30d?: number;
  jails?: string[]; paths?: { path: string; bans: number }[]; last?: number | null; top_ips?: { ip: string; count: number; country: string | null }[];
}

export interface Fail2banStats {
  hours: number[]; days: number[];   // bans per hour over the last 24 h, per day over the last 7 (the last value is the most recent)
  by_jail: { jail: string; d1: number; d7: number }[];
  top_ips: { ip: string; bans: number; jails: string[]; failures: number; last: number; domains?: { domain: string; hits: number }[]; country?: string | null; asn?: string | null; org?: string | null }[];
  by_domain?: DomainBans[];   // the domains the banned addresses went after (BanviewR 0.54.0+ reads them itself, else the web logs LogviewR reads)
  domains_by?: "banviewr";    // by_domain comes from BanviewR's own reading (with its details), not from LogviewR
  unique_1d: number; unique_7d: number; repeat: number; failures_1d: number;
  repeat_min?: boolean;       // `repeat` is a minimum: BanviewR names a hundred addresses at most
  week?: Fail2banWide | null;   // BanviewR only: its own figures over 7 days
  wide?: Fail2banWide | null;   // BanviewR only: its own figures over 30 days
}
/** Dockhand, Dozzle : environnements Docker (hôtes, agents) */
export interface ContainersConnector extends InfraConnector {
  environments?: { id: number | string; name?: string; host?: string | null; agent?: string | null; available?: boolean;
    containers: { total?: number; running?: number; stopped?: number; paused?: number; unhealthy?: number }; updates: { container?: string; image?: string; newer?: string | null }[] }[];
  updates?: number;
  links_only?: boolean;   // Dozzle behind its login without an account here: links only, no card
}
/** Proxmox VE (nœuds, VM, conteneurs, stockages) et Proxmox Backup Server (magasins) */
export interface VirtualizationConnector extends InfraConnector {
  standby?: string;   // in reserve (Datacenter Manager behind Proxmox VE): no figure of its own
  via?: "ssh" | "agent"; ip?: string;   // ssh: read on the host (pvesh, vim-cmd, virsh…), agent: Hyper-V by the Windows agent
  problems?: string[];   // Unraid, Datacenter Manager: what needs a look
  nodes?: { name: string; online: boolean; cpu_pct?: number | null; mem_pct?: number | null; uptime?: number | null; cpus?: number | null; mem?: number | null; maxmem?: number | null; model?: string | null
    load?: number[]; iowait_pct?: number; swap_used?: number; swap_total?: number; root_used?: number; root_total?: number; kernel?: string; sockets?: number; cores?: number; temp_c?: number; fans_rpm?: number[] }[];
  guests?: { name?: string; type: "qemu" | "lxc" | "vm"; node?: string; status?: string; template: boolean; cpu_pct?: number | null; mem_pct?: number | null; uptime?: number | null;
    cpus?: number | null; mem?: number | null; maxmem?: number | null; maxdisk?: number | null; tags?: string[]; vmid: number | string; os?: string | null; ip?: string | null; hostname?: string | null }[];
  storage?: { name: string; node?: string; used_pct?: number | null; status?: string; used?: number | null; total?: number | null }[];
  totals?: { vm: number; lxc: number; running: number; stopped: number };
  backups?: { last: number; ok: boolean; failed_recent: number } | null;
  datastores?: { name: string; used_pct?: number | null; last_backup?: number | null; groups: number; age_h?: number | null }[];
}

/** Notifications (api/v1/notifications) */
export interface NotificationReport { machines: string[]; sensors: string[]; at: string[]; days: number[] }
export interface NotificationEvents { kinds: string[]; machine: string; match: string; resolved: boolean; cooldown_min: number }
export interface NotificationItem {
  id: number; name: string; kind: "report" | "events"; enabled: boolean; channels: number[]; last_sent: number | null;
  config: NotificationReport & NotificationEvents;
}
export interface NotificationsState {
  notifications: NotificationItem[]; channels: AlertChannel[]; sent: AlertSent[];
  sensors: { id: string; label: string; icon: string }[]; machines: { ip: string; name: string }[];
  kinds: { id: string; label: string; group: string }[]; groups: Record<string, string>; examples: { name: string; kind: "report" | "events"; config: Partial<NotificationReport & NotificationEvents> }[];
}

/** UniFi system summary (MynetworK 0.10.68+, /api/plugins/unifi/system): UniFi Network, UniFi OS and the gateway; unknown = null */
export interface UnifiSystem {
  version?: string | null; previous_version?: string | null; update_available?: boolean | null; update_downloaded?: boolean | null;
  name?: string | null; hostname?: string | null; uptime?: number | null; console_version?: string | null;
  gateway?: { version?: string | null; upgradable?: boolean | null; upgrade_to_firmware?: string | null; lan_ip?: string | null; uptime?: number | null;
    cpu_pct?: number | null; mem_pct?: number | null; mem_total?: number | null; mem_used?: number | null; temperature?: number | null } | null;
}

/** A UniFi device as MynetworK relays it (gateway, switch, access point); upgradable / upgrade_to_firmware only when MynetworK passes them on */
export interface UnifiDevice {
  name?: string; model?: string; type?: string; state?: string; clients?: number; mac?: string; ip?: string; version?: string;
  uptime?: number; cpu_pct?: number | string | null; mem_pct?: number | string | null; upgradable?: boolean | null; upgrade_to_firmware?: string | null;
  temperature?: number | null; mem_total?: number | null; mem_used?: number | null;   // from the system summary, gateway only
  network_update?: boolean;                                                             // the UniFi Network application it runs has an update
}

/** What GitHub answered at the last pass that asked it for the latest releases (msv/collect/installed.py, github-status.json) */
export interface GithubStatus {
  at: number;
  asked: number;
  ok: number;
  none: number;
  refused: number;
  quota: boolean;
  unreachable: boolean;
  unreadable?: number;   // answers that were not JSON (cut, a proxy page): those repositories are asked again later
  remaining: number | null;
  limit: number | null;
  token: boolean;   // MYSERVICES_GITHUB_TOKEN set now
}
