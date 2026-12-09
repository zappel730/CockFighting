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
- `app/cockfight.js` – Cock Fight points per hole result; tests: `node tests/cockfight.test.js`

## Website

The site is plain HTML, CSS and JavaScript with no build step, so any static host can serve the repository as is.
On Vercel: import the repository, choose the "Other" framework preset, and deploy. Every push to `main` redeploys.

## Database (Supabase)

Event sign-ups on the live site are stored in Supabase.

- `supabase/schema.sql` creates the tables and access rules. Paste it into the Supabase SQL Editor and run it. It is safe to run again.
- `events/config.js` holds the Project URL and the publishable key. Both are meant to be public.
- Never commit the secret / service_role key or the database password.
- Organizers must sign in (emailed link) and can only manage their own groups and events.
- Golfers can sign in too, so their groups and sign-ups follow them across devices, or sign up as guests with no account.
- Groups keep one roster and one link for a series of events. An organizer can add every member to a group event at once,
  and a new event in a group copies the settings of the group's latest event.
