// Browser test: at every size the whole table fits the window, in every phase,
// with few and many players, in both languages. Nothing scrolls, sticks out,
// is covered or too small to tap, and the table does not move during a game.
//   PW=<playwright-core> node test/ui-fit.js <chromium executable>
//   BROWSER=firefox or webkit for another browser, SIZE=390x664 for one size,
//   ALL=1 for twelve sizes and 1 to 8 players (10 minutes or more),
//   OUT=<dir> to save a picture of every check, ONLY=<text> for some scenes
'use strict';
process.env.PORT = process.env.PORT || '18098';
process.env.BOT_SPEED = '1000'; // the bots sit still
const { rooms, broadcast } = require('../server');
const B = `http://127.0.0.1:${process.env.PORT}`;
const post = (p, b) => fetch(B + '/api/' + p, { method: 'POST', body: JSON.stringify(b) }).then((r) => r.json());
const NAMES = ['Wilhelmina Magdalena', 'Bartholomeus-Johan', 'Bo', 'WWWWWWWWWWWWWWWWWWWW', 'Bot Greetje', 'Maximiliaan van Dijk', 'Bot Tineke', 'Ann'];
let id = 500;
const cards = (...ranks) => ranks.map((r, i) => ({ id: id++, r, s: 'SHDC'[i % 4] }));
/** n cards as a sorted hand, up to eight of each rank */
const hand = (n) => cards(...Array.from({ length: n }, (_, i) => 2 + (i * 5) % 13).sort((a, b) => a - b));

/** A click that also works on a card whose middle lies under another one. */
const tap = (page, q) => page.$eval(q, (el) => el.click());

(async () => {
  const t = await require('./fit').start(B);
  const own = '#hand .card, #tableau .slot > .card:last-child';
  for (const [lang, n] of process.env.ALL ? [['nl', 2], ['en', 3], ['nl', 5], ['en', 8], ['nl', 8]] : [['nl', 2], ['en', 8]]) {
    const run = async (scene, o) => { const s = `${lang} ${n}p ${scene}`; if (!process.env.ONLY || s.includes(process.env.ONLY)) await t.check(page, s, o); };
    let page = await t.open(lang, '#ABCDEF');
    await page.click('#btn-join'); // no name yet: shows a message
    await run('invite');
    await page.close();
    page = await t.open(lang);
    await run('home');
    await page.fill('#name', NAMES[0]); await page.click('#btn-create'); await page.waitForSelector('#lobby.on');
    const code = (await page.textContent('#lobby-code')).trim();
    const seats = [];
    for (let i = 1; i < n; i++) {
      if (i % 3 === 2) { await post('addbot', { room: code, token: seats[0].token }); rooms.get(code).game.players[i].name = NAMES[i]; }
      else seats.push(await post('join', { room: code, name: NAMES[i] }));
    }
    const room = rooms.get(code), g = room.game;
    const show = async (scene, change) => {
      change(); g.seq++; broadcast(room);
      await page.waitForTimeout(60);
      await run(scene, { own, still: ['.seats', '.felt', '.me'], table: `${lang}${n}`, fresh: /^(hand of 8|over)$/.test(scene) });
    };
    await page.waitForFunction((k) => document.querySelectorAll('#lobby-players > div').length === k, n);
    await run('lobby');
    await page.click('#btn-start'); await page.waitForSelector('#game.on');
    const me = g.players[0], others = g.players.slice(1);
    const blind = cards(4, 5, 6);
    await show('swap', () => { me.hand = cards(3, 10, 14); });
    await tap(page, '#hand .card'); await run('swap picked', { own });
    await show('waiting for the others', () => { me.ready = true; if (others[1]) others[1].ready = true; });
    const play = (o) => () => {
      Object.assign(g, { phase: 'play', turn: 0, burned: 0, burn: null, take: null, last: null, pile: cards(4, 9, 9, 12, 13, 13), deck: g.deck.slice(0, 9) });
      Object.assign(me, { ready: true, out: false, open: cards(10, 13, 14), blind, hand: [] });
      for (const p of others) Object.assign(p, { ready: true, out: false, open: cards(10, 12, 8), blind, hand: hand(3 + p.id * 2) });
      g.log.push({ k: 'blindMiss', name: NAMES[0], r: 12 });
      o();
    };
    for (const k of [1, 3, 8, 14, 22, 36, 54]) await show(`hand of ${k}`, play(() => { me.hand = hand(k); }));
    await tap(page, '#hand .card:nth-child(46)'); await run('hand of 54 picked', { own });
    await show('pile goes', play(() => { me.hand = hand(5); g.pile = []; g.burned = 14; }));
    // the burned pile, kept on the table until endShow()
    const burn = (...ranks) => { const pile = cards(...ranks); Object.assign(g, { pile: [], burned: 14, burn: { id: g.seq + 1, cards: pile, n: 14, ms: 1e6 } }); };
    await show('pile burns', play(() => { me.hand = hand(5); burn(4, 5, 9, 9, 9, 9); }));
    await page.evaluate(() => endShow());
    // a pile on its way to the last player, and to me
    const take = (p, flipped) => { const pile = g.pile; Object.assign(g, { pile: [], burned: 14, take: { id: g.seq + 1, by: p.id, cards: pile, flipped, n: 14, ms: 1e6 } }); };
    await show('pile taken', play(() => { me.hand = hand(5); others[others.length - 1].hand = hand(20); take(others[others.length - 1], 12); }));
    await page.evaluate(() => endShow());
    await show('pile taken by me', play(() => { me.hand = hand(5); take(me, null); }));
    await page.evaluate(() => endShow());
    await show('pick up', play(() => { me.hand = cards(4, 5, 6); g.log.push({ k: 'burnFour', r: 12 }); }));
    await show('seven', play(() => { me.hand = cards(4, 5, 6, 8); g.pile = cards(7); g.deck = []; }));
    await tap(page, '#hand .card:nth-child(4)'); await run('refused', { own });
    await show('their turn', play(() => { me.hand = cards(4, 5, 6); g.turn = 1; }));
    await show('jump in', play(() => { me.hand = cards(4, 13, 13); g.turn = n > 3 ? 3 : 1; }));
    await show('table cards', play(() => { g.deck = []; }));
    await show('blind cards', play(() => { g.deck = []; me.open = []; }));
    await show('last blind card', play(() => { g.deck = []; me.open = []; me.blind = cards(5); g.pile = cards(14); }));
    await show('some out', play(() => { me.hand = cards(4, 13, 13); others.slice(1).forEach((p, i) => { if (i < 4) Object.assign(p, { out: true, place: i + 1, hand: [], open: [], blind: [] }); }); }));
    if (n > 2) await show('watching', play(() => { Object.assign(me, { out: true, place: 1, open: [], blind: [] }); g.turn = 1; }));
    const over = (loser) => play(() => {
      g.phase = 'over'; g.loserId = g.players[loser].id; let place = 1;
      for (const p of g.players) if (p.id !== g.loserId) Object.assign(p, { out: true, place: place++, hand: [], open: [], blind: [] });
    });
    await show('last card', () => { over(1)(); g.last = { id: g.seq + 1, ms: 1e6 }; });
    await page.evaluate(() => endShow());
    await show('I lost', () => { over(0)(); me.hand = hand(30); });
    await show('over', over(1));
    await page.click('#game [data-rules]'); await run('rules');
    await page.click('#rules-close');
    await page.close();
  }
  await t.done();
})().catch((e) => { console.error(e); process.exit(1); });
