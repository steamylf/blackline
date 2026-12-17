// Riot credentials and API access. Runs only in the main process: keys never reach the page.
//
// WHERE TO CONNECT APPROVED CREDENTIALS
//   1. Copy config/credentials.example.json to the path returned by credentialsPath()
//      (%APPDATA%\Blackline\credentials.json on Windows) and fill in your production key.
//   2. Restart the app. status() reports whether the key was found.
//   3. To show real data, build a provider in the page that calls new main-process IPC
//      handlers backed by the functions below (see README, "Connecting approved credentials").
//
// Riot's approved APIs cover match history and ranked data (VAL-MATCH-V1, VAL-RANKED-V1),
// plus account data through Riot Sign-On (RSO). They do not provide a live in-match feed,
// and players who hide their name must stay hidden.

const { app } = require('electron');
const path = require('path');
const fs = require('fs');

const PLACEHOLDER = /^(RGAPI-x+|your|replace|todo|)$/i;

function credentialsPath() { return path.join(app.getPath('userData'), 'credentials.json'); }
function examplePath() { return path.join(__dirname, '..', 'config', 'credentials.example.json'); }

function load() {
  try {
    const raw = JSON.parse(fs.readFileSync(credentialsPath(), 'utf8'));
    return raw && typeof raw === 'object' ? raw : null;
  } catch (e) {
    return null;
  }
}

function status() {
  const c = load();
  if (!c) return { configured: false, message: 'No credentials file yet.' };
  const key = String(c.riotApiKey || '').trim();
  if (!key || PLACEHOLDER.test(key)) return { configured: false, message: 'The credentials file has no API key yet.' };
  const region = c.shard || 'eu';
  const rso = c.rso && c.rso.clientId ? ', RSO client set' : '';
  return { configured: true, message: `key ending …${key.slice(-4)}, shard ${region}${rso}` };
}

async function riotGet(url) {
  const c = load(); if (!c || !c.riotApiKey) throw new Error('No Riot API key configured');
  const res = await fetch(url, { headers: { 'X-Riot-Token': c.riotApiKey } });
  if (res.status === 429) throw new Error('Rate limited by Riot API; retry after ' + (res.headers.get('retry-after') || '?') + 's');
  if (!res.ok) throw new Error('Riot API error ' + res.status);
  return res.json();
}

// Ready-to-use calls for when you wire a real provider. Shards: ap, br, eu, kr, latam, na.
function shard() { const c = load(); return (c && c.shard) || 'eu'; }
const api = {
  matchlist: (puuid) => riotGet(`https://${shard()}.api.riotgames.com/val/match/v1/matchlists/by-puuid/${encodeURIComponent(puuid)}`),
  match: (matchId) => riotGet(`https://${shard()}.api.riotgames.com/val/match/v1/matches/${encodeURIComponent(matchId)}`),
  leaderboard: (actId, size = 50) => riotGet(`https://${shard()}.api.riotgames.com/val/ranked/v1/leaderboards/by-act/${encodeURIComponent(actId)}?size=${size}`),
};

// ---------- HenrikDev API key (unofficial third-party Valorant API, api.henrikdev.xyz) ----------
// Saved in the same credentials.json, read only here. The page only learns whether a key is
// set and its last 4 characters.
function save(c) {
  const file = credentialsPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(c, null, 2), { encoding: 'utf8', mode: 0o600 });
}
function henrikStatus() {
  const k = String((load() || {}).henrikApiKey || '').trim();
  return k ? { set: true, hint: '…' + k.slice(-4) } : { set: false };
}
function setHenrikKey(key) {
  key = String(key || '').trim();
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(key)) return { ok: false, error: 'That does not look like a HenrikDev key (letters, numbers and dashes, usually starting HDEV-).' };
  const c = load() || {}; c.henrikApiKey = key; save(c);
  return Object.assign({ ok: true }, henrikStatus());
}
function clearHenrikKey() {
  const c = load(); if (c && c.henrikApiKey) { delete c.henrikApiKey; save(c); }
  return henrikStatus();
}

