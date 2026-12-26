// Browser test: the old address sends players on to the game under a path, with
// their seat, name and settings, and the game takes in nothing it should not.
//   PW=<playwright-core> node test/ui-moved.js <chromium executable>
'use strict';
process.env.PORT = '18110';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require(process.env.PW || 'playwright-core');
require('../server');
const GAME = 'http://127.0.0.1:18110', NEW = 'http://127.0.0.1:18111/game/', OLD = 'http://localhost:18112/';
const ok = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('ok:', m); };
const post = (p, b) => fetch(GAME + '/api/' + p, { method: 'POST', body: JSON.stringify(b) }).then((r) => r.json());

const asked = []; // every address the browser asked for
/** Passes a request on to the game with `strip` taken off, as a reverse proxy does. */
const proxy = (strip) => (req, res) => {
  asked.push(req.url);
  if (!req.url.startsWith(strip)) { res.writeHead(404); return res.end(); }
  const up = http.request(GAME + '/' + req.url.slice(strip.length), { method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  up.on('error', () => res.destroy()); res.on('close', () => up.destroy()); req.pipe(up);
};
http.createServer(proxy('/game/')).listen(18111);
http.createServer((req, res) => {
  if (req.url !== '/') return proxy('/')(req, res);
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end(fs.readFileSync(path.join(__dirname, '../public/moved.html'), 'utf8').replace(/(<a href=")[^"]+/, '$1' + NEW));
}).listen(18112);

(async () => {
  const browser = await chromium.launch({ executablePath: process.argv[2], headless: true });
  const errors = [];
  /** A new browser with this in the storage of the old and the new address. */
  const open = async (old, at = {}) => {
    const context = await browser.newContext({ locale: 'en-US', viewport: { width: 390, height: 844 } });
    const page = await context.newPage(); page.on('pageerror', (e) => errors.push(e.message));
    for (const [url, items] of [[OLD, old], [NEW, at]]) {
      await page.goto(url + 'share.jpg');
      await page.evaluate((o) => { for (const k in o) localStorage.setItem(k, o[k]); }, items);
    }
    return page;
  };
  const storage = (page) => page.evaluate(() => ({ ...localStorage }));
  const { room, token } = await post('create', { name: 'Host' });
  const other = await post('join', { room, name: 'Other' });
  const seats = Object.fromEntries(['AAAAAA', 'BBBBBB'].map((c) => ['zp:' + c, 'ab'.repeat(16)]));

  let page = await open({});
  await page.goto(OLD + '#' + room); await page.waitForURL(NEW + '#' + room);
  ok(await page.isVisible('#btn-join') && (await page.textContent('#btn-join')).includes(room), 'an invite without a seat opens the invite');
  await page.goto(OLD); await page.waitForURL(NEW); await page.waitForSelector('#home.on');
  ok(true, 'the bare address opens the start screen');

  const old = { ...seats, ['zp:' + room]: token, 'zp:name': 'Zoë & <Co>', 'zp:lang': 'nl', 'zp:bots': '4', other: 'x' };
  page = await open(old);
  await page.goto(OLD + '#' + room); await page.waitForURL(NEW + '#' + room); await page.waitForSelector('#lobby.on');
  ok((await page.evaluate(() => state.players.find((p) => p.id === state.me).name)) === 'Host', 'the player has the same seat');
  const { other: _, ...ours } = old;
  ok(JSON.stringify(Object.entries(await storage(page)).sort()) === JSON.stringify(Object.entries(ours).sort()), 'all seats, the name and the settings came along, and nothing else');
  ok(await page.evaluate(() => document.documentElement.lang) === 'nl', 'the language came along');
  await page.goto(OLD + 'share.jpg');
  ok(JSON.stringify(Object.entries(await storage(page)).sort()) === JSON.stringify(Object.entries(old).sort()), 'the old address keeps its copy');

  page = await open(old, { ['zp:' + room]: other.token, 'zp:name': 'New', 'zp:lang': 'en' });
  await page.goto(OLD + '#' + room); await page.waitForURL(NEW + '#' + room); await page.waitForSelector('#lobby.on');
  let s = await storage(page);
  ok(s['zp:' + room] === other.token && s['zp:name'] === 'New' && s['zp:lang'] === 'en' && s['zp:bots'] === '4', 'what the new address already has stays');
  // the same link in a page that is already open
  await page.evaluate((h) => { location.hash = h; }, room + '&seat=CCCCCC.' + 'cd'.repeat(16)); await page.waitForURL(NEW + '#' + room);
  ok((await storage(page))['zp:CCCCCC'] === 'cd'.repeat(16) && await page.isVisible('#lobby'), 'taken in without a reload too');

  page = await open({ 'zp:name': 'x'.repeat(50), 'zp:lang': 'fr', 'zp:bots': '99', ['zp:' + room]: 'nope' });
  await page.goto(OLD + '#' + room); await page.waitForURL(NEW + '#' + room); await page.waitForSelector('#home.on');
  ok(Object.keys(await storage(page)).length === 0, 'broken values stay behind');
  for (const junk of ['&seat=name.' + token, '&seat=' + room, '&seat=..&seat=&seat=' + room + '.<b>', '&name=%00%E0%A4%A&lang[]=nl&__proto__=1', '&&&=', '<img src=x>&token=' + token + '&zp:name=a&mm:name=a']) {
    await page.goto('about:blank'); await page.goto(NEW + '#' + junk); await page.waitForURL(NEW); await page.waitForSelector('#home.on');
  }
  s = await storage(page); delete s['zp:name'];
  ok(Object.keys(s).length === 0, 'junk in the link is not kept: ' + JSON.stringify(s));

  page = await open({}, { 'games:lang': 'nl' });
  await page.goto(NEW); ok(await page.textContent('.all-games') === '‹ Alle spellen', 'the language of the page with all games counts');
  await page.click('#home [data-lang] button:has-text("EN")'); await page.reload();
  ok(await page.textContent('.all-games') === '‹ All games', 'the language chosen in the game goes first');

  ok(!asked.some((u) => /seat|name=/.test(u)), 'no server saw what was sent along');
  ok(errors.length === 0, 'no page errors ' + JSON.stringify(errors));
  await browser.close(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
