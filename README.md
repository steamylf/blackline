# Blackline

A desktop match companion for Valorant: pure black theme, a fully customisable panel layout, three presets,
a lobby view of both teams, and an admin portal for adding your own features.

- **In agent select and in game:** Blackline reads who is in your current match from the Riot Client on this PC
  and shows every player with their rank and **last 10 games** (W-L and K/D), loaded one player at a time from
  HenrikDev. Players who hide their name in-game stay hidden, and their history is not looked up.
- **After the match:** the full scoreboard, kill feed and round timeline from HenrikDev replace the live view.

Needs a HenrikDev API key and your region (⚙ Settings). Reading the Riot Client uses its local, unofficial
interface: it only reads, never touches the game, and your Riot tokens only go to Riot's own servers — but Riot does
not officially support third-party apps using it, so use it at your own discretion.

See `PLAN.md` for the design.

## Launch on your PC

**Needs:** Windows 10/11 and Node.js 18 or newer (`node -v` to check; get the LTS version from nodejs.org).

- **Easiest:** double-click **`Launch Blackline.bat`**. The first run installs Electron, which takes a minute.
- **From a terminal** in this folder:
  ```powershell
  npm install
  npm start
  ```
- **Browser preview** (no Electron needed, but no window controls, credentials or admin): run `npm run preview`
  and open http://localhost:5180.

If `npm start` says Electron failed to install, run `node node_modules\electron\install.js` once.

## Using it

| Action | How |
|---|---|
| Switch preset | Preset dropdown: Compact overlay, Lobby scoreboard, or Minimal round bar. Each preset remembers your own changes to it. |
| Move or resize panels | **Edit layout** (or press `E`), drag a header, drag the bottom-right corner. Panels snap to a 16 px grid. |
| Show or hide panels | **Panels ▾**, or the × on a panel header while editing |
| Stat columns | **Columns ▾** |
| Opacity / scale | Toolbar sliders, also in ⚙ Settings |
| Overlay over the game | ⚙ → Always on top, Auto-hide toolbar, Click-through. Run Valorant in *Windowed Fullscreen* so overlays show on top. |
| Data | **Check now** looks for a new finished match immediately; otherwise it checks every minute |
| Back up your setup | ⚙ → Export setup / Import setup (one JSON file) |

Global shortcuts: `Ctrl+Shift+X` turns click-through on or off, and `Ctrl+Shift+H` shows or hides the window.

Everything saves automatically on this PC: layout, opacity, scale, visible columns, and window size per preset.

## Performance while gaming

**Game mode** (⚙ → Performance, on by default) keeps Blackline out of your game's way:

- every Blackline process runs at *below normal* priority, so Windows gives the game CPU time first;
- the window redraws at most 4 times a second, with no animations;
- nothing is drawn while the window is minimised, hidden (`Ctrl+Shift+H`) or fully covered.

Measured on the development PC: about 20% of one CPU core in total (a few percent of the whole
processor) and well under 1% of the graphics card, against roughly 69% of a core before.
Keep **Use graphics card** on: switching it off moves the drawing onto the CPU and costs more.
Run Valorant in *windowed fullscreen* if you want the overlay on top; in exclusive fullscreen,
Windows does not show other windows over the game at all.

## Admin portal (owner only)

Only the PC holding the owner's private admin key gets the **Admin** button. On every other copy the
button is hidden and the app refuses to open the portal. Make your PC the admin once:

```powershell
npm run admin-setup
```

