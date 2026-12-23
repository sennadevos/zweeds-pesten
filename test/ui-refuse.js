// Browser test: an unplayable card is not greyed out, and tapping it is refused with a reason.
//   PW=<playwright-core> node test/ui-refuse.js <chromium executable>
'use strict';
process.env.PORT = '18095';
const { chromium } = require(process.env.PW || 'playwright-core');
const { rooms, broadcast } = require('../server');
const B = 'http://127.0.0.1:18095';
const post = (p, b) => fetch(B + '/api/' + p, { method: 'POST', body: JSON.stringify(b) }).then((r) => r.json());
const ok = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('ok:', m); };
(async () => {
  const browser = await chromium.launch({ executablePath: process.argv[2], headless: true });
  const page = await (await browser.newContext({ locale: 'nl-NL', viewport: { width: 390, height: 844 } })).newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(B + '/');
  await page.fill('#name', 'Tester'); await page.click('#btn-create');
  await page.waitForSelector('#lobby.on');
  const code = (await page.textContent('#lobby-code')).trim();
  const bot = await post('join', { room: code, name: 'Bot' });
  await post('act', { room: code, token: bot.token, type: 'start' });
  await page.click('#buttons button:has-text("Klaar")');
  await post('act', { room: code, token: bot.token, type: 'ready' });
  const room = rooms.get(code), g = room.game;
  const c = (id, r, s = 'S') => ({ id, r, s });
  g.turn = 0; g.pile = [c(901, 7)];
  g.players[0].hand = [c(904, 9, 'D'), c(905, 5, 'S'), c(906, 13)];
  broadcast(room); await page.waitForTimeout(400);
  const brightness = await page.$$eval('#hand .card', (els) => els.map((e) => getComputedStyle(e).filter));
  await page.click('#hand .card[title="9 ruiten"]'); // not allowed on a 7
  const err = await page.textContent('#game-err');
  const sel = await page.$$eval('#hand .card.sel', (els) => els.length);
  await page.click('#hand .card[title="5 schoppen"]'); // allowed
  const sel2 = await page.$$eval('#hand .card.sel', (els) => els.length);
  ok(brightness.every((f) => f === 'none'), 'no card is greyed out');
  ok(err.includes('een 9 mag niet') && sel === 0, 'refused: ' + err);
  ok(sel2 === 1, 'a card that fits can be selected');
  ok(errors.length === 0, 'no page errors ' + JSON.stringify(errors));
  await browser.close(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
