// Shared player registry: verified marks, custom names and flags that every copy of the app shows.
//
// Trust model
//  - The owner runs `npm run admin-setup` once. That creates a private signing key in
//    %APPDATA%\Blackline\admin-key.pem (never shared) and writes the matching public key
//    into config/registry.json, which ships with every copy of the app.
//  - The owner publishes a signed file. Every copy downloads it from config/registry.json "url",
//    checks the signature against the shipped public key, and ignores anything not signed by the owner.
//  - A copy is "admin" only when it holds the private key that matches the shipped public key.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const FLAG_TYPES = ['cheating', 'wintrading', 'boosting', 'smurf', 'other'];
const CONFIG_PATH = process.env.BLACKLINE_REGISTRY_CONFIG || path.join(__dirname, '..', 'config', 'registry.json');

let userDir = null;
let current = null; // { payload, status }
const listeners = [];

function init(dir) { userDir = dir; fs.mkdirSync(userDir, { recursive: true }); }
const keyPath = () => path.join(userDir, 'admin-key.pem');
const cachePath = () => path.join(userDir, 'registry-cache.json');
const draftPath = () => path.join(userDir, 'registry-draft.json');
const signedPath = () => path.join(userDir, 'registry.signed.json');

function readJson(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return null; } }
function writeJson(p, v) { fs.writeFileSync(p, JSON.stringify(v, null, 2)); }

