'use strict';
const { execFileSync } = require('node:child_process');
const path = require('node:path');
function windows() {
  const out = execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'win.ps1')], { encoding: 'utf8' });
  return [].concat(JSON.parse(out || '[]'));
}
function at(x, y) {
  return JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'win.ps1'), '-Action', 'point', '-X', String(x), '-Y', String(y)], { encoding: 'utf8' }));
}
module.exports = { windows, at };
if (require.main === module) for (const w of windows()) console.log(JSON.stringify(w));
