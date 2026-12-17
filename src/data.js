// Static reference data shared by the simulator and the UI.
window.BL = window.BL || {};

BL.AGENTS = [
  { name: 'Jett', role: 'Duelist' }, { name: 'Raze', role: 'Duelist' }, { name: 'Reyna', role: 'Duelist' },
  { name: 'Phoenix', role: 'Duelist' }, { name: 'Neon', role: 'Duelist' }, { name: 'Iso', role: 'Duelist' },
  { name: 'Yoru', role: 'Duelist' }, { name: 'Waylay', role: 'Duelist' },
  { name: 'Sova', role: 'Initiator' }, { name: 'Skye', role: 'Initiator' }, { name: 'Fade', role: 'Initiator' },
  { name: 'Breach', role: 'Initiator' }, { name: 'KAY/O', role: 'Initiator' }, { name: 'Gekko', role: 'Initiator' },
  { name: 'Tejo', role: 'Initiator' },
  { name: 'Omen', role: 'Controller' }, { name: 'Brimstone', role: 'Controller' }, { name: 'Viper', role: 'Controller' },
  { name: 'Astra', role: 'Controller' }, { name: 'Harbor', role: 'Controller' }, { name: 'Clove', role: 'Controller' },
  { name: 'Killjoy', role: 'Sentinel' }, { name: 'Cypher', role: 'Sentinel' }, { name: 'Sage', role: 'Sentinel' },
  { name: 'Chamber', role: 'Sentinel' }, { name: 'Deadlock', role: 'Sentinel' }, { name: 'Vyse', role: 'Sentinel' },
];

BL.ROLE_COLORS = { Duelist: '#e8a33d', Initiator: '#7fb3ff', Controller: '#b18cff', Sentinel: '#8fd18a' };

