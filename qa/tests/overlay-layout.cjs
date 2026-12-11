// Checks the open floating overlay: cards don't overlap, text isn't covered by portraits, broken images fall back.
const { connect } = require('../harness/cdp.cjs');
(async () => {
  const ov = await connect(t => t.url.includes('desktop=1'));
  await new Promise(r => setTimeout(r, 1500));
  const r = await ov.eval(`(() => {
    const cards = [...document.querySelectorAll('.vote-card, .bar-row, .vote-row')];
    const rects = cards.map(c => c.getBoundingClientRect());
    let overlaps = 0;
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i], b = rects[j];
      if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlaps++;
    }
    let covered = 0;
    for (const c of cards) {
      const img = c.querySelector('img'); if (!img) continue;
      const ir = img.getBoundingClientRect();
      for (const t of c.querySelectorAll('.card-name, .bar-name, .card-percent, .card-votes, .percent, .votes, [class*=percent], [class*=votes]')) {
        const tr = t.getBoundingClientRect(); if (!tr.width) continue;
        const x = (tr.left + tr.right) / 2, y = (tr.top + tr.bottom) / 2;
        const top = document.elementFromPoint(x, y);
        if (top && (top === img || img.contains(top))) covered++;
      }
    }
    const imgs = [...document.querySelectorAll('.stage img')];
    return { style: document.getElementById('stage').dataset.style, items: cards.length, overlaps, textCoveredByPortrait: covered,
      images: imgs.length, broken: imgs.filter(i => i.complete && i.naturalWidth === 0).length,
      monograms: document.querySelectorAll('.monogram, .card-initial, .initial').length,
      tallestName: Math.max(0, ...[...document.querySelectorAll('.card-name')].map(n => n.getBoundingClientRect().height)) };
  })()`);
  console.log(JSON.stringify(r));
  await ov.shot(__dirname + '/../results/shots/float-after-fix.png'); ov.close();
})();