// Your recent matches (newest first, up to 10) from HenrikDev's v3 match endpoint.
// HenrikDev only has FINISHED matches: there is no live in-game feed.
const REGIONS = ['eu', 'na', 'ap', 'kr', 'latam', 'br'];
async function henrikMatches(q) {
  q = q || {};
  const puuid = q.puuid == null ? null : String(q.puuid);
  if (puuid !== null && !/^[0-9a-f-]{36}$/i.test(puuid)) return { ok: false, error: 'http', message: 'Bad player ID.' };
  if (process.env.BLACKLINE_HENRIK_FAKE) { // testing only: serve a saved response instead of calling the API
    const data = JSON.parse(fs.readFileSync(process.env.BLACKLINE_HENRIK_FAKE, 'utf8')).data;
    if (puuid) data.forEach((m, i) => { const all = m.players.all_players; all[(i + puuid.charCodeAt(0)) % all.length].puuid = puuid; });
    if (puuid && q.light) { // same games, in the stored-matches shape
      if (process.env.BLACKLINE_HENRIK_FAKE_LIGHT === 'fail') return { ok: false, error: 'http', message: 'HenrikDev error 500.' };
      return { ok: true, data: data.map((m) => { const p = m.players.all_players.find((x) => x.puuid === puuid);
        return { meta: { id: m.metadata.matchid, map: { name: m.metadata.map }, mode: m.metadata.mode, started_at: new Date(m.metadata.game_start * 1000).toISOString() },
          stats: { puuid, team: p.team, character: { name: p.character }, tier: p.currenttier, score: p.stats.score, kills: p.stats.kills, deaths: p.stats.deaths, assists: p.stats.assists,
            shots: { head: p.stats.headshots, body: p.stats.bodyshots, leg: p.stats.legshots }, damage: { made: p.damage_made } },
          teams: { red: m.teams.red.rounds_won, blue: m.teams.blue.rounds_won } }; }) };
    }
    return { ok: true, data };
  }
  const key = String((load() || {}).henrikApiKey || '').trim();
  if (!key) return { ok: false, error: 'nokey' };
  const region = REGIONS.includes(q.region) ? q.region : 'eu';
  let url;
  if (puuid) {
    // another player's recent games, by their player ID. `light`: just that player's line from each game
    // (much smaller reply); otherwise the full matches.
    url = q.light ? `https://api.henrikdev.xyz/valorant/v1/by-puuid/stored-matches/${region}/${puuid}?size=10`
      : `https://api.henrikdev.xyz/valorant/v3/by-puuid/matches/${region}/${puuid}?size=10`;
  } else {
    const name = String(q.name || '').trim(), tag = String(q.tag || '').trim().replace(/^#/, '');
    if (!name || !tag || name.length > 32 || tag.length > 8) return { ok: false, error: 'noriotid' };
    url = `https://api.henrikdev.xyz/valorant/v3/matches/${region}/${encodeURIComponent(name)}/${encodeURIComponent(tag)}?size=10`;
  }
  let res;
  try {
    res = await fetch(url, { headers: { Authorization: key, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
  } catch (e) { return { ok: false, error: 'network', message: 'Could not reach HenrikDev (' + e.message + ').' }; }
  if (res.status === 401 || res.status === 403) return { ok: false, error: 'badkey', message: 'HenrikDev rejected the API key.' };
  if (res.status === 404) return { ok: false, error: 'notfound', message: 'No player or matches found for that Riot ID in this region.' };
  if (res.status === 429) return { ok: false, error: 'ratelimit', message: 'HenrikDev rate limit reached; trying again shortly.' };
  if (!res.ok) return { ok: false, error: 'http', message: 'HenrikDev error ' + res.status + '.' };
  try { const j = await res.json(); return { ok: true, data: Array.isArray(j.data) ? j.data : [] }; }
  catch (e) { return { ok: false, error: 'http', message: 'HenrikDev sent an unreadable reply.' }; }
}

module.exports = { credentialsPath, examplePath, status, api, load, henrikStatus, setHenrikKey, clearHenrikKey, henrikMatches };
