<p><b>English</b> · <a href="development.fr.md">Français</a> · <a href="../README.md">Back to the README</a></p>

# Develop

```bash
docker build -t myservices:dev .
docker run --rm --entrypoint python -v $PWD:/src:ro -w /src myservices:dev -m unittest discover -s tests
cd front && npm ci && npm test && npm run dev      # :5180
```

Versions: `python3 scripts/release.py` checks that the version, both READMEs, the changelog and the release notes agree; `release.py patch|minor|X.Y.Z` applies a new one everywhere (it commits, tags and pushes nothing).

## Guard before commit and push

`bash scripts/install-hooks.sh` (once after `git clone`) turns on the hooks of `.githooks`: `pre-commit` and `pre-push` run `scripts/safety.py`, which refuses tokens, passwords, keys, `config.json`, `.env`, databases and unreviewed images. A local list of forbidden words can be kept in `.safety-deny` (never committed). The same check runs on GitHub, so a push that skipped the local hooks is still checked.

## Checks on GitHub

| Workflow | What it does |
|---|---|
| Tests and Docker image (`docker-publish.yml`) | Python and front-end tests, then the image for amd64 and arm64; on a tag, the GitHub release |
| Safety (`safety.yml`) | the same guard as the local hooks, on every pushed commit |
| SonarCloud (`sonarcloud.yml`) | code quality and test coverage |
| Snyk (`snyk.yml`) | known vulnerabilities in the Python and front-end dependencies and in the Docker image |
| CodeQL | code scanning, GitHub's default setup |
| Dependency review (`dependency-review.yml`) | the dependencies a pull request adds |
| Scorecard (`scorecard.yml`) | OpenSSF security practices of the repository |

Every action is pinned by its commit fingerprint.

## Signed agent scripts

`python3 scripts/sign_agents.py` signs the agent scripts with the author's key (kept outside any repository, encrypted with a passphrase); `--check` says whether every signature is up to date. `agent/signatures.json` (public key and signatures) is committed and served by the image, so that an agent installs an update only when it comes from the author, even from a hacked server.
