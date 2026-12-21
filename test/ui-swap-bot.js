// Browser test: "play against a bot" from the start screen, swapping before
// the start, the bot playing by itself, the language switch, and a few turns
// played by tapping cards.
//   PW=<playwright-core> node test/ui-swap-bot.js <chromium executable>
'use strict';
process.env.PORT = '18099';
process.env.BOT_SPEED = '0.2';
const { chromium } = require(process.env.PW || 'playwright-core');
require('../server');
const B = 'http://127.0.0.1:18099';
const ok = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('ok:', m); };
(async () => {
  const browser = await chromium.launch({ executablePath: process.argv[2], headless: true });
  const page = await (await browser.newContext({ locale: 'nl-NL', viewport: { width: 390, height: 844 } })).newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(B + '/');
  await page.fill('#name', 'Tester');
  await page.click('#btn-bot');
  await page.waitForSelector('#game.on');
  await page.waitForFunction(() => state && state.phase === 'swap');
  ok((await page.textContent('#seats')).includes('Bot Bram'), 'a bot joined');

  // swap: a hand card and a table card change places
  const titles = () => page.$$eval('#tableau .card.up', (els) => els.map((e) => e.title).sort().join(','));
  const before = await titles();
  const handCard = await page.$eval('#hand .card', (e) => e.title);
  await page.click('#hand .card >> nth=0');
  ok(await page.$('#hand .card.sel'), 'tapped hand card stays selected');
  await page.click('#tableau .card.up >> nth=0');
  await page.waitForFunction((b) => [...document.querySelectorAll('#tableau .card.up')].map((e) => e.title).sort().join(',') !== b, before);
  ok((await titles()).includes(handCard), 'swapped onto the table: ' + handCard);

  // language switch
  await page.click('#game [data-lang] button:has-text("EN")');
  ok((await page.textContent('#buttons')).includes('Ready'), 'switched to English');
  await page.click('#buttons button:has-text("Ready")');
  await page.waitForFunction(() => state.phase === 'play');
  ok(true, 'bot got ready by itself, game started');

  // play some turns by tapping; the bot answers by itself
  let turns = 0;
  for (let i = 0; i < 400 && turns < 6; i++) {
    const s = await page.evaluate(() => state);
    if (s.phase !== 'play') break;
    if (s.turn !== s.me) { await page.waitForTimeout(100); continue; }
    if (s.source === 'blind') await page.click('#tableau .card.back.tap >> nth=0');
    else if (s.mustPickUp) await page.click('#buttons button:has-text("Pick up")');
    else {
      const id = s.playable[0];
      const me = s.players.find((p) => p.id === s.me);
      const c = me[s.source].find((x) => x.id === id);
      const sel = s.source === 'hand' ? '#hand' : '#tableau';
      await page.click(`${sel} .card[title="${await page.evaluate((c) => I18N.t('en', 'cardTitle', c), c)}"] >> nth=0`);
      await page.click('#buttons button:has-text("Play")');
    }
    turns++;
    await page.waitForFunction((seq) => state.seq !== seq, s.seq);
  }
  const s = await page.evaluate(() => state);
  ok(turns >= 6 || s.phase === 'over', `played ${turns} turns by tapping`);
  ok(s.events.some((e) => e.name && e.name.startsWith('Bot') && ['plays', 'picksUp', 'jumpsIn', 'blindOk', 'blindMiss'].includes(e.k)), 'the bot played');
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  ok(errors.length === 0, 'no page errors ' + JSON.stringify(errors));
  await browser.close(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
