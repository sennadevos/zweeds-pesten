#!/bin/bash
# A person against a bot through the real server: the bot swaps, gets ready and
# plays by itself; the person plays the lowest playable card. The game must end.
set -euo pipefail
cd "$(dirname "$0")/.."
BOT_SPEED=0.02 PORT=18098 node server.js >/dev/null 2>&1 & pid=$!
trap 'kill $pid 2>/dev/null || true' EXIT
B=http://127.0.0.1:18098
for _ in $(seq 50); do curl -sf $B/ >/dev/null && break; sleep .1; done
# an address that is no valid URL is refused, and the server keeps running
[ "$(curl -s -o /dev/null -w '%{http_code}' --path-as-is $B//)" = 400 ] || { echo "FAIL: bad address"; exit 1; }
node - <<'JS'
const B = 'http://127.0.0.1:18098';
const post = (p, b) => fetch(B + '/api/' + p, { method: 'POST', body: JSON.stringify(b) }).then((r) => r.json());
(async () => {
  const { room, token } = await post('create', { name: 'Human' });
  const r1 = await post('addbot', { room, token });
  if (!r1.ok) throw new Error(JSON.stringify(r1));
  await post('act', { room, token, type: 'start' });
  await post('act', { room, token, type: 'ready' });
  const res = await fetch(`${B}/api/events?room=${room}&token=${token}`);
  const reader = res.body.getReader(); let buf = '', v = null, last = 0;
  const t0 = Date.now();
  for (;;) {
    const { value } = await reader.read(); buf += new TextDecoder().decode(value);
    let i; while ((i = buf.indexOf('\n\n')) >= 0) { const ev = buf.slice(0, i); buf = buf.slice(i + 2); if (ev.startsWith('data: ')) v = JSON.parse(ev.slice(6)); }
    if (!v) continue;
    if (v.phase === 'over') { console.log('bot-api ok:', v.events.slice(-2).map((e) => e.k + ':' + (e.name || '')), `${Date.now() - t0} ms`); process.exit(0); }
    if (Date.now() - t0 > 60000) throw new Error('game did not end');
    if (v.phase === 'play' && v.turn === v.me && v.seq !== last) {
      last = v.seq;
      const me = v.players.find((p) => p.id === v.me);
      let r;
      if (v.source === 'blind') r = await post('act', { room, token, type: 'blind', index: 0 });
      else if (v.mustPickUp) r = await post('act', { room, token, type: 'pickup' });
      else { const c = me[v.source].filter((x) => v.playable.includes(x.id)).sort((a, b) => a.r - b.r)[0]; r = await post('act', { room, token, type: 'play', cards: [c.id] }); }
      if (r.msg) throw new Error(JSON.stringify(r.msg));
    }
  }
})().catch((e) => { console.error(e); process.exit(1); });
JS
