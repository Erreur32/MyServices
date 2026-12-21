<p><a href="development.md">English</a> · <b>Français</b> · <a href="../README.fr.md">Retour au README</a></p>

# Développer

```bash
docker build -t myservices:dev .
docker run --rm --entrypoint python -v $PWD:/src:ro -w /src myservices:dev -m unittest discover -s tests
cd front && npm ci && npm test && npm run dev      # :5180
```

Versions : `python3 scripts/release.py` vérifie que la version, les deux README, le journal des changements et les notes de version sont d'accord ; `release.py patch|minor|X.Y.Z` en applique une nouvelle partout (il ne commit, ne tague et ne pousse rien).

## Garde-fou avant commit et push

`bash scripts/install-hooks.sh` (une fois après `git clone`) active les hooks de `.githooks` : `pre-commit` et `pre-push` lancent `scripts/safety.py`, qui refuse jetons, mots de passe, clés, `config.json`, `.env`, bases de données et images non relues. Une liste locale de mots interdits peut être gardée dans `.safety-deny` (jamais versionnée). Le même contrôle tourne sur GitHub : un push qui a sauté les hooks locaux est quand même vérifié.

## Contrôles sur GitHub

| Workflow | Ce qu'il fait |
|---|---|
| Tests et image Docker (`docker-publish.yml`) | tests Python et de l'interface, puis l'image amd64 et arm64 ; sur un tag, la release GitHub |
| Garde-fou (`safety.yml`) | le même contrôle que les hooks locaux, sur chaque commit poussé |
| SonarCloud (`sonarcloud.yml`) | qualité du code et couverture des tests |
| Snyk (`snyk.yml`) | failles connues des dépendances Python et de l'interface, et de l'image Docker |
| CodeQL | analyse du code, configuration par défaut de GitHub |
| Dependency review (`dependency-review.yml`) | les dépendances qu'ajoute une pull request |
| Scorecard (`scorecard.yml`) | bonnes pratiques de sécurité du dépôt (OpenSSF) |

Chaque action est épinglée par l'empreinte de son commit.

## Scripts d'agent signés

`python3 scripts/sign_agents.py` signe les scripts des agents avec la clé de l'auteur (gardée hors de tout dépôt, chiffrée par une phrase secrète) ; `--check` dit si chaque signature est à jour. `agent/signatures.json` (clé publique et signatures) est versionné et servi par l'image : un agent n'installe une mise à jour que si elle vient de l'auteur, même depuis un serveur piraté.
