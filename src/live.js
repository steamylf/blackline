// Real match data from HenrikDev (api.henrikdev.xyz), fetched by the main process with your key.
// HenrikDev, like Riot's own API, only has FINISHED matches: Blackline shows your most recent
// match and checks for a new one every minute. There is no live in-game feed. Nothing is shown until
// a match you play after opening Blackline has finished.
(function () {
  'use strict';
  const BL = (window.BL = window.BL || {});
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const POLL_MS = 60 * 1000;
  const LIVE_MS = 5000; // how often the Riot Client on this PC is asked about your current match
  const PARALLEL = 5;         // player histories fetched at the same time
  const PER_MINUTE = 25;      // HenrikDev basic keys allow 30 requests a minute; keep a little spare
  const HIST_TTL = 2 * 3600e3; // saved last-10 results are reused for 2 hours
  const HIST_KEY = 'blackline.hist.v1';

  // Rolling one-minute request budget shared by every HenrikDev call.
  const budget = {
    times: [],
    async take() {
      for (;;) {
        const now = Date.now(); this.times = this.times.filter((t) => now - t < 60000);
        if (this.times.length < PER_MINUTE) { this.times.push(now); return; }
        await sleep(this.times[0] + 60000 - now + 50);
      }
    },
  };
  // Last-10 results saved on this PC between sessions (players who hide their name are never looked up).
  const histCache = {
    data: (() => { try { return JSON.parse(localStorage.getItem(HIST_KEY) || '{}') || {}; } catch (e) { return {}; } })(),
    get(id) { const e = this.data[id]; return e && Date.now() - e.at < HIST_TTL ? e : null; },
    set(id, h) {
      this.data[id] = { at: Date.now(), h };
      const keep = Object.entries(this.data).filter(([, e]) => Date.now() - e.at < HIST_TTL).sort((a, b) => b[1].at - a[1].at).slice(0, 300);
      this.data = Object.fromEntries(keep);
      try { localStorage.setItem(HIST_KEY, JSON.stringify(this.data)); } catch (e) {}
    },
  };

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

  // Your CURRENT match (agent select or in game), from the Riot Client on this PC -> Blackline's match model.
  // There are no live stats: the board shows who is playing, their rank and their last 10 games.
  BL.fromLive = function (r) {
    const lm = r.match;
    const players = lm.players.map((p, i) => ({
      id: 'p' + i, team: p.ally ? 'ally' : 'enemy', self: p.self, puuid: p.puuid,
      gameName: p.hidden ? null : p.gameName, tagLine: p.hidden ? null : p.tagLine, hidden: p.hidden,
      agent: p.agent || (r.state === 'pregame' ? 'Picking…' : '?'), role: ROLE_OF[lc(p.agent)] || '',
      tier: tierOf(p.tier), rr: null, peakTier: null, wr: null, level: p.level || 0,
      party: 'solo-' + i, partySize: 1,
      stats: { kills: 0, deaths: 0, assists: 0, damage: 0, score: 0, head: 0, body: 0, leg: 0, firstBloods: 0, firstDeaths: 0, plants: 0, defuses: 0, kastRounds: 0, rounds: 0 },
      roundScores: [], alive: true, hp: 100, credits: 0, loadout: 0, history: [], historyState: p.hidden ? 'hidden' : 'queued',
    }));
    return { id: lm.id + ':' + r.state, matchId: lm.id, map: lm.map, mode: lm.mode, phase: 'live', liveState: r.state, over: false, players, rounds: [], killfeed: [],
      round: 0, side: '', allyScore: 0, enemyScore: 0, source: 'riotclient', startedAt: Date.now(), version: 1 };
  };

  // A player's last 10 games -> the focus panel's "Last 10 games". `isMe` picks the player out of each match.
  function historyFor(list, isMe) {
    return list.map((raw) => {
      const all = (raw.players && raw.players.all_players) || [];
      const p = all.find(isMe); if (!p) return null;
      const meta = raw.metadata || {}, s = p.stats || {}, teams = raw.teams || {};
      const mine = teams[lc(p.team)] || {}, other = teams[lc(p.team) === 'red' ? 'blue' : 'red'] || {};
      const rounds = meta.rounds_played || 1;
      return { id: meta.matchid, map: meta.map || '?', agent: p.character || '?', won: !!mine.has_won,
        score: `${mine.rounds_won || 0}-${other.rounds_won || 0}`, kills: s.kills || 0, deaths: s.deaths || 0, assists: s.assists || 0,
        acs: Math.round((s.score || 0) / rounds), rrChange: 0,
        hoursAgo: meta.game_start ? Math.max(0, Math.round((Date.now() / 1000 - meta.game_start) / 3600)) : 0 };
    }).filter(Boolean).slice(0, 10);
  }
  // HenrikDev "stored matches" (one line per game for this player) -> the same last-10 shape.
  function historyFromStored(list, puuid) {
    return (Array.isArray(list) ? list : []).map((g) => {
      const st = g && g.stats, meta = (g && g.meta) || {};
      if (!st || typeof st.kills !== 'number' || (st.puuid && st.puuid !== puuid)) return null;
      const t = lc(st.team), num = (v) => (v && typeof v === 'object' ? v.rounds_won || 0 : Number(v) || 0);
      const mine = num((g.teams || {})[t]), other = num((g.teams || {})[t === 'red' ? 'blue' : 'red']);
      const started = Date.parse(meta.started_at) || 0;
      return { id: meta.id, map: (meta.map && meta.map.name) || meta.map || '?', agent: (st.character && st.character.name) || '?', won: mine > other,
        score: `${mine}-${other}`, kills: st.kills || 0, deaths: st.deaths || 0, assists: st.assists || 0,
        acs: Math.round((st.score || 0) / Math.max(1, mine + other)), rrChange: 0,
        hoursAgo: started ? Math.max(0, Math.round((Date.now() - started) / 3600e3)) : 0 };
    }).filter(Boolean).slice(0, 10);
  }
  const winRate = (h) => (h.length ? Math.round((100 * h.filter((g) => g.won).length) / h.length) : null);
  function setHistory(p, h) { p.history = h; p.wr = winRate(h); p.historyState = 'done'; }

  class HenrikProvider {
    constructor(opts) { this.opts = opts; this.listeners = []; this.statusListeners = []; this.match = null; this.timer = null; }
    get kind() { return 'henrik'; }
    onUpdate(fn) { this.listeners.push(fn); }
    onStatus(fn) { this.statusListeners.push(fn); }
    status(s) { this.lastStatus = s; this.statusListeners.forEach((fn) => fn(s)); }
    start() { this.poll(); this.timer = setInterval(() => this.poll(), POLL_MS); this.livePoll(); this.liveTimer = setInterval(() => this.livePoll(), LIVE_MS); }
    stop() { clearInterval(this.timer); clearInterval(this.liveTimer); this.timer = null; this.stopped = true; }
    refresh() { this.poll(); this.livePoll(); }
    async poll() {
      const host = window.companion; const me = this.opts.me;
      if (!host || !host.henrikMatches) { this.status({ state: 'error', error: 'desktop', message: 'Real match data only loads in the desktop app.' }); return; }
      if (!me || !me.name || !me.tag) { this.status({ state: 'error', error: 'noriotid', message: 'Enter your Riot ID in Settings.' }); return; }
      if (this.busy) return; this.busy = true;
      this.status({ state: 'checking', match: this.match });
      await budget.take(); let r; try { r = await host.henrikMatches({ name: me.name, tag: me.tag, region: me.region }); } catch (e) { r = { ok: false, error: 'network', message: e.message }; }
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
      if (!list.length || latestId === this.baseline || (this.match && this.match.phase !== 'live' && latestId === this.match.id)) { this.status({ state: 'waiting', match: this.match, checkedAt: Date.now() }); return; }
      const m = BL.fromHenrik(list[0], me);
      if (m) {
        const self = m.players.find((p) => p.self);
        if (self) setHistory(self, historyFor(list, (x) => lc(x.name) === lc(me.name) && lc(x.tag) === lc(me.tag)));
        const isNew = !this.match || this.match.id !== m.id || this.match.phase === 'live';
        if (isNew) { this.match = m; this.emit(m, 'newMatch'); this.loadHistories(m); }
      }
      this.status({ state: 'waiting', match: this.match, checkedAt: Date.now() });
    }
  }
  // In agent select / in game: show who is in your match straight away, then fill in their last 10 games.
  HenrikProvider.prototype.livePoll = async function () {
    const host = window.companion;
    if (!host || !host.liveCurrent || this.liveBusy || this.stopped) return;
    this.liveBusy = true;
    let r; try { r = await host.liveCurrent((this.opts.me && this.opts.me.region) || this.opts.region || 'eu'); } catch (e) { r = { ok: false, error: 'network' }; }
    this.liveBusy = false;
    this.liveStatus = r.ok ? r.state : r.error;
    if (!r.ok || r.state === 'idle' || !r.match) { if (this.lastStatus) this.status(this.lastStatus); return; }
    const cur = this.match;
    if (cur && cur.phase === 'live' && cur.matchId === r.match.id) {
      // same match: agent select -> in game adds the enemy team and locked agents
      if (cur.liveState === r.state && cur.players.length === r.match.players.length && cur.players.every((p, i) => p.agent === (r.match.players[i].agent || p.agent))) return;
      const next = BL.fromLive(r);
      next.players.forEach((p) => { const old = cur.players.find((o) => o.puuid === p.puuid); if (old && old.historyState === 'done') { setHistory(p, old.history); } });
      this.match = next; this.emit(next, 'newMatch'); this.loadHistories(next); this.status({ state: 'live', match: next }); return;
    }
    if (cur && (cur.matchId || cur.id) === r.match.id) return; // finished stats for this match are already showing
    const m = BL.fromLive(r);
    this.match = m; this.emit(m, 'newMatch'); this.loadHistories(m);
    this.status({ state: 'live', match: m });
  };

  // After a match appears, fetch every other player's last 10 games, one request at a time so the
  // key stays inside HenrikDev's rate limit. Players who hide their name are skipped on purpose.
  HenrikProvider.prototype.emit = function (m, type) { this.listeners.forEach((fn) => { try { fn(m, [{ type }]); } catch (e) { console.error(e); } }); };
  HenrikProvider.prototype.loadHistories = async function (m) {
    const host = window.companion, region = (this.opts.me && this.opts.me.region) || this.opts.region || 'eu';
    const todo = m.players.filter((p) => (!p.self || m.phase === 'live') && !p.hidden && p.puuid && p.historyState !== 'done');
    m.players.forEach((p) => { if (p.historyState !== 'done') p.historyState = p.hidden ? 'hidden' : todo.includes(p) ? 'queued' : 'none'; });
    // players seen in the last few hours come straight from the saved cache
    const fetchList = todo.filter((p) => { const hit = histCache.get(p.puuid); if (hit) { setHistory(p, hit.h); return false; } return true; });
    this.emit(m, 'history');
    const stale = () => this.stopped || this.match !== m; // a newer match (or new settings) took over
    let stop = false;
    const one = async (p) => {
      p.historyState = 'loading';
      const ask = async (light) => {
        for (let tries = 0; ; tries++) {
          await budget.take(); if (stale() || stop) return null;
          let r; try { r = await host.henrikMatches({ puuid: p.puuid, region, light }); } catch (e) { r = { ok: false, error: 'network', message: e.message }; }
          if (r.ok || r.error !== 'ratelimit' || tries >= 3) return r;
          await sleep(15000); // HenrikDev says slow down: wait and try again
        }
      };
      // light reply first (just this player's line per game); the full matches if that fails
      let r = await ask(true), h = r && r.ok ? historyFromStored(r.data, p.puuid) : null;
      if (r && (r.error === 'badkey' || r.error === 'nokey')) { stop = true; }
      else if (!h || !h.length) {
        const full = await ask(false);
        if (full && full.ok) h = historyFor((full.data || []).filter((d) => d && d.players && d.players.all_players && d.teams), (x) => x.puuid === p.puuid);
        else if (full) r = full;
      }
      if (stale()) return;
      if (h && h.length) { histCache.set(p.puuid, h); setHistory(p, h); }
      else { p.historyState = 'error'; p.historyError = !r || r.ok || r.error === 'notfound' ? 'No recent games found.' : (r.message || 'Could not load.'); }
      this.emit(m, 'history');
    };
    // several at once: the shared budget keeps the key under HenrikDev's per-minute limit
    const queue = fetchList.slice();
    await Promise.all(Array.from({ length: Math.min(PARALLEL, queue.length) }, async () => { while (queue.length && !stop && !stale()) await one(queue.shift()); }));
    if (stop && !stale()) { todo.forEach((x) => { if (x.historyState !== 'done') { x.historyState = 'error'; x.historyError = 'HenrikDev rejected the API key.'; } }); this.emit(m, 'history'); }
  };
  BL.HenrikProvider = HenrikProvider;
})();
