// Zweeds pesten rules. Pure state functions; server.js does the networking.
//
// Rules implemented (see also the rules panel in public/index.html):
// - Each player: 3 blind cards and 6 more; before play everyone picks 3 of
//   those 6 to lie open on the blind ones, the other 3 are the hand.
// - Play one or more cards of the same rank, equal to or higher than the top
//   card (ace high). Draw back up to 3 while the deck lasts.
// - 2: on anything, anything may follow.
// - 3: on anything, transparent: the next player plays on the card below it.
// - 7: on it (or on a 3 covering it) only 7 or lower.
// - 10: on anything, burns the pile; same player goes again.
// - Four of the same rank on top of the pile burns it; same player goes again.
// - Jumping in: whoever can complete a four-of-a-kind on the pile may play it
//   out of turn; the pile burns and it is their turn again.
// - Several cards of one rank may be played together, from the hand or from
//   the open cards, never mixed.
// - Cannot play: take the whole pile into your hand.
// - Hand empty and deck empty: play from your open cards, then blind ones
//   one at a time; a blind card that does not fit goes into your hand with the pile.
// - Whoever is left holding cards last has lost.
'use strict';
const crypto = require('crypto');

const MAX_PLAYERS = 8;
const BURN_MS = 1500; // how long everyone sees a burned pile before it goes
const TAKE_MS = 1500; // how long everyone sees who takes the pile
const FLIP_MS = 700; // and first the face-down card that did not fit
const LAST_MS = 2000; // how long everyone sees the last card of a round before the result
// Messages and refusals are {k, ...params}; public/i18n.js turns them into text.
const M = (k, params) => ({ k, ...params });

function create() {
  return { phase: 'lobby', players: [], deck: [], pile: [], burned: 0, burn: null, take: null, last: null, turn: 0, log: [], nextPlayer: 1, loserId: null, seq: 0 };
}

function addPlayer(g, name, bot = false) {
  if (!(g.phase === 'lobby' || g.phase === 'over') || g.players.length >= MAX_PLAYERS) return null;
  const id = g.nextPlayer++;
  g.players.push({ id, name, bot, hand: [], open: [], blind: [], ready: false, out: false, place: 0, online: bot });
  log(g, M('joined', { name }));
  g.seq++;
  return id;
}

// Short names, so that two seats fit next to each other on a phone.
const BOT_NAMES = [
  'Bram', 'Fleur', 'Joep', 'Saar', 'Kees', 'Noor', 'Daan', 'Lotte',
  'Henk', 'Truus', 'Gerrit', 'Sjaak', 'Joke', 'Wim', 'Toos', 'Cor',
  'Bep', 'Riet', 'Teun', 'Greetje', 'Dirk', 'Tineke', 'Klaas', 'Mien',
  'Nel', 'Gijs', 'Joop', 'Arie', 'Bertus', 'Ans', 'Douwe', 'Loes',
  'Huub', 'Taco', 'Corrie', 'Hennie',
];

/** A computer player with a random name nobody in the game has; bot.js decides its moves. */
function addBot(g) {
  const used = new Set(g.players.map((p) => p.name));
  const free = BOT_NAMES.map((n) => `Bot ${n}`).filter((n) => !used.has(n));
  return addPlayer(g, free[crypto.randomInt(free.length)], true);
}

/** Bots may leave between rounds. Returns a refusal or null. */
function removeBot(g, id) {
  if (!(g.phase === 'lobby' || g.phase === 'over')) return M('botsBetweenRounds');
  const i = g.players.findIndex((p) => p.id === id);
  if (i < 0 || !g.players[i].bot) return M('notABot');
  const [p] = g.players.splice(i, 1);
  if (g.loserId === id) g.loserId = null;
  if (g.turn >= g.players.length) g.turn = 0;
  log(g, M('left', { name: p.name }));
  g.seq++;
  return null;
}

function setOnline(g, id, on) {
  const p = g.players.find((x) => x.id === id);
  if (p) p.online = on;
}

