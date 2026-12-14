// Persistence: user setup (layout, opacity, scale, columns) and admin config (custom features).
window.BL = window.BL || {};

(function () {
  const SETUP_KEY = 'blackline.setup.v1';
  const ADMIN_KEY = 'blackline.admin.v1';
  const ALL_COLS = BL.COLUMNS.map((c) => c.id);

  BL.BUILTIN_PANELS = {
    roundbar: { title: 'Round', minW: 14, minH: 3, noHeader: true },
    allies: { title: 'Allies', minW: 18, minH: 7 },
    enemies: { title: 'Enemies', minW: 18, minH: 7 },
    killfeed: { title: 'Kill feed', minW: 12, minH: 5, flag: 'killfeed' },
    focus: { title: 'Player focus', minW: 14, minH: 8, flag: 'focus' },
    timeline: { title: 'Round timeline', minW: 14, minH: 4, flag: 'timeline' },
    economy: { title: 'Economy', minW: 12, minH: 5, flag: 'economy' },
  };

  const L = (x, y, w, h, visible) => ({ x, y, w, h, visible: visible !== false });

  BL.PRESETS = {
    overlay: {
      name: 'Compact overlay', window: { w: 640, h: 430 }, opacity: 0.85, scale: 1, alwaysOnTop: true, toolbar: 'auto',
      columns: ['agent', 'name', 'rank', 'kda', 'acs'],
      layout: {
        roundbar: L(0, 0, 39, 4), allies: L(0, 4, 39, 11), enemies: L(0, 15, 39, 11),
        killfeed: L(40, 0, 20, 12, false), focus: L(40, 12, 20, 14, false), timeline: L(0, 26, 39, 4, false), economy: L(40, 26, 20, 6, false),
      },
    },
    lobby: {
      name: 'Lobby scoreboard', window: { w: 1600, h: 900 }, opacity: 1, scale: 1, alwaysOnTop: false, toolbar: 'full',
      columns: ALL_COLS.slice(),
      layout: {
        roundbar: L(0, 0, 99, 5), allies: L(0, 5, 67, 17), enemies: L(0, 22, 67, 17),
        focus: L(67, 5, 32, 37), killfeed: L(67, 42, 32, 11), timeline: L(0, 39, 67, 5), economy: L(0, 44, 67, 9),
      },
    },
    roundbar: {
      name: 'Minimal round bar', window: { w: 760, h: 96 }, opacity: 0.9, scale: 1, alwaysOnTop: true, toolbar: 'auto',
      columns: ['agent', 'name', 'rank', 'kda', 'acs'],
      layout: {
        roundbar: L(0, 0, 47, 5), allies: L(0, 6, 39, 11, false), enemies: L(0, 17, 39, 11, false),
        killfeed: L(48, 0, 20, 12, false), focus: L(48, 12, 20, 14, false), timeline: L(0, 28, 39, 4, false), economy: L(48, 26, 20, 6, false),
      },
    },
  };

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  // Each preset is a "slot" you can customise; switching presets restores your version of it.
  function slotFromPreset(id) {
    const p = BL.PRESETS[id];
    return {
      layout: clone(p.layout), columns: p.columns.slice(), opacity: p.opacity, scale: p.scale,
      alwaysOnTop: p.alwaysOnTop, toolbar: p.toolbar, window: clone(p.window), z: {},
    };
  }
  function defaultSetup() {
    const slots = {}; Object.keys(BL.PRESETS).forEach((id) => { slots[id] = slotFromPreset(id); });
    return { version: 2, active: 'lobby', slots, seenCustom: [] };
  }

  const DEFAULT_ADMIN = {
    version: 1, pinHash: null, adminUser: null,
    customColumns: [
      { id: 'kd', label: 'K/D', formula: 'kills / max(deaths, 1)', decimals: 2, suffix: '', good: 1.2, bad: 0.8, enabled: false },
    ],
    customPanels: [
      { id: 'fb', title: 'First bloods', type: 'stat', formula: 'firstBloods', agg: 'sum', decimals: 0, suffix: '', limit: 5, text: '', enabled: false },
    ],
    alerts: [
      { id: 'hot', name: 'Enemy on fire', formula: 'ally == 0 && acs >= 300 && rounds >= 3', message: '{name} is averaging {acs} ACS', enabled: true },
    ],
    flags: { killfeed: true, focus: true, timeline: true, economy: true, alerts: true, flashChanges: true },
    sim: { speed: 6, roundsToWin: 13, overtime: true, seed: 0 },
  };

  function read(key) { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } }
  function write(key, v) { localStorage.setItem(key, JSON.stringify(v)); }

  function normalizeSlot(s, presetId) {
    const out = slotFromPreset(presetId);
    if (!isObj(s)) return out;
    out.opacity = clampNum(s.opacity, 0.3, 1, out.opacity);
    out.scale = clampNum(s.scale, 0.6, 1.6, out.scale);
    out.alwaysOnTop = !!s.alwaysOnTop;
    out.toolbar = s.toolbar === 'auto' ? 'auto' : 'full';
    out.historyOpen = s.historyOpen !== false;
    if (Array.isArray(s.columns)) out.columns = s.columns.filter((c) => typeof c === 'string').slice(0, 64);
    if (isObj(s.window)) out.window = { w: clampInt(s.window.w, 300, 7680, out.window.w), h: clampInt(s.window.h, 60, 4320, out.window.h) };
    if (isObj(s.z)) Object.keys(s.z).forEach((k) => { out.z[k] = clampInt(s.z[k], 0, 1e6, 0); });
    if (isObj(s.layout)) {
      Object.keys(s.layout).slice(0, 64).forEach((id) => {
        const l = s.layout[id]; if (!isObj(l)) return;
        out.layout[id] = {
          x: clampInt(l.x, 0, 400, 0), y: clampInt(l.y, 0, 400, 0), w: clampInt(l.w, 4, 400, 20), h: clampInt(l.h, 2, 400, 8),
          visible: l.visible !== false,
        };
      });
    }
    return out;
  }
  function normalizeSetup(s) {
    const out = defaultSetup();
    if (!isObj(s)) return out;
    if (BL.PRESETS[s.active]) out.active = s.active;
    if (isObj(s.slots)) Object.keys(BL.PRESETS).forEach((id) => { out.slots[id] = normalizeSlot(s.slots[id], id); });
    if (Array.isArray(s.seenCustom)) out.seenCustom = s.seenCustom.filter((x) => typeof x === 'string');
    return out;
  }
  function clampNum(v, a, b, d) { v = Number(v); return Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d; }
  function clampInt(v, a, b, d) { return Math.round(clampNum(v, a, b, d)); }

  function normalizeAdmin(a) {
    const out = clone(DEFAULT_ADMIN);
    if (!a || typeof a !== 'object') return out;
    if (typeof a.pinHash === 'string') out.pinHash = a.pinHash;
    if (typeof a.adminUser === 'string') out.adminUser = a.adminUser.slice(0, 32);
    if (Array.isArray(a.customColumns)) out.customColumns = a.customColumns.filter(isObj).map((c) => ({
      id: safeId(c.id), label: String(c.label || 'Stat').slice(0, 12), formula: String(c.formula || '0'),
      decimals: clampInt(c.decimals, 0, 3, 0), suffix: String(c.suffix || '').slice(0, 3),
      good: c.good === '' || c.good == null ? null : Number(c.good), bad: c.bad === '' || c.bad == null ? null : Number(c.bad),
      enabled: c.enabled !== false,
    }));
    if (Array.isArray(a.customPanels)) out.customPanels = a.customPanels.filter(isObj).map((p) => ({
      id: safeId(p.id), title: String(p.title || 'Custom').slice(0, 40),
      type: ['stat', 'leaderboard', 'note'].includes(p.type) ? p.type : 'stat',
      formula: String(p.formula || '0'), agg: ['avg', 'sum', 'max', 'min'].includes(p.agg) ? p.agg : 'avg',
      decimals: clampInt(p.decimals, 0, 3, 0), suffix: String(p.suffix || '').slice(0, 3), limit: clampInt(p.limit, 1, 10, 5),
      text: String(p.text || '').slice(0, 2000), enabled: p.enabled !== false,
    }));
    if (Array.isArray(a.alerts)) out.alerts = a.alerts.filter(isObj).map((r) => ({
      id: safeId(r.id), name: String(r.name || 'Alert').slice(0, 40), formula: String(r.formula || '0'),
      message: String(r.message || '{name}').slice(0, 140), enabled: r.enabled !== false,
    }));
    if (isObj(a.flags)) Object.keys(out.flags).forEach((k) => { if (k in a.flags) out.flags[k] = !!a.flags[k]; });
    if (isObj(a.sim)) {
      out.sim.speed = clampNum(a.sim.speed, 0.5, 40, 6);
      out.sim.roundsToWin = clampInt(a.sim.roundsToWin, 2, 13, 13);
      out.sim.overtime = a.sim.overtime !== false;
      out.sim.seed = clampInt(a.sim.seed, 0, 2147483647, 0);
    }
    return out;
  }
  function isObj(o) { return o && typeof o === 'object' && !Array.isArray(o); }
  function safeId(id) { const s = String(id || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 24); return s || Math.random().toString(36).slice(2, 8); }

  BL.store = {
    SETUP_KEY, ADMIN_KEY, slotFromPreset, defaultSetup, normalizeSetup, normalizeAdmin, clone,
    loadSetup() { return normalizeSetup(read(SETUP_KEY)); },
    saveSetup(s) { write(SETUP_KEY, s); },
    loadAdmin() { return normalizeAdmin(read(ADMIN_KEY)); },
    saveAdmin(a) { write(ADMIN_KEY, a); },
    exportBundle(setup, admin) {
      const a = clone(admin); delete a.pinHash; delete a.adminUser; // the admin login stays on this PC
      return { app: 'blackline', kind: 'setup-export', version: 1, exportedAt: new Date().toISOString(), setup, admin: a };
    },
    // Returns { setup, admin } or throws with a readable message.
    parseBundle(text, currentAdmin) {
      let data; try { data = JSON.parse(text); } catch (e) { throw new Error('That file is not valid JSON.'); }
      if (!data || data.app !== 'blackline') throw new Error('That file is not a Blackline setup export.');
      const admin = data.admin ? normalizeAdmin(Object.assign({}, data.admin, { pinHash: currentAdmin && currentAdmin.pinHash, adminUser: currentAdmin && currentAdmin.adminUser })) : null;
      return { setup: data.setup ? normalizeSetup(data.setup) : null, admin };
    },
    download(filename, obj) {
      const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob); const a = document.createElement('a');
      a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    },
    pickFile() {
      return new Promise((resolve) => {
        const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
        inp.onchange = () => { const f = inp.files[0]; if (!f) return resolve(null); f.text().then(resolve); };
        inp.click();
      });
    },
  };
})();
