#!/usr/bin/env bash
# MyServices agent installer for Linux (run as root, systemd required).
#
#   export MSV_URL='http://<myservices>:8090'
#   export MSV_CODE='<one-time code made by MyServices>'
#   curl -fsSL "$MSV_URL/agent/install.sh" | sudo env MSV_URL="$MSV_URL" MSV_CODE="$MSV_CODE" bash
#
# The code works once, for 15 minutes: it is exchanged for the token of this machine, which is never shown (MSV_TOKEN still gives a token directly).
#
# Options (environment variables, add them to the sudo env list):
#   MSV_MINUTES=5      interval between two reports (1 to 1440)
#   MSV_DOCKER=1       also put the agent user in the docker group (read Docker containers). Warning: the docker group is root-equivalent
#   MSV_NPM=/path/npm-api.sh  read this Nginx Proxy Manager through its script, as the owner of the script (exact sudo rules, one per list)
#   MSV_NPM=install    download npm-api.sh (fixed version, checked) for the agent alone; MSV_NPM_URL (default http://127.0.0.1:81), and the NPM
#                      account from MSV_NPM_USER and MSV_NPM_PASS or asked on the terminal; it stays in a file only the agent reads
#   MSV_NPM_AUTO=0     with MSV_NPM=install: never update npm-api.sh by itself (by default the agent replaces it with the fixed version of
#                      MyServices when it is older, npm-api.conf kept)
#   MSV_DNS=1          read the local DNS records as root, through one script set here (AdGuard Home, Pi-hole, dnsmasq, Unbound, BIND, CoreDNS, found on the machine)
#   MSV_BACKUPS=1      read the backup folders as root, through one script set here; MSV_BACKUP_DIRS=/a,/b adds folders to the list it accepts
#   MSV_BORGMATIC=1    read the last archive of each Borg repository: a root timer of its own runs borgmatic every 6 h (Borg needs to write its
#                      cache and locks, which the agent's sandbox forbids) and leaves the list in /var/lib/myservices-agent
#   MSV_SMART=1        health of the disks (verdict, wear, bad sectors): allow `sudo -n smartctl -H -A /dev/<disk>` for the agent user, one exact rule per disk found now
#                      (a disk added later is read once this command is run again)
#   MSV_SUDO=1         allow the read-only commands that need root, each alone and only when its tool is here (exact sudo rules): services to restart after an
#                      update (needrestart, list mode), Fail2ban bans, and the process names behind the listening ports (ss); virtual machines
#                      too: KVM, Incus, LXD, and on a Proxmox VE host one script set here that runs pvesh
#   MSV_AUTO=1         tick by itself what the machine has: sudo (when sudo is there), disk health (physical machine with smartctl), local DNS
#                      (the DNS scan finds a tool), backups (/home/backup, /backup or /backups exists). Nginx Proxy Manager in Docker is offered on
#                      the terminal (its account is needed). Docker and borgmatic are never ticked by it
#   MSV_ALLOW_HTTP=1  accept plain http beyond the local network or a VPN: the token then crosses the internet unencrypted
#   MSV_PIN=sha256//...  a MyServices without a domain, on its HTTPS port for agents: the key of its own certificate, the only one then accepted
#   MSV_UPDATES=1      accept the new agent and npm-api.sh scripts MyServices offers; 0: refuse them, this command is then the only way to update.
#                      Not given: a new install refuses them, an agent already there keeps its choice (installed before this option: it accepts)
#   MSV_ADD=smart      on a machine that already has the agent, with MSV_URL only (no code): add this option, and keep the token, the interval and every
#                      option already set. The same command then serves for every machine. Also: MSV_ADD=dns; MSV_ADD=npm (with MSV_NPM_URL and
#                      MSV_NPM_AUTO as above); MSV_ADD=backups with MSV_BACKUP_DIRS=/a,/b, which adds these folders to the ones already accepted
#   MSV_DROP=dns,npm,pve,fail2ban  the other way round: take these rights away (sudo rule and root script), keep the rest
#   MSV_UNINSTALL=1    remove the agent (revoke its token in MyServices: Settings -> Agents)
# Re-running is safe: it downloads the agent again and renews the config and the timer.
set -euo pipefail

DIR=/opt/myservices-agent
INSTALL_REV=__INSTALL_REV__   # this install's number, sent back by the agent: the page asks for the command again when a newer one sets more
USER_NAME=myservices-agent
UNIT=myservices-agent
SUDOERS=/etc/sudoers.d/myservices-agent
SCAN_DIR=/usr/local/lib/myservices-agent
SCAN="$SCAN_DIR/backup-scan.py"
DNS_SCAN="$SCAN_DIR/dns-scan.py"
PVE_SCAN="$SCAN_DIR/pve-scan.sh"
BORG_SCAN="$SCAN_DIR/borgmatic-scan.sh"
BORG_UNIT="$UNIT-borgmatic"
BORG_STATE=/var/lib/$UNIT
ETC_DIR=/etc/myservices-agent
OLD_SUDOERS=/etc/sudoers.d/myservices-agent-smart   # name used up to agent 3 (SMART only)

die() { echo "x $*" >&2; exit 1; }
ok() { echo "+ $*"; }

