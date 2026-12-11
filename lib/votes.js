'use strict';

const crypto = require('node:crypto');

const autoColors = ['#9d85ff', '#ff738b', '#51cfb5', '#ffba69', '#6aa8ff', '#dd82dc'];

function normalize(value) {
  return String(value ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

function columnLabel(index) {
  let number = Number(index) + 1;
  if (!Number.isInteger(number) || number < 1) throw new Error('Invalid column');
  let label = '';
  while (number) {
    number--;
    label = String.fromCharCode(65 + number % 26) + label;
    number = Math.floor(number / 26);
  }
  return label;
}

function countVotes(rows, column, characters) {
  const choices = new Map();
  const counts = new Map();
  for (const character of characters) {
    counts.set(character.id, 0);
    for (const answer of [character.name, ...(character.aliases || [])]) {
      const key = normalize(answer);
      if (key && !choices.has(key)) choices.set(key, character.id);
    }
  }
  const unmatched = new Map();
  let total = 0;
  for (const row of rows.slice(1)) {
    const answer = String(row[column] ?? '').trim();
    if (!answer) continue;
    total++;
    const key = normalize(answer);
    const id = choices.get(key);
    if (id) counts.set(id, counts.get(id) + 1);
    else {
      const previous = unmatched.get(key);
      unmatched.set(key, { name: previous?.name || answer, votes: (previous?.votes || 0) + 1 });
    }
  }
  const results = characters.map((character, position) => {
    const votes = counts.get(character.id) || 0;
    return {
      id: character.id,
      name: character.name,
      image: character.image || null,
      color: character.color || '#7c6cff',
      hidden: Boolean(character.hidden),
      votes,
      percentage: total ? Math.round(votes / total * 1000) / 10 : 0,
      position
    };
  });
  const newChoices = [...unmatched.values()].sort((a, b) => b.votes - a.votes || a.name.localeCompare(b.name));
  for (const item of newChoices.slice(0, Math.max(0, 200 - results.length))) {
    const hash = crypto.createHash('sha256').update(normalize(item.name)).digest('hex');
    results.push({ id: `auto-${hash.slice(0, 24)}`, name: item.name, image: null,
      color: autoColors[parseInt(hash.slice(0, 2), 16) % autoColors.length], hidden: false,
      votes: item.votes, percentage: total ? Math.round(item.votes / total * 1000) / 10 : 0,
      position: results.length, unconfigured: true });
  }
  results.sort((a, b) => b.votes - a.votes || a.position - b.position);
  return {
    total,
    matched: total - newChoices.reduce((sum, item) => sum + item.votes, 0),
    unmatched: newChoices,
    characters: results,
    updatedAt: new Date().toISOString()
  };
}

function parseCsv(input) {
  const text = String(input).replace(/^\uFEFF/, '');
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      rows.push(row); row = [];
    } else field += c;
  }
  if (quoted) throw new Error('CSV has an unclosed quote');
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter(row => row.some(cell => cell !== ''));
}

module.exports = { normalize, columnLabel, countVotes, parseCsv };
