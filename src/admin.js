// Admin portal: build custom columns, panels and alerts; toggle features; tune the simulator; manage backups.
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = BL.esc;
  const host = window.companion || null;
  let saved = BL.store.loadAdmin();
  let draft = BL.store.clone(saved);
  let tab = 'overview';
  let reg = null;            // registry draft (players, announcement)
  let regPublished = '';     // JSON of what is currently published, to show unpublished changes
  let regFilter = '';
  const regKey = (r) => JSON.stringify({ a: r.announcement, c: r.appealContact, e: r.entries.map((e) => [e.riotId, e.puuid, e.displayName, e.verified, e.flags, e.reason]) });

  // Made-up sample numbers, used only to preview formulas in this portal (never shown in the main window).
  const sampleSim = new BL.SimulatedProvider({ seed: 424242, speed: 1 });
  for (let i = 0; i < 9; i++) sampleSim.skipRound();
  const sample = sampleSim.match;

  // ---------- PIN lock ----------
  async function sha256(text) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  async function hashPin(pin, salt) {
    salt = salt || Array.from(crypto.getRandomValues(new Uint8Array(12))).map((b) => b.toString(16).padStart(2, '0')).join('');
    let h = salt + ':' + pin;
    for (let i = 0; i < 2000; i++) h = await sha256(h); // slow it down a little
    return salt + '$' + h;
  }
  // Login = username + PIN, hashed together. The username is matched case-insensitively.
  const cred = (user, pin) => user.trim().toLowerCase() + '\n' + pin;
  const validUser = (u) => /^[A-Za-z0-9_.-]{3,32}$/.test(u.trim());
  async function checkLogin(user, pin) {
    const salt = saved.pinHash.split('$')[0];
    return (await hashPin(cred(user, pin), salt)) === saved.pinHash;
  }
  async function setLogin(user, pin) {
    saved.pinHash = await hashPin(cred(user, pin)); saved.adminUser = user.trim();
    draft.pinHash = saved.pinHash; draft.adminUser = saved.adminUser;
    BL.store.saveAdmin(saved);
  }

  let failures = 0, lockedUntil = 0;
  function setupLock() {
    const mode = !saved.pinHash ? 'create' : !saved.adminUser ? 'upgrade' : 'login';
    $('lockMsg').textContent = {
      create: 'Create your admin login: a username (3–32 letters, numbers, . _ -) and a PIN of at least 4 characters.',
      upgrade: 'Admin logins now use a username too. Enter your current PIN and choose a username.',
      login: 'Sign in to the admin portal.',
    }[mode];
    $('user').placeholder = mode === 'login' ? 'Username' : 'Choose a username';
    $('pin1').placeholder = mode === 'upgrade' ? 'Current PIN' : 'PIN';
    $('pin2').style.display = mode === 'create' ? '' : 'none';
    $('unlockBtn').textContent = mode === 'login' ? 'Sign in' : 'Create login';
    const go = async () => {
      const user = $('user').value, p1 = $('pin1').value, p2 = $('pin2').value; $('lockErr').textContent = '';
      if (Date.now() < lockedUntil) { $('lockErr').textContent = `Too many wrong attempts. Try again in ${Math.ceil((lockedUntil - Date.now()) / 1000)} s.`; return; }
      if (mode !== 'login' && !validUser(user)) { $('lockErr').textContent = 'Username: 3–32 letters, numbers, dots, dashes or underscores.'; return; }
      if (mode === 'create') {
        if (p1.length < 4) { $('lockErr').textContent = 'Use at least 4 characters for the PIN.'; return; }
        if (p1 !== p2) { $('lockErr').textContent = 'The two PINs do not match.'; return; }
        await setLogin(user, p1);
      } else {
        $('unlockBtn').disabled = true;
        const ok = mode === 'upgrade' ? (await hashPin(p1, saved.pinHash.split('$')[0])) === saved.pinHash : await checkLogin(user, p1);
        $('unlockBtn').disabled = false;
        if (!ok) {
          failures++;
          if (failures >= 5) { lockedUntil = Date.now() + 30000; failures = 0; }
          $('lockErr').textContent = mode === 'upgrade' ? 'Wrong PIN.' : 'Wrong username or PIN.';
          $('pin1').select(); return;
        }
        if (mode === 'upgrade') await setLogin(user, p1);
      }
      failures = 0;
      sessionStorage.setItem('bl.admin.unlocked', '1');
      openPortal();
    };
    $('unlockBtn').onclick = go;
    $('user').onkeydown = $('pin1').onkeydown = $('pin2').onkeydown = (e) => { if (e.key === 'Enter') go(); };
    $('user').focus();
  }
  async function openPortal() {
    $('lock').style.display = 'none'; $('portal').style.display = 'flex';
    reg = await host.registry.draft();
    const cur = await host.registryGet();
    regPublished = cur && cur.payload ? regKey(cur.payload) : regKey({ announcement: '', appealContact: '', entries: [] });
    render();
  }

  // ---------- helpers ----------
  function toast(html, kind) {
    const t = document.createElement('div'); t.className = 'toast' + (kind ? ' ' + kind : ''); t.innerHTML = html;
    $('toasts').appendChild(t); setTimeout(() => t.remove(), 3500);
  }
  function markDirty() { $('dirty').textContent = JSON.stringify(draft) !== JSON.stringify(saved) ? '● unsaved changes' : ''; }
  const newId = () => Math.random().toString(36).slice(2, 8);
  const fld = (label, input, wide) => `<label class="fld${wide ? ' wide' : ''}"><span>${label}</span>${input}</label>`;
  const txt = (list, i, key, val, extra) => `<input type="text" data-list="${list}" data-i="${i}" data-key="${key}" value="${esc(val)}" ${extra || ''}>`;
  const num = (list, i, key, val, extra) => `<input type="number" data-list="${list}" data-i="${i}" data-key="${key}" value="${val == null ? '' : esc(val)}" ${extra || ''}>`;
  const sel = (list, i, key, val, opts) => `<select data-list="${list}" data-i="${i}" data-key="${key}">${opts.map(([v, l]) => `<option value="${v}" ${v === val ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const chk = (list, i, key, val, label) => `<label class="toggle"><input type="checkbox" data-list="${list}" data-i="${i}" data-key="${key}" ${val ? 'checked' : ''}> ${label}</label>`;

  function evalAll(formula) {
    const fn = BL.formula.get(formula); if (!fn) return null;
    return sample.players.map((p) => ({ p, v: fn(BL.playerVars(p)) }));
  }
  function previewHtml(kind, item) {
    const err = item.type === 'note' ? null : BL.formula.validate(item.formula);
    if (err) return `<div class="msg e">${esc(err)}</div>`;
    if (kind === 'panels' && item.type === 'note') return '<div class="msg" style="color:var(--dim)">Notes show your text as-is.</div>';
    const vals = evalAll(item.formula);
    if (kind === 'alerts') {
      const hits = vals.filter((x) => x.v);
      return `<div class="msg" style="color:var(--muted)">In the sample match this fires for ${hits.length} player(s)${hits.length ? ': ' + hits.map((x) => `<span class="t-${x.p.team}">${esc(BL.displayName(x.p))}</span>`).join(', ') : ''}.</div>`;
    }
    const d = item.decimals || 0;
    return `<div class="msg" style="color:var(--dim)">Preview on a sample match (round 10):</div><div class="preview">${vals.map((x) =>
      `<div><span class="n t-${x.p.team}">${esc(BL.displayName(x.p))}</span><span class="num">${x.v.toFixed(d)}${esc(item.suffix || '')}</span></div>`).join('')}</div>`;
  }

  // ---------- shared registry editing ----------
  function lobby() { try { return JSON.parse(localStorage.getItem('blackline.lobby.v1')); } catch (e) { return null; } }
  function findEntry(pl) { return reg.entries.findIndex((e) => (pl.puuid && e.puuid === pl.puuid) || (pl.riotId && e.riotId && e.riotId.toLowerCase() === pl.riotId.toLowerCase())); }
  function regDirty() { return reg && regKey(reg) !== regPublished; }
  let draftTimer = null;
  function saveRegDraft() {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => host.registry.saveDraft(reg), 400);
    const n = $('regDirty'); if (n) n.textContent = regDirty() ? '● Changes not published yet' : 'Everyone sees the current list';
  }
  function entryCard(e, i) {
    const flagBoxes = Object.keys(BL.FLAGS).map((f) => `<label class="toggle"><input type="checkbox" data-reg-i="${i}" data-reg-flag="${f}" ${e.flags.includes(f) ? 'checked' : ''}> ${esc(BL.FLAGS[f].name)}</label>`).join('');
    const needReason = e.flags.length && !e.reason.trim();
    const hiddenOnly = !e.riotId;
    return `<div class="card" data-entry="${i}">
      <div class="card-head"><span class="name">${esc(e.displayName || e.riotId || 'Hidden player ' + e.puuid.slice(0, 8))}</span>
        ${e.verified && !hiddenOnly ? BL.verifiedBadge() : ''}${e.flags.map((f) => `<span class="flag flag-${f}">${BL.FLAGS[f].short}</span>`).join('')}
        <span style="flex:1"></span><button class="btn small danger" data-reg-del="${i}">Remove</button></div>
      <div class="grid2">
        ${fld('Riot ID (name#tag)', `<input type="text" data-reg-i="${i}" data-reg-key="riotId" value="${esc(e.riotId)}" maxlength="28" placeholder="name#tag">`)}
        ${fld('Custom display name', `<input type="text" data-reg-i="${i}" data-reg-key="displayName" value="${esc(e.displayName)}" maxlength="24" ${hiddenOnly ? 'disabled placeholder="Not shown for hidden players"' : 'placeholder="Leave empty to show their Riot ID"'}>`)}
        ${fld('Verified', `<label class="toggle" style="padding-top:6px"><input type="checkbox" data-reg-i="${i}" data-reg-key="verified" ${e.verified ? 'checked' : ''} ${hiddenOnly ? 'disabled' : ''}> Show the verified badge next to their name</label>`)}
        ${fld('Player ID (PUUID)', `<input type="text" class="formula" data-reg-i="${i}" data-reg-key="puuid" value="${esc(e.puuid)}" maxlength="100" placeholder="optional — stays matched if they rename">`)}
        ${fld('Flags (shown to everyone as “suspected”)', `<div style="display:flex;gap:12px;flex-wrap:wrap;padding-top:4px">${flagBoxes}</div>`, true)}
        ${e.flags.length ? fld('Reason / evidence (required, shown to everyone)', `<textarea data-reg-i="${i}" data-reg-key="reason" maxlength="300" placeholder="e.g. Clip of locking through smokes, match on 2026-12-10">${esc(e.reason)}</textarea>`, true) : ''}
      </div>
      <div class="msg e">${needReason ? 'A flag without a reason is not published. Add the reason or untick the flag.' : ''}</div></div>`;
  }

  // ---------- tabs ----------
  const VIEWS = {
    players() {
      const lb = lobby();
      const q = regFilter.toLowerCase();
      const list = reg.entries.map((e, i) => [e, i]).filter(([e]) => !q || [e.riotId, e.displayName, e.puuid].join(' ').toLowerCase().includes(q));
      const verified = reg.entries.map((e, i) => [e, i]).filter(([e]) => e.verified && e.riotId);
      return `<h1>Players &amp; flags</h1>
        <p class="lead">Verified marks, custom names and flags you publish here appear for <b>everyone</b> using Blackline. Only this PC can publish: the list is signed with your private admin key, and every copy of the app rejects anything you didn't sign.</p>
        <div class="card" style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
          <span id="regDirty" style="flex:1;font:11px var(--mono);color:var(--warn)">${regDirty() ? '● Changes not published yet' : 'Everyone sees the current list'}</span>
          <button class="btn primary" id="regPublish">Publish to everyone</button></div>
        <h2>Notice for all users</h2>
        <div class="card"><div class="grid2">
          ${fld('Announcement (shown in a bar at the top; empty = none)', `<input type="text" data-reg-top="announcement" value="${esc(reg.announcement)}" maxlength="280">`, true)}
          ${fld('Appeal contact (shown with every flag)', `<input type="text" data-reg-top="appealContact" value="${esc(reg.appealContact)}" maxlength="120" placeholder="e.g. a Discord server or email">`, true)}
        </div></div>
        <h2>Verified badge</h2>
        <div class="card">
          <div class="msg" style="color:var(--muted);margin:0 0 8px">One click gives a player the ${BL.verifiedBadge()} badge — no text needed. Then press <b>Publish to everyone</b>.</div>
          ${verified.length ? `<div class="vchips">${verified.map(([e, i]) => `<span class="vchip">${esc(e.displayName || e.riotId)}${BL.verifiedBadge()}<button class="x" data-unverify="${i}" title="Remove the badge">×</button></span>`).join('')}</div>`
            : '<div class="msg" style="color:var(--dim)">No verified players yet. Use <b>Verify</b> in the lobby below.</div>'}
        </div>
        <h2>Current lobby ${lb ? '· ' + esc(lb.map) : ''}</h2>
        <div class="card">${lb ? `<div class="lobby">${lb.players.map((pl, j) => {
          const at = findEntry(pl), has = at >= 0, isV = has && reg.entries[at].verified;
          return `<div class="lobby-row"><span class="t-${pl.team}">${pl.hidden ? esc(pl.agent) + ' <i style="color:var(--dim)">(hidden)</i>' : esc(pl.riotId)}${isV ? BL.verifiedBadge() : ''}${pl.self ? ' <span class="you">YOU</span>' : ''}</span>
            <span style="color:var(--dim);font-size:11px">${esc(pl.agent)}</span>
            ${pl.hidden || !pl.riotId ? '<span></span>' : `<button class="btn small ${isV ? '' : 'primary'}" data-verify="${j}">${isV ? 'Unverify' : 'Verify'}</button>`}
            <button class="btn small" data-lobby="${j}">${has ? 'Edit' : 'Add'}</button></div>`;
        }).join('')}</div>` : '<div class="msg" style="color:var(--dim)">Open the main window to see the current lobby here.</div>'}</div>
        <h2>Listed players (${reg.entries.length})</h2>
        <div style="display:flex;gap:8px;margin-bottom:10px"><input type="text" id="regSearch" placeholder="Search by name, Riot ID or PUUID" value="${esc(regFilter)}" style="max-width:340px"><button class="btn" id="regAdd">+ Add by Riot ID</button></div>
        ${list.map(([e, i]) => entryCard(e, i)).join('') || '<div class="msg" style="color:var(--dim)">No players listed yet.</div>'}`;
    },
    registry() {
      return `<h1>Publishing</h1><p class="lead">How your list reaches everyone. Each copy of the app downloads the signed file from the address below every 5 minutes and checks your signature before showing anything.</p>
        <div class="card" id="regStatus"><div class="msg" style="color:var(--dim)">Checking…</div></div>
        <h2>Where the list is hosted</h2>
        <div class="card"><div class="grid2">${fld('Registry address (https://…)', '<input type="text" id="regUrl" placeholder="https://raw.githubusercontent.com/you/blackline-registry/main/registry.json">', true)}</div>
          <div style="display:flex;gap:8px;margin-top:10px"><button class="btn" id="regUrlSave">Save address</button><button class="btn" id="regCheck">Check now</button><button class="btn" id="regFolder">Open signed file folder</button></div></div>
        <h2>Set up free hosting on GitHub (one time)</h2>
        <ol>
          <li>Create a public GitHub repository, for example <code>blackline-registry</code>.</li>
          <li>Create a fine-grained personal access token with <b>Contents: read and write</b> on that one repository only.</li>
          <li>Add this to <code>%APPDATA%\\Blackline\\credentials.json</code> (keep the token out of anything you share):<br>
            <code>"registryPublish": { "github": { "token": "…", "repo": "you/blackline-registry", "path": "registry.json", "branch": "main" } }</code></li>
          <li>Restart Blackline, press <b>Publish to everyone</b> once, then save the address
            <code>https://raw.githubusercontent.com/you/blackline-registry/main/registry.json</code> above.</li>
          <li>Ship <code>config/registry.json</code> (it holds the address and your public key) with every copy of the app.</li>
        </ol>
        <p class="lead">No GitHub? Publishing still writes the signed file; upload it to any https host yourself. Hosting can't be used to fake your list, because the signature is checked on every PC.</p>`;
    },
    overview() {
      const on = (a) => a.filter((x) => x.enabled).length;
      return `<h1>Admin portal</h1>
        <p class="lead">Add your own features to Blackline without touching code. Build stat columns and panels from formulas, set alert rules, and switch built-in features on or off. Press <b>Save &amp; apply</b> and the main window updates straight away.</p>
        <div class="stats">
          <div class="stat"><div class="v">${on(draft.customColumns)}/${draft.customColumns.length}</div><div class="l">Custom columns on</div></div>
          <div class="stat"><div class="v">${on(draft.customPanels)}/${draft.customPanels.length}</div><div class="l">Custom panels on</div></div>
          <div class="stat"><div class="v">${on(draft.alerts)}/${draft.alerts.length}</div><div class="l">Alert rules on</div></div>
          <div class="stat"><div class="v">${Object.values(draft.flags).filter(Boolean).length}/${Object.keys(draft.flags).length}</div><div class="l">Features on</div></div>
        </div>
        <h2>Formula language</h2>
        <p class="lead" style="margin-bottom:10px">Formulas are worked out for each player. Use <code>+ - * / ^</code>, comparisons <code>&lt; &gt; &lt;= &gt;= == !=</code>, <code>&amp;&amp;</code> and <code>||</code>, brackets, and the functions <code>min max abs round floor ceil if(condition, a, b)</code>. Example: <code>(kills + assists) / max(deaths, 1)</code></p>
        <div class="card"><div class="vars">${Object.entries(BL.FORMULA_VARS).map(([k, d]) => `<div><code>${k}</code> <span>${esc(d)}</span></div>`).join('')}</div></div>`;
    },
    columns() {
      return `<h1>Custom columns</h1><p class="lead">Each column adds a number to both scoreboards. Set “good” and “bad” thresholds to colour the value teal or red. Turn columns on or off per preset from the Columns menu in the main window.</p>
        ${draft.customColumns.map((c, i) => `<div class="card" data-card="columns:${i}">
          <div class="card-head"><span class="name">${esc(c.label)}</span>${chk('customColumns', i, 'enabled', c.enabled, 'Enabled')}<button class="btn small danger" data-del="customColumns:${i}">Delete</button></div>
          <div class="grid2">
            ${fld('Header label', txt('customColumns', i, 'label', c.label, 'maxlength="12"'))}
            ${fld('Formula', txt('customColumns', i, 'formula', c.formula, 'class="formula"'), true)}
            ${fld('Decimals', num('customColumns', i, 'decimals', c.decimals, 'min="0" max="3"'))}
            ${fld('Suffix', txt('customColumns', i, 'suffix', c.suffix, 'maxlength="3"'))}
            ${fld('Good at or above', num('customColumns', i, 'good', c.good, 'step="any"'))}
            ${fld('Bad at or below', num('customColumns', i, 'bad', c.bad, 'step="any"'))}
          </div><div class="pv">${previewHtml('columns', c)}</div></div>`).join('')}
        <button class="btn" data-add="customColumns">+ Add column</button>`;
    },
    panels() {
      const types = [['stat', 'Stat card (team vs team)'], ['leaderboard', 'Leaderboard (top players)'], ['note', 'Note (text)']];
      const aggs = [['avg', 'Average'], ['sum', 'Total'], ['max', 'Highest'], ['min', 'Lowest']];
      return `<h1>Custom panels</h1><p class="lead">Panels appear on the main canvas like the built-in ones: you can drag, resize, hide and snap them. New panels are placed under your current layout.</p>
        ${draft.customPanels.map((p, i) => `<div class="card" data-card="panels:${i}">
          <div class="card-head"><span class="name">${esc(p.title)}</span>${chk('customPanels', i, 'enabled', p.enabled, 'Enabled')}<button class="btn small danger" data-del="customPanels:${i}">Delete</button></div>
          <div class="grid2">
            ${fld('Title', txt('customPanels', i, 'title', p.title, 'maxlength="40"'))}
            ${fld('Type', sel('customPanels', i, 'type', p.type, types))}
            ${p.type === 'note' ? fld('Text', `<textarea data-list="customPanels" data-i="${i}" data-key="text" maxlength="2000">${esc(p.text)}</textarea>`, true) : `
            ${fld('Formula', txt('customPanels', i, 'formula', p.formula, 'class="formula"'), true)}
            ${p.type === 'stat' ? fld('Combine players by', sel('customPanels', i, 'agg', p.agg, aggs)) : fld('Rows to show', num('customPanels', i, 'limit', p.limit, 'min="1" max="10"'))}
            ${fld('Decimals', num('customPanels', i, 'decimals', p.decimals, 'min="0" max="3"'))}
            ${fld('Suffix', txt('customPanels', i, 'suffix', p.suffix, 'maxlength="3"'))}`}
          </div><div class="pv">${previewHtml('panels', p)}</div></div>`).join('')}
        <button class="btn" data-add="customPanels">+ Add panel</button>`;
    },
    alerts() {
      return `<h1>Alert rules</h1><p class="lead">When a rule's formula becomes true for a player, Blackline shows a toast once per match and outlines that player in amber while it stays true. Use <code>{name}</code>, <code>{agent}</code> or any stat such as <code>{acs}</code> in the message.</p>
        ${draft.alerts.map((r, i) => `<div class="card" data-card="alerts:${i}">
          <div class="card-head"><span class="name">${esc(r.name)}</span>${chk('alerts', i, 'enabled', r.enabled, 'Enabled')}<button class="btn small danger" data-del="alerts:${i}">Delete</button></div>
          <div class="grid2">
            ${fld('Name', txt('alerts', i, 'name', r.name, 'maxlength="40"'))}
            ${fld('Condition', txt('alerts', i, 'formula', r.formula, 'class="formula"'), true)}
            ${fld('Message', txt('alerts', i, 'message', r.message, 'maxlength="140"'), true)}
          </div><div class="pv">${previewHtml('alerts', r)}</div></div>`).join('')}
        <button class="btn" data-add="alerts">+ Add rule</button>`;
    },
    features() {
      const rows = [
        ['killfeed', 'Kill feed panel', 'Latest kills with headshot and first-blood markers.'],
        ['focus', 'Player focus panel', 'Detailed card for the player you click.'],
        ['timeline', 'Round timeline panel', 'How each round was won or lost.'],
        ['economy', 'Economy panel', 'Team credits and loadout value.'],
        ['alerts', 'Alert rules', 'Run the rules from the Alert rules page.'],
        ['flashChanges', 'Flash changed numbers', 'Briefly highlight a stat when it updates.'],
      ];
      return `<h1>Features</h1><p class="lead">Switch built-in features off to hide them everywhere, including the Panels menu.</p>
        <div class="card">${rows.map(([k, n, d]) => `<div class="flagrow"><div><div>${n}</div><div class="d">${d}</div></div>
          <label class="toggle"><input type="checkbox" data-flag="${k}" ${draft.flags[k] ? 'checked' : ''}> On</label></div>`).join('')}</div>`;
    },
    sim() {
      const s = draft.sim;
      return `<h1>Simulator</h1><p class="lead">Blackline runs on simulated match data until real credentials are connected. These settings apply when you save; the main window starts a fresh match.</p>
        <div class="card"><div class="grid2">
          ${fld('Default speed (×)', `<input type="number" data-sim="speed" min="0.5" max="40" step="0.5" value="${s.speed}">`)}
          ${fld('Rounds to win', `<input type="number" data-sim="roundsToWin" min="2" max="13" value="${s.roundsToWin}">`)}
          ${fld('Seed (0 = random)', `<input type="number" data-sim="seed" min="0" value="${s.seed}">`)}
          ${fld('Overtime (win by 2)', `<label class="toggle" style="padding-top:6px"><input type="checkbox" data-sim="overtime" ${s.overtime ? 'checked' : ''}> On</label>`)}
        </div></div>
        <p class="lead">A fixed seed replays the same lobby and the same rounds every time, which helps when testing custom formulas.</p>`;
    },
    connections() {
      return `<h1>Connections</h1><p class="lead">Credentials are read only by the desktop app's background process from a file on this PC. They never go into the page, the setup export, or browser storage.</p>
        <div class="card" id="connCard"><div class="msg" style="color:var(--dim)">Checking…</div></div>
        <h2>How to connect approved credentials</h2>
        <ol>
          <li>Register your app on the Riot Developer Portal and apply for a production key. Use Riot Sign-On (RSO) if you want each user's own account data.</li>
          <li>Copy <code>config/credentials.example.json</code> to the credentials file path shown above and fill it in.</li>
          <li>Restart Blackline. This page and the source badge show whether the credentials were found.</li>
          <li>Wire the API calls in <code>main/riot.js</code>. The file marks each place to change, and the README explains it.</li>
        </ol>
        <p class="lead">Note: Riot's approved APIs give match history and ranked data, not a live in-match feed. Players who hide their name in-game must stay hidden. Blackline loads your finished matches through HenrikDev; set your key and Riot ID in the main window's Settings.</p>`;
    },
    backup() {
      return `<h1>Backup &amp; security</h1>
        <h2>Backup</h2>
        <div class="card"><p class="lead" style="margin:0 0 12px">Export your full setup: layouts, columns, opacity, scale, and everything on these admin pages. The admin PIN is never exported.</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" id="bkExport">Export everything</button><button class="btn" id="bkImport">Import…</button><button class="btn danger" id="bkReset">Reset admin config to defaults</button></div></div>
        <h2>Admin login</h2>
        <div class="card"><p class="lead" style="margin:0 0 12px">Signed in as <b>${esc(saved.adminUser || '')}</b>. To change your username or PIN, enter your current PIN, then the new details. Leave a new field empty to keep it.</p>
        <div class="grid2">
          ${fld('Current PIN', '<input type="password" id="pinOld" class="field">')}
          ${fld('New username', `<input type="text" id="userNew" class="field" maxlength="32" spellcheck="false" placeholder="${esc(saved.adminUser || '')}">`)}
          ${fld('New PIN', '<input type="password" id="pinNew" class="field">')}
          ${fld('Repeat new PIN', '<input type="password" id="pinNew2" class="field">')}
        </div><div style="display:flex;gap:8px;margin-top:12px"><button class="btn" id="pinChange">Update login</button><button class="btn" id="lockNow">Sign out</button></div></div>`;
    },
  };

  function render() {
    document.querySelectorAll('.side button[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    $('main').innerHTML = VIEWS[tab]();
    markDirty();
    if (tab === 'connections') loadConnections();
    if (tab === 'backup') wireBackup();
    if (tab === 'players') wirePlayers();
    if (tab === 'registry') loadRegistryStatus();
  }

  function wirePlayers() {
    $('regSearch').oninput = (e) => { regFilter = e.target.value; const pos = e.target.selectionStart; render(); $('regSearch').focus(); $('regSearch').setSelectionRange(pos, pos); };
    $('regAdd').onclick = () => {
      reg.entries.unshift({ id: newId(), riotId: '', puuid: '', displayName: '', verified: false, flags: [], reason: '', updatedAt: new Date().toISOString() });
      regFilter = ''; saveRegDraft(); render(); const f = document.querySelector('[data-entry="0"] input'); if (f) f.focus();
    };
    $('regPublish').onclick = publishRegistry;
  }

  async function publishRegistry() {
    const bad = reg.entries.filter((e) => e.flags.length && !e.reason.trim()).length;
    const noId = reg.entries.filter((e) => !e.puuid && !/^[^#]{1,16}#[^#]{1,5}$/.test(e.riotId)).length;
    if (bad || noId) {
      toast(`${bad ? bad + ' flagged player(s) need a reason. ' : ''}${noId ? noId + ' entr(ies) need a valid Riot ID (name#tag) or PUUID.' : ''}`, 'err');
      return;
    }
    if (!confirm(`Publish this list to everyone using Blackline?\n\n${reg.entries.length} player(s), ${reg.entries.filter((e) => e.flags.length).length} flagged.`)) return;
    $('regPublish').disabled = true;
    try {
      const res = await host.registry.publish(reg);
      reg = await host.registry.draft();
      regPublished = regKey(reg);
      toast(res.uploaded ? `Published #${res.seq} and uploaded to ${esc(res.uploaded)}.` : `Signed #${res.seq}. It shows on this PC now; upload the file (Publishing page) so everyone gets it.`, 'ok');
      render();
    } catch (e) { toast(esc(e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')), 'err'); }
    finally { const b = $('regPublish'); if (b) b.disabled = false; }
  }

  async function loadRegistryStatus() {
    const st = await host.registry.status(); const card = $('regStatus'); if (!card) return;
    $('regUrl').value = st.url || '';
    const cur = st.current;
    card.innerHTML = `<div class="kv">
      <span class="k">Admin key</span><span>${st.admin ? '<span class="pill ok">THIS PC IS THE ADMIN</span>' : '<span class="pill no">NO KEY</span>'} fingerprint <code>${esc(st.fingerprint || '—')}</code></span>
      <span class="k">Published version</span><span>${st.seq != null ? '#' + st.seq : 'nothing published yet'}</span>
      <span class="k">Last check</span><span>${cur ? (cur.ok ? '<span class="pill ok">SIGNATURE OK</span> ' + esc(cur.source || '') : '<span class="pill no">PROBLEM</span> ' + esc(cur.error || '')) : '—'}</span>
      <span class="k">Upload to GitHub</span><span>${st.github ? `${st.github.token ? '<span class="pill ok">SET UP</span>' : '<span class="pill no">NO TOKEN</span>'} <code>${esc(st.github.repo)}/${esc(st.github.path)}</code> (${esc(st.github.branch)})` : '<span class="pill no">NOT SET UP</span> see steps below'}</span>
      <span class="k">Signed file</span><span><code>${esc(st.signedFile)}</code></span></div>`;
    $('regUrlSave').onclick = async () => {
      try { await host.registry.setUrl($('regUrl').value); toast('Address saved.', 'ok'); loadRegistryStatus(); }
      catch (e) { toast(esc(e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')), 'err'); }
    };
    $('regCheck').onclick = async () => { await host.registry.refresh(); loadRegistryStatus(); };
    $('regFolder').onclick = () => host.registry.openFolder();
  }

  async function loadConnections() {
    const card = $('connCard'); if (!card) return;
    if (!host) { card.innerHTML = '<div class="kv"><span class="k">Status</span><span><span class="pill no">BROWSER PREVIEW</span> Open the desktop app to check credentials.</span></div>'; return; }
    const st = await host.riotStatus(); const info = await host.credentialsInfo();
    card.innerHTML = `<div class="kv">
      <span class="k">Status</span><span>${st.configured ? '<span class="pill ok">CREDENTIALS FOUND</span>' : '<span class="pill no">NOT CONNECTED</span>'} ${esc(st.message)}</span>
      <span class="k">Credentials file</span><span><code>${esc(info.path)}</code></span>
      <span class="k">Template</span><span><code>${esc(info.example)}</code></span>
      <span class="k">Active source</span><span>Simulated</span></div>
      <div style="margin-top:12px"><button class="btn" id="openCred">Open credentials folder</button></div>`;
    $('openCred').onclick = () => host.openCredentialsFolder();
  }

  function wireBackup() {
    $('bkExport').onclick = () => {
      BL.store.download('blackline-full-' + new Date().toISOString().slice(0, 10) + '.json', BL.store.exportBundle(BL.store.loadSetup(), saved));
      toast('Exported.', 'ok');
    };
    $('bkImport').onclick = async () => {
      const text = await BL.store.pickFile(); if (!text) return;
      try {
        const res = BL.store.parseBundle(text, saved);
        if (res.setup) BL.store.saveSetup(res.setup);
        if (res.admin) { draft = res.admin; await save(); }
        toast('Imported and applied.', 'ok'); render();
      } catch (e) { toast(esc(e.message), 'err'); }
    };
    $('bkReset').onclick = async () => {
      if (!confirm('Reset all custom columns, panels, alerts, features and simulator settings to defaults? Your PIN and layouts are kept.')) return;
      draft = BL.store.normalizeAdmin({ pinHash: saved.pinHash, adminUser: saved.adminUser }); await save(); render();
    };
    $('pinChange').onclick = async () => {
      const oldPin = $('pinOld').value, newUser = $('userNew').value.trim(), newPin = $('pinNew').value;
      if (!(await checkLogin(saved.adminUser, oldPin))) { toast('Current PIN is wrong.', 'err'); return; }
      if (newUser && !validUser(newUser)) { toast('Username: 3–32 letters, numbers, dots, dashes or underscores.', 'err'); return; }
      if (newPin && newPin.length < 4) { toast('Use at least 4 characters for the PIN.', 'err'); return; }
      if (newPin && newPin !== $('pinNew2').value) { toast('The two new PINs do not match.', 'err'); return; }
      if (!newUser && !newPin) { toast('Nothing to change.', 'err'); return; }
      await setLogin(newUser || saved.adminUser, newPin || oldPin);
      toast('Login updated.', 'ok'); render();
    };
    $('lockNow').onclick = () => { sessionStorage.removeItem('bl.admin.unlocked'); location.reload(); };
  }

  async function save() {
    // keep the stored PIN even if it changed in another window
    const stored = BL.store.loadAdmin();
    draft.pinHash = stored.pinHash || draft.pinHash;
    draft.adminUser = stored.adminUser || draft.adminUser;
    const bad = [].concat(draft.customColumns, draft.customPanels.filter((p) => p.type !== 'note'), draft.alerts)
      .map((x) => BL.formula.validate(x.formula)).filter(Boolean);
    saved = BL.store.normalizeAdmin(draft); draft = BL.store.clone(saved);
    BL.store.saveAdmin(saved);
    if (host) host.notifyAdminChanged();
    markDirty();
    toast(bad.length ? `Saved. ${bad.length} formula(s) have errors and show “err” until fixed.` : 'Saved and applied to the main window.', bad.length ? 'err' : 'ok');
  }

  // ---------- events ----------
  document.querySelectorAll('.side button[data-tab]').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; render(); }));
  $('saveBtn').addEventListener('click', save);
  document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(); } });

  $('main').addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.regTop) { reg[t.dataset.regTop] = t.value; saveRegDraft(); return; }
    if (t.dataset.regI !== undefined) {
      const en = reg.entries[Number(t.dataset.regI)]; en.updatedAt = new Date().toISOString();
      if (t.dataset.regFlag) {
        const f = t.dataset.regFlag;
        en.flags = t.checked ? en.flags.concat(f) : en.flags.filter((x) => x !== f);
        if (!en.flags.length) en.reason = '';
        saveRegDraft(); render(); return;
      }
      const k = t.dataset.regKey;
      en[k] = k === 'verified' ? t.checked : t.value;
      const card = t.closest('.card');
      if (k === 'displayName' || k === 'riotId') card.querySelector('.card-head .name').textContent = en.displayName || en.riotId || 'New player';
      if (k === 'reason') card.querySelector('.msg.e').textContent = en.flags.length && !en.reason.trim() ? 'A flag without a reason is not published. Add the reason or untick the flag.' : '';
      saveRegDraft(); return;
    }
    if (t.dataset.list) {
      const item = draft[t.dataset.list][Number(t.dataset.i)]; const key = t.dataset.key;
      let v = t.type === 'checkbox' ? t.checked : t.value;
      if (t.type === 'number') v = t.value === '' ? null : Number(t.value);
      item[key] = v;
      if (key === 'type') { render(); return; }
      const card = t.closest('.card');
      if (key === 'label' || key === 'title' || key === 'name') card.querySelector('.card-head .name').textContent = v;
      if (key === 'formula') t.classList.toggle('invalid', !!BL.formula.validate(v));
      const pv = card.querySelector('.pv'); const kind = card.dataset.card.split(':')[0];
      if (pv) pv.innerHTML = previewHtml(kind, item);
    } else if (t.dataset.flag) {
      draft.flags[t.dataset.flag] = t.checked;
    } else if (t.dataset.sim) {
      draft.sim[t.dataset.sim] = t.type === 'checkbox' ? t.checked : Number(t.value);
    }
    markDirty();
  });
  $('main').addEventListener('click', (e) => {
    const ds = e.target.dataset;
    if (ds.regDel !== undefined) {
      const en = reg.entries[Number(ds.regDel)];
      if (!confirm(`Remove ${en.displayName || en.riotId || 'this player'} from the list? Everyone stops seeing their marks after you publish.`)) return;
      reg.entries.splice(Number(ds.regDel), 1); saveRegDraft(); render(); return;
    }
    // one-click verified badge from the lobby (creates the entry if needed; no text required)
    if (ds.verify !== undefined) {
      const pl = lobby().players[Number(ds.verify)];
      if (!pl || pl.hidden || !pl.riotId) return;
      let i = findEntry(pl);
      if (i < 0) { reg.entries.unshift({ id: newId(), riotId: pl.riotId, puuid: pl.puuid || '', displayName: '', verified: true, flags: [], reason: '', updatedAt: new Date().toISOString() }); }
      else { const en = reg.entries[i]; en.verified = !en.verified; en.updatedAt = new Date().toISOString(); if (!en.riotId) en.riotId = pl.riotId; if (!en.puuid && pl.puuid) en.puuid = pl.puuid; }
      saveRegDraft(); render(); return;
    }
    if (ds.unverify !== undefined) {
      const en = reg.entries[Number(ds.unverify)]; if (!en) return;
      en.verified = false; en.updatedAt = new Date().toISOString();
      // an entry that only existed for the badge is removed entirely
      if (!en.displayName && !en.flags.length) reg.entries.splice(Number(ds.unverify), 1);
      saveRegDraft(); render(); return;
    }
    if (ds.lobby !== undefined) {
      const pl = lobby().players[Number(ds.lobby)];
      let i = findEntry(pl);
      if (i < 0) {
        reg.entries.unshift({ id: newId(), riotId: pl.riotId || '', puuid: pl.puuid || '', displayName: '', verified: false, flags: [], reason: '', updatedAt: new Date().toISOString() });
        i = 0; saveRegDraft();
      }
      regFilter = ''; render();
      const card = document.querySelector(`[data-entry="${i}"]`); if (card) { card.scrollIntoView({ behavior: 'smooth', block: 'center' }); card.style.borderColor = 'var(--ally-line)'; }
      return;
    }
    const add = ds.add, del = ds.del;
    if (add) {
      const blank = {
        customColumns: { id: newId(), label: 'New', formula: 'kills + assists', decimals: 0, suffix: '', good: null, bad: null, enabled: true },
        customPanels: { id: newId(), title: 'New panel', type: 'leaderboard', formula: 'acs', agg: 'avg', decimals: 0, suffix: '', limit: 5, text: '', enabled: true },
        alerts: { id: newId(), name: 'New rule', formula: 'kills >= 20', message: '{name} has {kills} kills', enabled: true },
      }[add];
      draft[add].push(blank); render();
      const cards = document.querySelectorAll('.card'); if (cards.length) cards[cards.length - 1].scrollIntoView({ behavior: 'smooth' });
    } else if (del) {
      const [list, i] = del.split(':'); draft[list].splice(Number(i), 1); render();
    }
  });
  window.addEventListener('beforeunload', (e) => { if ($('dirty').textContent) { e.preventDefault(); e.returnValue = ''; } });

  // ---------- boot: only the PC holding the owner's key gets in ----------
  function deny(msg) {
    $('lockMsg').innerHTML = msg;
    ['user', 'pin1', 'pin2', 'unlockBtn'].forEach((id) => { $(id).style.display = 'none'; });
  }
  (async () => {
    if (!host) return deny('The admin portal only opens in the Blackline desktop app, on the owner\'s PC.');
    if (!(await host.isAdmin())) return deny('This PC is not the Blackline admin. Only the PC that holds the owner\'s admin key can open this portal.');
    if (saved.pinHash && saved.adminUser && sessionStorage.getItem('bl.admin.unlocked') === '1') openPortal(); else setupLock();
  })();
})();
