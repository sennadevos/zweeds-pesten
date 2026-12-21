// Browser test: joining from the start screen with only a code, typed in
// lowercase or pasted as a whole link; new codes are 6 letters.
//   PW=<playwright-core> node test/ui-join-code.js <chromium executable>
'use strict';
process.env.PORT = '18101';
const { chromium } = require(process.env.PW || 'playwright-core');
require('../server');
const B = 'http://127.0.0.1:18101';
const ok = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('ok:', m); };
const post = (p, b) => fetch(B + '/api/' + p, { method: 'POST', body: JSON.stringify(b) }).then((r) => r.json());
(async () => {
  const browser = await chromium.launch({ executablePath: process.argv[2], headless: true });
  const errors = [];
  for (const [how, make] of [['lowercase code', (c) => c.toLowerCase()], ['pasted link', (c) => `https://example.com/#${c}`]]) {
    const { room } = await post('create', { name: 'Host' });
    ok(/^[A-Z]{6}$/.test(room), `6-letter code ${room}`);
    const page = await (await browser.newContext({ locale: 'nl-NL', viewport: { width: 390, height: 844 } })).newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(B + '/');
    await page.fill('#name', 'Ben');
    await page.fill('#code', make(room));
    await page.click('#btn-join-code');
    await page.waitForSelector('#lobby.on', { timeout: 5000 });
    ok((await page.textContent('#lobby-players')).includes('Host'), `joined via ${how}`);
    if (how === 'lowercase code' && process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  }
  const page = await (await browser.newContext({ locale: 'en-US' })).newPage();
  await page.goto(B + '/'); await page.fill('#name', 'X'); await page.fill('#code', 'zzzzzz'); await page.click('#btn-join-code');
  await page.waitForTimeout(500);
  ok((await page.textContent('#home-err')).includes("doesn't exist"), 'unknown code refused: ' + await page.textContent('#home-err'));
  ok(errors.length === 0, 'no page errors');
  await browser.close(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