[[ "$(id -u)" = 0 ]] || die "Run this as root (put sudo before bash)."
command -v systemctl >/dev/null || die "systemd is required (systemctl not found)."

remove_borgmatic() {
  systemctl disable --now "$BORG_UNIT.timer" >/dev/null 2>&1 || true
  rm -f "/etc/systemd/system/$BORG_UNIT.service" "/etc/systemd/system/$BORG_UNIT.timer" "$BORG_SCAN"
  rm -rf "$BORG_STATE"
}

if [[ "${MSV_UNINSTALL:-}" = 1 ]]; then
  systemctl disable --now "$UNIT.timer" >/dev/null 2>&1 || true
  systemctl stop "$UNIT.service" >/dev/null 2>&1 || true
  remove_borgmatic
  rm -f "/etc/systemd/system/$UNIT.service" "/etc/systemd/system/$UNIT.timer" "$SUDOERS" "$OLD_SUDOERS"
  rm -rf "$SCAN_DIR" "$ETC_DIR"
  systemctl daemon-reload
  systemctl reset-failed "$UNIT.service" "$UNIT.timer" >/dev/null 2>&1 || true   # else a removed unit stays listed as « not-found failed » in systemctl --failed
  id "$USER_NAME" >/dev/null 2>&1 && userdel "$USER_NAME" >/dev/null 2>&1 || true
  rm -rf "$DIR"
  ok "MyServices agent removed (revoke its token in MyServices: Settings -> Agents)."
  exit 0
fi

# MSV_ADD: the options in place are read again, then the install below runs as usual. What gives a right is read from files only root can write (the
# sudo rules, the units): config.json belongs to the agent account, so only its token, interval and own npm-api.sh are taken from it, never an address or a path
ALLOW_HTTP=${MSV_ALLOW_HTTP:-}
NO_PVE="" NO_FAIL2BAN="" MSV_DROP=${MSV_DROP:-}
if [[ -n "${MSV_ADD:-}$MSV_DROP" ]]; then
  [[ "${MSV_ADD:-}" =~ ^(|smart|dns|npm|backups)$ ]] || die "MSV_ADD: only smart, dns, npm or backups can be added this way"
  [[ "$MSV_DROP" =~ ^(|(dns|npm|pve|fail2ban)(,(dns|npm|pve|fail2ban))*)$ ]] || die "MSV_DROP: dns, npm, pve and fail2ban, separated by commas"
  ADD_DIRS=${MSV_BACKUP_DIRS:-} ADD_URL=${MSV_NPM_URL:-} ADD_AUTO=${MSV_NPM_AUTO:-}
  [[ "${MSV_ADD:-}" != backups || -n "$ADD_DIRS" ]] || die "MSV_ADD=backups needs MSV_BACKUP_DIRS: the folders to add, full paths separated by commas"
  [[ -f "$DIR/config.json" ]] || die "No MyServices agent on this machine: make its command in MyServices, Settings -> Agents"
  command -v python3 >/dev/null || die "python3 is required"
  [[ "${MSV_ADD:-}" != smart || -x /usr/sbin/smartctl ]] || die "smartctl is missing: install the package smartmontools, then run this command again (nothing was changed)"
  has_rule() { local rule=$1; grep -qF -- "$rule" "$SUDOERS" 2>/dev/null; }
  KEPT=$(python3 -I -c 'import json, sys
c = json.load(open(sys.argv[1]))
n = c.get("npm") or {}
print(c["token"], int(c.get("interval") or 300) // 60, int(n.get("path") == sys.argv[2]), int(n.get("auto") is not False), int(c.get("url") == sys.argv[3]))' "$DIR/config.json" "$DIR/npm/npm-api.sh" "${MSV_URL:-}" 2>/dev/null) || die "$DIR/config.json is unreadable: make a new command in MyServices, Settings -> Agents"
  read -r MSV_TOKEN MSV_MINUTES OWN_NPM MSV_NPM_AUTO SAME_URL <<<"$KEPT"
  MSV_CODE="" MSV_UPDATES="" MSV_SMART="" MSV_SUDO="" MSV_DOCKER="" MSV_DNS="" MSV_BACKUPS="" MSV_BACKUP_DIRS="" MSV_BORGMATIC="" MSV_NPM="" MSV_NPM_URL=""
  [[ "$SAME_URL" = 1 ]] && ALLOW_HTTP=1   # already accepted when this agent was installed
  { has_rule "/usr/sbin/needrestart -b -r l" || has_rule "/usr/bin/fail2ban-client banned" || has_rule " -tlnpH"; } && MSV_SUDO=1
  if [[ "$MSV_SUDO" = 1 ]]; then   # taken away earlier: a later MSV_ADD does not bring them back
    has_rule " $PVE_SCAN" || NO_PVE=1
    has_rule "/usr/bin/fail2ban-client banned" || NO_FAIL2BAN=1
  fi
  has_rule "/usr/sbin/smartctl -H" && MSV_SMART=1
  has_rule " $DNS_SCAN" && MSV_DNS=1
  if has_rule " $SCAN"; then
    MSV_BACKUPS=1
    MSV_BACKUP_DIRS=$(grep -vxE '/home/backup|/var/backups|/backup|/backups' "$ETC_DIR/backup-dirs" 2>/dev/null | paste -sd, - || true)
  fi
  id -nG "$USER_NAME" 2>/dev/null | grep -qw docker && MSV_DOCKER=1
  [[ -f "/etc/systemd/system/$BORG_UNIT.timer" ]] && MSV_BORGMATIC=1
  MSV_NPM=$(sed -nE "s|^$USER_NAME ALL=\([^)]+\) NOPASSWD: (/[A-Za-z0-9._/-]+) --json --host-list\$|\1|p" "$SUDOERS" 2>/dev/null | head -1 || true)
  [[ -z "$MSV_NPM" && "$OWN_NPM" = 1 && -f "$DIR/npm/npm-api.conf" ]] && MSV_NPM=install
  case "${MSV_ADD:-}" in
    smart) MSV_SMART=1 ;;
    dns) MSV_DNS=1 ;;
    npm) MSV_NPM=install MSV_NPM_URL=$ADD_URL MSV_NPM_AUTO=${ADD_AUTO:-$MSV_NPM_AUTO} ;;
    backups) MSV_BACKUPS=1 MSV_BACKUP_DIRS="${MSV_BACKUP_DIRS:+$MSV_BACKUP_DIRS,}$ADD_DIRS" ;;
  esac
  for d in ${MSV_DROP//,/ }; do
    case "$d" in
      dns) MSV_DNS="" ; rm -f "$DNS_SCAN" ;;
      npm) MSV_NPM="" ; echo "! NPM is no longer read. Its script and its account, if set by this installer, stay in $DIR/npm: delete that folder if nothing else uses it" ;;
      pve) NO_PVE=1 ; rm -f "$PVE_SCAN" ;;
      fail2ban) NO_FAIL2BAN=1 ;;
    esac
  done
  ok "Agent found: its token and its options are kept${MSV_ADD:+, added: $MSV_ADD}${MSV_DROP:+, removed: $MSV_DROP}"
