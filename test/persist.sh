#!/bin/bash
# Games survive a restart: create one, stop the server (SIGTERM), start it
# again, and the same player gets the same game back. Also reads a snapshot
# from before i18n (log lines as Dutch strings).
set -euo pipefail
cd "$(dirname "$0")/.."
dir=$(mktemp -d); trap 'rm -rf "$dir"; kill $pid 2>/dev/null || true' EXIT
B=http://127.0.0.1:18096
start() { DATA_DIR=$dir PORT=18096 node server.js >"$dir/log" 2>&1 & pid=$!; for _ in $(seq 50); do curl -sf $B/ >/dev/null && return; sleep .1; done; exit 1; }
start
r=$(curl -s -XPOST $B/api/create -d '{"name":"A"}')
room=$(echo "$r" | python3 -c 'import json,sys;print(json.load(sys.stdin)["room"])'); tok=$(echo "$r" | python3 -c 'import json,sys;print(json.load(sys.stdin)["token"])')
r2=$(curl -s -XPOST $B/api/join -d "{\"room\":\"$room\",\"name\":\"B\"}"); tok2=$(echo "$r2" | python3 -c 'import json,sys;print(json.load(sys.stdin)["token"])')
curl -s -XPOST $B/api/act -d "{\"room\":\"$room\",\"token\":\"$tok\",\"type\":\"start\"}" >/dev/null
before=$(timeout 1 curl -sN "$B/api/events?room=$room&token=$tok" | head -1 | python3 -c 'import json,sys;d=json.loads(sys.stdin.read()[6:]);print(d["phase"],[p["hand"] for p in d["players"] if "hand" in p and p["hand"]])' || true)
kill -TERM $pid; wait $pid || true
start
after=$(timeout 1 curl -sN "$B/api/events?room=$room&token=$tok" | head -1 | python3 -c 'import json,sys;d=json.loads(sys.stdin.read()[6:]);print(d["phase"],[p["hand"] for p in d["players"] if "hand" in p and p["hand"]])' || true)
[ -n "$before" ] && [ "$before" = "$after" ] || { echo "FAIL: $before != $after"; cat "$dir/log"; exit 1; }
grep -q "loaded 1 game" "$dir/log"
# a snapshot from before i18n: log lines are plain strings
kill -TERM $pid; wait $pid || true
python3 - "$dir/rooms.json" <<'PY'
import json,sys; p=sys.argv[1]; d=json.load(open(p)); d['rooms'][0]['game']['log']=['Ann doet mee','Ben doet mee']; json.dump(d,open(p,'w'))
PY
start
line=$(timeout 1 curl -sN "$B/api/events?room=$room&token=$tok2" | head -1 || true)
echo "$line" | python3 -c 'import json,sys;d=json.loads(sys.stdin.read()[6:]);assert d["events"][0]=={"k":"raw","text":"Ann doet mee"}, d["events"];assert "build" in d'
code=$(curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/act -d "{\"room\":\"$room\",\"token\":\"$tok2\",\"type\":\"pickup\"}")
msg=$(curl -s -XPOST $B/api/act -d "{\"room\":\"$room\",\"token\":\"$tok2\",\"type\":\"pickup\"}")
echo "$msg" | python3 -c 'import json,sys;d=json.load(sys.stdin);assert d["msg"]["k"], d'
echo "persist ok ($code $msg)"
