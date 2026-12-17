// Panel renderers. Each has mount(body, ctx) and update(body, match, ctx).
window.BL = window.BL || {};

(function () {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const PARTY_COLORS = ['#e8a33d', '#a78bfa', '#60a5fa', '#a3e635'];
  const fmtTime = (s) => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const pad = (v, n) => String(v).padStart(n, ' ');
  BL.esc = esc;

  function partyColors(match, team) {
    const map = {}; let i = 0;
    match.players.filter((p) => p.team === team).forEach((p) => {
      if (p.partySize > 1 && !(p.party in map)) map[p.party] = PARTY_COLORS[i++ % PARTY_COLORS.length];
    });
    return map;
  }

  function formatCustom(col, v) {
    return v.toFixed(col.decimals) + (col.suffix || '');
  }

  // Visible columns for scoreboards (built-in + enabled custom), in display order.
  BL.visibleColumns = function (setup, admin) {
    const cols = BL.COLUMNS.filter((c) => setup.columns.includes(c.id));
    admin.customColumns.forEach((c) => {
      if (c.enabled && setup.columns.includes('c:' + c.id)) cols.push({ id: 'c:' + c.id, label: c.label, w: Math.max(5, c.label.length + 1), num: true, custom: c });
    });
    return cols;
  };

  function cellFor(col, p, vars, pc) {
    switch (col.id) {
      case 'agent': return { key: p.agent, html: `<span class="role-dot" style="background:${BL.ROLE_COLORS[p.role]}" title="${esc(p.role)}"></span>${esc(p.agent)}` };
      case 'name': {
        const badges = BL.badgesHtml(p); const key = (p.gameName || 'h') + ':' + BL.reg.version;
        if (p.hidden) return { key, cls: 'hidden', html: `<span class="nm">${esc(p.agent)} <span class="tag">(hidden)</span>${badges}</span>` };
        const e = BL.regLookup(p); const custom = e && e.displayName;
        const links = BL.PROFILE_LINKS.map((l) => {
          const url = BL.profileUrl(l, p);
          return url ? `<a class="plink" href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="Open ${esc(l.title)}">${l.label}</a>`
            : `<span class="plink off" title="${esc(l.title)}: link not set up yet">${l.label}</span>`;
        }).join('');
        return {
          key, cls: custom ? 'custom' : '', title: custom ? 'Riot ID: ' + p.gameName + '#' + p.tagLine : '',
          html: `<span class="nm">${custom ? esc(e.displayName) : `${esc(p.gameName)}<span class="tag">#${esc(p.tagLine)}</span>`}${badges}${p.self ? '<span class="you">YOU</span>' : ''}</span><span class="plinks">${links}</span>`,
        };
      }
      case 'rank': return { key: p.tier + ':' + p.rr, title: BL.rankLabel(p.tier) + (p.rr != null ? ' · ' + p.rr + ' RR' : ''), html: `<span class="rank" style="color:${BL.rankColor(p.tier)}">${BL.rankShort(p.tier)}</span>${p.rr != null ? `<span class="rr">${p.rr}</span>` : ''}` };
      case 'peak': return { key: p.peakTier, title: p.peakTier != null ? 'Peak: ' + BL.rankLabel(p.peakTier) : 'Peak rank not available', html: `<span class="rank" style="color:${BL.rankColor(p.peakTier)}">${BL.rankShort(p.peakTier)}</span>` };
      case 'kda': if (!vars.rounds) return { key: 'na', num: true, text: '—' };
        return { key: vars.kills + '/' + vars.deaths + '/' + vars.assists, num: true, html: `<span class="kda">${pad(vars.kills, 2)}<span class="s"> / </span><span class="d">${pad(vars.deaths, 2)}</span><span class="s"> / </span>${pad(vars.assists, 2)}</span>` };
      case 'acs': return { key: vars.acs, num: true, text: vars.rounds ? vars.acs : '—' };
      case 'adr': return { key: vars.adr, num: true, text: vars.rounds ? vars.adr : '—' };
      case 'hs': return { key: vars.hs, num: true, text: vars.rounds ? vars.hs + '%' : '—' };
      case 'kast': return { key: vars.kast, num: true, text: vars.rounds ? vars.kast + '%' : '—' };
      case 'last10': {
        const h = p.history || [];
        if (p.hidden) return { key: 'hidden', num: true, text: '—', title: 'Hidden player' };
        if (!h.length) return { key: 'l:' + p.historyState, num: true, cls: 'dim', text: p.historyState === 'queued' || p.historyState === 'loading' ? '…' : '—', title: p.historyState === 'error' ? p.historyError : 'Last 10 games loading' };
        const w = h.filter((g) => g.won).length, k = h.reduce((s, g) => s + g.kills, 0), d = h.reduce((s, g) => s + g.deaths, 0);
        const kd = k / Math.max(1, d);
        return { key: w + ':' + h.length + ':' + k + ':' + d, num: true, title: `Last ${h.length} games: ${w}W ${h.length - w}L · K/D ${kd.toFixed(2)}`,
          html: `<span class="${w * 2 > h.length ? 'good' : w * 2 < h.length ? 'bad' : ''}">${w}-${h.length - w}</span><span class="s"> · </span><span class="${kd >= 1.15 ? 'good' : kd <= 0.85 ? 'bad' : ''}">${kd.toFixed(2)}</span>` };
      }
      case 'wr': return vars.wr == null ? { key: 'na', num: true, text: '—' } : { key: vars.wr, num: true, text: vars.wr + '%', cls: vars.wr >= 55 ? 'good' : vars.wr <= 45 ? 'bad' : '' };
      case 'party': {
        const c = pc[p.party];
        return { key: p.party, html: c ? `<span class="party-tag" style="color:${c};border-color:${c}55">${p.partySize}P</span>` : '<span style="color:var(--dim)">solo</span>' };
      }
      default: {
        const fn = BL.formula.get(col.custom.formula);
        if (!fn) return { key: 'err', text: 'err', cls: 'bad', num: true };
        const v = fn(vars); const c = col.custom;
        const cls = c.good != null && v >= c.good ? 'good' : c.bad != null && v <= c.bad ? 'bad' : '';
        return { key: v, num: true, text: formatCustom(c, v), cls };
      }
    }
  }

  // ---------- scoreboard ----------
  const scoreboard = (team) => ({
    mount(body) { body.innerHTML = '<div class="sb"><div class="sb-row sb-head"></div><div class="sb-body"></div></div>'; body._sb = {}; },
    update(body, m, ctx) {
      const st = body._sb; const cols = BL.visibleColumns(ctx.setup, ctx.admin);
      const colsKey = cols.map((c) => c.id).join(',');
      const players = m.players.filter((p) => p.team === team);
      const pc = partyColors(m, team);
      if (st.matchId !== m.id || st.colsKey !== colsKey) {
        st.matchId = m.id; st.colsKey = colsKey; st.rows = {};
        const tpl = cols.map((c) => (c.id === 'name' ? 'minmax(10ch, 1fr)' : `calc(${c.w}ch + 3px)`)).join(' ');
        body.style.setProperty('--cols', tpl || '1fr');
        body.querySelector('.sb-head').innerHTML = cols.map((c) => `<div class="${c.num ? 'c-num' : ''}">${esc(c.label)}</div>`).join('');
        const bodyEl = body.querySelector('.sb-body'); bodyEl.innerHTML = '';
        players.forEach((p) => {
          const row = document.createElement('div'); row.className = 'sb-row' + (p.self ? ' self' : '');
          row.innerHTML = '<span class="pbar"></span>' + cols.map((c) => `<div class="c-${c.id.replace(':', '-')} ${c.num ? 'c-num' : ''}"></div>`).join('');
          row.addEventListener('click', (ev) => { if (!ev.target.closest('.plink')) ctx.setFocus(p.id); });
          bodyEl.appendChild(row);
          st.rows[p.id] = { el: row, cells: Array.from(row.children).slice(1), prev: {} };
        });
        if (!cols.length) bodyEl.innerHTML = '<div class="empty">No columns selected — use the Columns menu.</div>';
      }
      players.forEach((p) => {
        const r = st.rows[p.id]; if (!r) return;
        const vars = BL.playerVars(p);
        r.el.classList.toggle('dead', !p.alive && (m.phase === 'combat' || m.phase === 'planted'));
        r.el.classList.toggle('focused', ctx.focusId === p.id);
        r.el.classList.toggle('alert-row', ctx.alertIds.has(p.id));
        r.el.firstChild.style.background = pc[p.party] || 'transparent';
        cols.forEach((c, i) => {
          const cell = cellFor(c, p, vars, pc); const el = r.cells[i]; const key = String(cell.key);
          if (r.prev[c.id] === key) return;
          const changed = r.prev[c.id] !== undefined;
          r.prev[c.id] = key;
          if (cell.html != null) el.innerHTML = cell.html; else el.textContent = cell.text;
          el.className = `c-${c.id.replace(':', '-')} ${c.num ? 'c-num' : ''} ${cell.cls || ''}`;
          el.title = cell.title || '';
          if (changed && cell.num && ctx.admin.flags.flashChanges && !ctx.gameMode) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
        });
      });
    },
    meta(m) {
      const ps = m.players.filter((p) => p.team === team && p.tier != null);
      const avg = ps.length ? Math.round(ps.reduce((s, p) => s + p.tier, 0) / ps.length) : null;
      const score = team === 'ally' ? m.allyScore : m.enemyScore;
      return m.phase === 'live' ? `avg ${BL.rankLabel(avg)}` : `${score} rounds · avg ${BL.rankLabel(avg)}`;
    },
  });

  // ---------- round bar ----------
  const roundbar = {
    mount(body) { body.innerHTML = '<div class="rb"></div>'; },
    update(body, m) {
      const rb = body.firstChild; rb.classList.toggle('narrow', body.clientWidth < 560);
      if (m.phase === 'live') {
        rb.innerHTML = `<div class="rb-map"><span class="m">${esc(m.map)}</span><span class="mode">${esc(m.mode)} · ${m.liveState === 'pregame' ? 'agent select' : 'in progress'}</span></div>
          <div class="rb-score"><div class="rb-mid"><span class="timer t-ally">${m.liveState === 'pregame' ? 'AGENT SELECT' : 'IN GAME'}</span>
          <span class="round">Live stats arrive when the match ends</span></div></div>`;
        return;
      }
      const aliveA = m.players.filter((p) => p.team === 'ally' && p.alive).length;
      const aliveE = m.players.filter((p) => p.team === 'enemy' && p.alive).length;
      const bars = (n, cls) => `<div class="rb-alive ${cls}">${[0, 1, 2, 3, 4].map((i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</div>`;
      const phaseLabel = m.over ? (m.winner === 'ally' ? 'VICTORY' : m.winner === 'draw' ? 'DRAW' : 'DEFEAT') : m.paused ? 'PAUSED' : { buy: 'BUY', combat: 'LIVE', planted: 'SPIKE', end: 'ROUND END' }[m.phase];
      const agoTxt = (() => { if (!m.endedAt) return ''; const min = Math.round((Date.now() - m.endedAt) / 60000); return min < 1 ? 'just now' : min < 60 ? min + 'm ago' : min < 1440 ? Math.round(min / 60) + 'h ago' : Math.round(min / 1440) + 'd ago'; })();
      const half = 12;
      const pips = m.rounds.map((r, i) => `<span class="pip ${r.winner === 'ally' ? 'a' : 'e'} ${i === half ? 'half' : ''}" title="R${r.n}: ${r.winner === 'ally' ? 'won' : 'lost'} (${r.how})"></span>`).join('');
      rb.innerHTML = `
        <div class="rb-map"><span class="m">${esc(m.map)}</span><span class="mode">${esc(m.mode)} · finished${agoTxt ? ' ' + agoTxt : ''}</span></div>
        ${bars(aliveA, 'a')}
        <div class="rb-score"><span class="s a">${m.allyScore}</span>
          <div class="rb-mid"><span class="round">ROUND ${String(Math.min(m.round + 1, m.rounds.length + 1)).padStart(2, '0')} · ${m.side}</span>
            <span class="timer ${m.over ? 'rb-over ' + (m.winner === 'ally' ? 't-ally' : m.winner === 'draw' ? '' : 't-enemy') : ''}">${m.over ? phaseLabel : fmtTime(m.phaseTime)}</span>
            ${m.over ? '' : `<span class="phase p-${m.phase}">${phaseLabel}</span>`}</div>
          <span class="s e">${m.enemyScore}</span></div>
        ${bars(aliveE, 'e')}
        <div class="rb-pips">${pips}</div>`;
    },
  };

  // ---------- kill feed ----------
  const killfeed = {
    mount(body) { body.innerHTML = '<div class="kf"></div>'; body._last = null; },
    update(body, m, ctx) {
      const key = m.id + ':' + (m.killfeed[0] ? m.killfeed[0].t : 0) + ':' + ctx.alertIds.size + ':' + BL.reg.version;
      if (body._last === key) return; body._last = key;
      const byId = {}; m.players.forEach((p) => { byId[p.id] = p; });
      const items = m.killfeed.map((k) => { // the whole match, newest first; the panel scrolls
        const a = byId[k.killer], v = byId[k.victim]; if (!a || !v) return '';
        const cls = a.team === 'ally' ? 'ka' : 'ke';
        const alert = ctx.alertIds.has(a.id) ? ' alert' : '';
        return `<div class="kf-item ${cls}${alert}"><span class="rn">R${k.round + 1}</span>
          <span class="k t-${a.team}">${esc(BL.displayName(a))}</span>
          <span class="w">${esc(k.weapon)}</span>${k.headshot ? '<span class="hs">HS</span>' : ''}${k.first ? '<span class="fb">FB</span>' : ''}
          <span class="v t-${v.team}">${esc(BL.displayName(v))}</span></div>`;
      });
      body.firstChild.innerHTML = items.join('') || `<div class="kf-note">${m.phase === 'live' ? 'The kill feed fills in when the match ends.' : 'No kills recorded for this match.'}</div>`;
    },
  };

  // Last 10 games for the focus panel. Hidden players' history stays hidden.
  function historyHtml(p, open) {
    const head = (summary) => `<button class="fc-sec hist-toggle" data-hist-toggle aria-expanded="${open}" title="${open ? 'Hide' : 'Show'} last 10 games">
        <span class="arrow">▾</span><span>Last 10 games</span><span class="hist-sum">${summary || ''}</span></button>`;
    if (p.hidden) return head('') + (open ? '<div class="hist-note">Hidden — this player hides their name in-game.</div>' : '');
    const h = p.history || [];
    if (!h.length) {
      const st = p.historyState;
      const note = st === 'queued' || st === 'loading' ? 'Loading this player’s last 10 games…'
        : st === 'error' ? esc(p.historyError || 'Could not load this player’s games.') : 'No recent games.';
      return head(st === 'queued' || st === 'loading' ? 'loading…' : '') + (open ? `<div class="hist-note">${note}</div>` : '');
    }
    const w = h.filter((g) => g.won).length;
    const k = h.reduce((s, g) => s + g.kills, 0), d = h.reduce((s, g) => s + g.deaths, 0);
    const acs = Math.round(h.reduce((s, g) => s + g.acs, 0) / h.length);
    const ago = (hrs) => (hrs < 24 ? hrs + 'h' : Math.round(hrs / 24) + 'd');
    const kdCls = (g) => (g.kills >= g.deaths * 1.2 ? 'good' : g.kills * 1.2 <= g.deaths ? 'bad' : '');
    const summary = `${w}W ${h.length - w}L · K/D ${(k / Math.max(1, d)).toFixed(2)} · ACS ${acs}`;
    if (!open) return head(summary);
    return `${head(summary)}
      <div class="hist">
        <div class="hist-row hist-head"><span></span><span>Map</span><span>Agent</span><span class="r">Score</span><span class="r">K / D / A</span><span class="r">ACS</span><span class="r">Ago</span></div>
        ${h.map((g) => `<div class="hist-row ${g.won ? 'w' : 'l'}" title="${g.won ? 'Win' : 'Loss'}${g.rrChange ? ` · ${g.rrChange > 0 ? '+' : ''}${g.rrChange} RR` : ''}">
          <span class="res">${g.won ? 'W' : 'L'}</span><span>${esc(g.map)}</span><span class="ag">${esc(g.agent)}</span>
          <span class="r num">${g.score}</span>
          <span class="r num ${kdCls(g)}">${pad(g.kills, 2)}<span class="s"> / </span>${pad(g.deaths, 2)}<span class="s"> / </span>${pad(g.assists, 2)}</span>
          <span class="r num">${g.acs}</span><span class="r num dim">${ago(g.hoursAgo)}</span></div>`).join('')}
      </div>`;
  }

  // ---------- player focus ----------
  const focus = {
    mount(body, ctx) {
      body.innerHTML = '<div class="fc"></div>';
      // pointerdown, not click: this panel redraws ~10×/s, which can split a click across two elements
      body.addEventListener('pointerdown', (e) => { if (e.button === 0 && e.target.closest('[data-hist-toggle]')) { e.preventDefault(); ctx.toggleHistory(); } });
      body.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('[data-hist-toggle]')) { e.preventDefault(); ctx.toggleHistory(); } });
    },
    update(body, m, ctx) {
      const p = m.players.find((x) => x.id === ctx.focusId) || m.players.find((x) => x.self);
      const v = BL.playerVars(p);
      const reg = BL.regLookup(p);
      const tc = p.team === 'ally' ? 'var(--ally)' : 'var(--enemy)';
      const flagNotes = reg && reg.flags && reg.flags.length
        ? `<div class="fc-flags">${reg.flags.map((f) => `<b>${esc(BL.FLAGS[f].name)}</b>`).join(' · ')} — flagged by the Blackline admin on ${esc((reg.updatedAt || '').slice(0, 10))}.<br>Reason: ${esc(reg.reason)}${BL.reg.appealContact ? `<br><span style="color:var(--dim)">Think this is wrong? Contact ${esc(BL.reg.appealContact)}</span>` : ''}</div>` : '';
      const scores = p.roundScores;
      const w = 300, h = 56, maxS = Math.max(300, ...scores);
      const pts = scores.map((s, i) => `${scores.length < 2 ? 0 : (i / (scores.length - 1)) * w},${h - 4 - (s / maxS) * (h - 8)}`).join(' ');
      const mates = m.players.filter((x) => x.party === p.party && x.id !== p.id);
      const tile = (l, val, cls) => `<div class="tile"><div class="l">${l}</div><div class="v ${cls || ''}">${val}</div></div>`;
      body.firstChild.innerHTML = `
        <div class="fc-top"><div class="fc-ag" style="color:${tc};border-color:${tc}55">${esc(p.agent.slice(0, 2).toUpperCase())}</div>
          <div><div class="fc-name">${p.hidden ? esc(p.agent) + ' <span style="color:var(--dim);font-weight:400">(hidden)</span>'
            : reg && reg.displayName ? esc(reg.displayName) + ' <span style="color:var(--dim);font-weight:400;font-size:12px">' + esc(p.gameName) + '#' + esc(p.tagLine) + '</span>'
            : esc(p.gameName) + '<span style="color:var(--dim);font-weight:400">#' + esc(p.tagLine) + '</span>'}${BL.badgesHtml(p)}</div>
          <div class="fc-sub">${esc(p.agent)}${p.role ? ' · ' + esc(p.role) : ''}${p.level ? ' · Lv ' + p.level : ''} ·<span style="color:${tc}">${p.team === 'ally' ? 'Ally' : 'Enemy'}</span></div></div></div>
        ${flagNotes}
        <div class="fc-grid">
          ${tile('Rank', `<span style="color:${BL.rankColor(p.tier)}">${BL.rankShort(p.tier)}</span>${p.rr != null ? ` <span style="font-size:11px;color:var(--muted)">${p.rr}rr</span>` : ''}`)}
          ${tile('K/D/A', `${v.kills}/${v.deaths}/${v.assists}`)}
          ${tile('ACS', v.acs)}${tile('ADR', v.adr)}${tile('HS%', v.hs + '%')}
          ${tile('KAST', v.kast + '%')}
          ${tile('First kills', v.firstBloods)}${tile('First deaths', v.firstDeaths)}
          ${tile('Plants', v.plants)}${tile('Defuses', v.defuses)}
        </div>
        <div class="fc-sec">Combat score per round</div>
        <svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
          <line x1="0" x2="${w}" y1="${h - 4 - (v.acs / maxS) * (h - 8)}" y2="${h - 4 - (v.acs / maxS) * (h - 8)}" stroke="#2a2a31" stroke-dasharray="3 3"/>
          ${scores.length ? `<polyline points="${pts}" fill="none" stroke="${tc}" stroke-width="1.6" vector-effect="non-scaling-stroke"/>` : ''}
        </svg>
        <div class="fc-sec">Party</div>
        <div class="chips">${mates.length ? mates.map((x) => `<span class="chip">${esc(BL.displayName(x))}</span>`).join('') : '<span class="chip" style="color:var(--dim)">Solo queue</span>'}</div>
        ${historyHtml(p, ctx.setup.historyOpen !== false)}`;
    },
    meta(m, ctx) { return 'click a row to focus'; },
  };

  // ---------- timeline ----------
  const timeline = {
    mount(body) { body.innerHTML = '<div class="tl"></div>'; body._n = -1; },
    update(body, m) {
      const key = m.id + ':' + m.rounds.length; if (body._n === key) return; body._n = key;
      const glyph = { elim: 'E', spike: 'S', defuse: 'D', time: 'T' };
      body.firstChild.innerHTML = m.rounds.map((r, i) => `<div class="tl-r ${r.winner === 'ally' ? 'a' : 'e'} ${i === 12 ? 'half' : ''}" title="Round ${r.n}: ${r.winner === 'ally' ? 'won' : 'lost'} by ${r.how} (you were ${r.side})">
        <span class="n">${r.n}</span><span class="h">${glyph[r.how]}</span></div>`).join('') || '<div class="empty">Rounds appear here as they finish.</div>';
    },
    meta() { return 'E elim · S spike · D defuse · T time'; },
  };

  // ---------- economy ----------
  const economy = {
    mount(body) { body.innerHTML = '<div class="ec"></div>'; },
    update(body, m) {
      const sum = (t, k) => m.players.filter((p) => p.team === t).reduce((s, p) => s + p[k], 0);
      const aC = sum('ally', 'credits'), eC = sum('enemy', 'credits'), aL = sum('ally', 'loadout'), eL = sum('enemy', 'loadout');
      const max = Math.max(1, aC, eC, aL, eL, 20000);
      const line = (lbl, cls, v, col) => `<div class="ec-line"><span class="lbl ${cls}">${lbl}</span><div class="ec-bar"><i style="width:${(v / max) * 100}%;background:${col}"></i></div><span class="num" style="text-align:right">${v.toLocaleString('en-US')}</span></div>`;
      const hist = m.rounds.slice(-24);
      const hmax = Math.max(1, ...hist.map((r) => Math.max(r.allyLoadout, r.enemyLoadout)));
      // a finished match has no "current" credits: show average loadout value per round instead
      const avg = (k) => Math.round(hist.reduce((s, r) => s + r[k], 0) / Math.max(1, hist.length));
      body.firstChild.innerHTML = (aC + eC + aL + eL > 0
        ? line('ALLY $', 't-ally', aC, 'var(--ally)') + line('ENEMY $', 't-enemy', eC, 'var(--enemy)') +
          line('ALLY GR', 't-ally', aL, 'rgba(45,212,191,.45)') + line('ENEMY GR', 't-enemy', eL, 'rgba(240,68,82,.45)')
        : line('ALLY AVG', 't-ally', avg('allyLoadout'), 'rgba(45,212,191,.6)') + line('ENEMY AVG', 't-enemy', avg('enemyLoadout'), 'rgba(240,68,82,.6)')) +
        `<div class="ec-bars" title="Loadout value per round">${hist.map((r) => `<div class="col"><i style="height:${(r.allyLoadout / hmax) * 100}%;background:var(--ally)"></i><i style="height:${(r.enemyLoadout / hmax) * 100}%;background:var(--enemy)"></i></div>`).join('')}</div>`;
    },
    meta() { return 'credits · gear value'; },
  };

  // ---------- custom panels from the admin portal ----------
  function custom(def) {
    return {
      mount(body) { body.innerHTML = '<div></div>'; },
      update(body, m) {
        const fn = def.type === 'note' ? null : BL.formula.get(def.formula);
        if (def.type !== 'note' && !fn) { body.firstChild.innerHTML = '<div class="empty">Formula error — fix it in the admin portal.</div>'; return; }
        if (def.type === 'note') { body.firstChild.className = 'cp-note'; body.firstChild.textContent = def.text; return; }
        const vals = m.players.map((p) => ({ p, v: fn(BL.playerVars(p)) }));
        if (def.type === 'stat') {
          const agg = (team) => {
            const xs = vals.filter((x) => x.p.team === team).map((x) => x.v);
            const r = def.agg === 'sum' ? xs.reduce((a, b) => a + b, 0) : def.agg === 'max' ? Math.max(...xs) : def.agg === 'min' ? Math.min(...xs) : xs.reduce((a, b) => a + b, 0) / xs.length;
            return r.toFixed(def.decimals) + def.suffix;
          };
          body.firstChild.className = 'cp-stat';
          body.firstChild.innerHTML = `<div class="side"><div class="v t-ally">${agg('ally')}</div><div class="l">ALLIES · ${def.agg.toUpperCase()}</div></div>
            <div class="side"><div class="v t-enemy">${agg('enemy')}</div><div class="l">ENEMIES · ${def.agg.toUpperCase()}</div></div>`;
        } else {
          vals.sort((a, b) => b.v - a.v);
          body.firstChild.className = 'cp-lb';
          body.firstChild.innerHTML = vals.slice(0, def.limit).map((x, i) => `<div class="r"><span class="i">${i + 1}</span><span class="t-${x.p.team}">${esc(BL.displayName(x.p))}</span><span class="num" style="text-align:right">${x.v.toFixed(def.decimals)}${esc(def.suffix)}</span></div>`).join('');
        }
      },
      meta() { return def.type === 'note' ? '' : def.formula; },
    };
  }

  BL.renderers = {
    roundbar, allies: scoreboard('ally'), enemies: scoreboard('enemy'), killfeed, focus, timeline, economy, custom,
  };
})();
