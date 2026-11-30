// A KWin script that reports where KWin has put the app's windows, and can maximize them.
// scripts/kwin-smoke.mjs fills in the three values below, loads it into a headless KWin over
// D-Bus, runs it, and reads the line it prints from KWin's log. KWin 5.27 (Plasma 5) and KWin 6
// (Plasma 6) both run it: 6 renamed clientList() to windowList().
(function () {
  var TAG = '%TAG%';
  var PIDS = JSON.parse('%PIDS%');
  var ACTION = '%ACTION%';
  function rect(g) {
    return g ? [g.x, g.y, g.width, g.height] : null;
  }
  var list = workspace.windowList ? workspace.windowList() : workspace.clientList();
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var w = list[i];
    if (PIDS.indexOf(w.pid) < 0) continue;
    if (ACTION === 'maximize' && w.normalWindow && w.maximizable) w.setMaximize(true, true);
    out.push({
      caption: String(w.caption),
      normal: !!w.normalWindow,
      frame: rect(w.frameGeometry),
      buffer: rect(w.bufferGeometry),
      area: rect(workspace.clientArea(KWin.MaximizeArea, w)),
    });
  }
  print(TAG + JSON.stringify(out));
})();
