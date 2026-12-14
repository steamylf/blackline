// Client view of the owner-signed player registry (verified marks, custom names, flags).
// The main process downloads and verifies the signature; this file only looks entries up and draws them.
window.BL = window.BL || {};

(function () {
  BL.FLAGS = {
    cheating: { short: 'CHEAT?', name: 'Suspected cheating' },
    wintrading: { short: 'WINTRADE?', name: 'Suspected wintrading' },
    boosting: { short: 'BOOSTED?', name: 'Suspected boosting / account sharing' },
    smurf: { short: 'SMURF?', name: 'Suspected smurf' },
    other: { short: 'FLAGGED', name: 'Flagged' },
  };

  BL.reg = { version: 0, seq: null, byPuuid: new Map(), byRiot: new Map(), announcement: '', appealContact: '' };

  BL.setRegistry = function (payload) {
    const r = { version: BL.reg.version + 1, seq: payload ? payload.seq : null, byPuuid: new Map(), byRiot: new Map(),
      announcement: (payload && payload.announcement) || '', appealContact: (payload && payload.appealContact) || '' };
    ((payload && payload.entries) || []).forEach((e) => {
      if (e.puuid) r.byPuuid.set(e.puuid, e);
      if (e.riotId) r.byRiot.set(e.riotId.toLowerCase(), e);
    });
    BL.reg = r;
  };

  BL.riotId = (p) => (p.hidden || !p.gameName ? null : p.gameName + '#' + p.tagLine);

  BL.regLookup = function (p) {
    if (p.puuid && BL.reg.byPuuid.has(p.puuid)) return BL.reg.byPuuid.get(p.puuid);
    const id = BL.riotId(p);
    return id ? BL.reg.byRiot.get(id.toLowerCase()) || null : null;
  };

  // Hidden players: never show a custom name or verified mark (that could reveal who they are).
  BL.displayName = function (p) {
    if (p.hidden) return p.agent + ' (hidden)';
    const e = BL.regLookup(p);
    return e && e.displayName ? e.displayName : p.gameName;
  };

  BL.flagTitle = function (e, f) {
    const date = (e.updatedAt || '').slice(0, 10);
    return `${BL.FLAGS[f].name} — flagged by the Blackline admin${date ? ' on ' + date : ''}.\nReason: ${e.reason}` +
      (BL.reg.appealContact ? `\nThink this is wrong? Contact: ${BL.reg.appealContact}` : '');
  };

  // Badges drawn after a player's name.
  BL.badgesHtml = function (p) {
    const e = BL.regLookup(p); if (!e) return '';
    const esc = BL.esc; let h = '';
    if (e.verified && !p.hidden) h += '<span class="verified" title="Verified by the Blackline admin">✓</span>';
    (e.flags || []).forEach((f) => { if (BL.FLAGS[f]) h += `<span class="flag flag-${f}" title="${esc(BL.flagTitle(e, f))}">${BL.FLAGS[f].short}</span>`; });
    return h;
  };
})();
