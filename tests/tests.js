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

  g.PATROL.INCIDENTS.forEach(function (x) {
    test('patrol ' + x.id, function () {
      var sim = g.PATROL.newSim(!!x.big);
      assert(!g.PATROL.damage(sim, []).length, 'cluster does not start healthy');
      for (var round = 0; round < 2; round++) {
        x.hurt(sim);
        assert(!x.ok(sim), 'incident does not break anything');
        x.wrong.forEach(function (c) { sim.run(c); });
        if (x.id !== 'config' && x.id !== 'miner') assert(!x.ok(sim), 'a wrong command fixes it');
        var r = sim.run(x.fix);
        assert(x.ok(sim), 'the fix does not work: ' + r.out.map(function (o) { return o.s; }).join(' '));
        if (x.after) x.after(sim);
      }
    });
  });
  /* Play each campaign level, several incidents at once, and fix them in a mixed order. */
  g.PATROL.LEVELS.concat([null]).forEach(function (level, n) {
    test('patrol ' + (level ? 'level ' + (n + 1) : 'night shift'), function () {
      for (var game = 0; game < 25; game++) {
        var sim = g.PATROL.newSim(level ? level.big : true), active = [], spawned = 0, fixed = 0;
        while (fixed < (level ? level.goal : 20)) {
          while (active.length < (level ? level.max : 3)) {
            var x = g.PATROL.pick(sim, active, level, spawned);
            if (!x) break;
            assert(level ? level.pool.indexOf(x.id) >= 0 && (level.big || !x.big) : true, x.id + ' does not belong to the level');
            x.hurt(sim); active.push(x); spawned++;
          }
          assert(active.length, 'no incident can start');
          var now = active.splice((game + fixed) % active.length, 1)[0];
          if (!now.ok(sim)) sim.run(now.fix);
          assert(now.ok(sim), 'cannot fix ' + now.id + ' after ' + fixed + ' fixes');
          if (now.after) now.after(sim);
          fixed++;
        }
        active.forEach(function (x) { if (!x.ok(sim)) sim.run(x.fix); if (x.after) x.after(sim); });
        assert(!g.PATROL.damage(sim, []).length, 'cluster is still damaged: ' + g.PATROL.damage(sim, []));
      }
    });
  });

  g.RESCUE.INCIDENTS.forEach(function (x) {
    test('rescue ' + x.id, function () {
      var sim = g.RESCUE.newSim();
      assert(!g.RESCUE.damage(sim, []).length && x.ok(sim), 'server does not start healthy');
      for (var round = 0; round < 3; round++) {
        x.hurt(sim);
        assert(!x.ok(sim), 'incident does not break anything');
        g.SCENE.linux(sim);
        x.wrong.forEach(function (c) { sim.run(c); });
        assert(!x.ok(sim), 'a wrong command fixes it');
        var r = sim.run(x.fix);
        assert(x.ok(sim), 'the fix does not work: ' + r.out.map(function (o) { return o.s; }).join(' '));
      }
    });
  });
  g.RESCUE.LEVELS.concat([null]).forEach(function (level, n) {
    test('rescue ' + (level ? 'level ' + (n + 1) : 'endless shift'), function () {
      for (var game = 0; game < 25; game++) {
        var sim = g.RESCUE.newSim(), active = [], spawned = 0, fixed = 0;
        while (fixed < (level ? level.goal : 20)) {
          while (active.length < (level ? level.max : 3)) {
            var x = g.RESCUE.pick(active, level, spawned);
            if (!x) break;
            x.hurt(sim); active.push(x); spawned++;
          }
          assert(active.length, 'no incident can start');
          var now = active.splice((game + fixed) % active.length, 1)[0];
          if (!now.ok(sim)) sim.run(now.fix);
          assert(now.ok(sim), 'cannot fix ' + now.id + ' after ' + fixed + ' fixes');
          fixed++;
        }
      }
    });
  });

  /* The 3D view's picture of the cluster and of Docker must stay whole after every task's solution. */
  test('3D models and command paths of every task', function () {
    var count = 0;
    g.TOOLS.forEach(function (t) {
      assert(g.SCENE.models[t.id], 'no 3D view for ' + t.id);
      t.levels.forEach(function (lv) {
        lv.missions.concat([lv.boss]).forEach(function (m) {
          var sim = new g.Shell(m.setup), build = function () { return g.SCENE.withYou(g.SCENE.models[t.id](sim)); }, model = build();
          function whole() {
            var ids = {};
            model.items.forEach(function (o) {
              assert(!ids[o.id], m.id + ': two parts called ' + o.id); ids[o.id] = 1;
              assert([o.x, o.y, o.z, o.w, o.h, o.d].every(isFinite), m.id + ': bad position for ' + o.id);
              assert((o.label || o.id.indexOf('layer') === 0) && o.info.length, m.id + ': no story for ' + o.id);
            });
            model.links.forEach(function (l) { assert(ids[l.from] && ids[l.to], m.id + ': link to nothing'); });
            count++;
          }
          whole();
          var ran = sim.ran.length, seen = Object.keys(sim.seen).length;
          build();
          assert(sim.ran.length === ran && Object.keys(sim.seen).length === seen, m.id + ': drawing changed what the goals see');
          (m.solution || []).forEach(function (s) {
            if (typeof s !== 'string') return sim.write(s.write, s.text);
            var before = model;
            sim.run(s); model = build();
            var hit = g.SCENE.touched(before, model, s);
            assert(hit.ids.length, m.id + ': nothing lights up for ' + s);
            hit.ids.forEach(function (id) { assert(g.SCENE.route(model, id).length > 1 || id === 'you', m.id + ': no path to ' + id); });
          });
          model = build(); whole();
        });
      });
    });
    assert(count > 200, 'only ' + count + ' models checked');
  });

  test('every 3D view has a tour that matches its parts', function () {
    g.TOOLS.forEach(function (t) {
      var met = {};
      t.levels.forEach(function (lv) {
        lv.missions.concat([lv.boss]).forEach(function (m) {
          var sim = new g.Shell(m.setup);
          (m.solution || []).forEach(function (s) { if (typeof s !== 'string') sim.write(s.write, s.text); else sim.run(s); });
          var model = g.SCENE.withYou(g.SCENE.models[t.id](sim));
          assert(model.tour && model.tour.length > 3, 'no tour for ' + t.id);
          model.tour.forEach(function (step, i) { if (model.items.some(function (o) { return o.id.indexOf(step[0]) === 0; })) met[i] = true; });
        });
      });
      var total = g.SCENE.withYou(g.SCENE.models[t.id](new g.Shell(t.levels[0].missions[0].setup))).tour.length;
      assert(Object.keys(met).length >= total - 1, t.id + ' tour steps that never appear: ' + (total - Object.keys(met).length));
    });
  });

  test('sign-in form checks and messages', function () {
    var a = g.AUTH, f = { name: 'Asha', email: 'asha@example.com', password: 'longenough' };
    assert(a.check('signup', f) === null && a.check('signin', f) === null && a.check('reset', { email: f.email }) === null);
    assert(a.check('signup', { email: f.email, password: f.password }), 'name is needed');
    assert(a.check('signin', { email: 'nope', password: 'x' }), 'bad email');
    assert(a.check('signup', { name: 'A', email: f.email, password: 'short' }), 'short password');
    assert(a.message('EMAIL_NOT_FOUND') === a.message('INVALID_PASSWORD'), 'must not reveal which was wrong');
    assert(a.message('WEAK_PASSWORD : at least 6').indexOf('8 characters') >= 0);
  });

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
