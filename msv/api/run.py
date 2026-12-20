#!/usr/bin/env python3
"""Entry point of the image: `python3 -m msv.api.run`. Starts the scheduler and the background loops (server.py), then the web server (api.py)."""
from __future__ import annotations

import sys
import threading

from msv.api import agent_tls, api, common, server
from msv.api.routes import v1
from msv.core import live_events


def main() -> int:
    import uvicorn

    server.start()
    agent_tls.apply()
    threading.Thread(target=live_events.watch, args=(v1.stream_sources(),), daemon=True, name="events").start()   # page event stream
    if common.AUTH and not common.store().has_users():
        server.log(f"aucun compte : ouvrir la page pour créer le compte admin (pendant {common.SETUP_WINDOW // 60} min ; "
                   "au-delà, redémarrer le conteneur)")
    config = uvicorn.Config(api.app, host="0.0.0.0", port=server.PORT, log_level="warning", access_log=False, server_header=False,  # NOSONAR S8392: inside the container; MYSERVICES_ALLOW limits who may connect
                            proxy_headers=False)  # IP du client telle que vue (contrôle MYSERVICES_ALLOW), jamais X-Forwarded-For

    class Server(uvicorn.Server):
        """uvicorn's server, which also tells MyServices about the stop order at once (SIGTERM, SIGINT): the pulses stop before the web
        server has closed its connections, so no pass sees the network leave."""

        def handle_exit(self, sig, frame) -> None:
            server.stopping()
            super().handle_exit(sig, frame)

    Server(config).run()
    return 0


if __name__ == "__main__":
    sys.exit(main())
