'use strict';

const fs = require('node:fs');
const path = require('node:path');

const dataDir = path.resolve(process.env.VOTE_OVERLAY_DATA_DIR || path.join(__dirname, '..', 'data'));
const file = path.join(dataDir, 'projects.json');
fs.mkdirSync(path.join(dataDir, 'images'), { recursive: true });

function read() {
  if (!fs.existsSync(file)) return { sources: [], overlays: [] };
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  return { sources: parsed.sources || [], overlays: parsed.overlays || [] };
}

function write(value) {
  const temporary = file + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(value, null, 2), { mode: 0o600 });
  fs.renameSync(temporary, file);
}

module.exports = { dataDir, read, write };
