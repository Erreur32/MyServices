"""Image build: download npm-api.sh (MIT, github.com/Erreur32/nginx-proxy-manager-Bash-API) into /opt/npm-api, served to the Linux agents.

The version and its SHA-256 are read from msv/remote/npmapi.py (SCRIPT_VERSION, SCRIPT_SHA256): one place to change them. Never « main »:
the tag only, and the file is checked by its fingerprint before it is written.
  python3 fetch_npm_api.py /app/msv/remote/npmapi.py
"""
import hashlib
import pathlib
import re
import sys
import urllib.request

source = pathlib.Path(sys.argv[1]).read_text(encoding="utf-8")
version = re.search(r'^SCRIPT_VERSION = "([0-9.]+)"$', source, re.M)
want = re.search(r'^SCRIPT_SHA256 = "([0-9a-f]{64})"$', source, re.M)
if not version or not want:
    sys.exit("npmapi.py: SCRIPT_VERSION or SCRIPT_SHA256 not found")
url = f"https://raw.githubusercontent.com/Erreur32/nginx-proxy-manager-Bash-API/v{version[1]}/npm-api.sh"
raw = urllib.request.urlopen(url, timeout=120).read()  # NOSONAR S5332: https, fixed tag, checked below
got = hashlib.sha256(raw).hexdigest()
if got != want[1]:
    sys.exit(f"npm-api.sh {version[1]}: fingerprint {got}, expected {want[1]}")
out = pathlib.Path("/opt/npm-api/npm-api.sh")
out.parent.mkdir(parents=True, exist_ok=True)
out.write_bytes(raw)
out.chmod(0o644)
print(f"npm-api.sh {version[1]} -> {out}")
