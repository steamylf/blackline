// Main window: layout engine, toolbar, persistence and data wiring.
(function () {
  const CELL = 16;
  const $ = (id) => document.getElementById(id);
  const host = window.companion || null; // present when running inside the desktop shell
  const esc = BL.esc;

  const state = {
    setup: BL.store.loadSetup(),
    admin: BL.store.loadAdmin(),
    provider: null, match: null, focusId: null, editing: false,
    panels: {}, alertIds: new Set(), fired: new Set(), zTop: 1, renderQueued: false,
  };
  const slot = () => state.setup.slots[state.setup.active];

  // ---------- persistence ----------
  let saveTimer = null;
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      BL.store.saveSetup(state.setup);
      const n = $('savedNote'); n.textContent = 'saved'; n.classList.add('flash');
      setTimeout(() => n.classList.remove('flash'), 600);
    }, 250);
  }

  // ---------- panel registry ----------
  function panelDefs() {
    const defs = {};
    Object.keys(BL.BUILTIN_PANELS).forEach((id) => {
      const d = BL.BUILTIN_PANELS[id];
      if (d.flag && !state.admin.flags[d.flag]) return;
      defs[id] = Object.assign({ id, renderer: BL.renderers[id] }, d);
    });
    state.admin.customPanels.forEach((c) => {
      if (!c.enabled) return;
      defs['c:' + c.id] = { id: 'c:' + c.id, title: c.title, minW: 8, minH: 3, renderer: BL.renderers.custom(c), custom: true };
    });
    return defs;
  }

  function ensureLayout(defs) {
    const s = slot();
    Object.keys(defs).forEach((id) => {
      if (s.layout[id]) return;
      const bottom = Object.values(s.layout).filter((l) => l.visible).reduce((m, l) => Math.max(m, l.y + l.h), 0);
      s.layout[id] = { x: 0, y: bottom, w: 30, h: defs[id].custom ? 7 : 10, visible: true };
    });
    // custom columns: show newly-enabled ones once, then respect the user's choice
    state.admin.customColumns.forEach((c) => {
      const key = 'c:' + c.id;
      if (c.enabled && !state.setup.seenCustom.includes(key)) {
        state.setup.seenCustom.push(key);
        Object.values(state.setup.slots).forEach((sl) => { if (!sl.columns.includes(key)) sl.columns.push(key); });
      }
    });
  }

  function buildPanels() {
    const canvas = $('canvas'); canvas.innerHTML = '';
    state.panels = {};
    const defs = panelDefs(); ensureLayout(defs);
    const s = slot();
    state.zTop = Math.max(1, ...Object.values(s.z || {}));
    Object.values(defs).forEach((def) => {
      const l = s.layout[def.id]; if (!l || !l.visible) return;
      const el = document.createElement('section');
      const teamCls = def.id === 'allies' ? ' ally' : def.id === 'enemies' ? ' enemy' : '';
      el.className = 'panel' + teamCls + (def.noHeader ? ' noheader' : '');
      el.dataset.id = def.id;
      el.innerHTML = `<div class="panel-head"><span class="title">${esc(def.title)}</span><span class="meta"></span><button class="x" title="Hide panel">×</button></div>
        <div class="panel-body"></div><div class="resize" title="Resize"></div><span class="size-tip"></span>`;
      canvas.appendChild(el);
      const body = el.querySelector('.panel-body');
      def.renderer.mount(body, ctx());
      state.panels[def.id] = { el, body, def, meta: el.querySelector('.meta') };
      el.style.zIndex = (s.z && s.z[def.id]) || 1;
      wirePanel(el, def);
    });
    if (resolveOverlaps()) scheduleSave(); // repairs layouts saved before overlap handling existed
    layoutAll();
    if (state.match) render();
  }

  // The saved layout is in grid cells. On screen each cell stretches (never shrinks) so the
  // layout fills the window: no black bars when the window is bigger than the layout.
  const view = { fx: 1, fy: 1, eff: {} };
  function bounds() {
    const ls = Object.values(slot().layout).filter((l) => l.visible);
    return { w: Math.max(...ls.map((l) => l.x + l.w), 0), h: Math.max(...ls.map((l) => l.y + l.h), 0) };
  }
  function computeFit() {
    const { w, h } = bounds(); const wrap = $('canvas').parentElement; const sc = slot().scale || 1;
    if (!w || !h || !wrap.clientWidth) { view.fx = view.fy = 1; return; }
    view.fx = Math.max(1, Math.floor(wrap.clientWidth / sc) / (w * CELL));
    view.fy = Math.max(1, Math.floor(wrap.clientHeight / sc) / (h * CELL));
  }
  // What is drawn: the saved layout, except that when Last 10 games is closed the focus panel
  // shrinks to its content and the panel(s) directly beneath it (the kill feed) take the space.
  function layoutAll() {
    if (!state.editing) computeFit();
    const s = slot(); const eff = {};
    Object.keys(state.panels).forEach((id) => { if (s.layout[id]) eff[id] = Object.assign({}, s.layout[id]); });
    const f = eff.focus, fp = state.panels.focus;
    if (f && fp && !state.editing && s.historyOpen === false) {
      const fc = fp.body.querySelector('.fc'); const last = fc && fc.lastElementChild;
      if (last) {
        const head = fp.el.querySelector('.panel-head');
        const need = (head ? head.offsetHeight : 0) + last.offsetTop + last.offsetHeight + 14;
        const cells = Math.max(fp.def.minH || 3, Math.ceil(need / (CELL * view.fy)));
        const delta = f.h - cells;
        const below = Object.keys(eff).filter((id) => id !== 'focus' && eff[id].y === f.y + f.h && eff[id].x < f.x + f.w && f.x < eff[id].x + eff[id].w);
        if (delta > 0 && below.length) { f.h = cells; below.forEach((id) => { eff[id].y -= delta; eff[id].h += delta; }); }
      }
    }
    view.eff = eff;
    Object.keys(state.panels).forEach(position);
    sizeCanvas();
  }
  function position(id) {
    const p = state.panels[id]; const l = (!state.editing && view.eff[id]) || slot().layout[id]; if (!p || !l) return;
    const cx = CELL * view.fx, cy = CELL * view.fy;
    const L = Math.round(l.x * cx), T = Math.round(l.y * cy);
    const key = [L, T, Math.round((l.x + l.w) * cx) - L, Math.round((l.y + l.h) * cy) - T].join(',');
    if (p.rect === key) return; p.rect = key;
    const r = key.split(',');
    Object.assign(p.el.style, { left: r[0] + 'px', top: r[1] + 'px', width: r[2] + 'px', height: r[3] + 'px' });
  }
  function sizeCanvas() {
    const { w, h } = bounds(); const c = $('canvas'); const extra = state.editing ? 12 : 0;
    c.style.width = Math.floor((w + extra) * CELL * view.fx) + 'px';
    c.style.height = Math.floor((h + extra) * CELL * view.fy) + 'px';
    c.style.setProperty('--cell-x', CELL * view.fx + 'px');
    c.style.setProperty('--cell-y', CELL * view.fy + 'px');
  }

  // ---------- drag, resize, snap ----------
  function wirePanel(el, def) {
    const head = el.querySelector('.panel-head');
    el.addEventListener('pointerdown', () => bringToFront(def.id));
    head.querySelector('.x').addEventListener('click', (e) => { e.stopPropagation(); setVisible(def.id, false); });
    head.addEventListener('pointerdown', (e) => {
      if (!state.editing || e.target.closest('.x')) return;
      startGesture(e, el, def, 'move');
    });
    el.querySelector('.resize').addEventListener('pointerdown', (e) => { if (state.editing) startGesture(e, el, def, 'resize'); });
  }

  function startGesture(e, el, def, mode) {
    e.preventDefault(); e.stopPropagation();
    bringToFront(def.id);
    const l = slot().layout[def.id]; const start = Object.assign({}, l);
    const sx = e.clientX, sy = e.clientY, scale = slot().scale;
    const tip = el.querySelector('.size-tip');
    el.classList.add('dragging'); el.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const dx = (ev.clientX - sx) / scale / (CELL * view.fx), dy = (ev.clientY - sy) / scale / (CELL * view.fy);
      if (mode === 'move') {
        l.x = Math.max(0, Math.round(start.x + dx)); l.y = Math.max(0, Math.round(start.y + dy));
      } else {
        l.w = Math.max(def.minW || 6, Math.round(start.w + dx)); l.h = Math.max(def.minH || 3, Math.round(start.h + dy));
      }
      tip.textContent = mode === 'move' ? `${l.x},${l.y}` : `${l.w}×${l.h}`;
      position(def.id);
    };
    const up = () => {
      el.classList.remove('dragging');
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      resolveOverlaps(def.id); sizeCanvas(); scheduleSave(); render();
    };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }

  // Keep panels from overlapping: the given panel keeps its spot, any panel it covers moves down.
  function resolveOverlaps(priorityId) {
    const s = slot();
    const ids = Object.keys(state.panels).filter((id) => s.layout[id] && s.layout[id].visible);
    const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    ids.sort((a, b) => (a === priorityId ? -1 : b === priorityId ? 1 : 0) || s.layout[a].y - s.layout[b].y || s.layout[a].x - s.layout[b].x);
    const placed = []; let moved = false;
    ids.forEach((id) => {
      const l = s.layout[id];
      for (let guard = 0; guard < 200; guard++) {
        const other = placed.find((p) => hit(l, p));
        if (!other) break;
        l.y = other.y + other.h; moved = true;
      }
      placed.push(l);
    });
    if (moved) { ids.forEach(position); sizeCanvas(); }
    return moved;
  }

  function bringToFront(id) {
    const s = slot(); if ((s.z[id] || 0) === state.zTop && state.zTop > 1) return;
    s.z[id] = ++state.zTop; if (state.panels[id]) state.panels[id].el.style.zIndex = s.z[id];
    scheduleSave();
  }

  function setVisible(id, v) {
    const l = slot().layout[id]; if (!l) return;
    l.visible = v; scheduleSave(); buildPanels(); buildMenus();
  }

  // ---------- rendering ----------
  function ctx() {
    return {
      setup: slot(), admin: state.admin, focusId: state.focusId, alertIds: state.alertIds, gameMode: state.gameMode,
      setFocus: (id) => { state.focusId = id; render(); },
      toggleHistory: () => { slot().historyOpen = slot().historyOpen === false; scheduleSave(); render(); },
    };
  }
  function render() {
    state.renderQueued = false;
    const m = state.match; if (!m) return;
    if (document.hidden) { state.missedRender = true; return; } // minimised, hidden or covered by the game
    state.lastRender = performance.now(); state.renders = (state.renders || 0) + 1;
    const c = ctx();
    Object.values(state.panels).forEach((p) => {
      try {
        p.def.renderer.update(p.body, m, c);
        if (p.def.renderer.meta) p.meta.textContent = p.def.renderer.meta(m, c);
      } catch (err) { console.error('panel', p.def.id, err); }
    });
    layoutAll();
  }
  // Game mode redraws at most 4×/s (plenty for a scoreboard); otherwise up to once per data tick.
  function queueRender() {
    if (state.renderQueued) return;
    if (document.hidden) { state.missedRender = true; return; }
    state.renderQueued = true;
    const wait = state.gameMode ? Math.max(0, 250 - (performance.now() - (state.lastRender || 0))) : 0;
    if (wait > 0) setTimeout(() => requestAnimationFrame(render), wait); else requestAnimationFrame(render);
  }

  // ---------- alerts from admin rules ----------
  function runAlerts(m) {
    state.alertIds = new Set();
    if (!state.admin.flags.alerts) return;
    state.admin.alerts.forEach((rule) => {
      if (!rule.enabled) return;
      const fn = BL.formula.get(rule.formula); if (!fn) return;
      m.players.forEach((p) => {
        const vars = BL.playerVars(p);
        if (!fn(vars)) return;
        state.alertIds.add(p.id);
        const key = m.id + '|' + rule.id + '|' + p.id;
        if (state.fired.has(key)) return;
        state.fired.add(key);
        const msg = rule.message.replace(/\{(\w+)\}/g, (_, k) => k === 'name' ? BL.displayName(p) : k === 'agent' ? p.agent : (k in vars ? vars[k] : '{' + k + '}'));
        toast(`<b>${esc(rule.name)}</b> — ${esc(msg)}`);
      });
    });
  }

  function toast(html, kind) {
    const t = document.createElement('div'); t.className = 'toast' + (kind ? ' ' + kind : ''); t.innerHTML = html;
    $('toasts').appendChild(t); setTimeout(() => t.remove(), 4500);
    while ($('toasts').children.length > 4) $('toasts').firstChild.remove();
  }

  // ---------- data provider ----------
  // Your Riot ID and region (not secret; the API key itself stays in the main process).
  const LIVE_KEY = 'blackline.live';
  function loadLive() {
    try { const v = JSON.parse(localStorage.getItem(LIVE_KEY)) || {}; return { riotId: String(v.riotId || ''), region: String(v.region || 'eu') }; }
    catch (e) { return { riotId: '', region: 'eu' }; }
  }
  function parseRiotId(s) { const m = /^\s*(.{1,32}?)\s*#\s*([^#\s]{1,8})\s*$/.exec(s || ''); return m ? { name: m[1], tag: m[2] } : null; }

  function startProvider() {
    if (state.provider) state.provider.stop();
    const live = loadLive(); const id = parseRiotId(live.riotId);
    state.provider = new BL.HenrikProvider({ me: id ? { name: id.name, tag: id.tag, region: live.region } : null, region: live.region || 'eu' });
    state.provider.onUpdate((m, events) => {
      if (events && events[0] && events[0].type === 'history') { if (state.match === m) queueRender(); return; } // a player's last 10 games arrived
      state.fired.clear(); state.focusId = null;
      state.match = m;
      document.body.classList.add('has-match');
      publishLobby(m); runAlerts(m);
      queueRender();
    });
    state.provider.onStatus(showLiveStatus);
    state.provider.start();
  }

  // Toolbar badge, the waiting screen and the setup notice all follow the provider's status.
  function showLiveStatus(s) {
    state.liveStatus = s;
    const badge = $('sourceBadge'); const m = s.match || state.match;
    const ago = (t) => { const min = Math.round((Date.now() - t) / 60000); return min < 1 ? 'just now' : min < 60 ? min + 'm ago' : min < 1440 ? Math.round(min / 60) + 'h ago' : Math.round(min / 1440) + 'd ago'; };
    const inGame = m && m.phase === 'live';
    badge.className = 'badge ' + (s.state === 'error' && !inGame ? 'err' : 'live');
    badge.textContent = inGame ? (m.liveState === 'pregame' ? 'AGENT SELECT' : 'IN GAME') : s.state === 'error' ? 'SETUP' : m ? 'MATCH FINISHED' : 'WAITING';
    badge.title = inGame ? 'Your current match, read from the Riot Client on this PC. Full stats appear when it ends.'
      : s.state === 'error' ? s.message : m ? `Showing the match you just finished (${ago(m.endedAt)}). Checks for the next one every minute.` : 'Waiting for your next match. Opens by itself in agent select.';
    const w = $('waiting');
    w.style.display = state.match ? 'none' : '';
    $('waitingTitle').textContent = s.state === 'error' ? 'Not connected yet' : 'Waiting for your match';
    $('waitingText').textContent = s.state === 'error' ? s.message
      : s.state === 'checking' && !s.checkedAt && !state.liveChecked ? 'Connecting to HenrikDev…'
      : 'Ready. When you reach agent select, every player and their last 10 games show here.';
    if (s.state === 'waiting') state.liveChecked = true;
    updateSetupNotice();
  }
  function updateSetupNotice() {
    const s = state.liveStatus || {}; const live = loadLive();
    let msg = '';
    if (!state.keySet) msg = 'Add your HenrikDev API key and Riot ID to load your matches.';
    else if (!parseRiotId(live.riotId)) msg = 'Enter your Riot ID (name#tag) and region so Blackline can find your matches.';
    else if (s.state === 'error' && /badkey|notfound/.test(s.error)) msg = s.message;
    $('keyNoticeText').textContent = msg;
    $('keyNotice').classList.toggle('on', !!msg);
    queueRender();
  }

  async function refreshSourceInfo() {
    const s = state.liveStatus || {};
    $('sourceInfo').innerHTML = 'Blackline shows your most recent <b>finished</b> match from HenrikDev and checks for a new one every minute. ' +
      'HenrikDev (like Riot’s own API) has no live in-game feed, so a match appears a minute or two after it ends.' +
      (s.checkedAt ? ` Last checked ${new Date(s.checkedAt).toLocaleTimeString()}.` : '');
  }

  // ---------- window & view settings ----------
  function applySlotSettings(resizeWindow) {
    const s = slot();
    ['2'].forEach((sfx) => {
      $('opacity' + sfx).value = Math.round(s.opacity * 100); $('opacityVal' + sfx).textContent = Math.round(s.opacity * 100) + '%';
      $('scale' + sfx).value = Math.round(s.scale * 100); $('scaleVal' + sfx).textContent = Math.round(s.scale * 100) + '%';
    });
    $('canvas').style.zoom = s.scale;
    if (state.panels) layoutAll();
    document.body.classList.toggle('toolbar-auto', s.toolbar === 'auto');
    $('optToolbar').checked = s.toolbar === 'auto';
    $('optTop').checked = s.alwaysOnTop;
    if (host) {
      host.setOpacity(s.opacity); host.setAlwaysOnTop(s.alwaysOnTop);
      if (resizeWindow && s.window) host.setWindowSize(s.window.w, s.window.h);
    } else {
      $('app').style.opacity = s.opacity;
    }
    $('presetSelect').value = state.setup.active;
  }

  function switchPreset(id) {
    state.setup.active = id; state.focusId = null;
    scheduleSave(); applySlotSettings(true); buildPanels(); buildMenus();
    toast(`Preset: ${esc(BL.PRESETS[id].name)}`, 'ok');
  }

  // ---------- menus ----------
  function buildMenus() {
    const defs = panelDefs(); const s = slot();
    $('panelsMenu').innerHTML = '<h6>Show panels</h6>' + Object.values(defs).map((d) =>
      `<label><input type="checkbox" data-panel="${esc(d.id)}" ${s.layout[d.id] && s.layout[d.id].visible ? 'checked' : ''}> ${esc(d.title)}${d.custom ? ' <span style="color:var(--dim);font-size:10px">custom</span>' : ''}</label>`).join('') +
      '<hr><div class="hint">Turn on “Edit layout” to drag panels by their header and resize from the corner. They snap to a 16&nbsp;px grid.</div>';
    const cols = BL.COLUMNS.map((c) => ({ id: c.id, label: c.label }))
      .concat(state.admin.customColumns.filter((c) => c.enabled).map((c) => ({ id: 'c:' + c.id, label: c.label + ' (custom)' })));
    $('colsMenu').innerHTML = '<h6>Scoreboard columns</h6>' + cols.map((c) =>
      `<label><input type="checkbox" data-col="${esc(c.id)}" ${s.columns.includes(c.id) ? 'checked' : ''}> ${esc(c.label)}</label>`).join('');
  }

  function closeMenus() { document.querySelectorAll('.menu.open').forEach((m) => m.classList.remove('open')); }

  function wireToolbar() {
    $('presetSelect').innerHTML = Object.keys(BL.PRESETS).map((id) => `<option value="${id}">${esc(BL.PRESETS[id].name)}</option>`).join('');
    $('presetSelect').addEventListener('change', (e) => switchPreset(e.target.value));
    $('editBtn').addEventListener('click', toggleEdit);

    [['panelsBtn', 'panelsMenu'], ['colsBtn', 'colsMenu']].forEach(([b, m]) => {
      $(b).addEventListener('click', (e) => {
        e.stopPropagation(); const open = !$(m).classList.contains('open'); closeMenus();
        if (!open) return;
        const r = $(b).getBoundingClientRect();
        $(m).style.top = (r.bottom + 6) + 'px';
        $(m).style.left = Math.max(4, Math.min(r.left, window.innerWidth - 224)) + 'px';
        $(m).classList.add('open');
      });
      $(m).addEventListener('click', (e) => e.stopPropagation());
    });
    document.addEventListener('click', closeMenus);

    $('panelsMenu').addEventListener('change', (e) => { const id = e.target.dataset.panel; if (id) setVisible(id, e.target.checked); });
    $('colsMenu').addEventListener('change', (e) => {
      const id = e.target.dataset.col; if (!id) return; const s = slot();
      if (e.target.checked) {
        if (!s.columns.includes(id)) {
          // keep built-in order stable
          const order = BL.COLUMNS.map((c) => c.id);
          s.columns.push(id);
          s.columns.sort((a, b) => (order.indexOf(a) === -1 ? 99 : order.indexOf(a)) - (order.indexOf(b) === -1 ? 99 : order.indexOf(b)));
        }
      } else s.columns = s.columns.filter((c) => c !== id);
      scheduleSave(); render();
    });

    document.querySelectorAll('input[data-view]').forEach((inp) => inp.addEventListener('input', (e) => {
      slot()[e.target.dataset.view] = e.target.value / 100; applySlotSettings(false); scheduleSave(); render();
    }));
    // let the mouse wheel scroll the toolbar sideways in narrow windows
    $('toolbar').addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { $('toolbar').scrollLeft += e.deltaY; } }, { passive: true });

    $('refreshBtn').addEventListener('click', () => state.provider && state.provider.refresh());

    // Riot ID + region
    const live = loadLive(); $('riotId').value = live.riotId; $('region').value = live.region;
    const saveLive = () => {
      const riotId = $('riotId').value.trim(), region = $('region').value;
      if (riotId && !parseRiotId(riotId)) { toast('Riot ID should look like name#tag.', 'err'); return; }
      localStorage.setItem(LIVE_KEY, JSON.stringify({ riotId, region }));
      toast('Saved. Looking up your matches…', 'ok'); startProvider();
    };
    $('liveSave').addEventListener('click', saveLive);
    $('riotId').addEventListener('keydown', (e) => { if (e.key === 'Enter') saveLive(); });

    $('settingsBtn').addEventListener('click', () => { $('drawer').classList.toggle('open'); refreshSourceInfo(); });
    $('sourceBadge').addEventListener('click', () => { $('drawer').classList.add('open'); refreshSourceInfo(); });
    $('adminBtn').addEventListener('click', () => { if (host) host.openAdmin(); else window.open('admin.html', 'blackline-admin'); });

    // ---------- HenrikDev API key ----------
    // The key goes straight to the main process; the page only gets back "set" and the last 4 characters.
    const applyHenrik = (st) => {
      const set = !!(st && st.set);
      const changed = state.keySet !== undefined && state.keySet !== set;
      state.keySet = set; updateSetupNotice();
      if (changed && state.provider) state.provider.refresh();
      $('henrikState').textContent = !host ? 'Keys can only be saved in the desktop app.' : set ? `Key saved (ending ${st.hint}).` : 'No key saved.';
      $('henrikClear').style.display = set ? '' : 'none';
      $('henrikKey').placeholder = set ? 'Paste a new key to replace it' : 'HDEV-…';
      $('henrikKey').disabled = $('henrikSave').disabled = !host;
    };
    const saveHenrik = async () => {
      const key = $('henrikKey').value.trim(); if (!key) { toast('Paste your API key first.', 'err'); return; }
      const r = await host.henrikSet(key);
      $('henrikKey').value = '';
      if (!r.ok) { toast(r.error, 'err'); return; }
      applyHenrik(r); toast('HenrikDev API key saved.', 'ok');
    };
    $('henrikSave').addEventListener('click', saveHenrik);
    $('henrikKey').addEventListener('keydown', (e) => { if (e.key === 'Enter') saveHenrik(); });
    $('henrikClear').addEventListener('click', async () => {
      if (!confirm('Remove the saved HenrikDev API key from this PC?')) return;
      applyHenrik(await host.henrikClear()); toast('API key removed.', 'ok');
    });
    $('keyNoticeBtn').addEventListener('click', () => {
      $('drawer').classList.add('open');
      setTimeout(() => { $('henrikSection').scrollIntoView({ block: 'start', behavior: 'smooth' }); if (host) $('henrikKey').focus({ preventScroll: true }); }, 220);
    });
    if (host && host.henrikStatus) host.henrikStatus().then(applyHenrik); else applyHenrik(null);

    // ---------- performance ----------
    const applyPerf = (p) => {
      state.gameMode = p.gameMode !== false;
      document.body.classList.toggle('game-mode', state.gameMode);
      $('optGame').checked = state.gameMode; $('optGpu').checked = !!p.gpu;
      $('restartRow').style.display = host && p.gpuAtStart !== undefined && !!p.gpu !== !!p.gpuAtStart ? '' : 'none';
    };
    const savePerf = () => {
      const p = { gameMode: $('optGame').checked, gpu: $('optGpu').checked };
      localStorage.setItem('blackline.perf', JSON.stringify(p));
      if (host && host.perfSet) host.perfSet(p).then(applyPerf); else applyPerf(p);
    };
    let localPerf = {}; try { localPerf = JSON.parse(localStorage.getItem('blackline.perf')) || {}; } catch (e) { /* default */ }
    applyPerf(Object.assign({ gameMode: true, gpu: true }, localPerf));
    if (host && host.perfGet) host.perfGet().then(applyPerf); else $('optGpu').disabled = true;
    $('optGame').addEventListener('change', savePerf);
    $('optGpu').addEventListener('change', savePerf);
    $('restartBtn').addEventListener('click', () => host && host.restart());
    document.addEventListener('visibilitychange', () => { if (!document.hidden && state.missedRender) { state.missedRender = false; queueRender(); } });

    $('optTop').addEventListener('change', (e) => { slot().alwaysOnTop = e.target.checked; applySlotSettings(false); scheduleSave(); });
    $('optToolbar').addEventListener('change', (e) => { slot().toolbar = e.target.checked ? 'auto' : 'full'; applySlotSettings(false); scheduleSave(); });
    $('optClick').addEventListener('change', (e) => {
      if (!host) { e.target.checked = false; toast('Click-through needs the desktop app.', 'err'); return; }
      host.setClickThrough(e.target.checked);
      if (e.target.checked) toast('Click-through on. Press Ctrl+Shift+X to turn it off.', 'ok');
    });

    $('exportBtn').addEventListener('click', () => {
      BL.store.download('blackline-setup-' + new Date().toISOString().slice(0, 10) + '.json', BL.store.exportBundle(state.setup, state.admin));
      toast('Setup exported.', 'ok');
    });
    $('importBtn').addEventListener('click', async () => {
      const text = await BL.store.pickFile(); if (!text) return;
      try {
        const res = BL.store.parseBundle(text, state.admin);
        if (res.setup) { state.setup = res.setup; BL.store.saveSetup(state.setup); }
        if (res.admin) { state.admin = res.admin; BL.store.saveAdmin(state.admin); startProvider(); if (host) host.notifyAdminChanged(); }
        applySlotSettings(true); buildPanels(); buildMenus();
        toast('Setup imported.', 'ok');
      } catch (err) { toast(esc(err.message), 'err'); }
    });
    $('resetBtn').addEventListener('click', () => {
      state.setup.slots[state.setup.active] = BL.store.slotFromPreset(state.setup.active);
      scheduleSave(); applySlotSettings(true); buildPanels(); buildMenus();
      toast(`Reset “${esc(BL.PRESETS[state.setup.active].name)}” to its default layout.`, 'ok');
    });

    // auto-hide toolbar peeking
    $('hotzone').addEventListener('mouseenter', () => $('toolbar').classList.add('peek'));
    $('toolbar').addEventListener('mouseleave', () => $('toolbar').classList.remove('peek'));

    if (host) {
      $('winControls').style.display = 'flex';
      $('minBtn').addEventListener('click', () => host.minimize());
      $('closeBtn').addEventListener('click', () => host.close());
      host.onClickThroughChanged && host.onClickThroughChanged((on) => { $('optClick').checked = on; toast(on ? 'Click-through on.' : 'Click-through off.', 'ok'); });
      host.onAdminChanged && host.onAdminChanged(reloadAdmin);
    }

    document.addEventListener('keydown', (e) => {
      if (e.target.matches('input, select, textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'e' || e.key === 'E') toggleEdit();
      else if (e.key === 'Escape') { closeMenus(); $('drawer').classList.remove('open'); if (state.editing) toggleEdit(); }
    });

    let resizeTimer = null;
    window.addEventListener('resize', () => {
      queueRender();
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => { if (host) { slot().window = { w: window.outerWidth, h: window.outerHeight }; scheduleSave(); } }, 400);
    });
  }

  function toggleEdit() {
    state.editing = !state.editing;
    document.body.classList.toggle('editing', state.editing);
    $('editBtn').classList.toggle('on', state.editing);
    $('editBtn').textContent = state.editing ? 'Done editing' : 'Edit layout';
    layoutAll();
  }

  // Admin portal saved changes (other window): reload config and rebuild.
  function reloadAdmin() {
    state.admin = BL.store.loadAdmin();
    buildPanels(); buildMenus(); scheduleSave();
  }
  window.addEventListener('storage', (e) => { if (e.key === BL.store.ADMIN_KEY) reloadAdmin(); });

  // ---------- shared registry (owner-signed; verified by the main process) ----------
  function applyRegistry(cur) {
    BL.setRegistry(cur && cur.payload);
    const text = BL.reg.announcement; const seen = localStorage.getItem('blackline.announceSeen');
    $('announceText').textContent = text;
    $('announce').classList.toggle('on', !!text && seen !== text);
    if (state.match) runAlerts(state.match);
    queueRender();
  }
  $('announceClose').addEventListener('click', () => { localStorage.setItem('blackline.announceSeen', BL.reg.announcement); $('announce').classList.remove('on'); });

  // Share the current lobby with the admin portal so players can be picked from it.
  let lobbyId = null;
  function publishLobby(m) {
    if (m.id === lobbyId) return; lobbyId = m.id;
    localStorage.setItem('blackline.lobby.v1', JSON.stringify({ source: 'henrik', map: m.map, at: Date.now(), players: m.players.map((p) => ({
      puuid: p.puuid, riotId: BL.riotId(p), agent: p.agent, team: p.team, hidden: p.hidden, self: p.self })) }));
  }

  if (host) {
    host.isAdmin().then((yes) => { if (yes) $('adminBtn').style.display = ''; });
    host.registryGet().then(applyRegistry);
    host.onRegistryUpdated(applyRegistry);
  }

  // Profile links: in the desktop app, hand them to the user's normal browser.
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a.plink'); if (!a || !host) return;
    e.preventDefault(); host.openProfile(a.href);
  });

  // ---------- boot ----------
  // One-time: add the new "Last 10" column after WR in layouts saved before it existed.
  if (!localStorage.getItem('blackline.mig.last10')) {
    Object.values(state.setup.slots || {}).forEach((sl) => {
      if (sl && Array.isArray(sl.columns) && sl.columns.includes('wr') && !sl.columns.includes('last10')) sl.columns.splice(sl.columns.indexOf('wr') + 1, 0, 'last10');
    });
    BL.store.saveSetup(state.setup); localStorage.setItem('blackline.mig.last10', '1');
  }
  // Forget any lobby saved by older versions (it held made-up simulator names).
  try { const lob = JSON.parse(localStorage.getItem('blackline.lobby.v1') || 'null'); if (lob && lob.source !== 'henrik') localStorage.removeItem('blackline.lobby.v1'); } catch (e) { localStorage.removeItem('blackline.lobby.v1'); }
  wireToolbar();
  applySlotSettings(!!host);
  buildPanels();
  buildMenus();
  startProvider();
  refreshSourceInfo();
})();
