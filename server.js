// Zweeds pesten (Shithead, Palace): the multiplayer server. No dependencies.
// HTTP: static files from ./public, POST /api/* for actions, GET /api/events
// (server-sent events) for state. Rooms live in memory and, when DATA_DIR is
// set, are saved there after every change and read back at start, so a
// restart or redeploy does not end running games.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const game = require('./game');
const bot = require('./bot');

const PORT = Number(process.env.PORT || 8080);
const DATA_DIR = process.env.DATA_DIR || '';
const SNAPSHOT = DATA_DIR && path.join(DATA_DIR, 'rooms.json');
const PUBLIC = path.join(__dirname, 'public');
const ROOM_IDLE_MS = 12 * 3600 * 1000;
const MAX_ROOMS = 200;
const BOT_SPEED = Number(process.env.BOT_SPEED || 1); // tests make bots quicker

/** code -> { code, game, players: Map(token -> {id}), streams: Set({res, playerId}), touched } */
const rooms = new Map();

// ---- saving ----

function snapshot() {
  return JSON.stringify({
    version: 1,
    rooms: [...rooms.values()].map((r) => ({ code: r.code, touched: r.touched, players: [...r.players], game: r.game })),
  });
}

function load() {
  if (!SNAPSHOT || !fs.existsSync(SNAPSHOT)) return;
  const data = JSON.parse(fs.readFileSync(SNAPSHOT, 'utf8'));
  for (const r of data.rooms || []) {
    rooms.set(r.code, { code: r.code, touched: r.touched || Date.now(), players: new Map(r.players), streams: new Set(), game: game.revive(r.game) });
  }
  console.log(`loaded ${rooms.size} game(s) from ${SNAPSHOT}`);
  for (const room of rooms.values()) scheduleBots(room);
}

function saveNow() {
  if (!SNAPSHOT) return;
  const tmp = SNAPSHOT + '.tmp';
  fs.writeFileSync(tmp, snapshot());
  fs.renameSync(tmp, SNAPSHOT);
}

let saveTimer = null;
function save() {
  if (!SNAPSHOT || saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try { saveNow(); } catch (e) { console.error('save failed', e); }
  }, 200);
}

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    try { saveNow(); } catch (e) { console.error('save failed', e); }
    process.exit(0);
  });
}

// ---- helpers ----

function newCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (;;) {
    let c = '';
    for (let i = 0; i < 6; i++) c += alphabet[crypto.randomInt(alphabet.length)];
    if (!rooms.has(c)) return c;
  }
}

/** Changes whenever a page file changes, so open pages know to reload. */
function build() {
  try {
    return ['index.html', 'i18n.js'].map((f) => Math.floor(fs.statSync(path.join(PUBLIC, f)).mtimeMs)).join('-');
  } catch { return ''; }
}

function viewFor(room, playerId, b) {
  const v = game.view(room.game, playerId);
  v.build = b;
  return v;
}

function broadcast(room) {
  room.touched = Date.now();
  const b = build();
  for (const s of room.streams) send(s.res, viewFor(room, s.playerId, b));
  save();
  scheduleBots(room);
}

/** Lets the room's bots make their next move after a short think. The think
 *  time counts from the last change to the game: any move restarts it, so a
 *  window to jump in is always the full length. A reconnect changes nothing. */
function scheduleBots(room) {
  const shown = room.game.burn || room.game.take || room.game.last;
  if (shown && shown.id !== room.shownId) {
    room.shownId = shown.id;
    room.shownEnds = Math.max(Date.now(), room.shownEnds || 0) + shown.ms;
  }
  if (room.botTimer && room.botSeq === room.game.seq) return;
  clearTimeout(room.botTimer); room.botTimer = null;
  const first = bot.nextMove(room.game);
  if (!first) return;
  // Pages show for a moment how a pile is burned or taken, and the last card of a
  // round, and a move made meanwhile only after that. The think time for such a
  // move starts when people can see it.
  const showing = Math.max(0, (room.shownEnds || 0) - Date.now());
  const delay = shown ? Math.max(first.delay, showing) : first.delay + showing;
  room.botSeq = room.game.seq;
  room.botTimer = setTimeout(() => {
    room.botTimer = null;
    if (rooms.get(room.code) !== room) return;
    const m = bot.nextMove(room.game); // the game may have moved on meanwhile
    if (!m) return;
    const err = game.act(room.game, m.id, m.action);
    if (err) return console.error(`bot move refused in ${room.code}`, m, err);
    broadcast(room);
  }, delay * BOT_SPEED);
}

function send(res, obj) {
  res.write(`data: ${JSON.stringify(obj)}\n\n`);
}

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(body);
}

