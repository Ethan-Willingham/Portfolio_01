// Injection for audit-sluice.mjs: how far the picture trails the controls.
// The loop can hand over every frame on time while the GPU falls 20 or more
// behind, so frame times alone look perfect. This logs, at the start of each
// loop call, how many frames the GPU has not finished and how old the oldest
// is. It needs no hook in the game, so any two builds can be compared.
// EXPERIMENT=tools/perf/gpu-lag-probe.js PACE=120 QUERY=snow=1 SCENES=town \
// PROFILE=0 node tools/perf/audit-sluice.mjs     then read gpuLag in town.json
queueMicrotask(function () {
  var audit = window.__audit, stop = audit.stop, run = loop;
  var sent = [], done = 0, ages = [], deepest = 0;
  loop = function (time) {
    var waiting = sent.length - done, age = waiting ? performance.now() - sent[done] : 0;
    var result = run(time);
    if (window.__auditRecording) { ages.push(age); deepest = Math.max(deepest, waiting); }
    if (introPhase === 'done' && liquidWGPU && liquidWGPU.queue && !liquidWGPU.failed) {
      sent.push(performance.now());
      liquidWGPU.queue.onSubmittedWorkDone().then(function () { done++; });
    }
    return result;
  };
  audit.stop = function () {
    var result = stop(), a = ages.slice().sort(function (x, y) { return x - y; });
    result.gpuLag = { ms: { p50: a[a.length >> 1], p99: a[Math.floor(a.length * 0.99)], max: a[a.length - 1] }, deepestQueue: deepest };
    return result;
  };
});
