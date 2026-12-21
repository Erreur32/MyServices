

## Tous les outils MCP

| Niveau | Outils |
|---|---|
| **read** | `status`, `list_machines`, `list_services`, `get_health`, `list_events`, `get_availability`, `get_backups`, `get_updates`, `list_installed_tools`, `list_agents`, `list_containers`, `get_fail2ban`, `get_requests` |
| **runs** | `run_collect` (une collecte tout de suite), `refresh_installed_tools` |
| **admin** | `connectors_config`, `backups_config`, `machines_config`, `services_config`, `settings_config`, `agents_config`, `validate_config` |

Les outils `*_config` sont coupés tant qu'on ne les active pas, chacun par son interrupteur ; les appeler d'abord avec l'action `help`.
