/* Monitoring simulator: a small PromQL, rule checking, alerts and log search. */
(function (g) {
  'use strict';
  var Shell = g.Shell, P = Shell.prototype;
  var own = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  var copy = function (o) { return JSON.parse(JSON.stringify(o)); };

  Shell.pack(function (sim, setup) {
    var m = setup.mon || {};
    /* series: { name, labels, value, rate } ; rate is the per-second rate of a counter */
    sim.mon = { series: copy(m.series || []), logs: copy(m.logs || []), queries: [] };
  });

  function parseSelector(s) {
    var m = /^\s*([a-zA-Z_:][\w:]*)\s*(\{([^}]*)\})?\s*$/.exec(s);
    if (!m) return null;
    var match = [];
    if (m[3] && m[3].trim()) {
      var parts = m[3].split(',');
      for (var i = 0; i < parts.length; i++) {
        var p = /^\s*(\w+)\s*(=~|!=|!~|=)\s*"([^"]*)"\s*$/.exec(parts[i]);
        if (!p) return null;
        match.push({ k: p[1], op: p[2], v: p[3] });
      }
    }
    return { name: m[1], match: match };
  }
  function select(sim, sel) {
    return sim.mon.series.filter(function (s) {
      return s.name === sel.name && sel.match.every(function (m) {
        var v = (s.labels || {})[m.k] || '';
        if (m.op === '=') return v === m.v;
        if (m.op === '!=') return v !== m.v;
        var hit = new RegExp('^(?:' + m.v + ')$').test(v);
        return m.op === '=~' ? hit : !hit;
      });
    });
  }
  /* Evaluates an expression into [{labels, value}] or { error }. */
  function evaluate(sim, expr, depth) {
    var e = expr.trim();
    if ((depth = (depth || 0) + 1) > 20) return { error: 'expression too deep' };
    /* strip one pair of outer parentheses */
    function wraps(s) { if (s[0] !== '(' || s.slice(-1) !== ')') return false; var d = 0; for (var i = 0; i < s.length - 1; i++) { if (s[i] === '(') d++; else if (s[i] === ')') d--; if (!d) return false; } return true; }
    if (wraps(e)) return evaluate(sim, e.slice(1, -1), depth);
    function splitAt(ops) {
      var d = 0, q = false;
      for (var i = e.length - 1; i >= 0; i--) {
        var c = e[i];
        if (c === '"') q = !q;
        if (q) continue;
        if (c === ')' || c === '}' || c === ']') d++;
        else if (c === '(' || c === '{' || c === '[') d--;
        if (d) continue;
        for (var k = 0; k < ops.length; k++) {
          var op = ops[k], at = i - op.length + 1;
          if (at > 0 && e.slice(at, i + 1) === op && !/[=!<>~]$/.test(e.slice(0, at)) && !(op === '>' && e[i + 1] === '=') && !(op === '<' && e[i + 1] === '=')) return [e.slice(0, at), op, e.slice(i + 1)];
        }
      }
      return null;
    }
    var part = splitAt(['>=', '<=', '==', '!=', '>', '<']) || splitAt(['+', '-']) || splitAt(['*', '/']);
    if (part) {
      var a = evaluate(sim, part[0], depth), b = evaluate(sim, part[2], depth), op = part[1];
      if (a.error) return a; if (b.error) return b;
      var calc = function (x, y) { return op === '+' ? x + y : op === '-' ? x - y : op === '*' ? x * y : x / y; };
      var test = function (x, y) { return op === '>' ? x > y : op === '<' ? x < y : op === '>=' ? x >= y : op === '<=' ? x <= y : op === '==' ? x === y : x !== y; };
      var compare = /[<>=!]/.test(op), out = [];
      a.list.forEach(function (x) {
        var y = b.scalar !== undefined ? b.scalar : (b.list.filter(function (z) { return JSON.stringify(z.labels) === JSON.stringify(x.labels); })[0] || (b.list.length === 1 && a.list.length === 1 ? b.list[0] : {})).value;
        if (y === undefined) return;
        if (compare) { if (test(x.value, y)) out.push(x); } else out.push({ labels: x.labels, value: calc(x.value, y) });
      });
      if (a.scalar !== undefined && b.scalar !== undefined) return { scalar: calc(a.scalar, b.scalar), list: [] };
      if (a.scalar !== undefined) b.list.forEach(function (y) { if (!compare) out.push({ labels: y.labels, value: calc(a.scalar, y.value) }); });
      return { list: out };
    }
    if (/^-?\d+(\.\d+)?$/.test(e)) return { scalar: +e, list: [] };
    var agg = /^(sum|avg|max|min|count)\s*(?:by\s*\(([^)]*)\))?\s*\(([\s\S]*)\)\s*(?:by\s*\(([^)]*)\))?$/.exec(e);
    if (agg) {
      var inner = evaluate(sim, agg[3], depth);
      if (inner.error) return inner;
      var by = (agg[2] || agg[4] || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean), groups = {};
      inner.list.forEach(function (x) {
        var labels = {}; by.forEach(function (k) { labels[k] = x.labels[k]; });
        var key = JSON.stringify(labels); (groups[key] || (groups[key] = { labels: labels, v: [] })).v.push(x.value);
      });
      return { list: Object.keys(groups).map(function (k) {
        var v = groups[k].v, f = agg[1];
        var sum = v.reduce(function (s, x) { return s + x; }, 0);
        return { labels: groups[k].labels, value: f === 'sum' ? sum : f === 'avg' ? sum / v.length : f === 'max' ? Math.max.apply(null, v) : f === 'min' ? Math.min.apply(null, v) : v.length };
      }) };
    }
    var rate = /^(rate|irate|increase)\s*\(\s*([\s\S]*?)\s*\[(\d+)([smhd])\]\s*\)$/.exec(e);
    if (rate) {
      var sel = parseSelector(rate[2]);
      if (!sel) return { error: 'parse error: bad selector' };
      var secs = +rate[3] * { s: 1, m: 60, h: 3600, d: 86400 }[rate[4]];
      return { list: select(sim, sel).map(function (s) { return { labels: s.labels || {}, value: rate[1] === 'increase' ? (s.rate || 0) * secs : (s.rate || 0) }; }) };
    }
    if (/^(rate|irate|increase)\s*\(/.test(e)) return { error: 'parse error: expected type range vector in call to function "rate", got instant vector' };
    var s2 = parseSelector(e);
    if (!s2) return { error: 'parse error: unexpected input near "' + e.slice(0, 30) + '"' };
    return { list: select(sim, s2).map(function (s) { return { labels: Object.assign({ __name__: s.name }, s.labels), value: s.value }; }) };
  }
  P.promql = function (expr) { return evaluate(this, expr); };

  function show(labels) {
    var name = labels.__name__ || '';
    var rest = Object.keys(labels).filter(function (k) { return k !== '__name__'; }).map(function (k) { return k + '="' + labels[k] + '"'; });
    return name + '{' + rest.join(', ') + '}';
  }
  Shell.add('promtool', function (args, o, io) {
    if (args[0] === 'query' && args[1] === 'instant') {
      var expr = args[3];
      if (!expr) return io.err("usage: promtool query instant http://localhost:9090 'EXPRESSION'");
      var r = evaluate(this, expr);
      if (r.error) return io.err('query error: ' + r.error);
      this.mon.queries.push(expr);
      if (r.scalar !== undefined) return io.say(String(r.scalar));
      return io.say(r.list.map(function (x) { return show(x.labels) + ' => ' + +x.value.toFixed(4); }).join('\n') || '(empty result)');
    }
    if (args[0] === 'check' && args[1] === 'rules') {
      var file = args[2], rules = this.rules(file);
      if (rules.error) return io.err('Checking ' + file + '\n  FAILED:\n' + rules.error);
      return io.say('Checking ' + file + '\n  SUCCESS: ' + rules.list.length + ' rules found');
    }
    io.err("usage: promtool query instant URL 'EXPR' | promtool check rules FILE");
  }, { raw: true, usage: "promtool query instant http://localhost:9090 'EXPR' | promtool check rules FILE" });

  P.rules = function (file) {
    var r = this.read(file);
    if (r.error) return { error: file + ': ' + r.error, list: [] };
    if (!g.jsyaml) return { error: 'the YAML library did not load. Reload the page.', list: [] };
    var d;
    try { d = g.jsyaml.load(r.text); } catch (e) { return { error: 'yaml: line ' + (e.mark ? e.mark.line + 1 : '?') + ': ' + (e.reason || e.message), list: [] }; }
    if (!d || !Array.isArray(d.groups)) return { error: 'a rules file needs a "groups" list', list: [] };
    var list = [];
    for (var i = 0; i < d.groups.length; i++) {
      var grp = d.groups[i];
      if (!grp.name) return { error: 'group name is missing', list: [] };
      for (var j = 0; j < (grp.rules || []).length; j++) {
        var rule = grp.rules[j];
        if (!rule.alert && !rule.record) return { error: 'one of "record" or "alert" must be set', list: [] };
        if (!rule.expr) return { error: 'field "expr" must be set in rule', list: [] };
        if (rule['for'] !== undefined && !/^\d+[smhd]$/.test(String(rule['for']))) return { error: 'not a valid duration string: "' + rule['for'] + '"', list: [] };
        var check = evaluate(this, String(rule.expr));
        if (check.error) return { error: 'could not parse expression: ' + check.error, list: [] };
        list.push(rule);
      }
    }
    return { list: list };
  };
  /* Alerts that would fire now from a rules file. */
  P.firing = function (file) {
    var self = this, r = this.rules(file);
    return r.list.filter(function (x) { return x.alert && evaluate(self, String(x.expr)).list.length; });
  };

  Shell.add('amtool', function (args, o, io) {
    var self = this;
    if (args[0] !== 'alert') return io.err('usage: amtool alert query');
    var files = ['alerts.yml', 'rules.yml'].filter(function (f) { return self.isFile(f); });
    var names = [];
    files.forEach(function (f) { self.firing(f).forEach(function (a) { names.push(a.alert + '   severity=' + ((a.labels || {}).severity || 'none') + '   ' + ((a.annotations || {}).summary || '')); }); });
    this.seen.alerts = true;
    io.say('Alertname\n' + (names.join('\n') || '(no alerts firing)'));
  }, { raw: true, usage: 'amtool alert query' });

  /* Log search in the style of the Elasticsearch URI search. */
  Shell.pack(function (sim) {
    sim.web = function (host, port, path, query) {
      if (port !== 9200) return Shell.prototype.web ? Shell.prototype.web.call(this, host, port, path, query) : null;
      var q = /[?&]q=([^&]*)/.exec(query || '');
      var terms = q ? decodeURIComponent(q[1].replace(/\+/g, ' ')).split(/\s+AND\s+/) : [];
      var hits = this.mon.logs.filter(function (l) {
        return terms.every(function (t) {
          var kv = t.split(':');
          return kv.length === 2 ? String(l[kv[0]] || '').toLowerCase().indexOf(kv[1].toLowerCase()) >= 0 : JSON.stringify(l).toLowerCase().indexOf(t.toLowerCase()) >= 0;
        });
      });
      this.mon.queries.push('logs:' + (q ? q[1] : '*'));
      return '{"hits": {"total": ' + hits.length + '}}\n' + hits.slice(0, 20).map(function (h) { return JSON.stringify(h); }).join('\n');
    };
  });
  P.asked = function (re) { return this.mon.queries.some(function (q) { return re.test(q); }); };
})(typeof window !== 'undefined' ? window : globalThis);
