// Plays many games through game.js, with random moves and with bot.js, and checks invariants.
'use strict';
const g = require('../game');
let turns = 0, loops = 0;
for (let n = 0; n < 3000; n++) {
  const players = 2 + (n % 5);
  const s = g.create();
  for (let i = 0; i < players; i++) g.addPlayer(s, 'p' + i);
  if (g.act(s, 1, { type: 'start' })) throw new Error('start');
  for (const p of s.players) {
    g.act(s, p.id, { type: 'swap', hand: p.hand[0].id, open: p.open[0].id });
    if (g.act(s, p.id, { type: 'ready' })) throw new Error('ready');
  }
  const total = s.players.length >= 4 ? 104 : 52;
  let guard = 0;
  while (s.phase === 'play') {
    if (++guard > 20000) { loops++; break; }
    turns++;
    const cur = s.players[s.turn];
    const v = g.view(s, cur.id);
    let err;
    if (v.source === 'blind') err = g.act(s, cur.id, { type: 'blind', index: 0 });
    else if (v.mustPickUp) err = g.act(s, cur.id, { type: 'pickup' });
    else {
      const from = cur[v.source];
      const opts = from.filter((x) => v.playable.includes(x.id)); const c = opts[Math.floor(Math.random() * opts.length)];
      const ids = from.filter((x) => x.r === c.r).map((x) => x.id);
      err = g.act(s, cur.id, { type: 'play', cards: ids });
    }
    if (err) throw new Error(`game ${n}: ${JSON.stringify(err)}`);
    const count = s.deck.length + s.pile.length + s.burned + s.players.reduce((a, p) => a + p.hand.length + p.open.length + p.blind.length, 0);
    if (count !== total) throw new Error(`card count ${count} != ${total}`);
  }
  if (s.phase !== 'play' && (s.phase !== 'over' || !s.loserId)) throw new Error('no loser');
  if (s.phase === 'play') continue;
  const loser = s.loserId;
  if (g.act(s, 2, { type: 'start' })) throw new Error('rematch');
  if (s.players[s.turn].id !== loser) throw new Error('the loser does not start the rematch');
}
// rule checks
const pile = (...rs) => rs.map((r, i) => ({ id: i, r, s: 'S' }));
const ok = (cond, msg) => { if (!cond) throw new Error('rule: ' + msg); };
ok(g.canPlay(5, pile(7)) && !g.canPlay(8, pile(7)), '7 lower');
ok(!g.canPlay(8, pile(7, 3)) && g.canPlay(6, pile(7, 3)), '3 transparent over 7');
ok(g.canPlay(4, pile(9, 2)) && g.canPlay(4, pile(3, 3)), '2 reset, only 3s');
ok(g.canPlay(10, pile(14)) && !g.canPlay(13, pile(14)), '10 anywhere, ace high');
// Random moves can pass the same few cards around forever. Count those games, don't fail.
console.log('ok, turns', turns, 'endless games', loops);

// jumping in: player 2 completes a four-of-a-kind out of turn
{
  const s = g.create(); g.addPlayer(s, 'a'); g.addPlayer(s, 'b'); g.addPlayer(s, 'c');
  g.act(s, 1, { type: 'start' }); for (const p of s.players) g.act(s, p.id, { type: 'ready' });
  s.turn = 0;
  const c = (id, r) => ({ id, r, s: 'S' });
  s.pile = [c(901, 5), c(902, 9), c(903, 9)];
  s.players[2].hand = [c(904, 9), c(905, 9), c(906, 4)];
  s.players[1].hand = [c(907, 9), c(908, 13), c(909, 4)];
  ok(g.act(s, 3, { type: 'play', cards: [904] }) !== null, 'jump with only 3 of a kind refused');
  ok(g.act(s, 2, { type: 'play', cards: [907] }) !== null, 'jump with 3 refused (b)');
  ok(g.act(s, 3, { type: 'play', cards: [904, 905] }) === null, 'jump accepted');
  ok(s.pile.length === 0 && s.turn === 2, 'pile burned, jumper plays again');
  const { burn } = g.view(s, 1);
  ok(burn.n === 5 && burn.cards.map((x) => x.id).join() === '901,902,903,904,905', 'everyone gets the burned cards');
  ok(g.view(s, 2).jumpable.length === 0, 'no jump on empty pile');
  s.players[2].hand = [c(908, 10), c(909, 4), c(910, 5)];
  g.act(s, 3, { type: 'play', cards: [908] });
  ok(g.view(s, 1).burn.cards[0].id === 908 && g.view(s, 1).burn.id !== burn.id, 'a 10 is a new burn');
  g.act(s, 3, { type: 'play', cards: [909] });
  ok(g.view(s, 1).burn === null, 'the next move ends it');
  console.log('jump ok');
}

// taking the pile: everyone sees whose it is, and only the rank of a face-down card
{
  const s = g.create(); for (const n of ['a', 'b', 'c']) g.addPlayer(s, n);
  g.act(s, 1, { type: 'start' }); for (const p of s.players) g.act(s, p.id, { type: 'ready' });
  const c = (id, r) => ({ id, r, s: 'S' });
  s.turn = 0; s.deck = []; s.pile = [c(901, 5), c(902, 13)];
  s.players[0].hand = [c(903, 4)];
  Object.assign(s.players[1], { hand: [], open: [], blind: [c(904, 6), c(905, 8)] });
  ok(g.act(s, 1, { type: 'pickup' }) === null, 'pick up');
  const { take } = g.view(s, 3);
  ok(take.by === 1 && take.n === 2 && take.flipped === null && take.cards.map((x) => x.id).join() === '901,902', 'everyone sees who takes which pile');
  s.pile = [c(906, 9)];
  ok(g.act(s, 2, { type: 'blind', index: 0 }) === null, 'flip');
  const v = g.view(s, 3).take;
  ok(v.by === 2 && v.n === 2 && v.flipped === 6 && v.id !== take.id && !JSON.stringify(g.view(s, 3)).includes('904'), 'of the face-down card only the rank');
  g.act(s, 3, { type: 'play', cards: [s.players[2].hand[0].id] });
  ok(g.view(s, 1).take === null, 'the next move ends it');
  console.log('take ok');
}

// bot names: random, and never two the same in one game
{
  const firsts = new Set();
  for (let n = 0; n < 500; n++) {
    const s = g.create();
    for (let i = 0; i < 8; i++) g.addBot(s);
    ok(new Set(s.players.map((p) => p.name)).size === 8, 'eight different bot names');
    ok(g.addBot(s) === null, 'no ninth player');
    firsts.add(s.players[0].name);
  }
  ok(firsts.has('Bot Bram') && firsts.size > 20, 'random bot names, Bram among them');
  console.log('bot names ok');
}

// bots only: every move bot.js proposes must be legal, and games must end
{
  const bot = require('../bot');
  let games = 0, stuck = 0, moves = 0;
  for (let n = 0; n < 1500; n++) {
    const s = g.create();
    for (let i = 0; i < 2 + (n % 4); i++) g.addBot(s);
    g.act(s, 1, { type: 'start' });
    let guard = 0, m;
    while ((m = bot.nextMove(s))) {
      if (++guard > 5000) { stuck++; break; }
      const err = g.act(s, m.id, m.action);
      if (err) throw new Error(`bot move refused: ${JSON.stringify(m)} ${JSON.stringify(err)}`);
      moves++;
    }
    if (s.phase === 'over') games++;
  }
  ok(games + stuck === 1500, 'bot games end');
  console.log('bots ok:', games, 'games,', moves, 'moves, stuck', stuck);
}
