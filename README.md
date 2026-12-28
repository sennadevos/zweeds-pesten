# Zweeds pesten

A card game to play alone against bots, or with 2 to 8 players: a Node server that holds the games and checks the rules, and one HTML page that draws the table. The page sends moves with HTTP POST and gets the new state back over server-sent events; there are no dependencies and there is no build step.

Zweeds pesten is the Dutch version of the game called Shithead or Palace in English. Players can be people or bots, and the page is in English and Dutch. It runs at [games.sennadevos.com/pesten](https://games.sennadevos.com/pesten/).

## How it works

A game is a plain object in the server's memory, found by a 6-letter code. A player is a random token, made when you create or join a game and kept in the browser's `localStorage`. There are no accounts.

What happens when you play a card:

1. The page sends `POST /api/act` with the game code, your token and the card ids.
2. `server.js` looks up the game and the player, and calls `act()` in `game.js`.
3. `act()` checks the move against the rules. If it is not allowed, the server answers with a code such as `notYourTurn` and nothing changes.
4. If it is allowed, `act()` changes the game. The server then sends every connected player a new view of it over `GET /api/events`. Each player gets their own view: of someone else's hand you only get the number of cards.
5. The page redraws the table from that view. The view also lists which cards you may play, so the page does not work that out itself.
6. If the move burned the pile (a 10, or four of a kind), the pile is already empty in the game, but the view also has the burned cards (`burn`). The page keeps them on the table for 1.5 seconds, `BURN_MS` in `game.js`. Views that arrive meanwhile wait until then, except on the page of the player who plays on: there the pile goes at once.
7. If someone took the pile, the view says who, and which cards (`take`). The page shows those cards going from the pile to that player, with the number of cards, for 1.5 seconds (`TAKE_MS`). If a face-down card did not fit, it first lands on the pile, which takes 0.7 seconds more (`FLIP_MS`); the others get its rank but not its suit. A browser that asks for reduced motion shows the same without movement. Views that arrive meanwhile wait, except on the page of someone who plays on.
8. If the move ended the round, the last card stays on the table for 2 seconds (`last`, `LAST_MS`) before the result takes the place of the piles. If that card burned the pile, the burned pile is shown instead, as in step 6.
9. If it is a bot's turn, `bot.js` picks its move and a waiting time of up to 4 seconds, counted from when the pages show the last move. The server then plays it through the same `act()`.

The server sends messages as codes, not as text. The page turns them into English or Dutch, so players in one game can use different languages.

With `DATA_DIR` set, the server writes all games to `rooms.json` after each change and when it stops, and reads them back when it starts. Open pages reconnect by themselves. A game with nobody connected is removed after 12 hours.

## The page

The table always fits the window; only the rules scroll. `layout()` in `public/index.html` measures the window (`#probe`, so without the bars of a phone's browser) and picks the largest sizes at which everything fits, as CSS variables. A wide window gets the other players on the left and the messages and buttons on the right. A large hand overlaps more and then goes to more rows. If even the smallest sizes do not fit, for example when zoomed in a lot, the page scrolls after all.

## Run it

You need Node 20 or newer.

```sh
npm start                             # http://localhost:8080
mkdir -p data
PORT=3000 DATA_DIR=./data npm start   # another port, and keep games after a restart
```

The server does not make the `DATA_DIR` folder itself. Without `DATA_DIR`, games are only in memory.

## Files

| File | What it does |
| --- | --- |
| `server.js` | HTTP server: the page, the API, saving games, timing the bots |
| `game.js` | The rules, as functions on a game object |
| `bot.js` | Picks a bot's move and how long it waits |
| `public/index.html` | The page: HTML, CSS and JavaScript in one file |
| `public/i18n.js` | All text in English and Dutch |
| `public/moved.html` | What the old address serves: sends players on with their seat |
| `public/share.jpg` | The picture in link previews, made by `docs/pictures.js` |
| `deploy.sh` | Copies the files to a server over SSH and restarts the service |
| `test/` | Tests |
| `docs/` | Pictures, the script that makes them, and an example service file |

## Rules

Everyone gets 3 face-down cards, 3 face-up cards on top of them, and 3 in hand. Before play starts you may swap cards between your hand and your face-up cards.

- Play one or more cards of the same rank, equal to or higher than the top card. Ace is high. Draw back up to 3 cards while there is a deck.
- If you can't play, you take the whole pile and your turn ends.
- **2**: goes on anything, and anything goes on it.
- **3**: goes on anything. The next player plays on the card below it.
- **7**: the next card must be 7 or lower, or a 10.
- **10**: goes on anything and removes the pile. You play again.
- Four of the same rank on top also removes the pile, and you play again.
- If you can complete those four, you may do so when it is not your turn. The turn is then yours.
- When the deck and your hand are empty, you play your face-up cards, then your face-down cards one at a time without looking. If a face-down card doesn't fit, you take it and the pile.
- The last player with cards loses.

With 4 or more players there are two decks.

Two of these are house rules: a 7 may go on a 7, and a 10 may go on a 7. Both are in `canPlay()` in `game.js`.

## Bots

On the start screen you choose how many bots you play against, from 1 to 7. In a game with other people you add bots in the waiting room. Each bot gets a random name from `BOT_NAMES` in `game.js`, never the same one twice in a game.

A bot puts its best cards face up, plays its lowest card most of the time, and keeps 2, 3 and 10 until nothing else fits. It always completes four of a kind when it can. If a person could do that during a bot's turn, the bot waits 4 seconds first. [docs/bot.jpg](docs/bot.jpg) shows the order in which a bot chooses.

## Screens

![Three phone screens: the start screen, a game in English, and choosing face-up cards in Dutch](docs/screenshots.jpg)

## Tests

`npm test` takes 20 seconds to a minute and needs `bash`, `curl` and `python3`. It plays thousands of games in code, and tests a restart and a game against a bot on a real server.

The `test/ui-*.js` tests use a browser. They need [`playwright-core`](https://www.npmjs.com/package/playwright-core) and a Chromium binary:

```sh
PW=<path to playwright-core> node test/ui-swap-bot.js <chromium>
```

`test/ui-fit.js` checks in a browser that the game fits the window: at three window sizes, with 2 and with 8 players, it goes through every screen, and fails if anything scrolls, sticks out, is cut off, covers something else or is too small to tap; it also deals very large hands. `ALL=1` does twelve sizes and more numbers of players, which takes 10 minutes or more. `BROWSER=firefox` or `webkit`, `SIZE=390x664` and `ONLY=<screen>` limit or change what it runs, and `OUT=<dir>` saves the screens. `test/fit.js` holds the checks and is the same file in the three games.

`test/ui-burn.js` tests that everyone sees a burned pile before it goes: played by a person and by a bot, when someone plays on at once, and at the end of a round. It also tests that the last card of a round is seen before the result.

`test/ui-take.js` tests that everyone sees who takes the pile, with 8 players, on a phone and in a wide window: by a person and by a bot, with a face-down card that does not fit, when the next player plays on at once, after a reconnect and with reduced motion.

`test/ui-moved.js` tests the game under a path and the forward from the old address.

`test/shots.js` and `docs/pictures.js`, which make pictures, run the same way.

## Hosting

Put the server behind a reverse proxy with TLS that does not buffer server-sent events. `deploy.sh` expects a host with Podman and systemd. An example service file is [docs/zweeds-pesten.container](docs/zweeds-pesten.container).

```sh
DEPLOY_HOST=root@your-server QUADLET=docs/zweeds-pesten.container ./deploy.sh
DEPLOY_HOST=root@your-server ./deploy.sh --page   # only public/, no restart
```

The page only uses relative addresses, so the game can have an address of its own or sit under a path. Under a path the proxy must take the path off, for example with Caddy:

```
games.example.com {
	redir /pesten /pesten/
	handle_path /pesten/* {
		reverse_proxy localhost:8082
	}
}
```

The address `https://games.sennadevos.com/pesten/` is written in the head of `public/index.html` and in `public/moved.html`, and the link to the page with all games (`https://games.sennadevos.com/`) on the start screen in `public/index.html`. Change them there if you run the game at another address. That page with all games also has the `robots.txt` and `sitemap.xml`. If it has saved a language in `localStorage` as `games:lang`, the game uses that until you choose one in the game.

### The old address

The game was at `https://pesten.sennadevos.com` before. That address has to keep working for shared invites and for players in the middle of a game, whose seat is in the browser's storage for that address. So there the proxy serves `public/moved.html` for `/` and passes everything else (`/api/`, `/share.jpg`) to the game server:

```
pesten.example.com {
	rewrite / /moved.html
	reverse_proxy localhost:8082
}
```

`moved.html` sends the browser to the new address with the game code, seats, name and settings after the `#`, which browsers do not send to a server. `takeOver()` in `index.html` takes them out of the address bar and saves what is valid and not there yet.

## Status

The game works and is live at https://games.sennadevos.com/pesten/.

## License

[MIT](LICENSE)
