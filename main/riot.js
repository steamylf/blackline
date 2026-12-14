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

module.exports = { credentialsPath, examplePath, status, api, load, henrikStatus, setHenrikKey, clearHenrikKey };
