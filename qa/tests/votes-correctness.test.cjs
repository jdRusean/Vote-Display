'use strict';
// Voting correctness against an independently written reference counter.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { countVotes, parseCsv } = require(path.join(__dirname, '..', '..', 'lib', 'votes.js'));
const { makeTab } = require('../harness/fake-google.cjs');

// Reference: written separately from lib/votes.js. Normalisation is the app's
// documented rule (NFKC, trim, collapse spaces, case-insensitive).
function key(s) { return String(s ?? '').normalize('NFKC').trim().split(/\s+/).join(' ').toLocaleLowerCase(); }
function reference(rows, column, characters) {
  const owner = {};
  characters.forEach(c => [c.name, ...(c.aliases || [])].forEach(a => { const k = key(a); if (k && !(k in owner)) owner[k] = c.id; }));
  const byChar = Object.fromEntries(characters.map(c => [c.id, 0]));
  const other = {};
  let total = 0, blank = 0;
  for (let i = 1; i < rows.length; i++) {
    const v = rows[i][column];
    if (v === undefined || String(v).trim() === '') { blank++; continue; }
    total++;
    const k = key(v);
    if (k in owner) byChar[owner[k]]++; else other[k] = (other[k] || 0) + 1;
  }
  return { total, blank, byChar, other };
}

const chars = [
  { id: 'k', name: 'Kael', aliases: ['K.'] }, { id: 'a', name: 'Aria', aliases: [] },
  { id: 'm', name: 'Mira', aliases: [] }, { id: 'j', name: 'Juno', aliases: ['Juno-chan'] }, { id: 'r', name: 'Rook', aliases: [] },
  { id: 'z', name: 'Zero Votes', aliases: [] }
];

function check(rows, characters = chars, label = '') {
  const t0 = performance.now();
  const got = countVotes(rows, 1, characters);
  const ms = performance.now() - t0;
  const want = reference(rows, 1, characters);
  assert.equal(got.total, want.total, `${label} total`);
  for (const c of characters) {
    const item = got.characters.find(x => x.id === c.id);
    assert.ok(item, `${label} ${c.name} stays visible`);
    assert.equal(item.votes, want.byChar[c.id], `${label} ${c.name} votes`);
    assert.equal(item.percentage, want.total ? Math.round(want.byChar[c.id] / want.total * 1000) / 10 : 0, `${label} ${c.name} %`);
  }
  const otherVotes = Object.values(want.other).reduce((a, b) => a + b, 0);
  assert.equal(got.matched, want.total - otherVotes, `${label} matched`);
  assert.equal(got.unmatched.reduce((a, b) => a + b.votes, 0), otherVotes, `${label} unmatched votes`);
  // ordering: descending votes, ties keep configured order
  for (let i = 1; i < got.characters.length; i++) assert.ok(got.characters[i - 1].votes >= got.characters[i].votes, `${label} sorted`);
  return { got, want, ms };
}

const timings = [];
for (const n of [0, 1, 100, 1000, 10000, 50000, 200000]) {
  test(`counts ${n} response rows exactly (variants, blanks, unicode)`, () => {
    const rows = makeTab({ rows: n, seed: n + 3, variants: true, blanks: 0.03, unicode: true, blankRows: Math.min(20, n) });
    const { got, want, ms } = check(rows, chars, `${n} rows`);
    timings.push({ rows: n, ms: +ms.toFixed(2), total: got.total, blank: want.blank, shown: got.characters.length });
    assert.equal(got.total + want.blank, rows.length - 1, 'every row is either counted or blank');
  });
}

test('10,000 distinct answers: totals stay exact, display list is capped at 200', () => {
  const rows = makeTab({ rows: 10000, profile: 'unique' });
  const t0 = performance.now();
  const got = countVotes(rows, 1, chars);
  const ms = performance.now() - t0;
  timings.push({ case: '10k distinct', ms: +ms.toFixed(2), shown: got.characters.length, unmatched: got.unmatched.length });
  assert.equal(got.total, 10000);
  assert.equal(got.characters.length, 200, 'results list capped at 200 entries');
  assert.equal(got.unmatched.length, 10000, 'full unmatched list is still returned in the API payload');
  const shownVotes = got.characters.reduce((a, b) => a + b.votes, 0);
  assert.ok(shownVotes < got.total, 'percentages of shown entries sum to less than 100% when answers are hidden by the cap');
});

