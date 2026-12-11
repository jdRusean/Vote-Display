'use strict';
// Creates an isolated QA profile: an empty data folder with a fake, DPAPI-protected
// Google login (refresh token "qa-fake-refresh"), mirroring lib/google.js saveToken.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function protect(text) {
  const script = '$s=[Console]::In.ReadToEnd(); $v=ConvertTo-SecureString -String $s -AsPlainText -Force; ConvertFrom-SecureString -SecureString $v';
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { input: text, encoding: 'utf8', windowsHide: true,
    env: { ...process.env, PSModulePath: path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'Modules') } });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
}

function makeProfile(root, { signedIn = true, wipe = true } = {}) {
  if (wipe && fs.existsSync(root)) fs.rmSync(root, { recursive: true, force: true });
  const data = path.join(root, 'data');
  fs.mkdirSync(path.join(data, 'images'), { recursive: true });
  fs.mkdirSync(path.join(root, 'userData'), { recursive: true });
  if (signedIn) fs.writeFileSync(path.join(data, 'google-token.dpapi'),
    protect(JSON.stringify({ access_token: 'expired', refresh_token: 'qa-fake-refresh', expires_at: 0 })));
  return { root, data, userData: path.join(root, 'userData') };
}

module.exports = { makeProfile };
if (require.main === module) console.log(makeProfile(path.resolve(process.argv[2])));
