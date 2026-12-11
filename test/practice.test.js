'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

function script(name, values) {
  const context = vm.createContext(values);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', name), 'utf8'), context);
  return context;
}
function storage() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: key => values.delete(key) };
}

test('practice creates zero-vote choices and new votes without network or persistent storage', async () => {
  const window = {};
  script('simulation.js', { window, crypto: webcrypto, structuredClone, URL,
    location: { origin: 'http://127.0.0.1:3217' },
    fetch: () => { throw new Error('Practice must never call the network'); },
    localStorage: new Proxy({}, { get() { throw new Error('Practice must never write storage'); } }) });
  const simulation = new window.VoteSimulation();
  const created = await simulation.handle('/api/overlays', { method: 'POST', body: JSON.stringify({
    title: 'Choose your character', characters: ['Itadori', 'Tojo', 'Goku', 'Saitama'].map(name => ({ name, aliases: [] }))
  }) });
  const route = `/api/overlays/${created.id}/results`;
  const before = await simulation.handle(route);
  assert.equal(before.total, 0);
  assert.equal(before.characters.length, 4);
  assert.ok(before.characters.every(item => item.votes === 0));
  simulation.cast('Saitama', 3); simulation.cast('Tojo', 2); simulation.cast('Goku');
  const after = await simulation.handle(route);
  assert.equal(after.total, 6);
  assert.equal(after.characters[0].name, 'Saitama');
  assert.equal(after.characters[0].percentage, 50);
  assert.equal(after.simulation, true);
  after.characters[0].name = 'Changed result';
  assert.equal(simulation.results(created.id).characters[0].name, 'Saitama');
  await assert.rejects(() => simulation.handle('/api/logout', { method: 'POST' }), /practice demonstration/);
});

test('tutorial repeats on new launches, snoozes only today, and keeps the saved theme', () => {
  const localStorage = storage(), sessionStorage = storage();
  let day = 20;
  class LocalDate extends Date { getFullYear() { return 2026; } getMonth() { return 9; } getDate() { return day; } }
  const load = launchId => {
    const window = { voteDesktop: { launchId }, dispatchEvent() {} };
    script('preferences.js', { window, localStorage, sessionStorage, crypto: webcrypto, Date: LocalDate,
      CustomEvent: class {}, document: { documentElement: { dataset: {} }, getElementById: () => null } });
    return window.votePreferences;
  };
  let preferences = load('first-launch');
  assert.equal(preferences.shouldStartTutorial(), true);
  preferences.markTutorialStarted();
  assert.equal(load('first-launch').shouldStartTutorial(), false);
  preferences = load('next-launch');
  assert.equal(preferences.shouldStartTutorial(), true);
  preferences.snoozeToday(true);
  assert.equal(load('another-launch').shouldStartTutorial(), false);
  preferences.applyTheme('cafe');
  preferences.applyTheme('ube', false);
  assert.equal(preferences.theme(), 'cafe');
  day = 21;
  assert.equal(load('tomorrow-launch').shouldStartTutorial(), true);
  assert.equal(load('tomorrow-launch').theme(), 'cafe');
});
