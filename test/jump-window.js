// On a bot's turn, a person who can jump in gets the full window (bot.js
// JUMP_WINDOW, 4 s) before the bot moves, also when someone reconnects meanwhile.
//   node test/jump-window.js
'use strict';
process.env.PORT = '18102';
const { rooms, broadcast } = require('../server');
const B = 'http://127.0.0.1:18102';
const post = (p, b) => fetch(B + '/api/' + p, { method: 'POST', body: JSON.stringify(b) }).then((r) => r.json());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  for (const reconnect of [false, true]) {
    const { room, token } = await post('create', { name: 'Human' });
    await post('addbot', { room, token });
    await post('act', { room, token, type: 'start' });
    await post('act', { room, token, type: 'ready' });
    const r = rooms.get(room), g = r.game;
    for (let i = 0; i < 200 && g.phase !== 'play'; i++) await sleep(50); // the bot swaps and gets ready
    if (g.phase !== 'play') throw new Error('not playing: ' + g.phase);
    const c = (id, rank) => ({ id, r: rank, s: 'S' });
    g.pile = [c(901, 9), c(902, 9)];
    g.players[0].hand = [c(903, 9), c(904, 9), c(905, 4)];
    g.players[1].hand = [c(906, 12), c(907, 13), c(908, 14)];
    g.turn = 1; g.seq++;
    const t0 = Date.now(), seq = g.seq;
    broadcast(r);
    if (reconnect) { await sleep(1500); const ctl = new AbortController(); fetch(`${B}/api/events?room=${room}&token=${token}`, { signal: ctl.signal }).catch(() => {}); await sleep(300); ctl.abort(); }
    while (g.seq === seq) await sleep(20);
    const waited = Date.now() - t0;
    console.log(`${reconnect ? 'with' : 'without'} a reconnect: the bot waited ${waited} ms`);
    if (waited < 3950 || waited > 4300) throw new Error('window not 4 s');
  }
  console.log('jump-window ok'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
