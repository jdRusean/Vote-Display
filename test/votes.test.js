'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalize, columnLabel, countVotes, parseCsv } = require('../lib/votes');

test('one response adds one vote, including repeat submissions', () => {
  const rows = [
    ['Timestamp', 'Favourite Couple?'],
    ['10:00', 'Anna & Ben'],
    ['10:01', 'Anna & Ben'],
    ['10:02', 'Cara & Dan'],
    ['10:03', ' unknown '],
    ['10:04', '']
  ];
  const chars = [
    { id: 'a', name: 'Anna & Ben', aliases: ['Anna and Ben'], color: '#ff0000' },
    { id: 'b', name: 'Cara & Dan', aliases: [], color: '#00ff00' }
  ];
  const result = countVotes(rows, 1, chars);
  assert.equal(result.total, 4);
  assert.equal(result.matched, 3);
  assert.equal(result.characters[0].votes, 2);
  assert.equal(result.characters[0].percentage, 50);
  assert.deepEqual(result.unmatched, [{ name: 'unknown', votes: 1 }]);
});

test('aliases, spaces and case normalize without fuzzy accidental matches', () => {
  const rows = [['Q'], ['  ANNA   AND BEN  '], ['Anna & Bea']];
  const result = countVotes(rows, 0, [{ id: 'a', name: 'Anna & Ben', aliases: ['Anna and Ben'] }]);
  assert.equal(result.characters[0].votes, 1);
  assert.equal(result.unmatched[0].name, 'Anna & Bea');
  assert.equal(normalize('  HELLO   World '), 'hello world');
});

test('all configured choices show before voting and later answers appear without changing the overlay', () => {
  const characters = [
    { id: 'itadori', name: 'Itadori' },
    { id: 'tojo', name: 'Tojo' }
  ];
  const empty = countVotes([['Timestamp', 'Choose your character']], 1, characters);
  assert.equal(empty.total, 0);
  assert.deepEqual(empty.characters.map(item => [item.name, item.votes]), [['Itadori', 0], ['Tojo', 0]]);

  const rows = [['Timestamp', 'Choose your character'], ['1', 'Tojo'], ['2', 'Goku'], ['3', ' goku '], ['4', 'Saitama']];
  const live = countVotes(rows, 1, characters);
  assert.equal(live.total, 4);
  assert.deepEqual(live.unmatched, [{ name: 'Goku', votes: 2 }, { name: 'Saitama', votes: 1 }]);
  assert.deepEqual(live.characters.map(item => [item.name, item.votes]),
    [['Goku', 2], ['Tojo', 1], ['Saitama', 1], ['Itadori', 0]]);
  assert.equal(live.characters[0].percentage, 50);
  assert.equal(live.characters[0].id, countVotes(rows, 1, characters).characters[0].id);
});

test('CSV supports quoted commas, newlines, and escaped quotes', () => {
  assert.deepEqual(parseCsv('Question,Value\r\n"A,B","one\n""two"""\r\n'), [
    ['Question', 'Value'], ['A,B', 'one\n"two"']
  ]);
  assert.equal(columnLabel(26), 'AA');
});
