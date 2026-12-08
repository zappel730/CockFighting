# CockFighting

Golf side-game tracker for players and golf clubs. The app never holds or moves money; it works out who owes whom.

- `app/` – the scorer app (open `app/index.html` in a browser)
  - `games.js` – scoring rules for every game (Skins, Nassau, Wolf, Nines, Vegas, Scotch, Birdies)
  - `app.js` – the Play and Setup screens
  - `style.css` – look and feel
- `events/` – event sign-up pages (create an event, share a link, players sign up, waitlist, balanced groups)
- `home.html` – marketing home page
- `logos.html`, `fonts.html` – brand exploration
- `index.html` – first prototype (superseded by `app/`)
- `tests/games.test.js` – scoring tests: `node tests/games.test.js`
