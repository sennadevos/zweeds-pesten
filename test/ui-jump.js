// Browser test of jumping in, against a local server with a rigged pile.
//   node test/ui-jump.js <chromium-executable>   (needs playwright-core installed)
'use strict';
process.env.PORT = '18094';
const { chromium } = require(process.env.PW || 'playwright-core');
const { rooms, broadcast } = require('../server');
const B = 'http://127.0.0.1:18094';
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
  g.turn = 1;
  g.pile = [c(901, 5), c(902, 9, 'H'), c(903, 9, 'C')];
  g.players[0].hand = [c(904, 9, 'D'), c(905, 9, 'S'), c(906, 4)];
  broadcast(room);
  await page.waitForTimeout(500);
  ok((await page.textContent('#status')).includes('inspringen'), 'the page says you can jump in');
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await page.click('#hand .card[title="9 ruiten"]'); // one tap plays both 9s
  await page.waitForTimeout(500);
  ok(g.pile.length === 0 && g.players[g.turn].name === 'Tester', 'the pile is gone and it is the jumper\'s turn');
  ok((await page.textContent('#status')).includes('Jouw beurt'), 'the page says so');
  ok(errors.length === 0, 'no page errors ' + JSON.stringify(errors));
  await browser.close(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
