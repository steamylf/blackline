// One-time owner setup: makes THIS PC the only admin.
// Creates a private signing key in %APPDATA%\Blackline\admin-key.pem and writes the matching
// public key into config/registry.json (which you ship with the app).
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const userDir = path.join(process.env.APPDATA || path.join(require('os').homedir(), '.config'), 'Blackline');
const keyFile = path.join(userDir, 'admin-key.pem');
const cfgFile = path.join(__dirname, '..', 'config', 'registry.json');
const force = process.argv.includes('--new-key');

fs.mkdirSync(userDir, { recursive: true });
let privPem;
if (fs.existsSync(keyFile) && !force) {
  privPem = fs.readFileSync(keyFile, 'utf8');
  console.log('Using your existing admin key.');
} else {
  if (fs.existsSync(keyFile)) fs.copyFileSync(keyFile, keyFile + '.' + Date.now() + '.bak');
  const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  privPem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  fs.writeFileSync(keyFile, privPem, { mode: 0o600 });
  console.log('Created a new admin key.');
}
const pubPem = crypto.createPublicKey(crypto.createPrivateKey(privPem)).export({ type: 'spki', format: 'pem' });
const cfg = fs.existsSync(cfgFile) ? JSON.parse(fs.readFileSync(cfgFile, 'utf8')) : {};
cfg.publicKey = pubPem;
fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, 2) + '\n');

const fp = crypto.createHash('sha256').update(pubPem.replace(/\s+/g, '')).digest('hex').slice(0, 16).match(/.{4}/g).join(' ');
console.log('\nThis PC is now the Blackline admin.');
console.log('  Private key (keep secret, back it up):', keyFile);
console.log('  Public key written to:', cfgFile);
console.log('  Key fingerprint:', fp);
console.log('\nShip config/registry.json with the app. Never share admin-key.pem.');