/** A refusal: `msg` is a message code the page puts in its own language. */
function fail(res, code, k, params) {
  return json(res, code, { msg: { k, ...params } });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 10000) { reject(new Error('tooBig')); req.destroy(); }
    });
    req.on('end', () => {
      try { resolve(data ? JSON.parse(data) : {}); } catch { reject(new Error('notJson')); }
    });
  });
}

function cleanName(n) {
  return String(n || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 20) || 'Player';
}

function getPlayer(room, token) {
  return room && typeof token === 'string' ? room.players.get(token) : undefined;
}

// ---- API ----

async function api(req, res, url) {
  const route = url.pathname.slice('/api/'.length);

  if (req.method === 'GET' && route === 'events') {
    const room = rooms.get(String(url.searchParams.get('room') || '').toUpperCase());
    const p = getPlayer(room, url.searchParams.get('token'));
    if (!p) return fail(res, 404, 'unknownGameOrPlayer');
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-store',
      'x-accel-buffering': 'no',
    });
    const stream = { res, playerId: p.id };
    room.streams.add(stream);
    game.setOnline(room.game, p.id, true);
    broadcast(room);
    const ping = setInterval(() => res.write(': ping\n\n'), 25000);
    req.on('close', () => {
      clearInterval(ping);
      room.streams.delete(stream);
      if (![...room.streams].some((s) => s.playerId === p.id)) {
        game.setOnline(room.game, p.id, false);
        broadcast(room);
      }
    });
    return;
  }

  if (req.method !== 'POST') return json(res, 405, { msg: { k: 'serverError' } });
  let body;
  try { body = await readBody(req); } catch (e) { return fail(res, 400, e.message); }

  if (route === 'create') {
    if (rooms.size >= MAX_ROOMS) return fail(res, 503, 'tooManyGames');
    const code = newCode();
    const room = { code, game: game.create(), players: new Map(), streams: new Set(), touched: Date.now() };
    rooms.set(code, room);
    const token = crypto.randomBytes(16).toString('hex');
    const id = game.addPlayer(room.game, cleanName(body.name));
    room.players.set(token, { id });
    save();
    return json(res, 200, { room: code, token });
  }

  const room = rooms.get(String(body.room || '').toUpperCase());
  if (!room) return fail(res, 404, 'gameGoneShort');

  if (route === 'check') {
    return getPlayer(room, body.token) ? json(res, 200, { ok: true }) : fail(res, 404, 'unknownPlayer');
  }

  if (route === 'join') {
    const existing = getPlayer(room, body.token);
    if (existing) return json(res, 200, { room: room.code, token: body.token });
    const id = game.addPlayer(room.game, cleanName(body.name));
    if (id === null) return fail(res, 409, 'startedOrFull');
    const token = crypto.randomBytes(16).toString('hex');
    room.players.set(token, { id });
    broadcast(room);
    return json(res, 200, { room: room.code, token });
  }

  const p = getPlayer(room, body.token);
  if (!p) return fail(res, 403, 'notInGame');

  if (route === 'addbot') {
    if (game.addBot(room.game) === null) return fail(res, 409, 'startedOrFull');
    broadcast(room);
    return json(res, 200, { ok: true });
  }
  if (route === 'removebot') {
    const e = game.removeBot(room.game, Number(body.id));
    if (e) return fail(res, 400, e.k, e);
    broadcast(room);
    return json(res, 200, { ok: true });
  }

  const err = game.act(room.game, p.id, body);
  if (err) return fail(res, 400, err.k, err);
  broadcast(room);
  return json(res, 200, { ok: true });
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8' };

function serveStatic(req, res, url) {
  const p = url.pathname === '/' ? '/index.html' : url.pathname;
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(404); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(data);
  });
}

load();

http.createServer((req, res) => {
  let url;
  try { url = new URL(req.url, 'http://x'); } catch { res.writeHead(400); return res.end(); }
  if (url.pathname.startsWith('/api/')) {
    api(req, res, url).catch((e) => { console.error(e); if (!res.headersSent) fail(res, 500, 'serverError'); });
  } else if (req.method === 'GET' || req.method === 'HEAD') { // some link checkers ask with HEAD first
    serveStatic(req, res, url);
  } else {
    res.writeHead(405); res.end();
  }
}).listen(PORT, () => console.log(`listening on :${PORT}`));

setInterval(() => {
  const now = Date.now();
  let dropped = false;
  for (const [code, room] of rooms) {
    if (room.streams.size === 0 && now - room.touched > ROOM_IDLE_MS) { rooms.delete(code); dropped = true; }
  }
  if (dropped) save();
}, 600000).unref();

module.exports = { rooms, broadcast }; // for the tests in test/
