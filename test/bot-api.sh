#!/bin/bash
# A person against a bot through the real server: the bot swaps, gets ready and
# plays by itself; the person plays the lowest playable card. The game must end.
# Before that: the files the server sends to browsers, search engines and link previews.
set -euo pipefail
cd "$(dirname "$0")/.."
BOT_SPEED=0.02 PORT=18098 node server.js >/dev/null 2>&1 & pid=$!
trap 'kill $pid 2>/dev/null || true' EXIT
B=http://127.0.0.1:18098
for _ in $(seq 50); do curl -sf $B/ >/dev/null && break; sleep .1; done
# an address that is no valid URL is refused, and the server keeps running
[ "$(curl -s -o /dev/null -w '%{http_code}' --path-as-is $B//)" = 400 ] || { echo "FAIL: bad address"; exit 1; }
# what search engines and link previews read: the files, their types, and the tags in the page as served
while read -r p type; do
    got=$(curl -s -o /dev/null -w '%{http_code} %{content_type}' "$B/$p")
    [[ $got = "200 $type"* && $(curl -sI "$B/$p" | head -1) = *" 200 "* ]] || { echo "FAIL: /$p: $got"; exit 1; }
done <<'END'
index.html text/html
moved.html text/html
i18n.js text/javascript
share.jpg image/jpeg
END
page=$(curl -s $B/)
# the game can be hosted under a path, so the page asks for nothing from the root of the site
if grep -nE "[\"'\`]/(api|[a-z0-9]+\.(js|jpg))" <<<"$page"; then echo "FAIL: an address from the root"; exit 1; fi
# old invites keep the same link preview
preview() { grep -E '^<(title|link rel="canonical"|meta (name="(description|twitter:)|property="og:))'; }
[ "$(preview <<<"$page")" = "$(curl -s $B/moved.html | preview)" ] || { echo "FAIL: moved.html has another link preview"; exit 1; }
for tag in 'name="description"' 'rel="canonical"' 'property="og:title"' 'property="og:image" content="https://games.sennadevos.com/pesten/share.jpg"' 'name="twitter:card"'; do
    [[ $page = *"$tag"* ]] || { echo "FAIL: no $tag in the page"; exit 1; }
done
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
