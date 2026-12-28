// Browser test: a burned pile stays on everyone's table for a moment (BURN_MS in
// game.js) before it goes, against a local server with rigged cards.
//   PW=<playwright-core> node test/ui-burn.js <chromium executable>
//   OUT=<dir> to save pictures
'use strict';
process.env.PORT = '18095';
const { chromium } = require(process.env.PW || 'playwright-core');
const { rooms, broadcast } = require('../server');
const B = 'http://127.0.0.1:18095';
const post = (p, b) => fetch(B + '/api/' + p, { method: 'POST', body: JSON.stringify(b) }).then((r) => r.json());
const ok = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('ok:', m); };
let id = 900;
const cards = (...ranks) => ranks.map((r, i) => ({ id: id++, r, s: 'SHDC'[i % 4] }));

(async () => {
  const browser = await chromium.launch({ executablePath: process.argv[2], headless: true });
  const errors = [];
  const open = async (hash = '') => {
    const page = await (await browser.newContext({ locale: 'en-US', viewport: { width: 390, height: 664 } })).newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    // Note every change of the table: which ranks lie on the pile, and whether the result shows.
    await page.addInitScript(() => addEventListener('DOMContentLoaded', () => {
      window.seen = [];
      new MutationObserver(() => {
        const what = [...document.querySelectorAll('#pile .card .tl b')].map((b) => b.textContent).join(' ') + (document.querySelector('#felt.over') ? 'over' : '');
        if (!seen.length || seen[seen.length - 1].what !== what) seen.push({ what, at: performance.now() });
      }).observe(document.getElementById('game'), { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
    }));
    await page.goto(B + '/' + hash);
    return page;
  };
  const ann = await open();
  await ann.fill('#name', 'Ann'); await ann.click('#btn-create'); await ann.waitForSelector('#lobby.on');
  const code = (await ann.textContent('#lobby-code')).trim();
  const ben = await open('#' + code);
  await ben.fill('#name', 'Ben'); await ben.click('#btn-join'); await ben.waitForSelector('#lobby.on');
  await ann.click('#btn-addbot'); await ann.waitForSelector('[data-remove]');
  await ann.click('#btn-start');
  for (const p of [ann, ben]) await p.click('#buttons button:has-text("Ready")');
  const room = rooms.get(code), g = room.game;
  while (g.phase !== 'play') await ann.waitForTimeout(50);

  const deal = async (turn, pile, ...hands) => {
    Object.assign(g, { phase: 'play', turn, pile: cards(...pile), burn: null, take: null, last: null, burned: 0, deck: [], loserId: null });
    g.players.forEach((p, i) => Object.assign(p, { hand: cards(...hands[i]), open: cards(12, 13, 14), blind: cards(4, 5, 6), out: false, place: 0 }));
    g.seq++; broadcast(room);
    const last = g.pile[g.pile.length - 1].r;
    for (const p of [ann, ben]) {
      await p.waitForFunction((r) => document.querySelector('#pile .card:last-child b')?.textContent === String(r), last);
      await p.evaluate(() => { seen.splice(0, seen.length - 1); });
    }
  };
  const play = async (page, rank, n) => {
    await page.$$eval('#hand .card', (els, [r, k]) => {
      const ids = els.map((el, i) => (el.querySelector('b').textContent === r ? i : -1)).filter((i) => i >= 0).slice(0, k);
      for (const i of ids) document.querySelectorAll('#hand .card')[i].click();
    }, [String(rank), n]);
    await page.click('#buttons button:has-text("Play")');
  };
  /** The pile that `what` describes was seen, for how long, and what came next. */
  const saw = async (page, what, next) => {
    await page.waitForFunction(([w, n]) => { const i = seen.findIndex((x) => x.what === w); return i >= 0 && seen[i + 1]?.what === n; }, [what, next], { timeout: 9000 })
      .catch(async () => { throw new Error(`FAIL: no "${what}" then "${next}" in ${JSON.stringify(await page.evaluate(() => seen))}`); });
    return page.evaluate((w) => { const i = seen.findIndex((x) => x.what === w); return Math.round(seen[i + 1].at - seen[i].at); }, what);
  };
  const long = (ms) => ms > 1350 && ms < 1950;
  const shot = async (name) => { if (process.env.OUT) { await ben.waitForTimeout(400); await ben.screenshot({ path: `${process.env.OUT}/${name}.png` }); } };

  await deal(0, [5, 9], [4, 6, 10], [4, 5, 6], [4, 5, 6]);
  await play(ann, 10, 1);
  ok(g.pile.length === 0 && g.turn === 0, 'a person plays a 10: in the game the pile is gone and they play again');
  await shot('person-10');
  for (const [n, p] of [['their own', ann], ["another's", ben]]) { const ms = await saw(p, '5 9 10', ''); ok(long(ms), `the 10 stays on ${n} table (${ms} ms)`); }

  await deal(0, [5, 9, 9], [4, 9, 9], [4, 5, 6], [4, 5, 6]);
  await play(ann, 9, 2);
  await shot('person-four');
  for (const [n, p] of [['their own', ann], ["another's", ben]]) { const ms = await saw(p, '5 9 9 9 9', ''); ok(long(ms), `four of a kind stay on ${n} table (${ms} ms)`); }

  await deal(2, [4, 5, 8, 9], [4, 5, 6], [4, 5, 6], [4, 10]);
  await shot('before'); // the bot thinks for at least 1.6 s
  let ms = await saw(ben, '4 5 8 9 10', ''); ok(long(ms), `a bot's 10 stays (${ms} ms)`);
  ms = await saw(ben, '', '4'); ok(true, `and the bot plays on after the pile has gone (${ms} ms)`);

  await deal(2, [5, 9, 9], [4, 5, 6], [4, 5, 6], [4, 9, 9]);
  ms = await saw(ann, '5 9 9 9 9', ''); ok(long(ms), `a bot's four of a kind stay (${ms} ms)`);

  await deal(0, [5, 9], [4, 6, 10], [4, 5, 6], [4, 5, 6]);
  await play(ann, 10, 1); await ann.waitForFunction(() => seen.some((x) => x.what === '5 9 10'));
  await play(ann, 4, 1);
  await ann.waitForFunction(() => seen[seen.length - 1].what === '4', null, { timeout: 1000 });
  ok(await ben.evaluate(() => seen[seen.length - 1].what) === '5 9 10', 'playing on at once: the player sees the new card, the others still see the 10');
  ms = await saw(ben, '5 9 10', '4'); ok(long(ms), `and then the new card (${ms} ms)`);

  // two burns right after each other: the others see both
  await deal(0, [5, 9], [4, 10, 10], [4, 5, 6], [4, 5, 6]);
  for (let i = 0; i < 2; i++) { await play(ann, 10, 1); await ann.waitForFunction((k) => document.querySelectorAll('#hand .card').length === k, 2 - i); }
  ms = await saw(ben, '5 9 10', '10'); const second = await saw(ben, '10', '');
  ok(long(ms) && long(second), `two burns in a row are both seen (${ms} and ${second} ms)`);

  // a connection that drops and comes back meanwhile does not start it again
  await deal(0, [5, 9], [4, 6, 10], [4, 5, 6], [4, 5, 6]);
  await play(ann, 10, 1); await ben.waitForFunction(() => seen.some((x) => x.what === '5 9 10'));
  await ben.evaluate(() => connect());
  ms = await saw(ben, '5 9 10', ''); ok(long(ms), `reconnecting meanwhile changes nothing (${ms} ms)`);
  await ben.evaluate(() => connect()); await ben.waitForTimeout(300);
  ok(await ben.evaluate(() => seen[seen.length - 1].what) === '', 'reconnecting later does not show it again');
  await ben.reload(); await ben.waitForSelector('#game.on'); await ben.waitForTimeout(300);
  ok(await ben.evaluate(() => !document.querySelector('#pile .card')), 'nor does opening the page later');

  await deal(0, [5, 9], [10], [4, 5, 6], [4, 5, 6]);
  Object.assign(g.players[0], { open: [], blind: [] }); Object.assign(g.players[2], { out: true, place: 1, hand: [], open: [], blind: [] });
  g.seq++; broadcast(room);
  await play(ann, 10, 1);
  await shot('last-10');
  ms = await saw(ben, '5 9 10', 'over'); ok(g.phase === 'over' && long(ms), `the 10 that ends the round stays, then the result (${ms} ms)`);
  await shot('result');


  // The last card of a round without a burn: played by a person, by a bot, and turned over by a bot.
  const nobody = { hand: [], open: [], blind: [] }, out = (i) => Object.assign(g.players[i], { ...nobody, out: true, place: 1 });
  await deal(0, [5, 9], [13], [4, 5, 6], [4, 5, 6]);
  Object.assign(g.players[0], { open: [], blind: [] }); out(2); g.seq++; broadcast(room);
  await play(ann, 'K', 1);
  await shot('last-card');
  const last = (t) => t > 1850 && t < 2450;
  for (const [n, p] of [['their own', ann], ["another's", ben]]) { const t = await saw(p, '5 9 K', '5 9 Kover'); ok(g.phase === 'over' && last(t), `a person's last card stays on ${n} table, then the result (${t} ms)`); }
  await ben.reload(); await ben.waitForSelector('#game.on'); await ben.waitForTimeout(200);
  ok(await ben.evaluate(() => !!document.querySelector('#felt.over')), 'opening the page later shows the result at once');
  for (const [what, own, card] of [["a bot's last card", { hand: cards(12), open: [], blind: [] }, 'Q'], ["a bot's last face-down card", { ...nobody, blind: cards(14) }, 'A']]) {
    await deal(2, [5, 9], [4, 5, 6], [4, 5, 6], [4, 5, 6]);
    Object.assign(g.players[2], own); out(1); g.seq++; broadcast(room);
    for (const [n, p] of [['the loser', ann], ['who is out', ben]]) { const t = await saw(p, `5 9 ${card}`, `5 9 ${card}over`); ok(last(t), `${what} stays, for ${n} (${t} ms)`); }
  }
  await deal(2, [5, 9], [4, 5, 6], [4, 5, 6], [4, 5, 6]);
  Object.assign(g.players[2], { hand: cards(10), open: [], blind: [] }); out(1); g.seq++; broadcast(room);
  ms = await saw(ann, '5 9 10', 'over'); ok(long(ms), `a bot's last card that burns the pile stays (${ms} ms)`);

  // who is out while the others play on: the last card lies on the pile like any other
  await deal(0, [5, 9], [13], [4, 5, 6], [4, 5, 6]);
  Object.assign(g.players[0], { open: [], blind: [] }); g.seq++; broadcast(room);
  await play(ann, 'K', 1); await ann.waitForTimeout(1000);
  await shot('out');
  for (const p of [ann, ben]) ok(g.phase === 'play' && await p.evaluate(() => seen[seen.length - 1].what) === '5 9 K', 'out while the others play on: the last card stays on the pile');
  await deal(0, [5, 9], [10], [4, 5, 6], [4, 5, 6]);
  Object.assign(g.players[0], { open: [], blind: [] }); g.seq++; broadcast(room);
  await play(ann, 10, 1);
  for (const p of [ann, ben]) { const t = await saw(p, '5 9 10', ''); ok(long(t), `and one that burns the pile stays too (${t} ms)`); }

  ok(errors.length === 0, 'no page errors ' + JSON.stringify(errors));
  await browser.close(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