function log(g, msg) {
  g.log.push(msg);
  if (g.log.length > 40) g.log.shift();
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function deal(g) {
  const decks = g.players.length >= 4 ? 2 : 1; // a second deck from 4 players on
  const cards = [];
  let id = 1;
  for (let d = 0; d < decks; d++)
    for (const s of ['S', 'H', 'D', 'C'])
      for (let r = 2; r <= 14; r++) cards.push({ id: id++, r, s });
  shuffle(cards);
  for (const p of g.players) {
    p.blind = cards.splice(0, 3);
    p.open = cards.splice(0, 3);
    p.hand = sortCards(cards.splice(0, 3));
    p.ready = false; p.out = false; p.place = 0;
  }
  g.deck = cards;
  g.pile = [];
  g.burned = 0;
  g.burn = null;
  g.take = null;
  g.last = null;
  g.phase = 'swap';
  const loserIdx = g.players.findIndex((p) => p.id === g.loserId);
  g.turn = loserIdx >= 0 ? loserIdx : crypto.randomInt(g.players.length);
  g.loserId = null;
  log(g, M('newRound'));
}

function sortCards(cs) {
  return cs.sort((a, b) => a.r - b.r || a.s.localeCompare(b.s));
}

/** The card that counts: the top card, looking through 3s. null = anything goes. */
function effectiveTop(pile) {
  for (let i = pile.length - 1; i >= 0; i--) if (pile[i].r !== 3) return pile[i];
  return null;
}

function canPlay(rank, pile) {
  if (rank === 2 || rank === 3 || rank === 10) return true;
  const top = effectiveTop(pile);
  if (!top || top.r === 2) return true;
  if (top.r === 7) return rank <= 7;
  return rank >= top.r;
}

/** Where the player must play from now: hand, open or blind. */
function source(p) {
  if (p.hand.length) return 'hand';
  if (p.open.length) return 'open';
  return 'blind';
}

/** How many cards of the top card's rank lie on top of the pile in a row. */
function topRun(pile) {
  if (!pile.length) return { rank: null, n: 0 };
  const rank = pile[pile.length - 1].r;
  let n = 0;
  for (let i = pile.length - 1; i >= 0 && pile[i].r === rank; i--) n++;
  return { rank, n };
}

/** Cards this player could jump in with: they complete a four-of-a-kind. */
function jumpable(g, p) {
  if (g.phase !== 'play' || p.out) return [];
  const src = source(p);
  if (src === 'blind') return [];
  const { rank, n } = topRun(g.pile);
  const mine = p[src].filter((c) => c.r === rank);
  return n && mine.length + n >= 4 ? mine : [];
}

function hasMove(g, p) {
  const src = source(p);
  if (src === 'blind') return p.blind.length > 0;
  return p[src].some((c) => canPlay(c.r, g.pile));
}

function act(g, id, a) {
  const idx = g.players.findIndex((x) => x.id === id);
  const p = g.players[idx];
  if (!p) return M('unknownPlayer');

  switch (a.type) {
    case 'start':
      if (!(g.phase === 'lobby' || g.phase === 'over')) return M('alreadyRunning');
      if (g.players.length < 2) return M('needTwo');
      deal(g);
      g.seq++;
      return null;

    case 'swap': {
      if (g.phase !== 'swap') return M('swapOnlyBefore');
      if (p.ready) return M('alreadyReady');
      const hi = p.hand.findIndex((c) => c.id === a.hand);
      const oi = p.open.findIndex((c) => c.id === a.open);
      if (hi < 0 || oi < 0) return M('pickHandAndOpen');
      [p.hand[hi], p.open[oi]] = [p.open[oi], p.hand[hi]];
      sortCards(p.hand);
      g.seq++;
      return null;
    }

    case 'ready':
      if (g.phase !== 'swap') return M('notNow');
      p.ready = true;
      g.seq++;
      if (g.players.every((x) => x.ready)) {
        g.phase = 'play';
        log(g, M('starts', { name: g.players[g.turn].name }));
      }
      return null;
  }

  if (g.phase !== 'play') return M('notRunning');
  if (p.out) return M('alreadyOut');
  if (idx !== g.turn) {
    if (a.type !== 'play') return M('notYourTurn');
    const ids = Array.isArray(a.cards) ? a.cards : [];
    const ok = jumpable(g, p).map((c) => c.id);
    const { n } = topRun(g.pile);
    if (!ids.length || new Set(ids).size !== ids.length || ids.some((id) => !ok.includes(id)) || ids.length + n < 4)
      return M('notYourTurn');
    const src = source(p);
    const cards = ids.map((cid) => p[src].find((c) => c.id === cid));
    p[src] = p[src].filter((c) => !ids.includes(c.id));
    g.turn = idx;
    log(g, M('jumpsIn', { name: p.name, n: cards.length, r: cards[0].r }));
    place(g, idx, cards);
    return null;
  }
  const src = source(p);

  if (a.type === 'pickup') {
    if (src === 'blind') return M('flipBlindFirst');
    if (hasMove(g, p)) return M('canStillPlay');
    pickUp(g, p, []);
    return null;
  }

  if (a.type === 'blind') {
    if (src !== 'blind') return M('otherCardsLeft');
    const i = Number(a.index);
    if (!(i >= 0 && i < p.blind.length)) return M('pickBlind');
    const [card] = p.blind.splice(i, 1);
    if (canPlay(card.r, g.pile)) {
      log(g, M('blindOk', { name: p.name, r: card.r }));
      place(g, idx, [card]);
    } else {
      log(g, M('blindMiss', { name: p.name, r: card.r }));
      pickUp(g, p, [card]);
    }
    return null;
  }

  if (a.type === 'play') {
    if (src === 'blind') return M('flipBlind');
    const ids = Array.isArray(a.cards) ? a.cards : [];
    const from = p[src];
    const cards = ids.map((cid) => from.find((c) => c.id === cid));
    if (!cards.length || cards.some((c) => !c) || new Set(ids).size !== ids.length)
      return M(src === 'open' ? 'pickOpen' : 'pickHand');
    if (cards.some((c) => c.r !== cards[0].r)) return M('sameRank');
    if (!canPlay(cards[0].r, g.pile)) return M('cannotPlay', { r: cards[0].r });
    p[src] = from.filter((c) => !ids.includes(c.id));
    log(g, M('plays', { name: p.name, n: cards.length, r: cards[0].r }));
    place(g, idx, cards);
    return null;
  }

  return M('unknownAction');
}

function pickUp(g, p, extra) {
  const n = g.pile.length + extra.length;
  // Only to show it, until the next move. Of the face-down card everyone may know
  // the rank (it is in the messages) but not the suit; its id would give that away.
  g.take = { id: g.seq + 1, by: p.id, cards: g.pile.slice(-6), flipped: extra.length ? extra[0].r : null, n, ms: TAKE_MS + (extra.length ? FLIP_MS : 0) };
  g.burn = null;
  p.hand = sortCards(p.hand.concat(g.pile, extra));
  g.pile = [];
  log(g, M('picksUp', { name: p.name, n }));
  nextTurn(g);
  g.seq++;
}

function place(g, idx, cards) {
  const p = g.players[idx];
  g.burn = null;
  g.take = null;
  g.pile.push(...cards);
  let again = false;
  const rank = cards[0].r;
  let same = 0;
  for (let i = g.pile.length - 1; i >= 0 && g.pile[i].r === rank; i--) same++;
  if (rank === 10 || same >= 4) {
    g.burned += g.pile.length;
    // Only to show it: for the rules the pile is gone. The next move clears it.
    g.burn = { id: g.seq + 1, cards: g.pile.slice(-6), n: g.pile.length, ms: BURN_MS };
    g.pile = [];
    again = true;
    log(g, rank === 10 ? M('burn10') : M('burnFour', { r: rank }));
  }
  while (p.hand.length < 3 && g.deck.length) p.hand.push(g.deck.pop());
  sortCards(p.hand);

  if (!p.hand.length && !p.open.length && !p.blind.length) {
    p.out = true;
    p.place = g.players.filter((x) => x.out).length;
    log(g, M('out', { name: p.name }));
    const left = g.players.filter((x) => !x.out);
    if (left.length <= 1) {
      g.phase = 'over';
      if (!g.burn) g.last = { id: g.seq + 1, ms: LAST_MS };
      g.loserId = left.length ? left[0].id : null;
      if (left.length) log(g, M('loses', { name: left[0].name }));
      g.seq++;
      return;
    }
    again = false;
  }
  if (!again) nextTurn(g);
  g.seq++;
}

function nextTurn(g) {
  const n = g.players.length;
  for (let k = 1; k <= n; k++) {
    const i = (g.turn + k) % n;
    if (!g.players[i].out) { g.turn = i; return; }
  }
}

/** What one player may see. */
function view(g, meId) {
  const me = g.players.find((p) => p.id === meId);
  const top = effectiveTop(g.pile);
  const cur = g.players[g.turn];
  const myTurn = g.phase === 'play' && cur && cur.id === meId;
  let playable = [];
  if (myTurn && me) {
    const src = source(me);
    if (src !== 'blind') playable = me[src].filter((c) => canPlay(c.r, g.pile)).map((c) => c.id);
  }
  return {
    phase: g.phase,
    seq: g.seq,
    me: meId,
    turn: cur ? cur.id : null,
    deck: g.deck.length,
    burned: g.burned,
    burn: g.burn || null,
    take: g.take || null,
    last: g.last || null,
    pile: g.pile.slice(-6),
    pileCount: g.pile.length,
    effective: top,
    sevenRule: !!top && top.r === 7,
    loser: g.loserId,
    events: g.log.slice(-12),
    source: me && g.phase === 'play' ? source(me) : null,
    playable,
    jumpable: me ? jumpable(g, me).map((c) => c.id) : [],
    jumpNeed: Math.max(0, 4 - topRun(g.pile).n),
    mustPickUp: myTurn && me && source(me) !== 'blind' && !hasMove(g, me),
    players: g.players.map((p) => ({
      id: p.id,
      name: p.name,
      bot: !!p.bot,
      online: p.online,
      ready: p.ready,
      out: p.out,
      place: p.place,
      handCount: p.hand.length,
      hand: p.id === meId ? p.hand : undefined,
      open: p.open,
      blind: p.blind.length,
    })),
  };
}

/** A game read back from disk: nobody is connected yet. */
function revive(g) {
  g.log = g.log.map((m) => (typeof m === 'string' ? M('raw', { text: m }) : m));
  for (const p of g.players) p.online = !!p.bot;
  return g;
}

module.exports = { revive, create, addPlayer, addBot, removeBot, source, jumpable, hasMove, setOnline, act, view, canPlay, effectiveTop, topRun };