function config() {
  const c = readJson(CONFIG_PATH) || {};
  return { publicKey: typeof c.publicKey === 'string' ? c.publicKey : null, url: typeof c.url === 'string' ? c.url : '' };
}
function setUrl(url) {
  url = String(url || '').trim();
  if (url && !/^https:\/\//i.test(url) && !path.isAbsolute(url)) throw new Error('Use an https:// address (or a full file path for local testing).');
  const c = readJson(CONFIG_PATH) || {}; c.url = url; writeJson(CONFIG_PATH, c);
}
const norm = (pem) => String(pem || '').replace(/\s+/g, '');
function fingerprint(pem) { return pem ? crypto.createHash('sha256').update(norm(pem)).digest('hex').slice(0, 16).match(/.{4}/g).join(' ') : null; }

function isAdmin() {
  const c = config();
  if (!c.publicKey || !fs.existsSync(keyPath())) return false;
  try {
    const pub = crypto.createPublicKey(crypto.createPrivateKey(fs.readFileSync(keyPath(), 'utf8'))).export({ type: 'spki', format: 'pem' });
    return norm(pub) === norm(c.publicKey);
  } catch (e) { return false; }
}

// ---------- sanitising (applied on publish AND on every download) ----------
const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f​-‏‪-‮]/g, '').trim().slice(0, n);
function sanitizeEntry(e) {
  if (!e || typeof e !== 'object') return null;
  const riotId = clean(e.riotId, 22 + 1 + 5);
  const puuid = clean(e.puuid, 100).replace(/[^A-Za-z0-9_-]/g, '');
  if (!puuid && !/^[^#]{1,16}#[^#]{1,5}$/.test(riotId)) return null;
  const flags = Array.isArray(e.flags) ? FLAG_TYPES.filter((f) => e.flags.includes(f)) : [];
  const reason = clean(e.reason, 300);
  return {
    id: clean(e.id, 24).replace(/[^A-Za-z0-9_-]/g, '') || crypto.randomBytes(5).toString('hex'),
    riotId, puuid, displayName: clean(e.displayName, 24), verified: !!e.verified,
    flags: flags.length && reason ? flags : [], reason: flags.length ? reason : '',
    updatedAt: clean(e.updatedAt, 30) || new Date().toISOString(),
  };
}
function sanitizePayload(p) {
  p = p && typeof p === 'object' ? p : {};
  const entries = (Array.isArray(p.entries) ? p.entries : []).slice(0, 5000).map(sanitizeEntry).filter(Boolean);
  return {
    v: 1, seq: Math.max(0, Math.floor(Number(p.seq) || 0)), issuedAt: clean(p.issuedAt, 30),
    announcement: clean(p.announcement, 280), appealContact: clean(p.appealContact, 120), entries,
  };
}

// ---------- verify & load ----------
function verifyDoc(doc, publicKey) {
  if (!doc || typeof doc.payload !== 'string' || typeof doc.sig !== 'string') throw new Error('Not a signed registry file');
  if (doc.payload.length > 3_000_000) throw new Error('Registry file too large');
  const ok = crypto.verify('sha256', Buffer.from(doc.payload, 'utf8'), publicKey, Buffer.from(doc.sig, 'base64'));
  if (!ok) throw new Error('Signature check failed: this file was not signed by the app owner');
  return sanitizePayload(JSON.parse(doc.payload));
}

function setCurrent(payload, status) {
  current = { payload, status };
  listeners.forEach((fn) => { try { fn(current); } catch (e) { /* ignore */ } });
}

function loadCache() {
  const c = config(); const doc = readJson(cachePath());
  if (!doc || !c.publicKey) return;
  try { setCurrent(verifyDoc(doc, c.publicKey), { ok: true, source: 'cache', checkedAt: null }); } catch (e) { /* stale/foreign cache: ignore */ }
}

async function refresh() {
  const c = config();
  if (!c.publicKey) { setCurrent(current ? current.payload : null, { ok: false, error: 'Registry not set up yet (no public key in config/registry.json).' }); return current; }
  if (!c.url) { setCurrent(current ? current.payload : null, { ok: false, error: 'No registry address set yet.' }); return current; }
  try {
    let text;
    if (/^https:\/\//i.test(c.url)) {
      const res = await fetch(c.url + (c.url.includes('?') ? '&' : '?') + 't=' + Date.now(), { signal: AbortSignal.timeout(10000), headers: { 'Cache-Control': 'no-cache' } });
      if (!res.ok) throw new Error('Download failed (HTTP ' + res.status + ')');
      text = await res.text();
    } else {
      text = fs.readFileSync(c.url, 'utf8');
    }
    const doc = JSON.parse(text);
    const payload = verifyDoc(doc, c.publicKey);
    if (current && current.payload && payload.seq < current.payload.seq) throw new Error('Ignored an older copy of the registry (rollback protection)');
    writeJson(cachePath(), doc);
    setCurrent(payload, { ok: true, source: 'network', checkedAt: new Date().toISOString() });
  } catch (e) {
    setCurrent(current ? current.payload : null, { ok: false, error: e.message, checkedAt: new Date().toISOString() });
  }
  return current;
}

// ---------- admin: draft, sign, publish ----------
function getDraft() {
  const d = readJson(draftPath());
  if (d) return sanitizePayload(d);
  return current && current.payload ? current.payload : sanitizePayload({});
}
function saveDraft(d) { const p = sanitizePayload(d); writeJson(draftPath(), p); return p; }

async function publish(draft, publishCfg) {
  if (!isAdmin()) throw new Error('This PC does not hold the admin key');
  const base = sanitizePayload(draft);
  const lastSeq = Math.max(base.seq, current && current.payload ? current.payload.seq : 0);
  const payload = Object.assign(base, { seq: lastSeq + 1, issuedAt: new Date().toISOString() });
  const payloadStr = JSON.stringify(payload);
  const key = crypto.createPrivateKey(fs.readFileSync(keyPath(), 'utf8'));
  const doc = { payload: payloadStr, sig: crypto.sign('sha256', Buffer.from(payloadStr, 'utf8'), key).toString('base64') };
  writeJson(signedPath(), doc);
  writeJson(draftPath(), payload);
  writeJson(cachePath(), doc);
  setCurrent(payload, { ok: true, source: 'published', checkedAt: new Date().toISOString() });

  let uploaded = null;
  const gh = publishCfg && publishCfg.github;
  if (gh && gh.token && gh.repo && gh.path) {
    const api = `https://api.github.com/repos/${gh.repo}/contents/${gh.path.split('/').map(encodeURIComponent).join('/')}`;
    const headers = { Authorization: 'Bearer ' + gh.token, Accept: 'application/vnd.github+json', 'User-Agent': 'blackline-app' };
    const branch = gh.branch || 'main';
    let sha;
    const head = await fetch(api + '?ref=' + encodeURIComponent(branch), { headers, signal: AbortSignal.timeout(15000) });
    if (head.ok) sha = (await head.json()).sha;
    const put = await fetch(api, {
      method: 'PUT', headers: Object.assign({ 'Content-Type': 'application/json' }, headers), signal: AbortSignal.timeout(20000),
      body: JSON.stringify({ message: `Registry update #${payload.seq}`, content: Buffer.from(JSON.stringify(doc)).toString('base64'), sha, branch }),
    });
    if (!put.ok) throw new Error('Signed locally, but the GitHub upload failed (HTTP ' + put.status + '). Check the token and repo in credentials.json.');
    uploaded = 'github:' + gh.repo + '/' + gh.path;
  }
  return { seq: payload.seq, file: signedPath(), uploaded };
}

function status() {
  const c = config();
  return {
    admin: isAdmin(), url: c.url, configured: !!c.publicKey, fingerprint: fingerprint(c.publicKey),
    signedFile: signedPath(), current: current ? current.status : null, seq: current && current.payload ? current.payload.seq : null,
  };
}

module.exports = {
  FLAG_TYPES, init, isAdmin, config, setUrl, loadCache, refresh, getDraft, saveDraft, publish, status,
  get: () => current, onChange: (fn) => listeners.push(fn), keyPath, CONFIG_PATH, verifyDoc, sanitizePayload,
};