test('hundreds of distinct answers with a few heavy hitters', () => {
  const rows = makeTab({ rows: 10000, profile: 'many', distinct: 600 });
  const { got } = check(rows, chars, 'many');
  assert.equal(got.characters.filter(c => c.unconfigured).length, 200 - chars.length);
});

test('aliases never double count and duplicate submissions each count once', () => {
  const rows = [['T', 'Q'], ['1', 'Kael'], ['2', 'kael'], ['3', ' KAEL '], ['4', 'K.'], ['5', 'Juno-chan'], ['6', 'Juno'], ['7', 'Kael']];
  const { got } = check(rows);
  assert.equal(got.characters.find(c => c.id === 'k').votes, 5);
  assert.equal(got.characters.find(c => c.id === 'j').votes, 2);
  assert.equal(got.total, 7);
});

test('blank answers are excluded from the denominator', () => {
  const rows = [['T', 'Q'], ['1', 'Kael'], ['2', ''], ['3', '   '], ['4'], [], ['5', 'Aria']];
  const { got } = check(rows);
  assert.equal(got.total, 2);
  assert.equal(got.characters.find(c => c.id === 'k').percentage, 50);
});

test('ties: equal votes keep configured order; zero-vote choices stay visible', () => {
  const rows = [['T', 'Q'], ['1', 'Aria'], ['2', 'Kael'], ['3', 'Aria'], ['4', 'Kael']];
  const { got } = check(rows);
  assert.deepEqual(got.characters.slice(0, 2).map(c => c.id), ['k', 'a']);
  assert.ok(got.characters.some(c => c.id === 'z' && c.votes === 0));
});

test('new answers get stable ids across refreshes and totals do not drift', () => {
  const rows = makeTab({ rows: 3000, profile: 'many', distinct: 40, seed: 11 });
  const a = countVotes(rows, 1, chars), b = countVotes(rows, 1, chars);
  assert.deepEqual(a.characters.map(c => [c.id, c.votes]), b.characters.map(c => [c.id, c.votes]));
  rows.push(['x', 'Choice 0001']);
  const c = countVotes(rows, 1, chars);
  assert.equal(c.total, a.total + 1);
  assert.equal(c.characters.find(x => x.name === 'Choice 0001').votes, a.characters.find(x => x.name === 'Choice 0001').votes + 1);
});

test('rows beyond 10,000 are counted (no truncation)', () => {
  const rows = [['T', 'Q']];
  for (let i = 0; i < 25000; i++) rows.push([String(i), i < 12000 ? 'Aria' : 'Kael']);
  const got = countVotes(rows, 1, chars);
  assert.equal(got.total, 25000);
  assert.equal(got.characters.find(c => c.id === 'a').votes, 12000);
  assert.equal(got.characters.find(c => c.id === 'k').votes, 13000);
  assert.equal(got.characters[0].id, 'k');
});

test('multiple question columns are counted independently', () => {
  const rows = [['T', 'Q1', 'Q2'], ['1', 'Kael', 'Harbor'], ['2', 'Aria', 'Ruins'], ['3', 'Kael', '']];
  const q2 = countVotes(rows, 2, [{ id: 'h', name: 'Harbor' }, { id: 'r', name: 'Ruins' }]);
  assert.equal(q2.total, 2);
  assert.equal(countVotes(rows, 1, chars).total, 3);
});

test('CSV parser: quotes, commas, blank cells, CRLF, BOM, unicode, emoji', () => {
  const text = '﻿Timestamp,Pick,Note\r\n1,"Kael, the Bold","say ""hi"""\r\n2,,blank pick\r\n3,"Zoë 🐉",\r\n\r\n4,"multi\nline",x\n5,李小龍,"=1+1"';
  const rows = parseCsv(text);
  assert.deepEqual(rows[1], ['1', 'Kael, the Bold', 'say "hi"']);
  assert.deepEqual(rows[2], ['2', '', 'blank pick']);
  assert.deepEqual(rows[3], ['3', 'Zoë 🐉', '']);
  assert.equal(rows[4][1], 'multi\nline');
  assert.equal(rows[5][1], '李小龍');
  assert.equal(rows.length, 6, 'empty line dropped');
  assert.throws(() => parseCsv('a,"open\n'), /unclosed quote/);
});

test.after(() => { console.log('TIMINGS ' + JSON.stringify(timings)); });
