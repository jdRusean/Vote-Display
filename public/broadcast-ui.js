'use strict';
/* Presentation only: broadcast colors never inherit Studio surface/text roles. */
(() => {
  window.addEventListener('storage', event => {
    if (event.key === 'voteStream:theme') window.votePreferences.applyTheme(event.newValue, false);
  });
  // Preserve row nodes across result refreshes so portraits do not flash and fills
  // transition from their last width. This does not calculate or sort votes.
  function syncNode(current, next) {
    if (current.nodeType !== next.nodeType || current.nodeName !== next.nodeName) {
      current.replaceWith(next.cloneNode(true)); return;
    }
    if (current.nodeType === 3) { if (current.nodeValue !== next.nodeValue) current.nodeValue = next.nodeValue; return; }
    if (current.nodeType !== 1) return;
    for (const attr of [...current.attributes]) if (!next.hasAttribute(attr.name)) current.removeAttribute(attr.name);
    for (const attr of [...next.attributes]) if (current.getAttribute(attr.name) !== attr.value) current.setAttribute(attr.name, attr.value);
    const oldChildren = [...current.childNodes], newChildren = [...next.childNodes];
    newChildren.forEach((child, index) => oldChildren[index] ? syncNode(oldChildren[index], child) : current.append(child.cloneNode(true)));
    oldChildren.slice(newChildren.length).forEach(child => child.remove());
  }
  window.VoteBroadcast = Object.freeze({
    render(list, markup) {
      const template = document.createElement('template'); template.innerHTML = markup;
      const previous = new Map([...list.children].map(node => [node.dataset.choiceId, node]));
      let index = 0;
      for (const next of [...template.content.children]) {
        const key = next.dataset.choiceId, current = key && previous.get(key);
        if (current && current.classList.contains('vote-card') === next.classList.contains('vote-card')) {
          syncNode(current, next);
          if (list.children[index] !== current) list.insertBefore(current, list.children[index] || null);
          previous.delete(key);
        } else list.insertBefore(next, list.children[index] || null);
        index++;
      }
      previous.forEach(node => node.remove());
    }
  });
})();