// tier index 0..24 (Iron 1 .. Radiant)
BL.RANK_NAMES = ['Iron', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Ascendant', 'Immortal', 'Radiant'];
BL.RANK_COLORS = ['#6b6b6b', '#a0714f', '#b7c0c4', '#e2b84a', '#41b8c4', '#c38cf2', '#3fbf7a', '#d6455a', '#f6e7a1'];
// null tier = unranked / unknown
BL.rankLabel = function (tier) {
  if (tier == null || tier < 0) return 'Unranked';
  if (tier >= 24) return 'Radiant';
  const g = Math.floor(tier / 3), d = (tier % 3) + 1;
  return BL.RANK_NAMES[g] + ' ' + d;
};
BL.rankShort = function (tier) {
  if (tier == null || tier < 0) return '—';
  if (tier >= 24) return 'RAD';
  const g = Math.floor(tier / 3), d = (tier % 3) + 1;
  return ['IRN', 'BRZ', 'SLV', 'GLD', 'PLT', 'DIA', 'ASC', 'IMM'][g] + d;
};
BL.rankColor = function (tier) { return tier == null || tier < 0 ? '#55555c' : BL.RANK_COLORS[Math.min(8, Math.floor(tier / 3))]; };

BL.MAPS = ['Ascent', 'Bind', 'Haven', 'Split', 'Lotus', 'Sunset', 'Icebox', 'Breeze', 'Pearl', 'Abyss', 'Fracture'];

// Fictional name parts for simulated Riot IDs
BL.NAME_A = ['night', 'void', 'ember', 'quiet', 'hollow', 'static', 'velvet', 'iron', 'paper', 'lunar', 'neon', 'frost',
  'cobalt', 'saint', 'wild', 'ghost', 'rapid', 'mellow', 'sour', 'crisp', 'astral', 'lost', 'tiny', 'grim'];
BL.NAME_B = ['fox', 'owl', 'byte', 'kite', 'moth', 'pike', 'wren', 'lynx', 'crow', 'drift', 'ray', 'spark', 'tide',
  'fern', 'echo', 'pulse', 'shade', 'mint', 'nova', 'reed', 'hawk', 'koi', 'dune', 'flux'];

BL.WEAPONS = {
  eco: ['Classic', 'Ghost', 'Sheriff', 'Frenzy', 'Shorty'],
  half: ['Spectre', 'Marshal', 'Bulldog', 'Stinger', 'Judge'],
  full: ['Vandal', 'Phantom', 'Vandal', 'Phantom', 'Operator', 'Guardian'],
};

// Built-in stat columns. `w` is width in ch; numeric columns are right-aligned and tabular.
BL.COLUMNS = [
  { id: 'agent', label: 'Agent', w: 10 },
  { id: 'name', label: 'Riot ID', w: 20 },
  { id: 'rank', label: 'Rank', w: 12 },
  { id: 'peak', label: 'Peak', w: 6 },
  { id: 'kda', label: 'K / D / A', w: 12, num: true },
  { id: 'acs', label: 'ACS', w: 5, num: true },
  { id: 'hs', label: 'HS%', w: 5, num: true },
  { id: 'adr', label: 'ADR', w: 5, num: true },
  { id: 'kast', label: 'KAST', w: 5, num: true },
  { id: 'wr', label: 'WR', w: 5, num: true },
  { id: 'last10', label: 'Last 10', w: 10, num: true },
  { id: 'party', label: 'Party', w: 5 },
];

// Profile links shown on each scoreboard row. {name}, {tag} and {puuid} (player ID) are filled in, URL-encoded.
// A template left empty shows a greyed-out button. Hosts must also be listed in main/main.js PROFILE_HOSTS.
BL.PROFILE_LINKS = [
  { id: 'trn', label: 'TRN', title: 'tracker.gg profile', template: 'https://tracker.gg/valorant/profile/riot/{name}%23{tag}/overview' },
  { id: 'vtl', label: 'VTL', title: 'vtl.lol profile', template: 'https://vtl.lol/id/{puuid}' },
];
BL.profileUrl = function (link, p) {
  // No links for hidden players: a player-ID link would reveal who they are.
  if (!link.template || p.hidden || !p.gameName) return null;
  if (link.template.includes('{puuid}') && !p.puuid) return null;
  return link.template.replace('{name}', encodeURIComponent(p.gameName)).replace('{tag}', encodeURIComponent(p.tagLine))
    .replace('{puuid}', encodeURIComponent(p.puuid || ''));
};

// Variables exposed to custom formulas (documented in the admin portal)
BL.FORMULA_VARS = {
  kills: 'Kills this match', deaths: 'Deaths', assists: 'Assists', acs: 'Average combat score',
  adr: 'Average damage per round', hs: 'Headshot % (0-100)', kast: 'KAST % (0-100)', wr: 'Win rate % (0-100)',
  rr: 'Current RR', tier: 'Rank tier 0-24', peakTier: 'Peak tier 0-24', damage: 'Total damage',
  rounds: 'Rounds played', firstBloods: 'First kills', firstDeaths: 'First deaths', plants: 'Spike plants',
  defuses: 'Spike defuses', credits: 'Current credits', alive: '1 if alive this round', partySize: 'Party size',
  ally: '1 if on your team', level: 'Account level',
  verified: '1 if you verified them', flagged: '1 if you flagged them',
};

// Verified badge (blue scalloped seal with a white tick). Hovering it says "Verified".
BL.verifiedBadge = function () {
  return '<span class="verified" title="Verified" aria-label="Verified"><svg viewBox="0 0 22 22" width="15" height="15" aria-hidden="true">' +
    '<path fill="#1d9bf0" d="M20.4 11c0-1.3-.8-2.4-2-2.9.4-1.2.2-2.6-.7-3.5-.9-.9-2.3-1.1-3.5-.7C13.7 2.7 12.4 1.9 11 1.9S8.3 2.7 7.8 3.9c-1.2-.4-2.6-.2-3.5.7-.9.9-1.1 2.3-.7 3.5C2.4 8.6 1.6 9.7 1.6 11s.8 2.4 2 2.9c-.4 1.2-.2 2.6.7 3.5.9.9 2.3 1.1 3.5.7.5 1.2 1.8 2 3.2 2s2.7-.8 3.2-2c1.2.4 2.6.2 3.5-.7.9-.9 1.1-2.3.7-3.5 1.2-.5 2-1.6 2-2.9z"/>' +
    '<path fill="#fff" d="M9.6 14.7 6.3 11.4l1.2-1.2 2.1 2.1 4.9-4.9 1.2 1.2z"/></svg></span>';
};
