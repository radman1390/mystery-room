# MYSTERY ROOM — اتاق معما

A Persian, right-to-left party game: a group of friends join one room, each receives a
different fragment of the truth, and a murder case that nobody can solve alone.

Two servers share one rulebook (`server/game.js`):

- **Online (production):** a Cloudflare Worker (`worker/index.js`) serving the built
  client, room state in D1 and live updates through Freebuff Sites realtime, deployed at
  **https://mystery-room-ibnz2g-preview.freebuff.site**.
- **Local:** one Node process — Express + Socket.IO for real-time play, with Vite in
  middleware mode (no second process, HMR included).

---

## Run it

Requirements: **Node.js 20.19+** (tested on Node 24). No database, no accounts, no keys.

The browser client talks to the Worker HTTP API (`/api/*`), so run the app on the Workers
runtime locally (D1 + realtime helper, see `wrangler.jsonc` and
`freebuff-realtime/README.md`):

```bash
npm install
npm run build && npm run worker:build

# terminal 1 — realtime helper
npx wrangler dev --local -c freebuff-realtime/wrangler.jsonc --inspector-port 9230

# terminal 2 — the game (Worker + D1 + dist)
node node_modules/wrangler/bin/wrangler.js dev --local -c wrangler.jsonc --port 8787 --inspector-port 9229
```

Then open **http://127.0.0.1:8787**.
Open a second tab (or send the room link / code to a phone on your network) to join as
another player. The room needs **2 to 6 players**.

> `npm run dev` still starts the old Node/Socket.IO server on port 3000, but only
> `tests/flow.mjs` uses it now — the browser UI needs the Worker above.

Production:

```bash
npm run build
npm start          # serves dist + sockets on PORT (default 3000)
```

Server flow test (with the dev server already running; real sockets, 3- and 6-player rooms,
and all three endings):

```bash
node tests/flow.mjs
# or: URL=http://127.0.0.1:3000 node tests/flow.mjs
```

Online flow test (the same HTTP API the browser uses; works against a local Worker or the
deployed site, two players through to the ending):

```bash
npm run test:online -- https://mystery-room-ibnz2g-preview.freebuff.site
```

Screenshots of the deployed game (lobby, personal card and the detective's notebook at
1280px and 360px) live in `screenshots/`.

Typecheck: `npm run typecheck`

Environment variables (all optional):

| Name | Meaning |
| --- | --- |
| `PORT` | HTTP port, default `3000` |
| `PREVIEW_HOST` | Comma-separated extra hostnames Vite's dev server should accept (for tunnels/preview proxies). `localhost` and `127.0.0.1` always work. |

> In dev, `server/index.js` starts Vite inside the Node process. Editing server files
> needs a restart; editing `src/` hot-reloads.

---

## How it plays

Lobby → Briefing → Personal secrets → Discussion → Group choice → Final vote → Reveal → Scores.

1. **Lobby.** No sign-up: a nickname and a 4-character room code. The host sets the table
   size (3–6) and starts once everyone is in. The host badge follows the host, and moves
   to another connected player if the host drops.
2. **Briefing.** The case file: the mansion, the guests, the body.
3. **Personal secrets.** Each player privately receives a card: a witness transcript, a
   clue photograph, a suspect dossier, the forensic note that contradicts the reported
   time of death, and one planted message designed to mislead. Everyone confirms they
   have read it. Cards can be re-read at any time (in the secrets step, and through
   "کارتِ شخصیِ تو" during discussion).
4. **Discussion.** Public room chat for everyone, plus one-to-one private messages that
   only the two participants can see. The server filters every message per viewer.

   The **detective's notebook** («دفترِ کارآگاه») opens from every phase as a side panel
   (a fourth tab on mobile) without stopping the audio or the chat. Everything in it is
   per player and kept in `localStorage` under
   `mystery-room:detective:v1:<room>:<player>`, so it survives a refresh and two tabs stay
   two different notebooks:

   - **مدارک** — select text in your own cards and mark it yellow (important), red
     (suspicious) or blue (a time). Highlights are anchored to the exact text, not to a
     scroll position.
   - **یادداشت** — free notes, plus one note attached to each highlight (click a highlight
     to read or edit its note).
   - **نقشه** — the paper floor plan of the mansion with pins per room and timed links
     between two rooms (21:58, 22:05, 23:20).
   - **تخته** — cards of people, documents and clocks, joined with red thread; private, with
     one **نشان دادن به گروه** button that posts a read-only copy to the room chat.
   - **خط زمان** — evidence chips on the three clocks of the night; a slot with more than
     one contradictory claim is flagged as a contradiction.
