/* Turns the compact content files into the objects the engine plays.
   tool({ id, name, tagline, keys, levels: [4 x level] })
   level  = { can, practice, tasks: [task], boss: task, incidents: [task],
              speed: ['question|right|wrong|wrong|wrong'], quiz: [[q, right, w, w, w, why]],
              match: ['term|meaning'], order: [[title, why, step1, step2, ...]],
              bug: [[title, brokenIndex, why, line0, line1, ...]] }
   task   = { id?, t, from, story, setup, goals: [[text, fn(sim)]], hints, sol, after, mins } */
(function (g) {
  'use strict';
  var NAMES = [['beginner', 'Beginner', 'Explain the key words and run the basic commands'],
    ['intermediate', 'Intermediate', 'Do everyday tasks without hints'],
    ['advanced', 'Advanced', 'Set up and secure a realistic system'],
    ['pro', 'Pro', 'Find and fix production problems against the clock']];

  g.TOOLS = [];
  g.has = function (s, path, re) { return re.test(s.text(path) || ''); };
  g.tool = function (def) {
    def.levels = def.levels.map(function (lv, i) {
      var pre = def.id + '-' + NAMES[i][0];
      var key = function (kind, n) { return pre + '-' + kind + n; };
      var task = function (m, id) {
        return {
          id: m.id || id, title: m.t, from: m.from, story: m.story, setup: m.setup || {},
          goals: m.goals.map(function (x) { return { text: x[0], done: x[1] }; }),
          hints: m.hints, solution: m.sol, after: m.after, mins: m.mins
        };
      };
      return {
        id: NAMES[i][0], name: NAMES[i][1], can: lv.can || NAMES[i][2], practice: lv.practice,
        missions: lv.tasks.map(function (m, n) { return task(m, key('t', n)); }),
        boss: task(lv.boss, key('boss', '')),
        incidents: (lv.incidents || []).map(function (m, n) { return task(m, key('inc', n)); }),
        speed: (lv.speed || []).map(function (s, n) { var p = s.split(s.indexOf('~~') >= 0 ? '~~' : '|'); return { id: (lv.ids ? lv.ids + 's' + (n + 1) : key('s', n)), q: p[0], options: p.slice(1) }; }),
        quiz: (lv.quiz || []).map(function (q, n) { return { id: (lv.ids ? lv.ids + 'q' + (n + 1) : key('q', n)), q: q[0], options: q.slice(1, 5), why: q[5] }; }),
        match: (lv.match || []).map(function (s, n) { var p = s.split('|'); return { id: (lv.ids ? lv.ids + 'm' + (n + 1) : key('m', n)), term: p[0], meaning: p[1] }; }),
        order: (lv.order || []).map(function (o, n) { return { id: key('o', n), title: o[0], why: o[1], items: o.slice(2) }; }),
        bug: (lv.bug || []).map(function (b, n) { return { id: key('b', n), title: b[0], bad: b[1], why: b[2], lines: b.slice(3) }; })
      };
    });
    g.TOOLS.push(def);
  };
})(typeof window !== 'undefined' ? window : globalThis);
