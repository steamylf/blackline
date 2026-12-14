// Simulated live-match provider. Produces the same snapshot shape a real provider would.
window.BL = window.BL || {};

(function () {
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const PHASE = { buy: 30, combat: 100, planted: 45, end: 7 };
  const KILL_POINTS = [0, 70, 90, 110, 130, 150]; // indexed by enemies alive before the kill

  class SimulatedProvider {
    constructor(opts) {
      this.opts = Object.assign({ speed: 6, seed: 0, roundsToWin: 13, overtime: true }, opts || {});
      this.listeners = [];
      this.timer = null;
      this.paused = false;
      this.rng = mulberry32(this.opts.seed || (Date.now() & 0xffffffff));
      this.newMatch();
    }

    // ---------- public interface ----------
    get kind() { return 'simulated'; }
    onUpdate(fn) { this.listeners.push(fn); return () => { this.listeners = this.listeners.filter((f) => f !== fn); }; }
    start() {
      if (this.timer) return;
      let last = performance.now();
      this.timer = setInterval(() => {
        const now = performance.now(); const dt = Math.min(0.5, (now - last) / 1000); last = now;
        if (!this.paused) this.advance(dt * this.opts.speed);
      }, 100);
    }
    stop() { clearInterval(this.timer); this.timer = null; }
    setSpeed(s) { this.opts.speed = Math.max(0.5, Math.min(40, Number(s) || 1)); }
    setOptions(o) { Object.assign(this.opts, o || {}); }
    togglePause() { this.paused = !this.paused; this.emit([]); return this.paused; }
    skipRound() {
      const m = this.match, startRound = m.round, startMatch = m.id;
      for (let i = 0; i < 4000 && m.round === startRound && this.match.id === startMatch && !m.over; i++) this.advance(0.5, true);
      this.emit([]);
    }
    newMatch() {
      this.match = this.createMatch();
      this.pending = [];
      this.beginRound();
      this.emit([{ type: 'matchStart' }]);
    }

    // ---------- match generation ----------
    r(a, b) { return a + this.rng() * (b - a); }
    ri(a, b) { return Math.floor(this.r(a, b + 1)); }
    pick(arr) { return arr[Math.floor(this.rng() * arr.length)]; }
    shuffle(arr) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

    pickAgents() {
      const byRole = (role) => this.shuffle(BL.AGENTS.filter((a) => a.role === role));
      const chosen = [byRole('Controller')[0], byRole('Initiator')[0], byRole('Sentinel')[0], byRole('Duelist')[0]];
      const rest = this.shuffle(BL.AGENTS.filter((a) => !chosen.includes(a)));
      chosen.push(rest[0]);
      return this.shuffle(chosen);
    }

    partySizes() {
      const sizes = []; let left = 5;
      while (left > 0) {
        const roll = this.rng();
        const s = Math.min(left, roll < 0.5 ? 1 : roll < 0.78 ? 2 : roll < 0.9 ? 3 : roll < 0.96 ? 4 : 5);
        sizes.push(s); left -= s;
      }
      return sizes;
    }

    createMatch() {
      const avgTier = this.ri(6, 21);
      const players = []; const usedNames = new Set();
      ['ally', 'enemy'].forEach((team, ti) => {
        const agents = this.pickAgents();
        const sizes = this.partySizes(); let partyIdx = 0, inParty = 0;
        for (let i = 0; i < 5; i++) {
          if (inParty >= sizes[partyIdx]) { partyIdx++; inParty = 0; }
          inParty++;
          let gameName;
          do { gameName = this.pick(BL.NAME_A) + this.pick(BL.NAME_B) + (this.rng() < 0.4 ? this.ri(1, 99) : ''); } while (usedNames.has(gameName));
          usedNames.add(gameName);
          const tier = Math.max(0, Math.min(24, avgTier + this.ri(-2, 2) + (avgTier >= 21 && this.rng() < 0.15 ? 3 : 0)));
          const self = team === 'ally' && i === 0;
          const hidden = !self && this.rng() < 0.12; // players who hide their name stay hidden
          const p = {
            id: 'p' + ti + i, team, self,
            puuid: (() => { // same shape as a real Riot PUUID: 8-4-4-4-12 hex
              const h = Array.from({ length: 4 }, () => Math.floor(this.rng() * 0x100000000).toString(16).padStart(8, '0')).join('');
              return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
            })(),
            gameName: hidden ? null : gameName,
            tagLine: hidden ? null : (this.rng() < 0.5 ? String(this.ri(1000, 9999)) : this.pick(['EUW', 'NA1', 'vlr', 'ttv', 'zz', '000', 'gg'])),
            hidden,
            agent: agents[i].name, role: agents[i].role,
            tier, rr: tier >= 24 ? this.ri(450, 900) : tier >= 21 ? this.ri(0, 280) : this.ri(0, 99),
            peakTier: Math.min(24, tier + (this.rng() < 0.35 ? 0 : this.ri(1, 4))),
            wr: Math.round(this.r(40, 63)), level: this.ri(20, 480),
            party: team[0] + partyIdx, partySize: sizes[partyIdx],
            skill: tier + this.r(-2.5, 2.5),
            hsBase: this.r(0.12, 0.34) + tier * 0.004,
            stats: { kills: 0, deaths: 0, assists: 0, damage: 0, score: 0, head: 0, body: 0, leg: 0, firstBloods: 0, firstDeaths: 0, plants: 0, defuses: 0, kastRounds: 0, rounds: 0 },
            roundScores: [],
            alive: true, hp: 100, credits: 800, loadout: 0, weapon: 'Classic', armor: 0,
          };
          p.history = this.pastGames(p, avgTier);
          players.push(p);
        }
      });
      return {
        id: 'sim-' + Math.floor(this.rng() * 1e9).toString(36),
        map: this.pick(BL.MAPS), mode: 'Competitive', source: 'simulated',
        players, allyScore: 0, enemyScore: 0, round: 0, phase: 'buy', phaseTime: PHASE.buy,
        allyStartsAtk: this.rng() < 0.5, side: 'ATK', planted: false, spikeTime: 0, combatElapsed: 0,
        rounds: [], killfeed: [], over: false, winner: null, endTimer: 0, lossStreak: { ally: 0, enemy: 0 },
        version: 0,
      };
    }

    // Last 10 competitive games, newest first. Shaped like what VAL-MATCH-V1 gives per player.
    pastGames(p, avgTier) {
      const games = []; let hoursAgo = this.r(0.3, 6);
      const form = (p.skill - avgTier) * 0.035; // better-than-lobby players frag more
      for (let i = 0; i < 10; i++) {
        const won = this.rng() < p.wr / 100;
        const ot = this.rng() < 0.08;
        const loserScore = ot ? 12 + this.ri(0, 2) : this.ri(3, 11);
        const winScore = ot ? loserScore + 2 : 13;
        const rounds = winScore + loserScore;
        const kpr = Math.max(0.35, 0.72 + form + this.r(-0.22, 0.25) + (won ? 0.06 : -0.05));
        const kills = Math.round(rounds * kpr);
        const deaths = Math.max(4, Math.round(rounds * Math.max(0.45, 0.74 - form * 0.6 + this.r(-0.15, 0.15) + (won ? -0.05 : 0.05))));
        const assists = Math.round(rounds * this.r(0.12, 0.38) * (p.role === 'Initiator' || p.role === 'Controller' ? 1.3 : 0.9));
        const acs = Math.round(kills / rounds * 205 + assists / rounds * 30 + this.r(25, 70));
        games.push({
          map: this.pick(BL.MAPS), agent: this.rng() < 0.6 ? p.agent : this.pick(BL.AGENTS.filter((a) => a.role === p.role)).name,
          won, score: won ? `${winScore}-${loserScore}` : `${loserScore}-${winScore}`, kills, deaths, assists, acs,
          rrChange: won ? this.ri(14, 26) : -this.ri(12, 24), hoursAgo: Math.round(hoursAgo),
        });
        hoursAgo += this.r(0.6, 30);
      }
      return games;
    }

    // ---------- round flow ----------
    allySide(round) {
      const m = this.match; const half = this.opts.roundsToWin - 1;
      let atk;
      if (round < half) atk = m.allyStartsAtk;
      else if (round < half * 2) atk = !m.allyStartsAtk;
      else atk = ((round - half * 2) % 2 === 0) ? m.allyStartsAtk : !m.allyStartsAtk;
      return atk ? 'ATK' : 'DEF';
    }
    teamSide(team) { const s = this.match.side; return team === 'ally' ? s : (s === 'ATK' ? 'DEF' : 'ATK'); }

    beginRound() {
      const m = this.match; const half = this.opts.roundsToWin - 1;
      m.side = this.allySide(m.round);
      m.phase = 'buy'; m.phaseTime = PHASE.buy; m.planted = false; m.combatElapsed = 0;
      m.roundEvents = { kills: 0, firstDone: false, deaths: {}, traded: {}, killsBy: {} };
      const resetEcon = m.round === 0 || m.round === half;
      const ot = m.round >= half * 2;
      m.players.forEach((p) => {
        p.alive = true; p.hp = 100; p.roundKills = 0; p.roundAssist = false; p.roundScore = 0;
        if (resetEcon) p.credits = 800;
        if (ot) p.credits = 5000;
        this.buy(p, resetEcon);
      });
    }

    buy(p, pistol) {
      let spend, tier;
      if (pistol) { tier = 'eco'; spend = Math.min(p.credits, this.pick([400, 500, 650, 800])); p.armor = spend >= 650 ? 25 : 0; }
      else if (p.credits >= 3900) { tier = 'full'; spend = Math.min(p.credits, this.ri(3900, 4700)); p.armor = 50; }
      else if (p.credits >= 2200 && this.rng() < 0.6) { tier = 'half'; spend = this.ri(1800, Math.min(p.credits, 2900)); p.armor = 25; }
      else { tier = 'eco'; spend = Math.min(p.credits, this.ri(0, 600)); p.armor = 0; }
      p.weapon = this.pick(BL.WEAPONS[tier]);
      p.credits -= spend; p.loadout = spend; p.buyTier = tier;
    }

    alive(team) { return this.match.players.filter((p) => p.team === team && p.alive); }

    advance(dt, silent) {
      const m = this.match; const events = [];
      let remaining = dt;
      while (remaining > 0) {
        const step = Math.min(remaining, 0.25); remaining -= step;
        if (m.over) {
          m.endTimer -= step;
          if (m.endTimer <= 0) { this.newMatch(); return; }
          continue;
        }
        m.phaseTime -= step;
        if (m.phase === 'buy') {
          if (m.phaseTime <= 0) { m.phase = 'combat'; m.phaseTime = PHASE.combat; events.push({ type: 'combatStart' }); }
        } else if (m.phase === 'combat' || m.phase === 'planted') {
          m.combatElapsed += step;
          this.combatStep(step, events);
        } else if (m.phase === 'end') {
          if (m.phaseTime <= 0) {
            if (m.over) break;
            m.round++; this.beginRound(); events.push({ type: 'roundStart', round: m.round });
          }
        }
      }
      if (!silent || events.length) this.emit(events);
    }

    combatStep(step, events) {
      const m = this.match;
      const atkTeam = m.side === 'ATK' ? 'ally' : 'enemy';
      const defTeam = atkTeam === 'ally' ? 'enemy' : 'ally';
      // duels: roughly one every ~5 s, faster when more players alive
      const aliveCount = this.alive('ally').length + this.alive('enemy').length;
      if (this.rng() < step * (0.04 + aliveCount * 0.018) && m.combatElapsed > 4) this.duel(events);
      if (m.phase === 'end') return;

      const atk = this.alive(atkTeam), def = this.alive(defTeam);
      if (m.phase === 'combat' && !m.planted && atk.length && m.combatElapsed > 25 && this.rng() < step * 0.011 * atk.length) {
        const planter = this.pick(atk);
        planter.stats.plants++; planter.roundScore += 25; planter.stats.score += 25;
        m.planted = true; m.phase = 'planted'; m.phaseTime = PHASE.planted;
        events.push({ type: 'plant', by: planter.id });
      }
      if (this.resolveIfDone(events)) return;
      if (m.phaseTime <= 0) {
        if (m.phase === 'planted') this.endRound(atkTeam, 'spike', events);
        else this.endRound(defTeam, 'time', events);
      } else if (m.phase === 'planted' && !atk.length && def.length) {
        // defenders attempt a defuse once all attackers are down
        if (m.phaseTime > 7 && this.rng() < 0.9) {
          const d = this.pick(def); d.stats.defuses++; d.roundScore += 25; d.stats.score += 25;
          this.endRound(defTeam, 'defuse', events, d.id);
        } else this.endRound(atkTeam, 'spike', events);
      }
    }

    resolveIfDone(events) {
      const m = this.match;
      const atkTeam = m.side === 'ATK' ? 'ally' : 'enemy';
      const defTeam = atkTeam === 'ally' ? 'enemy' : 'ally';
      const atk = this.alive(atkTeam), def = this.alive(defTeam);
      if (!def.length) { this.endRound(atkTeam, m.planted ? 'spike' : 'elim', events); return true; }
      if (!atk.length && !m.planted) { this.endRound(defTeam, 'elim', events); return true; }
      return false;
    }

    duel(events) {
      const m = this.match; const A = this.alive('ally'), E = this.alive('enemy');
      if (!A.length || !E.length) return;
      const a = this.pick(A), e = this.pick(E);
      const gear = (p) => (p.buyTier === 'full' ? 1.2 : p.buyTier === 'half' ? 0.4 : 0);
      const edge = (a.skill - e.skill) * 0.12 + (gear(a) - gear(e)) * 0.9 + (A.length - E.length) * 0.15 + (a.hp - e.hp) / 140;
      const aWins = this.rng() < 1 / (1 + Math.exp(-edge));
      const killer = aWins ? a : e, victim = aWins ? e : a;
      const enemiesAlive = this.alive(victim.team).length;

      // hits on the victim
      const hits = this.ri(1, 4); let head = 0, body = 0, leg = 0;
      for (let i = 0; i < hits; i++) { const r = this.rng(); if (r < killer.hsBase) head++; else if (r < 0.9) body++; else leg++; }
      if (hits === 1) { head = 1; body = 0; leg = 0; }
      const headshot = head > 0 && this.rng() < 0.75;
      // assists from teammates who chipped damage earlier
      const mates = this.alive(killer.team).filter((p) => p !== killer);
      let assistDmg = 0; const assisters = [];
      mates.forEach((p) => { if (this.rng() < 0.13) { const d = this.ri(20, 80); assistDmg += d; p.stats.damage += d; p.roundScore += d + 25; p.stats.score += d + 25; p.stats.assists++; p.roundAssist = true; assisters.push(p.id); } });
      const victimHp = victim.hp + (victim.armor || 0);
      const dmg = Math.max(30, victimHp - Math.min(assistDmg, victimHp - 30));
      killer.stats.damage += dmg; killer.stats.head += head; killer.stats.body += body; killer.stats.leg += leg;
      // victim usually lands some damage first
      const back = this.rng() < 0.55 ? this.ri(10, 90) : 0;
      if (back) { killer.hp = Math.max(1, killer.hp - back); victim.stats.damage += back; victim.stats.body += 1; victim.roundScore += back; victim.stats.score += back; }

      const pts = KILL_POINTS[Math.min(5, enemiesAlive)] + (killer.roundKills >= 1 ? 50 : 0);
      killer.stats.kills++; killer.roundKills++; killer.stats.score += dmg + pts; killer.roundScore += dmg + pts;
      victim.stats.deaths++; victim.alive = false; victim.hp = 0;
      killer.credits = Math.min(9000, killer.credits + 200);
      const re = m.roundEvents; const t = m.combatElapsed;
      re.deaths[victim.id] = { t, killer: killer.id };
      // trade: if the victim's teammate died to this victim within 5s, mark them traded
      Object.keys(re.deaths).forEach((id) => { const d = re.deaths[id]; if (d.killer === victim.id && t - d.t <= 5) re.traded[id] = true; });
      let first = false;
      if (!re.firstDone) { re.firstDone = true; first = true; killer.stats.firstBloods++; victim.stats.firstDeaths++; }
      const ev = { type: 'kill', killer: killer.id, victim: victim.id, assisters, headshot, weapon: killer.weapon, first, round: m.round, t: Date.now() };
      m.killfeed.unshift(ev); if (m.killfeed.length > 40) m.killfeed.pop();
      events.push(ev);
      this.resolveIfDone(events);
    }

    endRound(winner, how, events, by) {
      const m = this.match; if (m.phase === 'end') return;
      const loser = winner === 'ally' ? 'enemy' : 'ally';
      const re = m.roundEvents;
      m.players.forEach((p) => {
        p.stats.rounds++;
        if (p.roundKills > 0 || p.roundAssist || p.alive || re.traded[p.id]) p.stats.kastRounds++;
        p.roundScores.push(p.roundScore);
      });
      if (winner === 'ally') m.allyScore++; else m.enemyScore++;
      m.lossStreak[winner] = 0; m.lossStreak[loser] = Math.min(2, m.lossStreak[loser] + 1);
      const lossBonus = [1900, 2400, 2900][m.lossStreak[loser] - 1];
      const loserPlanted = m.planted && this.teamSide(loser) === 'ATK';
      m.players.forEach((p) => {
        const add = p.team === winner ? 3000 : lossBonus + (loserPlanted ? 300 : 0);
        p.credits = Math.min(9000, p.credits + (p.team === loser && p.alive && how === 'time' ? 1000 : add));
      });
      const teamValue = (t) => m.players.filter((p) => p.team === t).reduce((s, p) => s + p.loadout, 0);
      m.rounds.push({ n: m.round + 1, winner, how, side: m.side, allyLoadout: teamValue('ally'), enemyLoadout: teamValue('enemy') });
      m.phase = 'end'; m.phaseTime = PHASE.end;
      events.push({ type: 'roundEnd', winner, how, round: m.round, by });

      const W = this.opts.roundsToWin; const a = m.allyScore, e = m.enemyScore;
      const done = this.opts.overtime ? ((a >= W || e >= W) && Math.abs(a - e) >= 2) : (a >= W || e >= W);
      if (done) {
        m.over = true; m.winner = a > e ? 'ally' : 'enemy'; m.endTimer = 25;
        events.push({ type: 'matchEnd', winner: m.winner });
      }
    }

    emit(events) {
      this.match.version++;
      this.match.paused = this.paused;
      this.listeners.forEach((fn) => { try { fn(this.match, events); } catch (err) { console.error(err); } });
    }
  }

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

  BL.SimulatedProvider = SimulatedProvider;
})();
