'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const publicFile = name => fs.readFileSync(path.join(__dirname, '..', 'public', name), 'utf8');

function tokens(theme) {
  const values = new Map();
  for (const block of publicFile('themes.css').matchAll(/:root(?:\[data-theme="([^"]+)"\])?\s*\{([^}]+)\}/g)) {
    if (block[1] && block[1] !== theme) continue;
    for (const entry of block[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) values.set(entry[1], entry[2].trim());
  }
  const resolve = (name, seen = new Set()) => {
    assert.ok(values.has(name), `${theme}: missing ${name}`);
    assert.ok(!seen.has(name), `${theme}: circular ${name}`);
    const chain = new Set([...seen, name]);
    return values.get(name).replace(/var\((--[\w-]+)\)/g, (_, alias) => resolve(alias, chain));
  };
  return { values, resolve };
}
function luminance(hex) {
  assert.match(hex, /^#[\da-f]{6}$/i, 'contrast checks use opaque colors');
  const rgb = [1, 3, 5].map(start => parseInt(hex.slice(start, start + 2), 16) / 255)
    .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
  return rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722;
}
function contrast(a, b) { const x = luminance(a), y = luminance(b); return (Math.max(x,y)+.05)/(Math.min(x,y)+.05); }

test('every theme resolves shared role tokens and readable control/status color pairs', () => {
  const consumers = ['components.css','styles.css','desktop-ui.css','tutorial.css','design-system.css','feedback.css','overlay.css','desktop-overlay.css'].map(publicFile).join('\n');
  const referenced = [...consumers.matchAll(/var\((--(?:color|font|space|radius|motion|ease|control|icon|z|shadow|broadcast)-[\w-]+)/g)].map(match => match[1]);
  for (const theme of ['dark','ube','cafe']) {
    const { resolve } = tokens(theme);
    for (const name of new Set(referenced)) resolve(name);
    const check = (foreground, background, minimum = 4.5) => {
      const ratio = contrast(resolve(foreground), resolve(background));
      assert.ok(ratio >= minimum, `${theme}: ${foreground} on ${background} is ${ratio.toFixed(2)}:1; needs ${minimum}:1`);
    };
    for (const background of ['--color-primary','--color-primary-hover','--color-primary-pressed']) check('--color-on-primary', background);
    for (const background of ['--color-secondary','--color-secondary-hover','--color-secondary-pressed']) check('--color-on-secondary', background);
    for (const foreground of ['--color-text-primary','--color-text-secondary','--color-text-muted','--color-text-brand']) {
      for (const background of ['--color-background','--color-surface','--color-field']) check(foreground,background);
    }
    for (const status of ['success','error','warning','info']) check(`--color-${status}`, `--color-${status}-background`);
    check('--color-on-winner','--color-winner-background');
    check('--broadcast-text','--broadcast-surface');
    check('--broadcast-muted','--broadcast-surface');
    check('--color-border-control','--color-field',3);
    check('--color-focus','--color-background',3);
    assert.equal(resolve('--accent'),resolve('--color-primary'));
    assert.equal(resolve('--surface'),resolve('--color-surface'));
    assert.equal(resolve('--good'),resolve('--color-success'));
    assert.notEqual(resolve('--color-warning'),resolve('--color-winner'));
  }
});

test('production preferences switch and persist all themes through DOM and desktop bridge', () => {
  const memory = new Map(), session = new Map(), calls = [], events = [];
  const storage = values => ({ getItem: key => values.get(key) ?? null, setItem: (key,value) => values.set(key,String(value)), removeItem: key => values.delete(key) });
  const select = { value: '' }, document = { documentElement: { dataset: {} }, getElementById: () => select };
  const window = { dispatchEvent: event => events.push(event), voteDesktop: { kind: 'main', launchId: 'theme-check', setTheme: theme => { calls.push(theme); return Promise.resolve(); } } };
  const context = vm.createContext({window,document,localStorage:storage(memory),sessionStorage:storage(session),crypto:webcrypto,CustomEvent:class { constructor(type,options) { this.type=type; this.detail=options.detail; } }});
  vm.runInContext(publicFile('preferences.js'),context);
  for (const theme of ['ube','cafe','dark']) {
    window.votePreferences.applyTheme(theme);
    assert.equal(document.documentElement.dataset.theme,theme);
    assert.equal(select.value,theme);
    assert.equal(memory.get('voteStream:theme'),theme);
    assert.equal(calls.at(-1),theme);
    assert.equal(events.at(-1).detail,theme);
    vm.runInContext(publicFile('preferences.js'),context);
    assert.equal(window.votePreferences.theme(),theme);
  }
  window.votePreferences.applyTheme('ube',false);
  assert.equal(window.votePreferences.theme(),'dark','temporary tutorial theme does not overwrite saved theme');
});

test('shared icons default to decorative SVGs and escape accessible labels', () => {
  const window = {};
  vm.runInContext(publicFile('icons.js'),vm.createContext({window}));
  assert.ok(window.VoteIcons.names.length > 10);
  for (const name of window.VoteIcons.names) assert.match(window.VoteIcons.render(name), /aria-hidden="true"/);
  const named = window.VoteIcons.render('copy','Copy "OBS" <URL>');
  assert.match(named,/role="img"/);
  assert.match(named,/aria-label="Copy &quot;OBS&quot; &lt;URL&gt;"/);
  assert.throws(() => window.VoteIcons.render('not-an-icon'),/Unknown UI icon/);
});
