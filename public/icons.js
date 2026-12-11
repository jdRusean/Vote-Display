'use strict';
/* Small local icon vocabulary. Decorative icons inherit color and stroke tokens;
   pass a label only when the SVG itself needs an accessible name. */
(() => {
  const paths = Object.freeze({
    home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z"/>',
    overlay: '<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M8 21h8m-4-3v3M6 9h7m-7 4h4m6-4h2m-2 4h2"/>',
    sheet: '<path d="M14 3H5v18h14V8Z"/><path d="M14 3v5h5M8 12h8m-8 4h8m-4-4v7"/>',
    add: '<path d="M12 5v14M5 12h14"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    chevronDown: '<path d="m6 9 6 6 6-6"/>',
    more: '<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>',
    edit: '<path d="m15 4 5 5M4 20l4-1L20 7a2 2 0 0 0-5-5L3 14l-1 6Z"/>',
    trash: '<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>',
    copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',
    external: '<path d="M14 3h7v7m0-7L10 14M10 3H3v18h18v-7"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8" cy="8" r="2"/><path d="m21 15-5-5L5 21"/>',
    window: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M7 6.5h.01M10 6.5h.01"/>',
    pin: '<path d="m16 3 5 5-4 1-4 6-4-4 6-4ZM9 11l-4 4m-2 6 5-5m-3-1 4 4"/>',
    play: '<path d="m8 4 13 8-13 8Z"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10h.01"/>',
    warning: '<path d="m12 3 10 18H2Z"/><path d="M12 9v5m0 3h.01"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 0 1 6 0c0 2-3 2-3 5m0 3h.01"/>',
    crown: '<path d="m3 7 5 4 4-7 4 7 5-4-2 12H5ZM6 22h12"/>'
  });
  const escape = text => String(text).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  window.VoteIcons = Object.freeze({
    names: Object.freeze(Object.keys(paths)),
    render(name, label = '') {
      if (!Object.hasOwn(paths, name)) throw new Error(`Unknown UI icon: ${name}`);
      const accessible = label ? `role="img" aria-label="${escape(label)}"` : 'aria-hidden="true"';
      return `<svg class="ui-icon" viewBox="0 0 24 24" focusable="false" ${accessible}>${paths[name]}</svg>`;
    }
  });
})();
