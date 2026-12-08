# CockFighting

Golf side-game tracker for players and golf clubs. The app never holds or moves money; it works out who owes whom.

- `app/` – the scorer app (open `app/index.html` in a browser)
  - `games.js` – scoring rules for every game (Skins, Nassau, Wolf, Nines, Vegas, Scotch, Birdies)
  - `app.js` – the Play and Setup screens
  - `style.css` – look and feel
- `events/` – event sign-up pages (create an event, share a link, players sign up, waitlist, balanced groups)
- `index.html` – marketing home page (the site's front page)
- `brand/` – logo and font exploration
- `tests/games.test.js` – scoring tests: `node tests/games.test.js`

## Website

The site is plain HTML, CSS and JavaScript with no build step, so any static host can serve the repository as is.
On Vercel: import the repository, choose the "Other" framework preset, and deploy. Every push to `main` redeploys.
