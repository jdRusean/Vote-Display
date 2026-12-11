'use strict';
// Shared defaults/validation for saved overlays, previews and practice mode.
(() => {
  const defaults = Object.freeze({containerColor:'#181b26',textColor:'#f7f5fc',enlargeLeader:true});
  function normalize(value = {}) {
    value = value && typeof value === 'object' ? value : {};
    const color = key => /^#[\da-f]{6}$/i.test(value[key]) ? value[key] : defaults[key];
    return {containerColor:color('containerColor'),textColor:color('textColor'),
      enlargeLeader:typeof value.enlargeLeader === 'boolean' ? value.enlargeLeader : defaults.enlargeLeader};
  }
  const api = Object.freeze({defaults,normalize});
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.VoteAppearance = api;
})();