This creates `%APPDATA%\Blackline\admin-key.pem` (**keep it secret and back it up**; if you lose it you
can't publish again without shipping a new public key) and writes your public key into `config/registry.json`.
The first time you open the portal you also create an admin login (username + PIN). Change it under
**Backup & security**. Five wrong attempts lock the sign-in for 30 seconds.

### Verified marks, custom names and flags (seen by everyone)

**Admin → Players & flags.** Add players from the current lobby or by Riot ID, then:
- **Verified**: shows a teal ✓ after their name.
- **Custom display name**: replaces their Riot ID on every board. The real ID shows on hover.
- **Flags**: suspected cheating, wintrading, boosting or smurfing. These show as *suspected* (`CHEAT?`).
  Each flag needs a written reason and is dated. Your appeal contact is shown with every flag.
- **Announcement**: a notice bar at the top of everyone's app.

Press **Publish to everyone**. The list is signed with your private key. Every copy of the app downloads it
every 5 minutes and checks the signature against the public key in `config/registry.json`. It ignores any
file that wasn't signed by you, and any older copy (rollback protection). Players with hidden names are
matched by player ID only: they can carry a flag, but never a custom name or ✓ that could reveal them.

**Hosting the list (one time, free with GitHub):** see **Admin → Publishing**. In short, create a public repo,
make a fine-grained token with *Contents: read and write* on that repo only, and add it to
`%APPDATA%\Blackline\credentials.json`:
```json
"registryPublish": { "github": { "token": "…", "repo": "you/blackline-registry", "path": "registry.json", "branch": "main" } }
```
Then publish once, save the address `https://raw.githubusercontent.com/you/blackline-registry/main/registry.json`
in **Publishing**, and ship `config/registry.json` with the app. GitHub's raw files can take up to about
5 minutes to refresh.

Flagging named players publicly carries real risk: false accusations can be defamatory, and Riot's
developer policies limit how apps may label players. Keep reasons factual, fix mistakes quickly, and check
Riot's policies before you distribute the app widely.

### Other admin pages

- **Custom columns**: formula-based stats such as `kills / max(deaths, 1)`, with good and bad colour thresholds.
- **Custom panels**: team-vs-team stat cards, leaderboards, or text notes. They drag and snap like built-in panels.
- **Alert rules**: for example `ally == 0 && acs >= 300` gives a toast and an amber outline on that player.
- **Features**: switch built-in panels and behaviours on or off.
- **Connections**: credential status and file location.
- **Backup & security**: full export and import, reset, change PIN.

Every formula field shows a live preview against a sample match. The formula language is parsed safely:
there is no `eval`, and only the listed stats and functions are allowed.

## HenrikDev API key

Until a key is saved, a **SETUP** notice under the toolbar asks for one. Click **Add API key** (or
open ⚙ → *HenrikDev API key*), paste the key and press **Save**; the notice disappears. The key is
stored only in `%APPDATA%\Blackline\credentials.json` as `henrikApiKey`, read by the main process,
never shown again in full, and never included in exports. **Remove key** brings the notice back.
HenrikDev's API is an unofficial third-party service with its own terms and rate limits.

## Connecting approved credentials

Credentials are read only by the app's background process. They never go into the page, browser storage,
or setup exports.

1. Register an app on the **Riot Developer Portal** (developer.riotgames.com) and apply for a **production
   API key**. Personal or development keys expire every 24 hours. If you want each user's own account data,
   also apply for **Riot Sign-On (RSO)**.
2. Open **Admin → Connections → Open credentials folder**. The folder is `%APPDATA%\Blackline\`.
3. Copy `config/credentials.example.json` into that folder as `credentials.json` and fill in:
   ```json
   { "riotApiKey": "RGAPI-…", "shard": "eu", "rso": { "clientId": "…", "clientSecret": "…", "redirectUri": "…" } }
   ```
   `shard` is one of `ap`, `br`, `eu`, `kr`, `latam`, `na`.
4. Restart Blackline. The Connections page then shows **CREDENTIALS FOUND**.
5. To show real data, wire it in code:
   - `main/riot.js` already has authenticated calls for VAL-MATCH-V1 (match list, match details) and
     VAL-RANKED-V1 (leaderboards).
   - Add an IPC handler in `main/main.js` and a method in `main/preload.js` for each call you need.
   - Write a provider in `src/` with the same interface as `HenrikProvider` in `src/live.js`
     (`onUpdate`, `onStatus`, `start`, `stop`, `refresh`), mapping Riot's match JSON onto the same player
     and round shape. All panels, custom columns and alerts then work unchanged.

**Know the limits.** Riot's approved APIs cover match history, ranked data and RSO account data. They do
**not** provide a live, in-progress match feed, and Riot's policies forbid revealing information players
have hidden (for example, names hidden in-game). Real data will therefore fill the board after a match or
from match history. Players marked as hidden show as their agent name.

## Project layout

```
main/        Electron: windows, overlay behaviour, shortcuts, credentials (riot.js), live lobby (riotclient.js),
             signed player registry (registry.js)
scripts/     admin-setup.js (makes this PC the only admin)
src/registry.js  draws ✓, custom names and flags from the verified registry
src/         The app pages: index.html (board), admin.html (portal)
  data.js    agents, ranks, maps, columns, formula variables
  live.js    match provider: live lobby (Riot Client) + finished matches and last-10 (HenrikDev)
  sim.js     sample numbers for the admin portal's formula previews only
  expr.js    safe formula parser
  store.js   presets, persistence, import/export validation
  panels.js  panel renderers
  app.js     layout engine, toolbar, data wiring
  admin.js   admin portal
config/      credentials template
```
