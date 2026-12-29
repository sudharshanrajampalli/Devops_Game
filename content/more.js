/* Adds extra tasks to the levels of a tool, and short goal checks for them.
   more(toolId, levelNumber 0-3, [[title, story, setup, goals, solution, hint], ...]) */
(function (g) {
  'use strict';
  var FROM = ['Priya, team lead', 'Ravi, developer', 'Meera, finance', 'Support desk', 'Platform team', 'Security team'];
  var PRO = ['On-call pager (P1)', 'Monitoring alert (P2)', 'Support desk (P1)', 'On-call pager (P2)'];

  g.more = function (id, level, list) {
    var tool = g.TOOLS.filter(function (t) { return t.id === id; })[0], lv = tool.levels[level];
    list.forEach(function (x) {
      var n = lv.missions.length, pro = level === 3;
      var task = {
        id: id + '-' + lv.id + '-t' + n, title: x[0], story: x[1], setup: x[2] || {},
        from: pro ? PRO[n % PRO.length] : FROM[n % FROM.length],
        goals: x[3].map(function (q) { return { text: q[0], done: q[1] }; }),
        solution: x[4], hints: x[5] ? [].concat(x[5]) : undefined, mins: pro ? 8 : undefined
      };
      lv.missions.push(task);
      if (pro) lv.incidents.push(task);
    });
  };

  /* Each returns [text, check]. */
  g.G = {
    is: function (text, fn) { return [text, fn]; },
    did: function (text, re) { return [text, function (s) { return s.did(re); }]; },
    seen: function (text, key) { return [text, function (s) { return !!s.seen[key]; }]; },
    read: function (text, path) { return [text, function (s) { return s.wasRead(path); }]; },
    has: function (text, path, re) { return [text, function (s) { return re.test(s.text(path) || ''); }]; },
    exists: function (text, path) { return [text, function (s) { return s.exists(path); }]; },
    gone: function (text, path) { return [text, function (s) { return !s.exists(path); }]; },
    mode: function (text, path, mode) { return [text, function (s) { return s.mode(path) === parseInt(mode, 8); }]; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
