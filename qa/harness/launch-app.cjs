'use strict';
// Launches the PACKAGED Vote Stream Studio.exe with an isolated QA profile, the
// fake Google API, and a DevTools port bound to 127.0.0.1. Your real profile in
// %APPDATA%\Vote Stream Studio is never used because both data folders are overridden.
// Usage: node launch-app.cjs <profileName> [--keep] [--signed-out] [--no-fake]
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { makeProfile } = require('./profile.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const EXE = process.env.QA_EXE || path.join(ROOT, 'dist', 'desktop', 'Vote Stream Studio-win32-x64', 'Vote Stream Studio.exe');
const args = process.argv.slice(2);
const name = args[0] || 'app';
const profile = makeProfile(path.join(ROOT, 'qa', 'profiles', name), { signedIn: !args.includes('--signed-out'), wipe: !args.includes('--keep') });
const out = fs.openSync(path.join(profile.root, 'app.log'), 'a');
const env = { ...process.env, VOTE_OVERLAY_USER_DATA_DIR: profile.userData, VOTE_OVERLAY_DATA_DIR: profile.data,
  PORT: process.env.QA_APP_PORT || '3297', QA_STATS_FILE: path.join(profile.root, 'main-stats.jsonl') };
// Packaged Electron ignores NODE_OPTIONS=--require, so Google traffic is routed through
// the QA proxy instead. These variables affect only this process tree.
if (!args.includes('--no-fake')) Object.assign(env, { NODE_USE_ENV_PROXY: '1', HTTPS_PROXY: 'http://127.0.0.1:3397', HTTP_PROXY: 'http://127.0.0.1:3397',
  NO_PROXY: '127.0.0.1,localhost', NODE_EXTRA_CA_CERTS: path.join(__dirname, 'certs', 'ca.pem') });
const child = spawn(EXE, [`--remote-debugging-port=${process.env.QA_CDP_PORT || 9333}`, '--remote-debugging-address=127.0.0.1', '--enable-logging=stderr'],
  { env, detached: true, stdio: ['ignore', out, out], windowsHide: false });
child.unref();
console.log(JSON.stringify({ pid: child.pid, exe: EXE, ...profile }));
