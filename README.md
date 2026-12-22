# Zweeds pesten

The Dutch take on the card game known in English as Shithead or Palace, online. Play with friends on your own phones or laptops, against bots, or both, in English or Dutch.

### [▶ Play it now at pesten.sennadevos.com](https://pesten.sennadevos.com)

Free, no account, nothing to install. On your own? Pick *Play against a bot*.

[![Three phone screens: the start screen, a game in English, and choosing table cards in Dutch](docs/screenshots.jpg)](https://pesten.sennadevos.com)

## What it does

- 2 to 8 players, people and bots mixed. From 4 players on, the game uses two decks.
- Share a link or a 6-letter code to invite someone; no accounts.
- Jump in out of turn with a single tap when you can complete four of a kind.
- Cards you can't play aren't greyed out: tap one and the game tells you why it doesn't fit.
- Each player picks English or Dutch (the default follows the browser). Game messages travel as codes, so everyone reads them in their own language.
- Games survive a server restart, and open pages reconnect and update themselves.
- No dependencies and no build step: plain Node and one HTML page.

## Rules

Each player gets 3 face-down cards and 6 more. Before play starts you choose 3 of those 6 to lie face up on your face-down cards; the other 3 are your hand.

- Play one or more cards of the same rank, equal to or higher than the top of the pile (aces high). Draw back up to 3 cards while the deck lasts.
- **2** goes on anything, and anything may follow it.
- **3** goes on anything and is transparent: the next player plays on the card below it.
- **7** means the next card must be 7 or lower.
- **10** goes on anything and burns the pile.
- Four of the same rank on top of the pile burns it too.
- Burning the pile gives you another turn. Picking it up does not.
- **Jumping in:** anyone who can complete four of a kind on the pile may play it out of turn. The pile burns, and it is their turn.
- If you can't play, you take the whole pile into your hand.
- Once your hand and the deck are empty, play your face-up cards, then your face-down cards one at a time, blind. A face-down card that doesn't fit goes into your hand along with the pile.
- Several cards of one rank may be played together, from your hand or from your face-up cards, but never mixed.
- The last player still holding cards loses.

Two house choices: a 7 allows another 7 (so four 7s can still burn), and a 10 may be played on a 7. Both live in `canPlay` in `game.js`.

## The bots

Bots run on the server and follow the same rules: their moves are checked like everyone else's. They put their strongest cards face up, always jump in with four of a kind, play their lowest card and save their 2s, 3s and 10s. When a person could jump in on a bot's turn, the bot always waits 4 seconds first. [This picture](docs/bot.jpg) explains it in one picture.

## Run it

You need Node 20 or newer.

```sh
npm start                          # http://localhost:8080
PORT=3000 DATA_DIR=./data npm start   # another port, and keep games across restarts
```

`DATA_DIR` is where running games are saved (`rooms.json`), after every move and on shutdown. Without it, games live in memory only. Rooms nobody is connected to are dropped after 12 hours.

## Tests

```sh
npm test
```

This runs thousands of random and bots-only games checking card counts and rules (`test/sim.js`), a restart that must keep a game (`test/persist.sh`), a person against a bot through the HTTP API (`test/bot-api.sh`), and the bots' wait before a possible jump-in (`test/jump-window.js`). It takes about 20 seconds and needs `bash`, `curl` and `python3`.

The browser tests need [`playwright-core`](https://www.npmjs.com/package/playwright-core) and a Chromium binary:

```sh
PW=<path to playwright-core> node test/ui-swap-bot.js <chromium>
```

They cover playing against a bot and the language switch (`ui-swap-bot.js`), joining with a typed code or a pasted link (`ui-join-code.js`), jumping in with one tap (`ui-jump.js`) and refused cards (`ui-refuse.js`). Set `SHOT=<file>` to keep a screenshot from one of them, and `OUT=<dir> PW=… node test/shots.js <chromium>` saves screenshots of every screen in both languages. The pictures in this README come from `docs/pictures.js`, which runs the same way.

## How it fits together

| File | What it does |
| --- | --- |
| `game.js` | The rules, as pure functions on a game state |
| `bot.js` | What a bot plays and how long it thinks |
| `server.js` | The HTTP server: static files, `POST /api/{create,join,check,act,addbot,removebot}`, and `GET /api/events`, a server-sent event stream with each player's own view |
| `public/index.html` | The whole client, phone first |
| `public/i18n.js` | Every text in English and Dutch, used by both the page and the server |
| `deploy.sh` | Copies the game to a server and restarts it |

To add a language, add a table to `public/i18n.js` next to `en` and `nl`.

## Hosting

The server is one Node process that listens on `PORT` and needs a writable `DATA_DIR`. Put it behind a reverse proxy with TLS, and make sure the proxy doesn't buffer server-sent events.

`deploy.sh` copies the files over SSH to a host that runs the game as a Podman quadlet with the stock Node image, so nothing is built:

```sh
DEPLOY_HOST=root@your-server QUADLET=./zweeds-pesten.container ./deploy.sh
DEPLOY_HOST=root@your-server ./deploy.sh --page   # page files only, no restart
```

An example quadlet, `/etc/containers/systemd/zweeds-pesten.container`:

```ini
[Container]
ContainerName=zweeds-pesten
Image=docker.io/library/node:26.15.1-alpine3.25
User=node
Volume=/opt/zweeds-pesten:/app:ro,Z
Volume=/var/lib/zweeds-pesten:/data:Z
Exec=node /app/server.js
Environment=PORT=8080
Environment=DATA_DIR=/data
PublishPort=127.0.0.1:8082:8080

[Service]
Restart=always

[Install]
WantedBy=multi-user.target
```

A restart keeps running games, and open pages reload themselves when the page files change.

## Status

It's a small project made for playing at home, and it works: rules, bots, both languages, saved games. It runs at https://pesten.sennadevos.com for as long as it's being played.

## License

[MIT](LICENSE)
