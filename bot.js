// The computer player. nextMove() looks at a game and returns the next thing a
// bot wants to do, with how long it "thinks" first; the server plays it through
// game.act like any other move, so a bot can break no rule.
//
// How it plays:
// - Before the start it lays its strongest cards on the table (10, 2, 3, then
//   the highest), because those are played last and must save it then.
// - It completes a four-of-a-kind whenever it can, also out of turn (jumping
//   in), since that burns the pile and gives it another turn.
// - Otherwise it plays its lowest ordinary card (now and then another one),
//   all copies at once, and keeps 2, 3 and 10 for when nothing else fits: a 10
//   when the pile is big, else a 3 (the next player still has to beat what
//   lies under it), else a 2.
// - With nothing playable it picks up; face-down cards it flips left to right.
'use strict';
const game = require('./game');

const SPECIAL = new Set([2, 3, 10]);
const worth = (r) => (r === 10 ? 30 : r === 2 ? 29 : r === 3 ? 28 : r);

function swapMove(p) {
  const all = p.hand.concat(p.open);
  const best = new Set([...all].sort((a, b) => worth(b.r) - worth(a.r)).slice(0, 3).map((c) => c.id));
  const give = p.hand.find((c) => best.has(c.id));
  const take = p.open.find((c) => !best.has(c.id));
  // Only swap when it improves the table (equal worth is no improvement).
  if (give && take && worth(give.r) > worth(take.r)) return { type: 'swap', hand: give.id, open: take.id };
  return { type: 'ready' };
}

function playMove(g, p) {
  const src = game.source(p);
  if (src === 'blind') return { type: 'blind', index: 0 };
  if (!game.hasMove(g, p)) return { type: 'pickup' };
  const cards = p[src].filter((c) => game.canPlay(c.r, g.pile));
  const byRank = new Map();
  for (const c of cards) byRank.set(c.r, (byRank.get(c.r) || []).concat(c));
  const play = (cs) => ({ type: 'play', cards: cs.map((c) => c.id) });

  const { rank, n } = game.topRun(g.pile);
  if (rank && byRank.has(rank) && n + byRank.get(rank).length >= 4) return play(byRank.get(rank));

  // Mostly the lowest; now and then another, so bots are less predictable and
  // two of them can never keep passing the same cards around forever.
  const normal = [...byRank.keys()].filter((r) => !SPECIAL.has(r)).sort((a, b) => a - b);
  if (normal.length) return play(byRank.get(Math.random() < 0.15 ? normal[Math.floor(Math.random() * normal.length)] : normal[0]));

  if (byRank.has(10) && g.pile.length >= 4) return play(byRank.get(10).slice(0, 1));
  for (const r of [3, 2, 10]) if (byRank.has(r)) return play(byRank.get(r).slice(0, 1));
  return { type: 'pickup' };
}

const JUMP_WINDOW = 4000;

/** How long a move takes, in ms: like a person, longer with more to choose from. */
function thinkTime(g, p, action) {
  const rand = (n) => Math.floor(Math.random() * n);
  if (action.type === 'blind') return 1700 + rand(700);
  if (action.type === 'pickup') return 2000 + rand(800);
  const src = game.source(p);
  const options = new Set(p[src].filter((c) => game.canPlay(c.r, g.pile)).map((c) => c.r)).size;
  return 1600 + Math.min(options, 5) * 200 + rand(900); // about 1.8 to 3.5 s
}

/** {id, action, delay} for the next bot move in this game, or null. */
function nextMove(g) {
  const bots = g.players.filter((p) => p.bot);
  if (!bots.length) return null;
  if (g.phase === 'swap') {
    const p = bots.find((b) => !b.ready);
    return p ? { id: p.id, action: swapMove(p), delay: 700 + Math.floor(Math.random() * 500) } : null;
  }
  if (g.phase !== 'play') return null;
  const cur = g.players[g.turn];
  if (cur && cur.bot && !cur.out) {
    const action = playMove(g, cur);
    // A person who can jump in with a four-of-a-kind always gets the same
    // full window before the bot moves on (unless the bot burns it itself).
    const personCanJump = g.players.some((p) => !p.bot && !p.out && game.jumpable(g, p).length);
    return { id: cur.id, action, delay: personCanJump ? JUMP_WINDOW : thinkTime(g, cur, action) };
  }
  // Jump in with a four-of-a-kind, a little slower than a turn so people get their chance too.
  const { n } = game.topRun(g.pile);
  for (const p of bots) {
    const js = game.jumpable(g, p);
    if (js.length && js.length + n >= 4) return { id: p.id, action: { type: 'play', cards: js.map((c) => c.id) }, delay: JUMP_WINDOW };
  }
  return null;
}

module.exports = { nextMove };
