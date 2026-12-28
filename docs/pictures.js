// Makes the two pictures in the README: docs/screenshots.jpg (three phones,
// from a local server with a rigged table) and docs/bot.jpg (from bot.html),
// and public/share.jpg, the picture in link previews (the same table, larger).
//   PW=<playwright-core> node docs/pictures.js <chromium executable>
'use strict';
process.env.PORT = '18103';
process.env.BOT_SPEED = '100'; // the bot sits still for the picture
const path = require('path');
const { chromium } = require(process.env.PW || 'playwright-core');
const { rooms, broadcast } = require('../server');
const B = 'http://127.0.0.1:18103';
const W = 390, H = 760;
const post = (p, b) => fetch(B + '/api/' + p, { method: 'POST', body: JSON.stringify(b) }).then((r) => r.json());

let id = 500;
const RANKS = { J: 11, Q: 12, K: 13, A: 14 };
/** cards('10C AS') -> two cards */
const cards = (s) => s.split(' ').map((c) => ({ id: id++, r: RANKS[c.slice(0, -1)] || Number(c.slice(0, -1)), s: c.slice(-1) }));

(async () => {
  const browser = await chromium.launch({ executablePath: process.argv[2], headless: true });
  const shots = [];
  const phone = async (locale) => {
    const page = await (await browser.newContext({ locale, viewport: { width: W, height: H }, deviceScaleFactor: 2 })).newPage();
    await page.goto(B + '/');
    return page;
  };
  const shoot = async (page) => {
    await page.waitForTimeout(500);
    shots.push((await page.screenshot()).toString('base64'));
  };
  /** Ann (this page), Ben and a bot, dealt. */
  const table = async (locale) => {
    const page = await phone(locale);
    await page.fill('#name', 'Ann'); await page.click('#btn-create');
    await page.waitForSelector('#lobby.on');
    const code = (await page.textContent('#lobby-code')).trim();
    const ben = await post('join', { room: code, name: 'Ben' });
    await fetch(`${B}/api/events?room=${code}&token=${ben.token}`); // Ben is online
    await page.click('#btn-addbot'); await page.waitForTimeout(200);
    rooms.get(code).game.players[2].name = 'Bot Bram'; // bots get a random name
    await page.click('#btn-start'); await page.waitForSelector('#game.on');
    const room = rooms.get(code), g = room.game;
    g.players[1].open = cards('AS 8D QC'); g.players[2].open = cards('10D 4S JD');
    return { page, room, g };
  };

  await shoot(await phone('en-US'));

  const play = await table('en-US');
  const [ann] = play.g.players;
  ann.open = cards('KD 9S 8H');
  ann.hand = cards('2S 6C 6H JS QH KC AD 10C');
  Object.assign(play.g, {
    phase: 'play', turn: 0, seq: play.g.seq + 1, burned: 6,
    pile: cards('4C 5H 5S 3C 7H'), deck: play.g.deck.slice(0, 9),
    log: [
      { k: 'picksUp', name: 'Ann', n: 6 }, { k: 'plays', name: 'Ben', n: 1, r: 4 }, { k: 'plays', name: 'Bot Bram', n: 1, r: 5 },
      { k: 'plays', name: 'Ann', n: 1, r: 5 }, { k: 'plays', name: 'Ben', n: 1, r: 3 }, { k: 'plays', name: 'Bot Bram', n: 1, r: 7 },
    ],
  });
  broadcast(play.room); await play.page.waitForTimeout(500);
  const edge = { position: { x: 10, y: 24 } }; // the next card covers the rest
  await play.page.click('#hand .card >> nth=1', edge); await play.page.click('#hand .card >> nth=2', edge);
  await shoot(play.page);

  // The share picture is often shown 300 px wide, so: only the name, the piles and the hand.
  await play.page.setViewportSize({ width: 1200, height: 630 });
  await play.page.waitForTimeout(500);
  await play.page.evaluate(() => {
    const take = (sel) => document.querySelector(sel).cloneNode(true);
    const parts = ['.topbar .brand', '#deck', '#pile', '#hint', '#hand'].map(take);
    parts[4].querySelectorAll('.card').forEach((el, i) => { el.style.setProperty('--cw', '190px'); el.style.left = i * 140.3 + 'px'; el.style.top = el.classList.contains('sel') ? '-44px' : 0; });
    document.body.replaceChildren(...parts);
  });
  await play.page.addStyleTag({ content: `
    .brand { position: absolute; left: 56px; top: 70px; font-size: 92px; line-height: 1; white-space: nowrap; }
    .brand::after { content: "Shithead / Palace"; display: block; margin-top: 26px; font: 600 50px system-ui, sans-serif; color: var(--muted); }
    #deck, #pile { position: absolute; top: 40px; --cw: 120px; } #deck { left: 827px; } #pile { left: 975px; }
    #hint { position: absolute; left: 800px; right: 13px; top: 226px; margin: 0; height: 54px; } #hint span { font-size: 30px; padding: 6px 22px; }
    #hand { position: absolute; left: 14px; right: 0; top: 332px; height: auto; margin: 0; padding: 0; --cw: 190px; } #hand .card { transform: none; }` });
  await play.page.waitForTimeout(500);
  await play.page.screenshot({ path: path.join(__dirname, '../public/share.jpg'), type: 'jpeg', quality: 84, scale: 'css' });

  const swap = await table('nl-NL');
  swap.g.players[0].open = cards('5D 7D 10S'); swap.g.players[0].hand = cards('4H 6S AC');
  swap.g.seq++;
  broadcast(swap.room);
  await shoot(swap.page);

  const page = await (await browser.newContext({ viewport: { width: 1290, height: H + 60 }, deviceScaleFactor: 1.35 })).newPage();
  await page.setContent(`<style>
    body { margin: 0; height: 100vh; display: flex; justify-content: center; align-items: center; gap: 30px; background: #082a18; }
    img { width: ${W}px; height: ${H}px; border-radius: 26px; box-shadow: 0 0 0 1px rgba(255,255,255,.14), 0 8px 24px rgba(0,0,0,.5); }
  </style>${shots.map((s) => `<img src="data:image/png;base64,${s}">`).join('')}`);
  await page.screenshot({ path: path.join(__dirname, 'screenshots.jpg'), type: 'jpeg', quality: 84 });

  const bot = await (await browser.newContext({ viewport: { width: 1000, height: 600 }, deviceScaleFactor: 1.6 })).newPage();
  await bot.goto('file://' + path.join(__dirname, 'bot.html'));
  await bot.screenshot({ path: path.join(__dirname, 'bot.jpg'), type: 'jpeg', quality: 84, fullPage: true });
  await browser.close(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