fi

URL=${MSV_URL:-}
TOKEN=${MSV_TOKEN:-}
KEEP=${MSV_ADD:-}${MSV_DROP:-}
SAME_TOKEN=${KEEP:+1}   # MyServices already knows this machine: it may have had a report less than a minute ago
CODE=${MSV_CODE:-}
MINUTES=${MSV_MINUTES:-5}
# Plain http is deliberate for a MyServices on the local network (the token never leaves it); https is used when the server has a certificate
URL_OK=0
[[ "$URL" =~ ^https?://[A-Za-z0-9.-]+(:[0-9]{1,5})?$ ]] && URL_OK=1  # NOSONAR S5332: local network, see above
[[ "$URL" =~ ^https?://\[[0-9A-Fa-f:]+\](:[0-9]{1,5})?$ ]] && URL_OK=1  # NOSONAR S5332: local network, see above
(( URL_OK )) || die "Bad MyServices address: '$URL' (expected http://host:port, no trailing path)"  # NOSONAR S5332: message only
# Same rule in install.ps1: beyond the local network or a VPN, the token would cross the internet unencrypted
LOCAL_HOST='^(localhost|[^.\[]+|.*\.(lan|local|home|internal|ts\.net)|10\.[0-9.]+|127\.[0-9.]+|192\.168\.[0-9.]+|169\.254\.[0-9.]+|172\.(1[6-9]|2[0-9]|3[01])\.[0-9.]+|100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.[0-9.]+|\[(fc|fd|fe[89ab])[^]]*\]|\[::1\])$'
[[ "$URL" =~ ^https?://(\[[^]]+\]|[^:/]+) ]]
SERVER=${BASH_REMATCH[1],,}
if [[ "$URL" == http://* && "$ALLOW_HTTP" != 1 && ! "$SERVER" =~ $LOCAL_HOST ]]; then  # NOSONAR S5332: this line refuses it
  die "Refused: plain http to $SERVER would send the agent token unencrypted across the internet. Use https or a VPN address, or add MSV_ALLOW_HTTP=1 to the sudo env list."
fi
# How MyServices is asked: with MSV_PIN, only the server that holds the key of its own certificate is accepted (-k: no authority signed it)
ASK=(curl -fsS)
PIN=${MSV_PIN:-}
if [[ -n "$PIN" ]]; then
  [[ "$PIN" =~ ^sha256//[A-Za-z0-9+/]{43}=$ && "$URL" == https://* ]] || die "MSV_PIN: sha256//..., with an https address"
  ASK+=(-k --proto '=https' --pinnedpubkey "$PIN")
fi
if [[ -n "$CODE" ]]; then
  [[ "$CODE" =~ ^msv_code_[A-Za-z0-9_-]+$ ]] || die "Bad code: it must start with msv_code_"
else
  [[ "$TOKEN" =~ ^msv_agent_[A-Za-z0-9_-]+$ ]] || die "Bad token: it must start with msv_agent_"
fi
[[ "$MINUTES" =~ ^[0-9]+$ ]] && (( MINUTES >= 1 && MINUTES <= 1440 )) || die "MSV_MINUTES must be between 1 and 1440"
# MSV_AUTO: tick only what this machine has, so that no root right is given for nothing. A value given in the command wins
if [[ "${MSV_AUTO:-}" = 1 && -z "${KEEP:-}" ]]; then
  FOUND=()
  command -v sudo >/dev/null && : "${MSV_SUDO:=1}"
  [[ "${MSV_SUDO:-}" = 1 ]] && FOUND+=("sudo")
  VIRT=$(systemd-detect-virt 2>/dev/null || true)   # « none » on a physical machine
  [[ "$VIRT" = none && -x /usr/sbin/smartctl ]] && : "${MSV_SMART:=1}"
  [[ "${MSV_SMART:-}" = 1 ]] && FOUND+=("disk health")
  for d in /home/backup /backup /backups; do   # /var/backups is on every Debian (its own copies): it does not count
    [[ -d "$d" ]] && : "${MSV_BACKUPS:=1}"
  done
  [[ "${MSV_BACKUPS:-}" = 1 || -n "${MSV_BACKUP_DIRS:-}" ]] && FOUND+=("backup folders")
  if [[ -z "${MSV_DNS:-}" ]]; then   # the DNS scan itself, run once as root: ticked only when it finds a DNS tool
    DNS_TRY=$(mktemp)
    if "${ASK[@]}" -L "$URL/agent/dns-scan.py" -o "$DNS_TRY" 2>/dev/null \
      && [[ $(timeout 60 python3 -I "$DNS_TRY" 2>/dev/null) =~ ^\{\".+ ]]; then MSV_DNS=1; fi
    rm -f "$DNS_TRY"
  fi
  [[ "${MSV_DNS:-}" = 1 ]] && FOUND+=("local DNS")
  ok "Found on this machine: ${FOUND[*]:-nothing more to read}"
  # Nginx Proxy Manager in Docker: offered on the terminal, because reading it needs its account. Never blocks the install
  NPM_BOX=$(docker ps --format '{{.Names}} {{.Image}}' 2>/dev/null | grep -m1 -E ' ([^ ]*/)?(jc21/)?nginx-proxy-manager' | cut -d' ' -f1 || true)
  if [[ -z "${MSV_NPM:-}" && "$NPM_BOX" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*$ ]]; then
    NPM_FOUND_PORT=$(docker port "$NPM_BOX" 81/tcp 2>/dev/null | head -1 | grep -oE '[0-9]+$' || true)
    if [[ -z "$NPM_FOUND_PORT" ]]; then
      echo "! Nginx Proxy Manager found ($NPM_BOX), but its admin port 81 is not published: not read (give its address in the page)"
    elif ! command -v jq >/dev/null; then
      echo "! Nginx Proxy Manager found ($NPM_BOX), but jq is missing: not read (apt install jq, then run this command again)"
    elif { true </dev/tty; } 2>/dev/null; then
      read -rp "Nginx Proxy Manager found ($NPM_BOX). Read it? Its account is asked next and stays on this machine [y/N] " NPM_YES </dev/tty || NPM_YES=""
      if [[ "$NPM_YES" =~ ^[YyOo] ]]; then
        MSV_NPM=install
        MSV_NPM_URL=${MSV_NPM_URL:-http://127.0.0.1:$NPM_FOUND_PORT}  # NOSONAR S5332: the NPM admin port, on this machine
      fi
    fi
  fi
fi

NPM=${MSV_NPM:-}
NPM_USER=""
NPM_INSTALL=0
BACKUPS=0
[[ "${MSV_BACKUPS:-}" = 1 || -n "${MSV_BACKUP_DIRS:-}" ]] && BACKUPS=1
BACKUP_DIRS=${MSV_BACKUP_DIRS:-}
for d in ${BACKUP_DIRS//,/ }; do
  [[ "$d" =~ ^/[A-Za-z0-9._/-]+$ ]] || die "MSV_BACKUP_DIRS: full paths separated by commas, no space"
done
DNS=0
[[ "${MSV_DNS:-}" = 1 ]] && DNS=1
if (( BACKUPS || DNS )); then
  command -v sudo >/dev/null || die "MSV_BACKUPS and MSV_DNS need sudo on this machine"
fi
BORG_RUN=""
if [[ "${MSV_BORGMATIC:-}" = 1 ]]; then
  BORG_RUN=$(command -v borgmatic || true)
  if [[ -z "$BORG_RUN" ]]; then
    BORG_BOX=$(docker ps --format '{{.Names}} {{.Image}}' 2>/dev/null | grep -m1 borgmatic | cut -d' ' -f1 || true)
    [[ "$BORG_BOX" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*$ ]] || die "MSV_BORGMATIC: neither borgmatic nor its running container found on this machine"
    BORG_RUN="$(command -v docker) exec $BORG_BOX borgmatic"
  fi
fi
PVE=0
if [[ "${MSV_SUDO:-}" = 1 && -z "$NO_PVE" && -d /etc/pve ]] && command -v pvesh >/dev/null; then PVE=1; fi
if [[ "$NPM" = install ]]; then
  NPM_INSTALL=1
  command -v jq >/dev/null || die "MSV_NPM=install needs jq (apt install jq)"
  [[ "${MSV_NPM_URL:-http://127.0.0.1:81}" =~ ^http://([A-Za-z0-9.-]+)(:([0-9]{1,5}))?$ ]] || die "MSV_NPM_URL: http://host:port of the NPM admin"  # NOSONAR S5332: npm-api.sh reads the admin port, on this machine
  NPM_HOST=${BASH_REMATCH[1]}
  NPM_PORT=${BASH_REMATCH[3]:-81}
  NPM_CONF="$DIR/npm/npm-api.conf"
  conf_value() { local key=$1; sed -n "s/^$key=//p" "$NPM_CONF" | tail -1 | tr -d "\"'"; }
  if [[ -z "${MSV_NPM_URL:-}" && -r "$NPM_CONF" ]]; then   # no address given: a new command keeps the one already set
    NPM_HOST=$(conf_value NGINX_IP)
    NPM_PORT=$(conf_value NGINX_PORT)
    [[ "$NPM_HOST" =~ ^[A-Za-z0-9.-]+$ && "$NPM_PORT" =~ ^[0-9]{1,5}$ ]] || die "$NPM_CONF: NGINX_IP and NGINX_PORT unreadable, give the NPM address (MSV_NPM_URL)"
  fi
  command -v curl >/dev/null || die "curl is required"
  # Before anything is set: an address where nothing answers would leave an agent that never reads NPM
  [[ $(curl -s -o /dev/null -m 8 -w '%{http_code}' "http://$NPM_HOST:$NPM_PORT/api/") != 000 ]] || die "NPM does not answer at http://$NPM_HOST:$NPM_PORT: give the address of its admin (« NPM address » of the command, MSV_NPM_URL)"  # NOSONAR S5332: the NPM admin port, read on this machine or its network
elif [[ -n "$NPM" ]]; then
  [[ "$NPM" =~ ^/[A-Za-z0-9._/-]+$ && -x "$NPM" ]] || die "MSV_NPM must be the full path of an executable npm-api.sh"
  [[ -z $(find "$NPM" -perm -o+w) ]] || die "MSV_NPM: the script must not be writable by every account"
  command -v sudo >/dev/null || die "MSV_NPM needs sudo on this machine"
  NPM_USER=$(stat -c %U "$NPM")
  # Its login token is written in DATA_DIR of npm-api.conf, by default data/ next to the script
  NPM_DATA=$(sed -n 's/^DATA_DIR="\{0,1\}\([^"#]*\)"\{0,1\}.*/\1/p' "$(dirname "$NPM")/npm-api.conf" 2>/dev/null | tail -1 || true)
  [[ "$NPM_DATA" =~ ^/[A-Za-z0-9._/-]+$ ]] || NPM_DATA="$(dirname "$NPM")/data"
  install -d -o "$NPM_USER" "$NPM_DATA"
fi
command -v python3 >/dev/null || die "python3 is required"
python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 6) else 1)' || die "Python 3.6 or newer is required"
command -v curl >/dev/null || die "curl is required"

# A dedicated account without a login, in the groups that let it read the system journal (and Docker only if asked)
if ! id "$USER_NAME" >/dev/null 2>&1; then
  useradd --system --user-group --home-dir "$DIR" --no-create-home --shell /usr/sbin/nologin "$USER_NAME"
fi
for g in adm systemd-journal; do
  getent group "$g" >/dev/null && usermod -aG "$g" "$USER_NAME"
done
if [[ "${MSV_DOCKER:-}" = 1 ]]; then
  getent group docker >/dev/null && usermod -aG docker "$USER_NAME" || echo "! no docker group on this machine, skipped"
fi

mkdir -p "$DIR"
chown "$USER_NAME:$USER_NAME" "$DIR"
chmod 750 "$DIR"
rm -f "$DIR/cache.json" "$DIR/sudo.json"   # read with the rights of the previous install: this one may give more

TMP=$(mktemp)
trap 'rm -f "$TMP"' EXIT
"${ASK[@]}" -L "$URL/agent/agent.py" -o "$TMP" || die "Cannot download the agent from $URL"
python3 -m py_compile "$TMP" || die "The downloaded agent has syntax errors"
install -o "$USER_NAME" -g "$USER_NAME" -m 644 "$TMP" "$DIR/agent.py"

if (( NPM_INSTALL )); then
  mkdir -p "$DIR/npm"
  curl -fsSL "__NPM_SCRIPT_URL__" -o "$TMP" || die "Cannot download npm-api.sh"
  echo "__NPM_SCRIPT_SHA256__  $TMP" | sha256sum -c - >/dev/null 2>&1 || die "npm-api.sh does not match its expected fingerprint: nothing installed"
  install -o "$USER_NAME" -g "$USER_NAME" -m 755 "$TMP" "$DIR/npm/npm-api.sh"
  NEW_CONF=0
  if [[ ! -e "$NPM_CONF" ]]; then
    NEW_CONF=1
    NPM_LOGIN=${MSV_NPM_USER:-}
    NPM_PASS=${MSV_NPM_PASS:-}
    # Asked on the terminal: stdin is this script, and a password in the command would stay in the shell history
    [[ -n "$NPM_LOGIN" ]] || { read -rp "NPM account (e-mail): " NPM_LOGIN </dev/tty || die "NPM account needed: MSV_NPM_USER"; }
    [[ -n "$NPM_PASS" ]] || { read -rsp "NPM password: " NPM_PASS </dev/tty && echo || die "NPM password needed: MSV_NPM_PASS"; }
    quoted() { printf "'%s'" "${1//\'/\'\\\'\'}"; }   # the script sources this file
    ( umask 077; printf 'NGINX_IP=%s\nNGINX_PORT=%s\nAPI_USER=%s\nAPI_PASS=%s\n' "$(quoted "$NPM_HOST")" "$(quoted "$NPM_PORT")" "$(quoted "$NPM_LOGIN")" "$(quoted "$NPM_PASS")" > "$NPM_CONF" )
  elif [[ -n "${MSV_NPM_URL:-}" ]]; then   # a new address, same account (host and port checked above; npm-api.sh keeps a token per address)
    sed -i -e "s|^NGINX_IP=.*|NGINX_IP='$NPM_HOST'|" -e "s|^NGINX_PORT=.*|NGINX_PORT='$NPM_PORT'|" "$NPM_CONF"
  fi
  chown -R "$USER_NAME:$USER_NAME" "$DIR/npm"
  chmod 600 "$NPM_CONF"
  NPM="$DIR/npm/npm-api.sh"
  npm_lists() { su -s /bin/bash "$USER_NAME" -c "$NPM --json --access-list" 2>/dev/null | python3 -c 'import json,sys; sys.exit(not isinstance(json.load(sys.stdin), list))' 2>/dev/null; }
  if npm_lists || npm_lists; then   # its first run may print the new token line before the list, like the agent's retry
    ok "NPM answers"
  else
    (( NEW_CONF )) && rm -f "$NPM_CONF"   # the next command asks the account again
    die "NPM answers at http://$NPM_HOST:$NPM_PORT but refused the account, or gave no list: run the command again (the NPM account is asked again)"  # NOSONAR S5332: message only
  fi
fi

if (( BACKUPS )); then
  mkdir -p "$SCAN_DIR" "$ETC_DIR"
  "${ASK[@]}" -L "$URL/agent/backup-scan.py" -o "$TMP" || die "Cannot download the backup scan from $URL"
  python3 -m py_compile "$TMP" || die "The downloaded backup scan has syntax errors"
  install -o root -g root -m 644 "$TMP" "$SCAN"
  # The folders it accepts: changed here only, as root; the server can only pick among them
  printf '%s\n' /home/backup /var/backups /backup /backups ${BACKUP_DIRS//,/ } > "$ETC_DIR/backup-dirs"
  chmod 644 "$ETC_DIR/backup-dirs"
  ok "Backup scan installed, folders in $ETC_DIR/backup-dirs"
fi

if (( DNS )); then
  mkdir -p "$SCAN_DIR"
  "${ASK[@]}" -L "$URL/agent/dns-scan.py" -o "$TMP" || die "Cannot download the DNS scan from $URL"
  python3 -m py_compile "$TMP" || die "The downloaded DNS scan has syntax errors"
  install -o root -g root -m 644 "$TMP" "$DNS_SCAN"
  ok "DNS scan installed"
fi

if (( PVE )); then
  mkdir -p "$SCAN_DIR"
  cat > "$PVE_SCAN" <<'PVE_EOF'
#!/bin/bash
# Root read of this Proxmox VE host, set by the agent's installer (MSV_SUDO=1): read-only pvesh calls, it takes no input
__PVE_CMD__
true
PVE_EOF
  chown root:root "$PVE_SCAN"
  chmod 755 "$PVE_SCAN"
  ok "Proxmox VE scan installed"
fi

# The one-time code of the command is exchanged here, once everything above went well, for the token of this machine
if [[ -n "$CODE" ]]; then
  TOKEN=$(printf '{"code": "%s"}' "$CODE" | "${ASK[@]}" -m 30 -H 'Content-Type: application/json' -d @- "$URL/api/v1/agent/enroll" 2>/dev/null \
    | python3 -c 'import json, sys; print(json.load(sys.stdin)["token"])' 2>/dev/null || true)
  if [[ -z "$TOKEN" && -f "$DIR/config.json" ]]; then   # the same command run again: the machine already has its token
    TOKEN=$(python3 -c 'import json, sys; c = json.load(open(sys.argv[1])); print(c["token"] if c["url"] == sys.argv[2] else "")' "$DIR/config.json" "$URL" 2>/dev/null || true)
    [[ -z "$TOKEN" ]] || { SAME_TOKEN=1; ok "Code already used: the token of this machine is kept"; }
  fi
  [[ "$TOKEN" =~ ^msv_agent_[A-Za-z0-9_-]+$ ]] || die "The code of this command was refused (it works once, for 15 minutes): make a new command in MyServices, Settings -> Agents"
fi

# Config: the token is in it, so only the agent account (and root) can read it
case "${MSV_UPDATES:-}" in
  1) UPDATES=true ;;
  0) UPDATES=false ;;
  "") UPDATES=false
      if [[ -f "$DIR/config.json" ]] && ! grep -q '"updates": *false' "$DIR/config.json"; then UPDATES=true; fi ;;
  *) die "MSV_UPDATES must be 0 or 1" ;;
esac
NPM_JSON=""
if [[ -n "$PIN" ]]; then   # the certificate itself, over the connection whose key was just checked: the only one the agent will trust
  "${ASK[@]}" "$URL/agent/cert.pem" -o "$TMP" || die "Cannot read the certificate of MyServices"
  NPM_JSON=$(python3 -c 'import json, ssl, sys; t = open(sys.argv[1]).read(); ssl.PEM_cert_to_DER_cert(t); print(", \"cert\": " + json.dumps(t), end="")' "$TMP") || die "MyServices did not send its certificate"
fi
NPM_AUTO=true
(( NPM_INSTALL )) && [[ "${MSV_NPM_AUTO:-1}" = 0 ]] && NPM_AUTO=false
[[ -n "$NPM" ]] && NPM_JSON+=$(printf ', "npm": {"path": "%s", "user": "%s", "auto": %s}' "$NPM" "$NPM_USER" "$NPM_AUTO")
(( BACKUPS )) && NPM_JSON+=$(printf ', "backups": {"python": "%s", "script": "%s"}' "$(command -v python3)" "$SCAN")
(( DNS )) && NPM_JSON+=$(printf ', "dns": {"python": "%s", "script": "%s"}' "$(command -v python3)" "$DNS_SCAN")
(( PVE )) && NPM_JSON+=$(printf ', "pve": {"python": "%s", "script": "%s"}' "$(command -v bash)" "$PVE_SCAN")
[[ -n "$BORG_RUN" ]] && NPM_JSON+=', "borgmatic": true'
( umask 077; printf '{"url": "%s", "token": "%s", "interval": %d, "install": %d, "updates": %s%s}\n' "$URL" "$TOKEN" $((MINUTES * 60)) "$INSTALL_REV" "$UPDATES" "$NPM_JSON" > "$DIR/config.json" )
chown "$USER_NAME:$USER_NAME" "$DIR/config.json"
chmod 600 "$DIR/config.json"
ok "Agent installed in $DIR"

# Without any sudo rule, the service can be shut tight. Most of these settings turn NoNewPrivileges on by themselves, which breaks sudo:
# they are replaced below as soon as there is one rule.
HARDENING="NoNewPrivileges=true
CapabilityBoundingSet=
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectKernelLogs=true
RestrictRealtime=true
RestrictSUIDSGID=true
RestrictNamespaces=true
LockPersonality=true
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK
UMask=0077"
PROTECT_HOME=true
[[ "${MSV_DOCKER:-}" = 1 ]] && PROTECT_HOME=read-only   # Docker volumes (the logs of Nginx Proxy Manager) often live under /home
WRITABLE="$DIR"
RULES=()
if [[ "${MSV_SMART:-}" = 1 ]]; then
  # One exact rule per disk: a sudo wildcard would also accept more options after the disk. An NVMe namespace is asked through its controller
  SMART_DISKS=$(lsblk -dno NAME,TYPE 2>/dev/null | awk '$2=="disk"{print $1}' | sed -E 's/^(nvme[0-9]+)n[0-9]+$/\1/' | grep -E '^[A-Za-z0-9_-]{1,32}$' | grep -vE '^(zram|ram|loop|nbd|dm-|fd|mmcblk)' | sort -u || true)
  for d in $SMART_DISKS; do RULES+=("/usr/sbin/smartctl -H -A /dev/$d"); done
  [[ -n "$SMART_DISKS" ]] || echo "! MSV_SMART=1: no disk found on this machine, no SMART rule set" >&2
  [[ -x /usr/sbin/smartctl ]] || echo "! MSV_SMART=1: smartctl is missing, install the package smartmontools to read the disks" >&2
fi
if [[ "${MSV_SUDO:-}" = 1 ]]; then
  # The exact commands MyServices runs through sudo -n (health.NEEDRESTART_ARGS, health.FAIL2BAN_ARGS, connectors/process.LISTEN_SH)
  # Each one only when its tool is here: no rule is given for nothing (a tool installed later is read once this command is run again)
  [[ -x /usr/sbin/needrestart ]] && RULES+=("/usr/sbin/needrestart -b -r l")
  [[ -z "$NO_FAIL2BAN" ]] && [[ -x /usr/bin/fail2ban-client ]] && RULES+=("/usr/bin/fail2ban-client banned")
  p=$(command -v ss || true); [[ -n "$p" ]] && RULES+=("$p -tlnpH")
  # Hypervisors, when installed (virt_ssh.AGENT_STEP); the colon is escaped for sudoers
  p=$(command -v virsh || true); [[ -n "$p" ]] && RULES+=("$p -r -c qemu\:///system domstats --state --balloon --vcpu")
  for t in incus lxc; do
    p=$(command -v "$t" || true); [[ -n "$p" ]] && RULES+=("$p list --format json")
  done
fi
(( DNS )) && RULES+=("$(command -v python3) $DNS_SCAN")
(( PVE )) && RULES+=("$(command -v bash) $PVE_SCAN")
if (( BACKUPS )); then
  RULES+=("$(command -v python3) $SCAN")
  PROTECT_HOME=read-only   # sudo stays in the sandbox of the service: even root would not see /home otherwise
fi
rm -f "$OLD_SUDOERS"
if (( ${#RULES[@]} )) || [[ -n "$NPM_USER" ]]; then
  {
    for r in ${RULES[@]+"${RULES[@]}"}; do echo "$USER_NAME ALL=(root) NOPASSWD: $r"; done
    if [[ -n "$NPM_USER" ]]; then   # runs as the owner of the script, not as root; the exact lists of npmapi.LISTS
      for o in --host-list --redirect-host-list --dead-host-list --stream-host-list --access-list; do
        echo "$USER_NAME ALL=($NPM_USER) NOPASSWD: $NPM --json $o"
      done
    fi
  } > "$SUDOERS.tmp"
  visudo -cf "$SUDOERS.tmp" >/dev/null || { rm -f "$SUDOERS.tmp"; die "sudoers rule rejected"; }
  chmod 440 "$SUDOERS.tmp"; mv "$SUDOERS.tmp" "$SUDOERS"
  HARDENING="# NoNewPrivileges is left off: sudo needs to gain privileges. What no read needs is dropped, for the commands run by sudo too
CapabilityBoundingSet=~CAP_SYS_MODULE CAP_SYS_BOOT CAP_SYS_TIME CAP_MAC_ADMIN CAP_MAC_OVERRIDE"
  ok "sudo allowed for exact read-only commands: $SUDOERS"
  if [[ -n "$NPM_USER" ]]; then   # sudo stays in the sandbox of the service: the script must see /home and write its login token
    PROTECT_HOME=read-only
    WRITABLE="$DIR $NPM_DATA"
  fi
else
  rm -f "$SUDOERS"
fi

cat > "/etc/systemd/system/$UNIT.service" <<EOF
[Unit]
Description=MyServices agent (sends this machine's health to MyServices)
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
User=$USER_NAME
ExecStart=/usr/bin/env python3 $DIR/agent.py
TimeoutStartSec=300
PrivateTmp=true
ProtectHome=$PROTECT_HOME
ProtectSystem=strict
ProtectControlGroups=true
ReadWritePaths=$WRITABLE
$HARDENING
EOF
cat > "/etc/systemd/system/$UNIT.timer" <<EOF
[Unit]
Description=MyServices agent, every $MINUTES min

[Timer]
OnBootSec=1min
OnUnitActiveSec=${MINUTES}min
RandomizedDelaySec=15

[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now "$UNIT.timer" >/dev/null 2>&1
ok "Timer '$UNIT.timer' enabled (every $MINUTES min, one minute after boot)"

if [[ -n "$BORG_RUN" ]]; then
  mkdir -p "$SCAN_DIR"
  cat > "$BORG_SCAN" <<EOF
#!/bin/bash
# Root read of the Borg repositories, by its own timer: a fixed command, nothing from the server. Only a good answer replaces the last one.
out=\$($BORG_RUN repo-list --last 1 --json 2>/dev/null || $BORG_RUN rlist --last 1 --json) || exit 1
printf '%s' "\$out" > $BORG_STATE/borgmatic.json.tmp && mv $BORG_STATE/borgmatic.json.tmp $BORG_STATE/borgmatic.json
EOF
  chmod 755 "$BORG_SCAN"
  cat > "/etc/systemd/system/$BORG_UNIT.service" <<EOF
[Unit]
Description=MyServices agent: last archives of borgmatic
Wants=network-online.target
After=network-online.target

[Service]
Type=oneshot
ExecStart=/bin/bash $BORG_SCAN
StateDirectory=$UNIT
StateDirectoryMode=0755
UMask=0022
TimeoutStartSec=1800
EOF
  cat > "/etc/systemd/system/$BORG_UNIT.timer" <<EOF
[Unit]
Description=MyServices agent: borgmatic, every 6 h

[Timer]
OnBootSec=5min
OnUnitActiveSec=6h
RandomizedDelaySec=120

[Install]
WantedBy=timers.target
EOF
  systemctl daemon-reload
  systemctl enable --now "$BORG_UNIT.timer" >/dev/null 2>&1
  systemctl start --no-block "$BORG_UNIT.service"
  ok "borgmatic timer enabled (every 6 h, first read now)"
else
  remove_borgmatic
fi

# MyServices takes one report a minute from a machine: sent too early, this one would be ignored and the page would keep waiting for it
seconds_to_wait() {   # 0 to 61, from the last « report sent » of the agent's log
  local sent age
  sent=$(grep 'report sent' "$DIR/agent.log" 2>/dev/null | tail -1 | grep -oE '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}' || true)
  [[ -n "$sent" ]] || { echo 0; return; }
  age=$(( $(date +%s) - $(date -d "$sent" +%s 2>/dev/null || echo 0) ))
  if (( age >= 0 && age < 61 )); then echo $(( 61 - age )); else echo 0; fi
}
if [[ "$SAME_TOKEN" = 1 ]]; then
  systemctl stop "$UNIT.service" >/dev/null 2>&1 || true   # a run already started has read the previous install
  WAIT=$(seconds_to_wait)
  if (( WAIT > 0 )); then
    echo "  Waiting $WAIT s: MyServices takes one report a minute, and the last one has just left. Leave this window open."
    sleep "$WAIT"
  fi
fi
echo "  First report..."
if systemctl start "$UNIT.service"; then
  ok "Done: the machine now reports to MyServices."
else
  journalctl -u "$UNIT.service" -n 8 --no-pager 2>/dev/null || true
  die "First report failed: see 'journalctl -u $UNIT.service' and $DIR/agent.log (wrong address, revoked token, or a report already sent less than a minute ago: wait a minute and retry)"
fi
