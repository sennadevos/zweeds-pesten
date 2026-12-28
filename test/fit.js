// Checks that a page fits the window: the shared half of the ui-fit.js tests in
// zweeds-pesten, mastermind and blackjack, which hold the same copy.
'use strict';
const pw = require(process.env.PW || 'playwright-core');

const SIZES = [[390, 664], [1280, 600], [1536, 730]];
// ALL=1: every size, language and number of players.
const ALL = [[320, 568], [360, 640], [390, 664], [390, 844], [844, 390], [768, 1024], [1024, 600],
  [1280, 600], [1366, 650], [1536, 730], [1440, 900], [1920, 950]];

// Sizes in between, for a page that is opened at that size.
const MORE = [[360, 700], [390, 760], [412, 800], [430, 930], [667, 375], [700, 700], [932, 430], [1000, 700], [1112, 834], [1700, 1050]];

/** Runs in the page. Returns what is wrong; `own` are the player's own cards or
 *  pegs (`tap`: they are there to tap), `still` the parts that may not move while playing. */
function inspect({ own, still, tap }) {
  const bad = [], W = innerWidth, H = innerHeight, root = document.documentElement;
  const name = (el) => (el.id ? '#' + el.id : el.tagName.toLowerCase() + '.' + el.className) + ` "${(el.title || el.textContent).trim().slice(0, 24)}"`;
  const seen = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const modal = document.querySelector('.modal.on');
  if (root.scrollHeight > root.clientHeight) bad.push(`scrolls ${root.scrollHeight - root.clientHeight} px down`);
  if (root.scrollWidth > root.clientWidth) bad.push(`scrolls ${root.scrollWidth - root.clientWidth} px sideways`);
  if (modal) return { bad, spots: {} };
  const screen = document.querySelector('.screen.on');
  const all = [...screen.querySelectorAll('*')].filter(seen);
  for (const el of all) {
    const css = getComputedStyle(el), r = el.getBoundingClientRect();
    if (/auto|scroll/.test(css.overflowX + css.overflowY)) bad.push(`${name(el)} can scroll`);
    if (r.width && r.height && !el.matches('.flame') && (r.left < -1 || r.top < -1 || r.right > W + 1 || r.bottom > H + 1))
      bad.push(`${name(el)} sticks out of the window: ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`);
    // only a long name may end in dots, and it has the whole name as its title
    if (css.overflow === 'hidden' && !el.matches('.nm, input') && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)) bad.push(`${name(el)} is cut off`);
    if (el.matches('.status, .result, .hint, .log, .info, .stack-label, .err, button:not(.lang button, .icon-btn), .seat, .who, .sum') && el.id !== 'game-err'
      && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 2)) bad.push(`${name(el)} is too full: ${el.scrollWidth}x${el.scrollHeight} in ${el.clientWidth}x${el.clientHeight}`);
    if (el.childNodes.length && [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) && parseFloat(css.fontSize) < 10 && parseFloat(css.fontSize) > 0 && !el.closest('.card, .peg')) bad.push(`${name(el)} has text of ${css.fontSize}`);
  }
  // The parts of the table do not lie over each other.
  const parts = ['.topbar', '.seats', '.felt', '.me', '.board', '.watch', '.log', '.bar'].map((q) => screen.querySelector(q)).filter((el) => el && seen(el) && el.getBoundingClientRect().height);
  parts.forEach((a, i) => parts.slice(i + 1).forEach((b) => {
    const p = a.getBoundingClientRect(), q = b.getBoundingClientRect();
    if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1) bad.push(`${name(a).split(' ')[0]} lies over ${name(b).split(' ')[0]}`);
  }));
  // The boxes hold what is in them.
  for (const [box, inner] of [['.felt', '.card, .sum, .stack-label, .result *'], ['.me', '.card, .sum, .me-title *, .chips button'], ['.seat', '.card, .sum, .hint, .peg, .hole'], ['.board', '.row']])
    for (const b of screen.querySelectorAll(box)) if (seen(b)) for (const el of b.querySelectorAll(inner)) {
      const p = b.getBoundingClientRect(), q = el.getBoundingClientRect(), slack = box === '.felt' ? 3 : 1;
      if (seen(el) && q.width && (q.left < p.left - slack || q.right > p.right + slack || q.top < p.top - slack || q.bottom > p.bottom + slack)) { bad.push(`${name(el)} sticks out of ${box}`); break; }
    }
  // What a finger or mouse can hit of every control.
  const at = (el, px, py) => { const hit = document.elementFromPoint(px, py); return !!hit && (hit === el || el.contains(hit)); };
  const reach = (el, x, y, dx, dy) => { let n = 0; while (n < 60 && at(el, x + dx * (n + 1), y + dy * (n + 1))) n++; return n; };
  for (const el of all.filter((e) => e.matches('button, a, input'))) {
    const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (!at(el, x, y)) { bad.push(`${name(el)} is covered`); continue; }
    const w = 1 + reach(el, x, y, 1, 0) + reach(el, x, y, -1, 0), h = 1 + reach(el, x, y, 0, 1) + reach(el, x, y, 0, -1);
    if (h < 38 || w < 34) bad.push(`${name(el)} is only ${w}x${h} to tap`);
  }
  // Own cards may lie partly under each other: see point by point which one is hit.
  const mine = own ? [...screen.querySelectorAll(own)].filter(seen) : [], STEP = 4, hits = new Map(mine.map((el) => [el, new Set()]));
  if (mine.length) { // and a little around them: a small peg has a larger place to tap
    const rs = mine.map((el) => el.getBoundingClientRect()).map((q) => ({ left: q.left - 20, top: q.top - 20, right: q.right + 20, bottom: q.bottom + 20 }));
    const [l, t, r, b] = [Math.min(...rs.map((q) => q.left)), Math.min(...rs.map((q) => q.top)), Math.max(...rs.map((q) => q.right)), Math.max(...rs.map((q) => q.bottom))];
    for (let y = t + 1, j = 0; y < b; y += STEP, j++) for (let x = l + 1, i = 0; x < r; x += STEP, i++) {
      const el = document.elementFromPoint(x, y)?.closest(own);
      if (hits.has(el)) hits.get(el).add(i * 1e4 + j);
    }
  }
  for (const [el, set] of hits) {
    // the longest run of points sideways and down
    const run = (d) => Math.max(0, ...[...set].filter((k) => !set.has(k - d)).map((k) => { let n = 0; while (set.has(k + n * d)) n++; return n; })) * STEP;
    const w = run(1e4), h = run(1), area = set.size * STEP * STEP;
    if (tap ? w < 16 || h < 20 || area < (mine.length > 30 ? 380 : 600) : !area) bad.push(`own ${name(el)} shows only ${w}x${h}`);
    const rank = el.querySelector('.idx.tl b');
    if (rank) { const q = rank.getBoundingClientRect(); if (!at(el, q.left + 2, q.top + q.height / 2) || !at(el, q.right - 1, q.top + q.height / 2)) bad.push(`own ${name(el)}: its rank is covered`); }
  }
  const spots = {};
  for (const q of still) { const el = screen.querySelector(q); if (el && seen(el)) { const r = el.getBoundingClientRect(); spots[q] = [r.left, r.top, r.width, r.height].map(Math.round).join(); } }
  return { bad: [...new Set(bad)], spots };
}

