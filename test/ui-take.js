// Browser test: when someone takes the pile, everyone sees the cards go to that
// player (TAKE_MS in game.js), against a local server with rigged cards.
//   PW=<playwright-core> node test/ui-take.js <chromium executable>
//   OUT=<dir> to save pictures and videos (needs the ffmpeg of playwright)
'use strict';
process.env.PORT = '18096';
const { chromium } = require(process.env.PW || 'playwright-core');
const { rooms, broadcast } = require('../server');
const B = 'http://127.0.0.1:18096', OUT = process.env.OUT;
const ok = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('ok:', m); };
let id = 900;
const cards = (...ranks) => ranks.map((r, i) => ({ id: id++, r, s: 'SHDC'[i % 4] }));

(async () => {
  const browser = await chromium.launch({ executablePath: process.argv[2], headless: true });
  const errors = [], contexts = [];
  const open = async (size, hash = '', more = {}) => {
    const context = await browser.newContext({ locale: 'en-US', viewport: size, ...(OUT && { recordVideo: { dir: OUT, size } }), ...more });
    contexts.push(context);
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    // In every frame: what is on the table, and where the first flying card is.
    await page.addInitScript(() => {
      window.seen = [];
      const look = () => {
        const q = (s) => document.querySelector(s), text = (s) => q(s)?.textContent || '';
        if (q('#game.on')) {
          const fly = [...document.querySelectorAll('#fly .card')], r = fly[0]?.getBoundingClientRect();
          const plus = q('#fly .plus'), p = plus?.getBoundingClientRect();
          seen.push({ at: performance.now(), n: fly.length, x: r && r.left + r.width / 2, y: r && r.top + r.height / 2,
            last: fly.length ? fly[fly.length - 1].textContent : '', plus: p && p.width ? plus.textContent : '', px: p && p.left + p.width / 2, py: p && p.top + p.height / 2,
            hint: text('#hint'), slot: text('#pile .slot-empty'), pile: document.querySelectorAll('#pile .card').length,
            flame: !!q('.flame'), hand: document.querySelectorAll('#hand .card').length, over: document.documentElement.scrollHeight > innerHeight });
        }
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await page.goto(B + '/' + hash);
    return page;
  };
  const phone = { width: 390, height: 664 }, laptop = { width: 1280, height: 600 };
  const ann = await open(phone);
  await ann.fill('#name', 'Ann'); await ann.click('#btn-create'); await ann.waitForSelector('#lobby.on');
  const code = (await ann.textContent('#lobby-code')).trim();
  const join = async (name, ...how) => { const p = await open(...how); await p.fill('#name', name); await p.click('#btn-join'); await p.waitForSelector('#lobby.on'); return p; };
  const ben = await join('Ben', laptop, '#' + code), cas = await join('Cas', phone, '#' + code, { reducedMotion: 'reduce' });
  const pages = [ann, ben, cas];
  for (let i = 0; i < 5; i++) await ann.click('#btn-addbot'); // 8 players
  await ann.waitForFunction(() => document.querySelectorAll('[data-remove]').length === 5);
  await ann.click('#btn-start');
  for (const p of pages) await p.click('#buttons button:has-text("Ready")');
  const room = rooms.get(code), g = room.game;
  while (g.phase !== 'play') await ann.waitForTimeout(50);

  /** Rigs the table: `turn` plays next; `own` replaces what that player has. */
  const deal = async (turn, pile, own) => {
    Object.assign(g, { phase: 'play', turn, pile: cards(...pile), burn: null, take: null, last: null, burned: 8, deck: [], loserId: null });
    g.players.forEach((p) => Object.assign(p, { hand: cards(4, 5, 6), open: cards(12, 13, 14), blind: cards(4, 5, 6), out: false, place: 0 }));
    Object.assign(g.players[turn], own);
    g.seq++; broadcast(room);
    for (const p of pages) {
      await p.waitForFunction((t) => [...document.querySelectorAll('#pile .card')].pop()?.title === t, await p.evaluate((c) => T('cardTitle', c), g.pile[g.pile.length - 1]));
      await p.evaluate(() => { seen.length = 0; });
    }
  };
  const blind = (r) => ({ hand: [], open: [], blind: cards(r, 5) });
  /** Waits until a page has shown the whole take, and gives its frames and the place of the taker. */
  const watch = async (page, who) => {
    await page.waitForFunction(() => seen.some((f) => f.n) && !seen[seen.length - 1].n, null, { timeout: 9000 });
    return page.evaluate((name) => {
      const all = seen.slice(), first = all.findIndex((f) => f.n), end = all.findIndex((f, i) => i > first && !f.n);
      const el = [...document.querySelectorAll('.seat')].find((s) => s.querySelector('.nm').textContent === name) || document.querySelector('#hand');
      const r = el.getBoundingClientRect();
      return { during: all.slice(first, end), after: all[end], ms: Math.round(all[end].at - all[first].at), x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, who);
  };
  const near = (x, y, s) => Math.hypot(x - s.x, y - s.y) < 12;
  const check = async (what, who, n, { ms = 1500, flipped = null, places = pages } = {}) => {
    for (const [i, page] of places.entries()) {
      const s = await watch(page, who), f = s.during, still = page === cas, where = `${what}, page of ${['Ann', 'Ben', 'Cas'][pages.indexOf(page)]}`;
      const fail = () => JSON.stringify({ ...s, during: [f[0], f[f.length - 1]] });
      ok(s.ms > ms - 150 && s.ms < ms + 450, `${where}: shown for ${s.ms} ms`);
      ok(f.every((x) => /take(s)? the pile/.test(x.hint) && !x.flame && !x.over), `${where}: says who takes it, no flame, no scrolling ${i ? '' : f[0].hint}`);
      ok(f[f.length - 1].plus === '+' + n && near(f[f.length - 1].px, f[f.length - 1].py, s), `${where}: +${n} at the player ` + (near(f[f.length - 1].px, f[f.length - 1].py, s) ? '' : fail()));
      ok(still ? Math.hypot(f[0].x - f[f.length - 1].x, f[0].y - f[f.length - 1].y) < 1 : near(f[f.length - 1].x, f[f.length - 1].y, s), `${where}: ${still ? 'with reduced motion the cards stay' : 'the cards end at the player'}`);
      if (flipped) ok(f[0].last.startsWith(flipped) && !/[♠♥♦♣]/.test(f[0].last), `${where}: the face-down card shows its rank and no suit`);
    }
  };
  const shots = async (name) => { if (OUT) for (const t of [150, 450, 350, 350]) { await ann.waitForTimeout(t); for (const [i, p] of pages.entries()) await p.screenshot({ path: `${OUT}/${name}-${i}-${Date.now() % 1e6}.png` }); } };

  await deal(0, [5, 9, 13]);
  await ann.click('#buttons button:has-text("pile")');
  await check('a person takes it', 'Ann', 3);
  let s = await watch(ann, 'Ann');
  ok(s.during.every((f) => f.hand === 3) && s.after.hand === 6, 'their own hand gets the cards when they have landed');
  ok(s.after.slot === 'taken', 'then the empty place says "taken", not "burned"');

  await deal(1, [5, 9, 13], blind(6));
  await ben.click('#tableau .card.tap');
  await check("a person's face-down card does not fit", 'Ben', 4, { ms: 2200, flipped: '6' });

  await deal(5, [4, 5, 6, 7, 8, 9, 13, 13]);
  await check('a bot takes it', g.players[5].name, 8);
  await deal(7, [5, 9, 13], blind(12));
  await check("a bot's face-down card does not fit", g.players[7].name, 4, { ms: 2200, flipped: 'Q' });

  // the next player plays on at once: they go on, the others see the take first
  await deal(0, [5, 9, 13]);
  await ann.click('#buttons button:has-text("pile")');
  await ben.waitForFunction(() => seen.some((f) => f.n));
  await ben.click('#hand .card'); ok(await ben.evaluate(() => seen[seen.length - 1].n) === 3, 'choosing a card does not stop it');
  await ben.click('#buttons button:has-text("Play")');
  await ben.waitForFunction(() => { const f = seen[seen.length - 1]; return !f.n && f.pile === 1; }, null, { timeout: 700 });
  await check('the next player plays on at once', 'Ann', 3, { places: [ann, cas] });
  await ann.waitForFunction(() => seen[seen.length - 1].pile === 1, null, { timeout: 1000 });
  ok(true, 'and then the new card');

  // a connection that drops, and a window that changes, meanwhile
  await deal(0, [5, 9, 13]);
  await ann.click('#buttons button:has-text("pile")');
  await ben.waitForFunction(() => seen.some((f) => f.n));
  await ben.evaluate(() => connect()); await ben.setViewportSize({ width: 1100, height: 640 });
  await check('reconnecting and resizing meanwhile', 'Ann', 3, { places: [ben] });
  await ben.evaluate(() => { seen.length = 0; connect(); }); await ben.waitForTimeout(300);
  ok(await ben.evaluate(() => seen.every((f) => !f.n)), 'reconnecting later does not show it again');
  await ben.reload(); await ben.waitForSelector('#game.on'); await ben.waitForTimeout(300);
  ok(await ben.evaluate(() => seen.every((f) => !f.n)), 'nor does opening the page later');

  if (OUT) {
    await deal(0, [5, 9, 13]); await ann.click('#buttons button:has-text("pile")'); await shots('person');
    await deal(0, [5, 9, 13], blind(6)); await ann.click('#tableau .card.tap'); await shots('flip');
  }
  ok(errors.length === 0, 'no page errors ' + JSON.stringify(errors));
  for (const c of contexts) await c.close(); // saves the videos
  await browser.close(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
