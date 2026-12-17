'use strict';
// Reads who is in your CURRENT match from the Riot Client running on this PC (agent select and in game).
// It only reads: nothing is sent to the game. Your Riot tokens stay in this process and only go to Riot's
// own servers. Not an official Riot API: Riot does not support third-party use of it.
// Players who hide their name in-game are returned without a name, and are marked hidden.
const fs = require('fs');
const path = require('path');
const https = require('https');

const LOCKFILE = process.env.BLACKLINE_RIOT_LOCKFILE ||
  path.join(process.env.LOCALAPPDATA || '', 'Riot Games', 'Riot Client', 'Config', 'lockfile');
const CLIENT_PLATFORM = Buffer.from(JSON.stringify({
  platformType: 'PC', platformOS: 'Windows', platformOSVersion: '10.0.19042.1.256.64bit', platformChipset: 'Unknown',
})).toString('base64');
// region -> [glz region, shard]
const SHARDS = { eu: ['eu', 'eu'], na: ['na', 'na'], ap: ['ap', 'ap'], kr: ['kr', 'kr'], latam: ['latam', 'na'], br: ['br', 'na'] };
const QUEUES = { competitive: 'Competitive', unrated: 'Unrated', swiftplay: 'Swiftplay', spikerush: 'Spike Rush', deathmatch: 'Deathmatch',
  ggteam: 'Escalation', hurm: 'Team Deathmatch', premier: 'Premier' };
const MAPS = { ascent: 'Ascent', duality: 'Bind', triad: 'Haven', bonsai: 'Split', port: 'Icebox', foxtrot: 'Breeze',
  canyon: 'Fracture', pitt: 'Pearl', jam: 'Lotus', juliett: 'Sunset', infinity: 'Abyss', rook: 'Corrode', range: 'Range' };

