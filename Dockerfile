# MyServices : collecteur, veille, santé, sauvegardes et page, en un conteneur (msv/api/run.py).
# Outils système : ssh, ping, ip ; Node pour Archify.

# Nouveau front (front/, React + Vite) : tests, contrôle des types, puis compilation ; seul dist/ passe dans l'image
FROM node:22-trixie-slim@sha256:8aab0e10f343ab58893adc2250a47ec2bd1d3bf0d255e2d971a3045abbaea4e1 AS front
WORKDIR /front
COPY front/package.json front/package-lock.json front/.npmrc ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY front/ ./
RUN npm test && npm run build

# Node du runtime (Archify, server.py : `node archify.mjs`) : le binaire officiel de l'étape front (même base trixie, même glibc),
# pas le paquet Debian (trixie : Node 20, fin de vie, CVE-2026-111497 non corrigée). Archify n'a pas besoin de npm.
FROM python:3.14-slim-trixie@sha256:38252129834048ebaf378a26f982717f92dc6328708291e8638eb3d9c5940e58

# upgrade: the Debian security fixes published since the base image (Snyk Container reads the image)
RUN apt-get update \
 && apt-get upgrade -y --no-install-recommends \
 && apt-get install -y --no-install-recommends \
      ca-certificates \
      iproute2 \
      iputils-ping \
      openssh-client \
      smbclient \
      tini \
      tzdata \
 && rm -rf /var/lib/apt/lists/*

# ffmpeg (a Tapo camera picture read from its stream, connectors/tapo.py): one static binary (135 MB, amd64 and arm64),
# pinned by digest; the Debian package would pull 600 MB of graphics libraries.
COPY --from=mwader/static-ffmpeg:9.0.2-1@sha256:f5d100184884eb3e82b0eb14bb5ebf98da99826ac824989720297fb9ef21c822 /ffmpeg /usr/local/bin/ffmpeg

# Archify (carte de l'infra en HTML, archify_map.py) : version figée, empreinte vérifiée
COPY --from=front /usr/local/bin/node /usr/local/bin/node
ARG ARCHIFY_VERSION=3.0.1
ARG ARCHIFY_SHA256=b0b23bd28db314f04ca8ab9620fe20f8c1ac6474a3546bd8fe4679508aa1b7f5
COPY deploy/fetch_archify.py /tmp/fetch_archify.py
RUN python3 /tmp/fetch_archify.py "$ARCHIFY_VERSION" "$ARCHIFY_SHA256" && rm /tmp/fetch_archify.py

# Serveur (api.py : FastAPI, uvicorn) : versions figées, chaque paquet vérifié par son empreinte
COPY requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir --require-hashes --only-binary=:all: -r /tmp/requirements.txt && rm /tmp/requirements.txt

# Compte sans droits ; ~/.ssh pointe sur le volume /config (clé, alias, known_hosts gérés par l'app)
RUN useradd --uid 10001 --create-home --home-dir /home/myservices --shell /usr/sbin/nologin myservices \
 && ln -s /config/ssh /home/myservices/.ssh \
 && mkdir -p /config /data && chown myservices:myservices /config /data

WORKDIR /app
COPY --chown=root:root msv/ /app/msv/
COPY --chown=root:root CHANGELOG.md /app/CHANGELOG.md
COPY --chown=root:root connectors/ /app/connectors/
# Compiled once here: /app is read-only for the app account and PYTHONDONTWRITEBYTECODE is set, so every task process (collect, watch,
# health once a minute per agent report...) would otherwise compile all the sources again at each start
RUN python3 -m compileall -q -j 0 /app/msv /app/connectors
# npm-api.sh served to the Linux agents that installed it (automatic update): the fixed tag of msv/remote/npmapi.py, fingerprint checked
COPY deploy/fetch_npm_api.py /tmp/fetch_npm_api.py
RUN python3 /tmp/fetch_npm_api.py /app/msv/remote/npmapi.py && rm /tmp/fetch_npm_api.py
COPY --chown=root:root agent/ /app/agent/
COPY --chown=root:root web/ /app/web/
COPY --chown=root:root --chmod=755 deploy/entrypoint.sh /app/entrypoint.sh
COPY --from=front --chown=root:root /front/dist/ /app/web/v2/

# Fichiers du volume /config et /data ; chaque clé reste surchargeable (MYSERVICES_<CLÉ>)
ENV MYSERVICES_CONFIG=/config/config.json \
    MYSERVICES_META=/config/services-meta.json \
    MYSERVICES_BACKUPS_META=/config/backups-meta.json \
    MYSERVICES_WEB_DIR=/data/web \
    MYSERVICES_CACHE_DIR=/data/cache \
    MYSERVICES_STATE_DIR=/data/state \
    MYSERVICES_DOCKER=1 \
    MYSERVICES_PORT=8090 \
    MYSERVICES_ARCHIFY=/opt/archify/bin/archify.mjs \
    MYSERVICES_NPM_API=/opt/npm-api/npm-api.sh \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

# Version affichée dans Réglages → Système (CI : étiquette ou branche + commit)
ARG VERSION=dev
ENV MYSERVICES_VERSION=$VERSION
# Image construite sur place : `git describe` du dépôt, montré à côté de « dev » dans l'en-tête (--build-arg GIT_REV=…)
ARG GIT_REV=
ENV MYSERVICES_GIT=$GIT_REV

# Compte par défaut : 10001. Le compose d'exemple démarre en root (user "0:0") : entrypoint.sh règle alors les droits de
# /config et /data puis lance l'app sous 10001 (plus de conteneur « init » à côté)
USER myservices
VOLUME ["/config", "/data"]
EXPOSE 8090
HEALTHCHECK --interval=60s --timeout=5s --start-period=20s \
  CMD python3 -c "import urllib.request,os; urllib.request.urlopen(f'http://127.0.0.1:{os.environ[\"MYSERVICES_PORT\"]}/healthz', timeout=4)"
# tini en PID 1 : récupère les processus orphelins (ssh lancés par les tâches), sinon ils restent zombies sous server.py jusqu'à
# remplir la limite de processus du conteneur (« can't start new thread »). entrypoint.sh execs tini AFTER switching to the account
# 10001: a tini left as root without CAP_KILL cannot forward the stop signal to the app (Exited (1) instead of 143).
ENTRYPOINT ["/app/entrypoint.sh"]
CMD ["python3", "-m", "msv.api.run"]