5. **Group choice.** Two majority votes: where to search (the study / the garden under the
   third pine) and whom to interrogate last (پروانه / the colonel). The first branch
   decides *which ending is reachable*; the second picks the ending inside that branch.
6. **Final vote.** Every player names a culprit **and** guesses which player held the
   misleading card.
7. **Reveal & scores.** The chosen ending, the full truth with an hour-by-hour timeline,
   why every fragment was necessary, and everyone's ballot.

Scoring: **100** for the correct culprit, **40** for correctly identifying the player
holding the misleading card.

The shared board travels as a `board` message through the same chat path as text (server
side: `board:share` → `cleanBoard` in `server/game.js`), so it is filtered per viewer like
every other message and never exposes a private board.

Flexible 2–6 players: in a two-player game each side holds three fragments (the
misleading voicemail stays with a single holder), five essential fragments are merged into
fewer, larger cards for 3 and 4 players, and a sixth card (the auditor's ledger — motive)
appears in a 6-player game. The misleading card is always held by exactly one player, so the guess is always
meaningful.

The room has a disabled **"تماسِ صوتی · به‌زودی"** button, reserved for the later WebRTC
piece.

---

## The case: «شبِ آخر در عمارت کاج»

Bahrām Kāji, a retired radio sound engineer, is found dead in his study at 23:20 during a
snowed-in farewell dinner. The lights went out for four minutes at 21:58. Everyone agrees
on 23:20 — until the forensic copy that leaked out of the house says he died between
21:55 and 22:25. Five guests each hold one piece: a maid's interview transcript that
records a heeled step at 22:03 and a voice at 23:15 saying the same sentence twice with
the same two coughs; a Polaroid from under the rug showing the wall clock at 22:04 with
the reel-to-reel already loaded and the bronze owl missing from its dusty base; the
confidential file on the young archivist, who was in the garage with the electrician and
who once joked about the machine's loop quirk; the examiner's note that the body was moved
and the blow came from above; and an anonymous voicemail that points at the colonel and
the garden. The truth is a lie about time rather than a lie about the body — and only the
combination names the killer.

---

## File layout

```
index.html                 RTL shell, Persian metadata
package.json               scripts: dev / build / start / typecheck
vite.config.ts             client build
tsconfig.json
src/
  main.tsx                 entry, bundles Vazirmatn locally
  App.tsx                  socket session, routing between Home and Room
  types.ts                 shared client types (mirrors server state)
  styles.css               the whole design system: dark, amber/blood, RTL, mobile-first
  lib/
    socket.ts              Socket.IO client, ack helper, per-tab session storage
    fa.ts                  Persian digits, clock, initials
    detective.ts           notebook data, local storage, highlight splitting
  components/
    Home.tsx               create / join
    Lobby.tsx              room code, invite link, player list, host controls
    Room.tsx               game shell: header, phase rail, tabs, secret modal
    Chat.tsx               public chat + private DM threads (and shared boards)
    phases.tsx             briefing, secrets, discussion, choice, vote, reveal, scores
    SecretCard.tsx         the sealed personal card
    Polaroid.tsx           the clue photo, drawn locally as SVG (no image hosting)
    Detective.tsx          the detective's notebook panel (5 tabs)
    BoardView.tsx          read-only board renderer for the shared board in chat
  detective.css            panel, evidence map and board styles
server/
  index.js                 single process: Socket.IO + Vite middleware / dist
  rooms.js                 authoritative rooms, phases, ballots, scoring, sanitisation
  case.js                  the case, fragments, player-count bundles, branches, endings
tests/
  flow.mjs                 end-to-end socket test (3 and 6 players, all three endings)
  online.mjs               HTTP API test against a Worker or the deployed site
```

---

## Notes & limits (deliberate for this first piece)

- Local rooms are **in memory** (restart clears them). Online rooms live in D1: they
  survive restarts, seats in the lobby are freed after five minutes offline, and rooms
  idle for six hours are pruned. No accounts, no sign-up.
- In the lobby, a disconnected player keeps their seat for 30 seconds so a refresh can
  rejoin; after that the seat is freed for someone else.
- One case. The state machine (`study/garden` × `parvaneh/colonel` → three endings) is
  ready for more cases, but only this one is authored.
- No voice or video. The room shows a disabled placeholder button.
- `sessionStorage` holds the room code and player id, so two tabs are two different
  players, and a refreshed tab rejoins its seat automatically.
