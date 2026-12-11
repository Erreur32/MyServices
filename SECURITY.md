# Security policy

MyServices is at an early stage (0.x): only the latest release receives fixes.

## Reporting a vulnerability

Please do not open a public issue. Report the vulnerability privately through GitHub:
<https://github.com/Erreur32/MyServices/security/advisories/new>
(**Security** tab of this repository, then **Report a vulnerability**).

Include the version, what you did, what happened and, if possible, how to reproduce it.
You should get a first answer within 7 days.

## Disclosure policy

Coordinated disclosure: the vulnerability stays private until a fixed release is out, then the advisory is published,
with credit to the reporter unless you prefer otherwise. Please allow up to 90 days for a fix before any public disclosure.

## Scope

MyServices is meant to run on a private network, behind your own reverse proxy. Reports about the application itself
(authentication, API, agent tokens, stored secrets, the Docker image) are welcome; issues in the services it monitors are not in scope.
