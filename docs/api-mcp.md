

## Every MCP tool

| Level | Tools |
|---|---|
| **read** | `status`, `list_machines`, `list_services`, `get_health`, `list_events`, `get_availability`, `get_backups`, `get_updates`, `list_installed_tools`, `list_agents`, `list_containers`, `get_fail2ban`, `get_requests` |
| **runs** | `run_collect` (a collection now), `refresh_installed_tools` |
| **admin** | `connectors_config`, `backups_config`, `machines_config`, `services_config`, `settings_config`, `agents_config`, `validate_config` |

The `*_config` tools are off until switched on, each with its own switch; call them with the action `help` first.