/** Opens pages and checks them at every size. */
async function start(base) {
  const kind = process.env.BROWSER || 'chromium';
  const browser = await pw[kind].launch({ executablePath: process.argv[2] || undefined, headless: true });
  const sizes = process.env.SIZE ? process.env.SIZE.split(',').map((s) => s.split('x').map(Number)) : process.env.ALL ? ALL : SIZES;
  const problems = [], places = {};
  const STILL = { content: '*, *::before, *::after { animation: none !important; transition: none !important; }' };
  let checks = 0;
  const api = {
    async open(lang, hash = '') {
      const page = await (await browser.newContext({ locale: lang === 'nl' ? 'nl-NL' : 'en-US', viewport: { width: 390, height: 844 } })).newPage();
      page.on('pageerror', (e) => problems.push('page error: ' + e.message));
      page.setDefaultTimeout(8000);
      await page.goto(base + '/' + hash);
      await page.addStyleTag(STILL);
      return page;
    },
    /** `table` names the scenes in which the parts in `still` stay in place.
     *  `fresh` also opens the page anew at every size: that gives the same table. */
    async check(page, scene, { own = '', still = [], table = '', tap = true, fresh = false, reload = false } = {}) {
      for (const [width, height] of reload && process.env.ALL ? sizes.concat(MORE) : sizes) {
        await page.setViewportSize({ width, height });
        if (reload) {
          await page.reload(); await page.waitForSelector('#game.on'); await page.addStyleTag(STILL);
        }
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0)))));
        const { bad, spots } = await page.evaluate(inspect, { own, still, tap });
        checks++;
        for (const b of bad) problems.push(`${width}x${height} ${scene}: ${b}`);
        for (const q in spots) {
          const k = [table, width, height, q].join();
          if (!places[k]) places[k] = [spots[q], scene];
          else if (table && places[k][0] !== spots[q]) problems.push(`${width}x${height} ${scene}: ${q} moved from ${places[k][0]} (${places[k][1]}) to ${spots[q]}`);
        }
        if (process.env.OUT) await page.screenshot({ path: `${process.env.OUT}/${width}x${height}-${scene.replace(/\W+/g, '-')}.png` });
      }
      if (fresh) await api.check(page, scene + ' opened', { own, still, table, tap, reload: true });
    },
    async done() {
      await browser.close();
      console.log(problems.join('\n') || 'nothing scrolls, sticks out or is covered');
      console.log(`${kind} ${browser.version()}: ${checks} checks, ${problems.length} problems`);
      process.exit(problems.length ? 1 : 0);
    },
  };
  return api;
}

module.exports = { start };
