<p><b>English</b> · <a href="configuration.fr.md">Français</a> · <a href="../README.md">Back to the README</a></p>

# Configuration

Almost everything is set in the page (Data sources and Administration, in the menu). Files and variables, for reference:

| | |
|---|---|
| `./config` | `config.json`, `services-meta.json`, `secret.key`, `agent-tls.pem` (certificate of the agents' HTTPS port, once opened), `ssh/` (the app's key, aliases, `known_hosts`) |
| `./data` | the produced page, caches, state, `myservices.db` (accounts, history, alerts) |
| `MYSERVICES_PORT` | port of the page (default `8090`) |
| `MYSERVICES_AGENT_PORT` | HTTPS port of the agents, with the certificate MyServices makes itself, for an installation without a domain (default: none; 1024 to 65535). When set, it can no longer be changed in the page |
| `MYSERVICES_ALLOW` | networks allowed to open the page (default: private networks, loopback and `100.64.0.0/10`, used by Tailscale and CGNAT) |
| `MYSERVICES_TRUSTED_PROXIES` | address of your reverse proxy as MyServices sees it: the one shown for your own session in Profile (several: separated by commas; default: none). MyServices then reads the visitor's address in the `X-Forwarded-For` it sends, and session cookies go over HTTPS only when it says the page is in HTTPS (`X-Forwarded-Proto`). An IP address or a network, never a name; a network must hold nothing but proxies. Without it, every visitor behind the proxy has the proxy's address and shares its sign-in limit |
| `MYSERVICES_HOST_USER` | SSH account of the `hote` alias (the host machine) |
| `MYSERVICES_COLLECT_AT` | schedule of the collection, `minutes hours` (default `0,15,30,45 *`); same with `MYSERVICES_WATCH_AT`, `MYSERVICES_HEALTH_AT` and `MYSERVICES_BACKUPS_AT` |
| `MYSERVICES_COOKIE_SECURE` | `1`: session cookies go over HTTPS only, always; signing in over plain `http://` then no longer works. Not needed behind a declared proxy (`MYSERVICES_TRUSTED_PROXIES`) nor when MyServices itself serves HTTPS: it is then automatic, and the plain address of the local network keeps working |
| `MYSERVICES_NETSCAN_EVERY` | hours between two automatic scans of the local network (default `6`, `0` turns it off); when set, it can no longer be changed in the page |
| `MYSERVICES_GITHUB_TOKEN` | optional GitHub token (fine-grained, « Public repositories (read-only) », no permission) for the latest releases of the programs installed by hand; without it, anonymous requests, few and cached. Put the value in `.env` and uncomment its line under `environment:` in the compose file |
| `TZ` | time zone |

The reverse proxy and the https-only cookies can also be set in Administration › Accounts and access › Sessions and proxy, at once and without a restart, when their variable is not in the compose file (`MYSERVICES_COOKIE_SECURE=0` there turns the cookies setting off again if you can no longer sign in). Schedules can also be edited live in Data sources › Tasks and schedules, except one set by a variable. A full example is in [`deploy/compose.example.yaml`](../deploy/compose.example.yaml).

## Troubleshooting

- **The page does not open**: check the port (`MYSERVICES_PORT`, 8090 by default) and that your network is allowed (`MYSERVICES_ALLOW`: private networks by default). `docker compose logs myservices` shows why it stopped.
- **The admin account cannot be created**: the first account must be created within 30 minutes of the start. `docker compose restart myservices`, then open the page again.
- **A machine is « SSH refused »**: the app's key is not authorized on it, or the port is wrong. Data sources › Agents and SSH › SSH connections gives the command to paste on the machine.
- **An agent stays silent**: its card (Data sources › Agents and SSH › Agents) says when it last reported. A renamed PC must be confirmed once (« Confirm this name »); a revoked token needs a new install command.
- **A connector fails**: Data sources › Connectors › My connectors, button **Test**: the message says what to do (key refused, address wrong, version not tested).
- **A bug**: open an issue with the « Bug report » form, with your version (About, in the account menu) and what the page said.