function request(url, opts) {
  opts = opts || {};
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const local = u.hostname === '127.0.0.1';
    // The local client uses a self-signed certificate; only for 127.0.0.1 is that accepted.
    const req = https.request(u, { method: opts.method || 'GET', headers: opts.headers || {}, rejectUnauthorized: !local, timeout: 8000 }, (res) => {
      let body = ''; res.setEncoding('utf8');
      res.on('data', (c) => { body += c; if (body.length > 5e6) req.destroy(new Error('reply too large')); });
      res.on('end', () => { let json = null; try { json = JSON.parse(body); } catch (e) {} resolve({ status: res.statusCode, json }); });
    });
    req.on('timeout', () => req.destroy(new Error('timed out')));
    req.on('error', reject);
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

let versionCache = null;
async function clientVersion() {
  if (versionCache && Date.now() - versionCache.at < 3600e3) return versionCache.v;
  try {
    const r = await request('https://valorant-api.com/v1/version');
    const v = r.json && r.json.data && r.json.data.riotClientVersion;
    if (v) { versionCache = { at: Date.now(), v }; return v; }
  } catch (e) {}
  return versionCache ? versionCache.v : '';
}
let agentCache = null;
async function agentNames() {
  if (agentCache) return agentCache;
  try {
    const r = await request('https://valorant-api.com/v1/agents?isPlayableCharacter=true');
    const m = {}; (r.json && r.json.data || []).forEach((a) => { m[String(a.uuid).toLowerCase()] = a.displayName; });
    if (Object.keys(m).length) agentCache = m;
  } catch (e) {}
  return agentCache || {};
}

function readLockfile() {
  try {
    const [, , port, password, protocol] = fs.readFileSync(LOCKFILE, 'utf8').trim().split(':');
    if (!port || !password) return null;
    return { port, password, protocol: protocol || 'https' };
  } catch (e) { return null; }
}

async function session() {
  const lock = readLockfile();
  if (!lock) return { ok: false, error: 'noclient', message: 'Riot Client is not running.' };
  const base = (process.env.BLACKLINE_RIOT_BASE || 'https://127.0.0.1') + ':' + lock.port;
  const auth = 'Basic ' + Buffer.from('riot:' + lock.password).toString('base64');
  let r;
  try { r = await request(base + '/entitlements/v1/token', { headers: { Authorization: auth } }); }
  catch (e) { return { ok: false, error: 'noclient', message: 'Could not reach the Riot Client.' }; }
  if (r.status !== 200 || !r.json || !r.json.accessToken) return { ok: false, error: 'nologin', message: 'Sign in to the Riot Client and open Valorant.' };
  return { ok: true, puuid: r.json.subject, headers: {
    Authorization: 'Bearer ' + r.json.accessToken, 'X-Riot-Entitlements-JWT': r.json.token,
    'X-Riot-ClientPlatform': CLIENT_PLATFORM, 'X-Riot-ClientVersion': await clientVersion(),
  } };
}

// -> { ok, state: 'idle' | 'pregame' | 'ingame', match? }
async function currentMatch(region) {
  const s = await session(); if (!s.ok) return s;
  const [glz, shard] = SHARDS[region] || SHARDS.eu;
  const glzBase = process.env.BLACKLINE_RIOT_GLZ || `https://glz-${glz}-1.${shard}.a.pvp.net`;
  const pdBase = process.env.BLACKLINE_RIOT_PD || `https://pd.${shard}.a.pvp.net`;
  const get = (u) => request(u, { headers: s.headers });
  try {
    let state = 'ingame', id = null;
    let r = await get(`${glzBase}/core-game/v1/players/${s.puuid}`);
    if (r.status === 200 && r.json && r.json.MatchID) id = r.json.MatchID;
    else {
      r = await get(`${glzBase}/pregame/v1/players/${s.puuid}`);
      if (r.status === 200 && r.json && r.json.MatchID) { id = r.json.MatchID; state = 'pregame'; }
    }
    if (r.status === 400 || r.status === 401) return { ok: false, error: 'nologin', message: 'Riot session expired; restart Valorant.' };
    if (!id) return { ok: true, state: 'idle', puuid: s.puuid };
    const m = await get(state === 'ingame' ? `${glzBase}/core-game/v1/matches/${id}` : `${glzBase}/pregame/v1/matches/${id}`);
    if (m.status !== 200 || !m.json) return { ok: true, state: 'idle', puuid: s.puuid };
    const raw = m.json;
    const list = state === 'ingame' ? (raw.Players || []) : ((raw.AllyTeam && raw.AllyTeam.Players) || []).map((p) => ({ ...p, TeamID: raw.AllyTeam.TeamID }));
    const agents = await agentNames();
    // Names only for players who do NOT hide them.
    const visible = list.filter((p) => !(p.PlayerIdentity && p.PlayerIdentity.Incognito) || p.Subject === s.puuid).map((p) => p.Subject);
    const names = {};
    if (visible.length) {
      try {
        const n = await request(`${pdBase}/name-service/v2/players`, { method: 'PUT', headers: { ...s.headers, 'Content-Type': 'application/json' }, body: JSON.stringify(visible) });
        (Array.isArray(n.json) ? n.json : []).forEach((x) => { names[x.Subject] = x; });
      } catch (e) {}
    }
    const me = list.find((p) => p.Subject === s.puuid) || {};
    const mapKey = String(raw.MapID || '').split('/').pop().toLowerCase();
    return { ok: true, state, match: {
      id, map: MAPS[mapKey] || (mapKey ? mapKey[0].toUpperCase() + mapKey.slice(1) : '?'),
      mode: QUEUES[String(raw.QueueID || '').toLowerCase()] || (raw.ProvisioningFlow === 'CustomGame' ? 'Custom' : 'Match'),
      players: list.map((p) => {
        const id2 = p.PlayerIdentity || {}, hidden = !!id2.Incognito && p.Subject !== s.puuid, nm = names[p.Subject];
        return {
          puuid: p.Subject, self: p.Subject === s.puuid, ally: p.TeamID === me.TeamID, hidden,
          gameName: hidden || !nm ? null : nm.GameName, tagLine: hidden || !nm ? null : nm.TagLine,
          agent: p.CharacterID ? (agents[String(p.CharacterID).toLowerCase()] || '?') : null,
          locked: p.CharacterSelectionState ? p.CharacterSelectionState === 'locked' : true,
          tier: p.SeasonalBadgeInfo && Number.isFinite(p.SeasonalBadgeInfo.Rank) ? p.SeasonalBadgeInfo.Rank : null,
          level: id2.HideAccountLevel ? null : (id2.AccountLevel || null),
        };
      }),
    } };
  } catch (e) {
    return { ok: false, error: 'network', message: 'Could not reach Riot (' + e.message + ').' };
  }
}

module.exports = { currentMatch };
