// Real match data from HenrikDev (api.henrikdev.xyz), fetched by the main process with your key.
// HenrikDev, like Riot's own API, only has FINISHED matches: Blackline shows your most recent
// match and checks for a new one every minute. There is no live in-game feed. Nothing is shown until
// a match you play after opening Blackline has finished.
(function () {
  'use strict';
  const BL = (window.BL = window.BL || {});
  const POLL_MS = 60 * 1000;

  // Derived stats and the variables custom formulas can use.
  BL.playerVars = function (p) {
    const s = p.stats, rounds = Math.max(1, s.rounds), hits = s.head + s.body + s.leg;
    const reg = BL.regLookup ? BL.regLookup(p) : null;
    return {
      verified: reg && reg.verified && !p.hidden ? 1 : 0, flagged: reg && reg.flags && reg.flags.length ? 1 : 0,
      kills: s.kills, deaths: s.deaths, assists: s.assists, damage: s.damage, rounds: s.rounds,
      acs: s.rounds ? Math.round(s.score / rounds) : 0,
      adr: s.rounds ? Math.round(s.damage / rounds) : 0,
      hs: hits ? Math.round((s.head / hits) * 100) : 0,
      kast: s.rounds ? Math.round((s.kastRounds / rounds) * 100) : 0,
      wr: p.wr, rr: p.rr, tier: p.tier, peakTier: p.peakTier, level: p.level,
      firstBloods: s.firstBloods, firstDeaths: s.firstDeaths, plants: s.plants, defuses: s.defuses,
      credits: p.credits, alive: p.alive ? 1 : 0, partySize: p.partySize, ally: p.team === 'ally' ? 1 : 0,
    };
  };

  const ROLE_OF = {}; (BL.AGENTS || []).forEach((a) => { ROLE_OF[a.name.toLowerCase()] = a.role; });
  const HOW = (t) => (/defus/i.test(t) ? 'defuse' : /detonat|bomb|spike/i.test(t) ? 'spike' : /time|expir/i.test(t) ? 'time' : 'elim');
  const lc = (s) => String(s || '').toLowerCase();
  const tierOf = (cur) => (Number(cur) >= 3 ? Math.min(24, Number(cur) - 3) : null); // Henrik: 0 unranked, 3 Iron 1 … 27 Radiant

  // One HenrikDev v3 match -> Blackline's match model, seen from `me` (the player whose Riot ID is set).
  BL.fromHenrik = function (raw, me) {
    const meta = raw.metadata || {};
    const all = (raw.players && raw.players.all_players) || [];
    const mine = all.find((p) => lc(p.name) === lc(me.name) && lc(p.tag) === lc(me.tag)) || all[0];
    if (!mine) return null;
    const myTeam = lc(mine.team);
    const rounds = raw.rounds || [], kills = (raw.kills || []).slice().sort((a, b) => (a.round - b.round) || (a.kill_time_in_round - b.kill_time_in_round));
    const roundsPlayed = meta.rounds_played || rounds.length;

    // parties
    const partyIdx = {}, partySize = {};
    all.forEach((p) => { if (p.party_id) partySize[p.party_id] = (partySize[p.party_id] || 0) + 1; });
    const players = all.map((p, i) => {
      const team = lc(p.team) === myTeam ? 'ally' : 'enemy';
      const s = p.stats || {};
      if (p.party_id && !(p.party_id in partyIdx)) partyIdx[p.party_id] = Object.keys(partyIdx).length;
      const solo = !p.party_id || partySize[p.party_id] < 2;
      const hidden = !!(p.incognito || p.is_incognito); // never reveal players who hide their name
      return {
        id: 'p' + i, team, self: p === mine, puuid: p.puuid,
        gameName: hidden ? null : p.name, tagLine: hidden ? null : p.tag, hidden,
        agent: p.character || '?', role: ROLE_OF[lc(p.character)] || '',
        tier: tierOf(p.currenttier), rr: null, peakTier: null, wr: null, level: p.level || 0,
        party: solo ? 'solo-' + i : team[0] + partyIdx[p.party_id], partySize: solo ? 1 : partySize[p.party_id],
        stats: { kills: s.kills || 0, deaths: s.deaths || 0, assists: s.assists || 0, damage: p.damage_made || 0, score: s.score || 0,
          head: s.headshots || 0, body: s.bodyshots || 0, leg: s.legshots || 0, firstBloods: 0, firstDeaths: 0, plants: 0, defuses: 0,
          kastRounds: 0, rounds: roundsPlayed },
        roundScores: [], alive: true, hp: 100, credits: 0, loadout: 0, history: [],
      };
    });
    const byPuuid = {}; players.forEach((p) => { byPuuid[p.puuid] = p; });

    // rounds: winner, how, side, loadouts, per-round score, plants/defuses
    const allyIsRed = myTeam === 'red';
    const mRounds = rounds.map((r, i) => {
      const redAtk = i < 12 ? true : i < 24 ? false : (i % 2 === 0);
      const allyAtk = allyIsRed ? redAtk : !redAtk;
      let aL = 0, eL = 0;
      (r.player_stats || []).forEach((ps) => {
        const p = byPuuid[ps.player_puuid]; if (!p) return;
        p.roundScores.push(ps.score || 0);
        const lv = (ps.economy && ps.economy.loadout_value) || 0;
        if (p.team === 'ally') aL += lv; else eL += lv;
      });
      const planter = r.plant_events && r.plant_events.planted_by && byPuuid[r.plant_events.planted_by.puuid];
      if (planter) planter.stats.plants++;
      const defuser = r.defuse_events && r.defuse_events.defused_by && byPuuid[r.defuse_events.defused_by.puuid];
      if (defuser) defuser.stats.defuses++;
      return { n: i + 1, winner: lc(r.winning_team) === myTeam ? 'ally' : 'enemy', how: HOW(r.end_type), side: allyAtk ? 'ATK' : 'DEF', allyLoadout: aL, enemyLoadout: eL };
    });

    // kill feed, first bloods, and KAST (kill, assist, survived or traded within 5 s)
    const kast = {}; const mark = (p, n) => { if (p) (kast[p.id] = kast[p.id] || new Set()).add(n); };
    const killfeed = [];
    for (let n = 0; n < roundsPlayed; n++) {
      const rk = kills.filter((k) => k.round === n);
      const dead = new Set();
      rk.forEach((k, j) => {
        const a = byPuuid[k.killer_puuid], v = byPuuid[k.victim_puuid]; if (!a || !v) return;
        if (j === 0) { a.stats.firstBloods++; v.stats.firstDeaths++; }
        mark(a, n); (k.assistants || []).forEach((x) => mark(byPuuid[x.assistant_puuid], n));
        dead.add(v.id);
        // traded: the killer dies to the victim's team within 5 s
        const t = k.kill_time_in_round || 0;
        if (rk.some((k2) => k2.victim_puuid === k.killer_puuid && (k2.kill_time_in_round || 0) - t <= 5000 && (k2.kill_time_in_round || 0) >= t)) mark(v, n);
        killfeed.push({ type: 'kill', killer: a.id, victim: v.id, assisters: (k.assistants || []).map((x) => (byPuuid[x.assistant_puuid] || {}).id).filter(Boolean),
          headshot: false, weapon: k.damage_weapon_name || 'Ability', first: j === 0, round: n, t: (k.kill_time_in_match || 0) + n });
      });
      players.forEach((p) => { if (!dead.has(p.id)) mark(p, n); });
    }
    players.forEach((p) => { p.stats.kastRounds = kast[p.id] ? kast[p.id].size : 0; });
    killfeed.reverse(); // newest first

    const teams = raw.teams || {};
    const allyT = teams[myTeam] || {}, enemyT = teams[myTeam === 'red' ? 'blue' : 'red'] || {};
    const allyScore = allyT.rounds_won != null ? allyT.rounds_won : mRounds.filter((r) => r.winner === 'ally').length;
    const enemyScore = enemyT.rounds_won != null ? enemyT.rounds_won : mRounds.filter((r) => r.winner === 'enemy').length;
    const startedAt = meta.game_start ? meta.game_start * 1000 : Date.now();
    return {
      id: 'hdev-' + (meta.matchid || startedAt), map: meta.map || '?', mode: meta.mode || 'Match', source: 'henrik',
      players, allyScore, enemyScore, round: Math.max(0, mRounds.length - 1), phase: 'end', phaseTime: 0,
      side: mRounds.length ? mRounds[mRounds.length - 1].side : 'ATK', rounds: mRounds, killfeed,
      over: true, winner: allyScore === enemyScore ? 'draw' : allyScore > enemyScore ? 'ally' : 'enemy',
      endedAt: startedAt + (meta.game_length > 100000 ? meta.game_length : (meta.game_length || 0) * 1000), version: 1,
    };
  };

  // Your last 10 games (from the same request) -> the focus panel's "Last 10 games" for YOU.
  function historyFor(list, me) {
    return list.map((raw) => {
      const all = (raw.players && raw.players.all_players) || [];
      const p = all.find((x) => lc(x.name) === lc(me.name) && lc(x.tag) === lc(me.tag)); if (!p) return null;
      const meta = raw.metadata || {}, s = p.stats || {}, teams = raw.teams || {};
      const mine = teams[lc(p.team)] || {}, other = teams[lc(p.team) === 'red' ? 'blue' : 'red'] || {};
      const rounds = meta.rounds_played || 1;
      return { map: meta.map || '?', agent: p.character || '?', won: !!mine.has_won,
        score: `${mine.rounds_won || 0}-${other.rounds_won || 0}`, kills: s.kills || 0, deaths: s.deaths || 0, assists: s.assists || 0,
        acs: Math.round((s.score || 0) / rounds), rrChange: 0,
        hoursAgo: meta.game_start ? Math.max(0, Math.round((Date.now() / 1000 - meta.game_start) / 3600)) : 0 };
    }).filter(Boolean);
  }

  class HenrikProvider {
    constructor(opts) { this.opts = opts; this.listeners = []; this.statusListeners = []; this.match = null; this.timer = null; }
    get kind() { return 'henrik'; }
    onUpdate(fn) { this.listeners.push(fn); }
    onStatus(fn) { this.statusListeners.push(fn); }
    status(s) { this.lastStatus = s; this.statusListeners.forEach((fn) => fn(s)); }
    start() { this.poll(); this.timer = setInterval(() => this.poll(), POLL_MS); }
    stop() { clearInterval(this.timer); this.timer = null; }
    refresh() { this.poll(); }
    async poll() {
      const host = window.companion; const me = this.opts.me;
      if (!host || !host.henrikMatches) { this.status({ state: 'error', error: 'desktop', message: 'Real match data only loads in the desktop app.' }); return; }
      if (!me || !me.name || !me.tag) { this.status({ state: 'error', error: 'noriotid', message: 'Enter your Riot ID in Settings.' }); return; }
      if (this.busy) return; this.busy = true;
      this.status({ state: 'checking', match: this.match });
      let r; try { r = await host.henrikMatches({ name: me.name, tag: me.tag, region: me.region }); } catch (e) { r = { ok: false, error: 'network', message: e.message }; }
      this.busy = false;
      if (!r.ok) { this.status({ state: 'error', error: r.error, message: r.message, match: this.match }); return; }
      const list = r.data.filter((d) => d && d.players && d.players.all_players && d.teams && (d.teams.red || d.teams.blue));
      // Only matches that finish AFTER Blackline was opened are shown. The first successful check
      // just remembers your latest existing match so it is never displayed.
      const latestId = list.length ? ((list[0].metadata || {}).matchid || 'none') : 'none';
      if (this.baseline === undefined) {
        this.baseline = latestId;
        this.status({ state: 'waiting', match: null, checkedAt: Date.now() }); return;
      }
      if (!list.length || latestId === this.baseline) { this.status({ state: 'waiting', match: this.match, checkedAt: Date.now() }); return; }
      const m = BL.fromHenrik(list[0], me);
      if (m) {
        const self = m.players.find((p) => p.self); if (self) self.history = historyFor(list, me);
        const isNew = !this.match || this.match.id !== m.id;
        if (isNew) { this.match = m; this.listeners.forEach((fn) => { try { fn(m, [{ type: 'newMatch' }]); } catch (e) { console.error(e); } }); }
      }
      this.status({ state: 'waiting', match: this.match, checkedAt: Date.now() });
    }
  }
  BL.HenrikProvider = HenrikProvider;
})();
