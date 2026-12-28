// Screenshots of every screen, in both languages, phone and desktop, against
// a local server with a rigged mid-game table.
//   PW=<playwright-core> OUT=<dir> node test/shots.js <chromium executable>
'use strict';
process.env.PORT = '18097';
const { chromium } = require(process.env.PW || 'playwright-core');
const { rooms, broadcast } = require('../server');
const B = 'http://127.0.0.1:18097';
const OUT = process.env.OUT || '.';
const post = (p, b) => fetch(B + '/api/' + p, { method: 'POST', body: JSON.stringify(b) }).then((r) => r.json());
(async () => {
  const browser = await chromium.launch({ executablePath: process.argv[2], headless: true });
  const errors = [];
  for (const [lang, w, h] of [['nl', 390, 844], ['en', 390, 844], ['en', 1280, 900]]) {
    const tag = `${lang}-${w}`;
    const ctx = await browser.newContext({ locale: lang === 'nl' ? 'nl-NL' : 'en-US', viewport: { width: w, height: h }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(B + '/');
    await page.screenshot({ path: `${OUT}/${tag}-1-home.png` });
    await page.fill('#name', 'Ann'); await page.click('#btn-create');
    await page.waitForSelector('#lobby.on');
    const code = (await page.textContent('#lobby-code')).trim();
    const ben = await post('join', { room: code, name: 'Ben' });
    const sam = await post('join', { room: code, name: 'Sam' });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/${tag}-2-lobby.png` });
    await page.click('#btn-start'); await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/${tag}-3-swap.png` });
    for (const t of [ben.token, sam.token]) await post('act', { room: code, token: t, type: 'ready' });
    await page.click('#buttons button'); await page.waitForTimeout(300);
    const room = rooms.get(code), g = room.game;
    let id = 500; const c = (r, s) => ({ id: id++, r, s });
    g.turn = 0;
    g.pile = [c(4, 'C'), c(9, 'H'), c(12, 'S'), c(13, 'D'), c(3, 'C'), c(7, 'H')];
    g.players[0].hand = [c(2, 'S'), c(5, 'D'), c(6, 'C'), c(6, 'H'), c(11, 'S'), c(12, 'H'), c(13, 'C'), c(14, 'D'), c(10, 'C')];
    g.players[1].open = [c(14, 'S'), c(8, 'D')];
    g.burned = 7;
    broadcast(room); await page.waitForTimeout(500);
    const edge = { position: { x: 8, y: 20 } }; // the next card covers the rest
    await page.click('#hand .card >> nth=2', edge); await page.click('#hand .card >> nth=3', edge);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/${tag}-4-play.png` });
    await page.click('#hand .card >> nth=7', edge); await page.waitForTimeout(250); // refused: ace on a 7
    await page.screenshot({ path: `${OUT}/${tag}-5-refuse.png` });
    g.phase = 'over'; g.loserId = g.players[1].id;
    g.players[0].out = true; g.players[0].place = 1; g.players[2].out = true; g.players[2].place = 2;
    broadcast(room); await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/${tag}-6-over.png` });
    await page.click('#game [data-rules]'); await page.waitForTimeout(200);
    await page.screenshot({ path: `${OUT}/${tag}-7-rules.png` });
    await ctx.close();
  }
  console.log('errors:', errors);
  await browser.close(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
