/* Plays every task, incident, boss and the final project with its saved solution,
   and checks the question data. Runs in tests/test.html, or with: node tests/tests.js
   (both load the bundled vendor/js-yaml.min.js). */
(function (g) {
  'use strict';
  var inNode = typeof module !== 'undefined' && !g.document;
  if (inNode) {
    var path = require('path'), root = path.join(__dirname, '..');
    try { g.jsyaml = require(path.join(root, 'vendor', 'js-yaml.min.js')); } catch (e) { g.jsyaml = null; }
    var html = require('fs').readFileSync(path.join(root, 'index.html'), 'utf8');
    (html.match(/(?:engine|tools|content)\/[\w-]+\.js/g) || []).forEach(function (f) { if (f !== 'engine/engine.js') require(path.join(root, f)); });
  }
  var log = [], passed = 0, failed = 0, skipped = 0, ids = {};
  function assert(ok, msg) { if (!ok) throw new Error(msg || 'assertion failed'); }
  function test(name, fn) {
    try { fn(); passed++; }
    catch (e) {
      if (/YAML library/.test(e.message) && !g.jsyaml) { skipped++; return; }
      failed++; log.push('FAIL ' + name + ': ' + e.message);
    }
  }
  function unique(id) { assert(id && !ids[id], 'duplicate or missing id ' + id); ids[id] = true; }
  function met(m, s) { return m.goals.map(function (x) { return !!x.done(s); }); }
  function play(m) {
    var sim = new g.Shell(m.setup);
    assert(!met(m, sim).every(Boolean), 'complete before playing');
    var done = false;
    m.solution.forEach(function (step) {
      var r;
      if (typeof step === 'string') r = sim.run(step);
      else {
        r = sim.run((step.sudo ? 'sudo ' : '') + 'nano ' + step.write);
        assert(r.edit, 'editor did not open for ' + step.write);
        var bad = sim.save(r.edit, step.text);
        assert(!bad, step.write + ': ' + bad);
      }
      var errs = r.out.filter(function (o) { return o.err; }).map(function (o) { return o.s; });
      assert(!errs.length || (typeof step === 'string' && step.indexOf('||') >= 0), 'error on "' + (step.write || step) + '": ' + errs.join(' '));
      if (met(m, sim).every(Boolean)) done = true;
    });
    assert(done, 'goals not met: ' + m.goals.filter(function (x) { return !x.done(sim); }).map(function (x) { return x.text; }).join('; '));
  }

  g.TOOLS.forEach(function (tool) {
    test(tool.id + ' has four levels', function () { assert(tool.levels.length === 4); });
    tool.levels.forEach(function (lv) {
      var seen = {};
      test(tool.id + '-' + lv.id + ' has 15 tasks', function () { assert(lv.missions.length >= 15, 'only ' + lv.missions.length); });
      lv.missions.concat([lv.boss]).forEach(function (m) { test(m.id + ' (' + m.title + ')', function () { unique(m.id); play(m); }); });
      (lv.incidents || []).forEach(function (m) { if (!seen[m.id]) { seen[m.id] = true; test(m.id + ' incident', function () { play(m); }); } });
      test(tool.id + '-' + lv.id + ' games present', function () {
        ['speed', 'quiz', 'match', 'order', 'bug'].forEach(function (k) { assert(lv[k].length, 'no ' + k); });
        assert(!lv.boss.hints, 'boss has hints');
        assert(lv.quiz.length + lv.speed.length >= 10, 'exam needs 10 questions');
      });
      lv.speed.concat(lv.quiz).forEach(function (q) { test(q.id, function () { unique(q.id); assert(q.options.length === 4, 'needs 4 options: ' + q.q); assert(new Set(q.options).size === 4, 'options repeat: ' + q.q); }); });
      lv.match.forEach(function (p) { test(p.id, function () { unique(p.id); assert(p.term && p.meaning); }); });
      lv.order.forEach(function (o) { test(o.id, function () { unique(o.id); assert(o.items.length >= 3); }); });
      lv.bug.forEach(function (b) { test(b.id, function () { unique(b.id); assert(b.bad >= 0 && b.bad < b.lines.length && b.why); }); });
    });
  });
  test('final project', function () { play(g.FINAL); });

  /* Random junk must never throw. */
  test('fuzz', function () {
    var bits = ['ls', 'cd', 'cat', 'rm', 'cp', 'mv', 'mkdir', 'echo', 'grep', 'find', 'chmod', 'sudo', 'git', 'kubectl', 'docker', 'terraform', 'aws', 'gh', 'jenkins-cli', 'promtool', 'helm', 'systemctl',
      'add', 'commit', 'get', 'pods', 'apply', 'plan', 'run', 'build', 'push', 'merge', 'reset', 'delete', 'describe', 'logs', 'deployment', 'ec2', 's3', 'compose', 'up', 'query', 'constructor', '__proto__',
      ' ', '-f', '-r', '-m', '-n', '--help', '--', '.', '..', '/', '~', '*', '"', "'", '>', '|', '&&', ';', '#', 'a.txt', 'x=y', '$HOME', 'main', 'HEAD~1'];
    var seed = 7, rnd = function (n) { return (seed = (seed * 48271) % 2147483647) % n; };
    var fresh = function () { return new g.Shell({ files: { 'a.txt': 'hi\n' }, run: ['git init', 'git add .', 'git commit -m a'] }); };
    var sim = fresh();
    for (var i = 0; i < 15000; i++) {
      var line = '';
      for (var j = rnd(7); j >= 0; j--) line += bits[rnd(bits.length)] + (rnd(5) ? ' ' : '');
      try { sim.run(line); sim.complete(line); sim.prompt(); }
      catch (e) { throw new Error('crashed on ' + JSON.stringify(line) + ': ' + e.message); }
      if (i % 300 === 0) sim = fresh();
    }
  });

  var summary = passed + ' passed, ' + failed + ' failed, ' + skipped + ' skipped';
  if (inNode) { console.log(log.concat(summary).join('\n')); process.exit(failed ? 1 : 0); }
  else g.TEST_RESULT = { summary: summary, failures: log };
})(typeof window !== 'undefined' ? window : globalThis);
