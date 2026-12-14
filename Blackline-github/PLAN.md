# Blackline — Valorant match companion (plan)

## Screens
1. **Live board** (main window). A grid canvas holding movable panels, with a slim top bar showing the
   app name, the data source (SIMULATED / LIVE), the preset picker, edit-layout toggle, panels menu,
   columns menu, opacity and scale sliders, sim controls, and buttons for settings and admin.
2. **Admin portal** (separate window, PIN-protected). Lets you add your own features without code:
   custom stat columns (formulas), custom panels, alert rules, feature flags, simulator tuning,
   data connections, and full backup and restore.
3. **Settings drawer** (inside the live board): window behaviour (always on top, click-through),
   export and import setup, reset.

## Panels
| Panel | Shows |
|---|---|
| Round bar | Map, mode, score (teal allies vs red enemies), round number, phase and timer, side, round-history pips |
| Allies / Enemies scoreboards | 5 rows each: party marker, agent, Riot ID, rank + RR, peak, K/D/A, ACS, HS%, ADR, KAST%, win rate, plus any custom columns |
| Kill feed | Latest kills with headshot markers, alerts highlighted |
| Player focus | Selected player: all stats, per-round ACS sparkline, party mates |
| Round timeline | Every round's winner and how it ended (elim, spike, defuse, time) |
| Economy | Team credits and loadout value this round |
| Custom panels | Built in the admin portal: stat card, leaderboard, or note |

## Layout system
- Panels sit on a 16 px snap grid. Positions are stored in grid units `{x, y, w, h}`.
- **Edit mode** shows the grid; drag panels by their header, resize from the corner handle; they
  snap to the grid on release. Clicking a panel brings it to the front. Outside edit mode the layout is locked.
- Panels menu shows and hides each panel; Columns menu toggles each stat column.
- **Scale** zooms the whole canvas (60–160 %). **Opacity** fades the whole window (30–100 %), so it
  works as an overlay over the game.
- **Presets** (also resize the window):
  - *Compact overlay*: round bar plus two slim scoreboards (agent, name, rank, K/D/A, ACS), 85 % opacity, always on top.
  - *Lobby scoreboard*: everything with every column, sized for a second monitor.
  - *Minimal round bar*: just the round bar, short wide window, always on top.
- Everything saves to local storage on each change (debounced). Export writes one JSON file;
  import validates and applies it.

## Data
- One **provider interface**: `start()`, `stop()`, `onUpdate(snapshot, events)`.
- **SimulatedProvider** (default): a seeded match engine. Ten fictional players with skill ratings,
  ranks correlated to the lobby's average rank, peak ≥ current, parties of 1–5, unique agents per team.
  Rounds run buy → combat → end phases at a chosen speed (1×–20×). Kills are weighted by skill; it
  tracks damage, headshots, assists, trades, first bloods, plants and defuses, KAST, economy, and
  overtime (win by 2 after 12–12). A new match starts when one ends.
- **Riot connection** (stub): the main process reads credentials from a local file that never reaches
  the page; it reports "not configured" until you add an approved production key and Riot Sign-On
  (RSO) client. Riot's approved APIs give match history and ranked data, not a live in-match feed, and
  players who hide their name stay hidden, so the adapter is built for those limits.
- **Custom formulas** use a small safe expression language (no `eval`): stat names, `+ - * / ^`,
  comparisons, and `min max abs round floor ceil if`.

## Look
Pure black `#000` background, charcoal cards `#0d0d0f`, 1 px borders `#1f1f23`, teal `#2dd4bf` for
allies, red `#f04452` for enemies. Numbers are monospace with tabular figures in fixed-width,
right-aligned cells, so they don't shift when values change.
