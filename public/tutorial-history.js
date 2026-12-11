'use strict';
/* Reversible, in-memory practice snapshots. No real workspace or storage access. */
(() => {
  const keys = ['data','draft','scan','selected','bulkChoicesText','titleTouched','revision','savedRevision','saveState','saveText'];
  window.VoteTourHistory = Object.freeze({
    capture(app, view) {
      if (!app.simulation) throw new Error('Tutorial history requires practice mode');
      return {
        workspace: structuredClone(Object.fromEntries(keys.map(key => [key,app[key]]))),
        simulation: structuredClone({source:app.simulation.source,overlays:app.simulation.overlays,votes:app.simulation.votes}),
        ...view
      };
    },
    restore(app, snapshot) {
      if (!app.simulation) throw new Error('Tutorial history requires practice mode');
      Object.assign(app.simulation,structuredClone(snapshot.simulation));
      Object.assign(app,structuredClone(snapshot.workspace));
    }
  });
})();
