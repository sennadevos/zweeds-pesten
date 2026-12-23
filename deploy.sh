#!/bin/bash
# Copy the game to a server that runs it as a systemd/Podman service, and restart it.
#
#   DEPLOY_HOST=root@<server> ./deploy.sh          everything, then restart
#   DEPLOY_HOST=root@<server> ./deploy.sh --page   only public/, no restart
#
# Optional settings:
#   DEPLOY_DIR    where the code goes on the server (default /opt/zweeds-pesten)
#   DEPLOY_DATA   the saved games, owned by the container user (default /var/lib/zweeds-pesten)
#   SERVICE       the systemd unit and container name (default zweeds-pesten)
#   QUADLET       a local .container file to install as /etc/containers/systemd/$SERVICE.container
#
# The service must mount DEPLOY_DIR as the app and DEPLOY_DATA as DATA_DIR; see
# docs/zweeds-pesten.container for an example. A restart keeps running games: the server
# saves them on SIGTERM and reads them back at start, and open pages reconnect
# by themselves. A page-only change needs no restart: open pages reload on the
# next move.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
H=${DEPLOY_HOST:?set DEPLOY_HOST, e.g. root@your-server}
DIR=${DEPLOY_DIR:-/opt/zweeds-pesten}
DATA=${DEPLOY_DATA:-/var/lib/zweeds-pesten}
SERVICE=${SERVICE:-zweeds-pesten}
page_only=no
[ "${1:-}" = "--page" ] && page_only=yes

node "$here/test/sim.js"
ssh "$H" install -d -m 0755 "$DIR/public"
# Via a temporary name and mv, so the server never serves half a file.
for p in "$here"/public/*; do
    f=public/${p##*/}
    scp -q "$here/$f" "$H:$DIR/$f.new"
    ssh "$H" "chmod a+r $DIR/$f.new && mv $DIR/$f.new $DIR/$f"
done
if [ "$page_only" = yes ]; then echo "page updated, server not restarted"; exit 0; fi

scp -q "$here/server.js" "$here/game.js" "$here/bot.js" "$H:$DIR/"
if [ -n "${QUADLET:-}" ]; then
    scp -q "$QUADLET" "$H:/etc/containers/systemd/$SERVICE.container"
fi
ssh "$H" DIR="$DIR" DATA="$DATA" SERVICE="$SERVICE" bash -s <<'REMOTE'
set -euo pipefail
chmod -R a+rX "$DIR"
install -d -m 0750 -o 1000 -g 1000 "$DATA"   # uid 1000: user node in the node image
systemctl daemon-reload
systemctl restart "$SERVICE"
for _ in $(seq 1 60); do podman exec "$SERVICE" wget -q -O /dev/null http://127.0.0.1:8080/ 2>/dev/null && break; sleep 1; done
podman exec "$SERVICE" wget -q -O /dev/null http://127.0.0.1:8080/ && echo "$SERVICE is up"
journalctl -u "$SERVICE" --since -1min --no-pager | grep -E 'loaded|listening' || true
REMOTE
