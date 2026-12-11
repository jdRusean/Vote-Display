'use strict';
window.VoteSimulation = class VoteSimulation {
  constructor() {
    this.source = { id: crypto.randomUUID(), title: 'Practice Form · no real data', type: 'sheet', url: 'https://docs.google.com/spreadsheets/d/practice' };
    this.overlays = [];
    this.votes = [];
  }
  state() { return { auth: { configured: true, signedIn: true }, sources: [this.source], overlays: this.overlays }; }
  scan() {
    const counts = new Map();
    for (const name of this.votes) counts.set(name, (counts.get(name) || 0) + 1);
    return { tabs: ['Form Responses 1'], tab: 'Form Responses 1', responseCount: this.votes.length, live: false,
      columns: [{ index: 0, name: 'Timestamp', answers: [] }, { index: 1, name: 'Choose your character',
        answers: [...counts].map(([name, votes]) => ({ name, votes })) }] };
  }
  cast(name, count = 1) { for (let i = 0; i < count; i++) this.votes.push(name); }
  results(id) {
    const overlay = this.overlays.find(item => item.id === id) || this.overlays[0];
    if (!overlay) throw new Error('Practice overlay is not ready');
    const choices = structuredClone(overlay.characters);
    for (const name of new Set(this.votes)) if (!choices.some(item => item.name.toLowerCase() === name.toLowerCase())) {
      choices.push({ id: `practice-${name}`, name, image: null, color: '#6aa8ff', aliases: [] });
    }
    const characters = choices.map((item, position) => {
      const votes = this.votes.filter(name => [item.name, ...(item.aliases || [])].some(value => value.toLowerCase() === name.toLowerCase())).length;
      return { ...item, votes, percentage: this.votes.length ? Math.round(votes / this.votes.length * 1000) / 10 : 0, position };
    }).sort((a,b) => b.votes - a.votes || a.position - b.position);
    return { total: this.votes.length, matched: this.votes.length, unmatched: [], characters,
      overlay: { id: overlay.id, title: overlay.title, question: overlay.question, style: overlay.style, background: overlay.background, display: overlay.display, appearance: overlay.appearance },
      updatedAt: new Date().toISOString(), live: false, simulation: true };
  }
  async handle(input, options = {}) {
    const url = new URL(input, location.origin), method = options.method || 'GET';
    const body = options.body ? JSON.parse(options.body) : {};
    let result;
    if (url.pathname === '/api/state') result = this.state();
    else if (url.pathname.endsWith('/scan')) result = this.scan();
    else if (url.pathname === '/api/overlays' && method === 'POST') {
      result = { ...body, id: crypto.randomUUID(), updatedAt: new Date().toISOString() }; this.overlays.push(result);
    } else if (/\/api\/overlays\/[^/]+\/results$/.test(url.pathname)) result = this.results(url.pathname.split('/')[3]);
    else if (/\/api\/overlays\/[^/]+$/.test(url.pathname)) {
      const id = url.pathname.split('/')[3], index = this.overlays.findIndex(item => item.id === id);
      if (method === 'DELETE') { this.overlays.splice(index, 1); result = { ok: true }; }
      else { result = { ...body, id, updatedAt: new Date().toISOString() }; this.overlays[index] = result; }
    } else if (url.pathname === '/api/sources') result = this.source;
    else throw new Error('This is a practice demonstration. Your real workspace is safe.');
    return structuredClone(result);
  }
};
