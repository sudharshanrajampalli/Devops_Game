/* The simulated machine: a virtual file system, a small shell and the Linux commands.
   Each tool pack adds its own commands with Shell.add(). No DOM code, so tests can drive it. */
(function (g) {
  'use strict';
  var HOME = '/home/learner';
  var own = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  var CMDS = Object.create(null), PACKS = [];

  /* A file with extra properties in a setup tree: Shell.f('text', { mode: 0o600, owner: 'root', size: 5e9 }) */
  function F(text, meta) { var f = { __file: true, text: text || '' }; for (var k in meta || {}) f[k] = meta[k]; return f; }
  function node(type, owner) { return { type: type, owner: owner, group: owner, mode: type === 'd' ? 493 : 420 }; }
  function mkdirNode(owner) { var d = node('d', owner); d.kids = Object.create(null); return d; }
  function mkfile(text, owner) { var f = node('f', owner); f.text = text; return f; }
  function build(tree, owner) {
    if (typeof tree === 'string') return mkfile(tree, owner);
    if (tree.__file) {
      var f = mkfile(tree.text, tree.owner || owner);
      f.group = tree.group || f.owner;
      if (tree.mode !== undefined) f.mode = tree.mode;
      if (tree.size !== undefined) f.size = tree.size;
      return f;
    }
    var d = mkdirNode(owner);
    Object.keys(tree).forEach(function (k) { d.kids[k] = build(tree[k], owner); });
    return d;
  }
  function clone(n, owner) {
    var c = n.type === 'd' ? mkdirNode(owner || n.owner) : mkfile(n.text, owner || n.owner);
    c.mode = n.mode; if (n.size !== undefined) c.size = n.size;
    if (n.type === 'd') Object.keys(n.kids).forEach(function (k) { c.kids[k] = clone(n.kids[k], owner); });
    return c;
  }
  function sizeOf(n) {
    if (n.type === 'f') return n.size !== undefined ? n.size : n.text.length;
    return Object.keys(n.kids).reduce(function (t, k) { return t + sizeOf(n.kids[k]); }, 4096);
  }
  function human(b) {
    var u = ['', 'K', 'M', 'G', 'T'], i = 0;
    while (b >= 1024 && i < 4) { b /= 1024; i++; }
    return (i && b < 10 ? b.toFixed(1) : Math.round(b)) + u[i];
  }
  function modeString(n) {
    var s = n.type === 'd' ? 'd' : '-';
    for (var i = 8; i >= 0; i--) s += (n.mode >> i & 1) ? 'rwx'[(8 - i) % 3] : '-';
    return s;
  }
  function base(p) { var a = p.replace(/\/+$/, '').split('/'); return a[a.length - 1] || '/'; }
  function join(d, n) { return d.replace(/\/+$/, '') + '/' + n; }
  function lines(t) { return t === '' ? [] : t.replace(/\n$/, '').split('\n'); }

  function Shell(setup) {
    setup = setup || {};
    var self = this;
    this.root = mkdirNode('root');
    this.root.kids.home = mkdirNode('root');
    this.root.kids.home.kids.learner = build(setup.files || {}, 'learner');
    this.root.kids.tmp = mkdirNode('root'); this.root.kids.tmp.mode = 511;
    var sys = setup.system || {};
    Object.keys(sys).forEach(function (p) { self.put(p, build(sys[p], 'root')); });
    this.cwd = HOME;
    if (setup.cwd) this.cwd = this.abs(setup.cwd);
    this.prev = null;
    this.user = 'learner';
    this.groups = ['learner'].concat(setup.groups || []);
    this.host = setup.host || 'devbox';
    this.seen = Object.create(null);
    this.ran = [];
    this.env = { HOME: HOME, USER: 'learner' };
    this.pending = null;
    var copy = function (x) { return JSON.parse(JSON.stringify(x)); };
    this.procs = copy(setup.procs || []);
    this.services = copy(setup.services || {});
    this.hosts = copy(setup.hosts || {});
    this.diskBase = setup.diskBase || 8e9;
    this.diskTotal = setup.diskTotal || 40e9;
    PACKS.forEach(function (p) { p(self, setup); });
    /* Commands that prepare the scene before the learner starts. */
    (setup.run || []).forEach(function (step) {
      if (typeof step === 'string') {
        var r = self.run(step);
        r.out.forEach(function (o) { if (o.err && !setup.allowErrors) throw new Error('setup "' + step + '": ' + o.s); });
      } else self.write(step.write, step.text);
    });
    if (setup.cwd) this.cwd = this.abs(setup.cwd);
    this.ran = []; this.seen = Object.create(null);
  }
  Shell.f = F;
  Shell.human = human;
  Shell.add = function (name, fn, meta) {
    meta = meta || {};
    CMDS[name] = { fn: fn, opts: meta.opts || '', raw: !!meta.raw, help: meta.help || '', usage: meta.usage || name };
  };
  Shell.pack = function (fn) { PACKS.push(fn); };

  var P = Shell.prototype;
  P.abs = function (p) {
    if (p === '~' || p.indexOf('~/') === 0) p = HOME + p.slice(1);
    var parts = p.charAt(0) === '/' ? [] : this.cwd.split('/').filter(Boolean);
    p.split('/').forEach(function (s) {
      if (s === '' || s === '.') return;
      if (s === '..') parts.pop(); else parts.push(s);
    });
    return '/' + parts.join('/');
  };
  /* Places a built node at a path, creating parent folders. */
  P.put = function (p, n) {
    var parts = p.split('/').filter(Boolean), d = this.root;
    for (var i = 0; i < parts.length - 1; i++) d = d.kids[parts[i]] || (d.kids[parts[i]] = mkdirNode('root'));
    d.kids[parts[parts.length - 1]] = n;
  };
  P.look = function (p) {
    if (p === '') return { error: 'No such file or directory' };
    var n = this.root, parts = this.abs(p).split('/').filter(Boolean);
    for (var i = 0; i < parts.length; i++) {
      if (n.type !== 'd') return { error: 'Not a directory' };
      n = n.kids[parts[i]];
      if (!n) return { error: 'No such file or directory' };
    }
    if (/\/$/.test(p) && n.type !== 'd') return { error: 'Not a directory' };
    return { node: n };
  };
  P.node = function (p) { return this.look(p).node || null; };
  P.exists = function (p) { return !!this.node(p); };
  P.isDir = function (p) { var n = this.node(p); return !!n && n.type === 'd'; };
  P.isFile = function (p) { var n = this.node(p); return !!n && n.type === 'f'; };
  P.text = function (p) { var n = this.node(p); return n && n.type === 'f' ? n.text : null; };
  P.list = function (p) { var n = this.node(p); return n && n.type === 'd' ? Object.keys(n.kids).sort() : []; };
  P.mode = function (p) { var n = this.node(p); return n ? n.mode : 0; };
  P.wasRead = function (p) { return !!this.seen[this.abs(p)]; };
  P.did = function (re) { return this.ran.some(function (c) { return re.test(c.line); }); };

  /* bit: 4 read, 2 write, 1 execute */
  P.can = function (n, bit) {
    if (this.user === 'root') return true;
    var shift = n.owner === this.user ? 6 : this.groups.indexOf(n.group) >= 0 ? 3 : 0;
    return !!(n.mode >> shift & bit);
  };
  P.parentOf = function (p) {
    var a = this.abs(p), i = a.lastIndexOf('/');
    var up = this.look(a.slice(0, i) || '/');
    if (up.error) return { error: up.error };
    if (up.node.type !== 'd') return { error: 'Not a directory' };
    return { dir: up.node, name: a.slice(i + 1), path: a };
  };
  P.write = function (p, text, append) {
    var at = this.parentOf(p);
    if (at.error) return at.error;
    if (!at.name) return 'Is a directory';
    var old = at.dir.kids[at.name];
    if (old && old.type === 'd') return 'Is a directory';
    if (!old && /\/$/.test(p)) return 'No such file or directory';
    if (old ? !this.can(old, 2) : !this.can(at.dir, 2)) return 'Permission denied';
    if (old) {
      old.text = append ? old.text + text : text;
      if (!append) delete old.size; else if (old.size !== undefined) old.size += text.length;
    } else at.dir.kids[at.name] = mkfile(text, this.user);
    return null;
  };
  /* Reads a file as the current user. Returns { text } or { error }. */
  P.read = function (p) {
    var r = this.look(p);
    if (r.error) return r;
    if (r.node.type === 'd') return { error: 'Is a directory' };
    if (!this.can(r.node, 4)) return { error: 'Permission denied' };
    this.seen[this.abs(p)] = true;
    return { text: r.node.text };
  };
  P.save = function (edit, text) {
    var was = this.user;
    if (edit.root) this.user = 'root';
    var bad = this.write(edit.path, text);
    this.user = was;
    return bad;
  };
  P.edit = function (p, res) {
    var r = this.look(p);
    if (r.node && r.node.type === 'd') return p + ' is a directory';
    if (r.error && this.parentOf(p).error) return p + ': ' + this.parentOf(p).error;
    if (r.node && !this.can(r.node, 4)) return p + ': Permission denied';
    res.edit = { path: this.abs(p), name: p, text: r.node ? r.node.text : '', root: this.user === 'root' };
    return null;
  };

  P.prompt = function () {
    if (this.pending) return this.pending.prompt;
    var p = this.cwd === HOME ? '~' : this.cwd.indexOf(HOME + '/') === 0 ? '~' + this.cwd.slice(HOME.length) : this.cwd;
    return this.user + '@' + this.host + ':' + p + '$';
  };

  function lex(line, env) {
    var out = [], cur = null, quoted = false, i = 0;
    function push() { if (cur !== null) out.push({ w: cur, q: quoted }); cur = null; quoted = false; }
    function expand(s) { return s.replace(/\$(\{?)([A-Za-z_]\w*|\?)\}?/g, function (m, b, v) { return own(env, v) ? env[v] : ''; }); }
    while (i < line.length) {
      var c = line[i];
      if (c === '"' || c === "'") {
        var end = line.indexOf(c, i + 1);
        if (end < 0) return { error: 'bash: unexpected EOF while looking for matching `' + c + "'" };
        var chunk = line.slice(i + 1, end);
        cur = (cur || '') + (c === '"' ? expand(chunk) : chunk); quoted = true; i = end + 1; continue;
      }
      if (c === '\\' && i + 1 < line.length) { cur = (cur || '') + line[i + 1]; quoted = true; i += 2; continue; }
      if (c === ' ' || c === '\t') { push(); i++; continue; }
      if (c === '#' && cur === null) break;
      if (c === '$') {
        var m = /^\$\{?([A-Za-z_]\w*|\?)\}?/.exec(line.slice(i));
        if (m) { cur = (cur || '') + (own(env, m[1]) ? env[m[1]] : ''); i += m[0].length; continue; }
      }
      var two = line.substr(i, 2);
      if (two === '&&' || two === '>>' || two === '||') { push(); out.push({ op: two }); i += 2; continue; }
      if (c === ';' || c === '>' || c === '|' || c === '<' || c === '&') {
        if (c === '>' && cur === '2') { cur = null; var sk = /^>\s*(&1|\/dev\/null)/.exec(line.slice(i)); if (sk) { i += sk[0].length; continue; } }
        push(); out.push({ op: c }); i++; continue;
      }
      cur = (cur || '') + c; i++;
    }
    push();
    return { tokens: out };
  }

  P.glob = function (word) {
    if (!/[*?]/.test(word)) return [word];
    var slash = word.lastIndexOf('/');
    var dirPart = slash >= 0 ? word.slice(0, slash + 1) : '';
    var pat = word.slice(slash + 1);
    var re = wild(pat);
    var names = this.list(dirPart || '.').filter(function (n) { return re.test(n) && (pat[0] === '.' || n[0] !== '.'); });
    return names.length ? names.map(function (n) { return dirPart + n; }) : [word];
  };
  function wild(pat) { return new RegExp('^' + pat.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$'); }

  function fail(res, msg) { res.out.push({ s: msg, err: true }); return res; }
  var newRes = function () { return { out: [], clear: false, edit: null }; };

  P.run = function (line) {
    var res = newRes();
    line = String(line);
    if (this.pending) { var p = this.pending; this.pending = null; p.fn.call(this, line.trim(), res); return res; }
    var lx = lex(line, this.env);
    if (lx.error) return fail(res, lx.error);
    var t = lx.tokens, lists = [], pipe = [], cur = { words: [], redir: null }, joiner = ';';
    var empty = function () { return !cur.words.length && !cur.redir; };
    for (var i = 0; i < t.length; i++) {
      var k = t[i];
      if (!k.op) { cur.words.push(k); continue; }
      if (k.op === '>' || k.op === '>>') {
        var target = t[i + 1];
        if (!target || target.op) return fail(res, "bash: syntax error near unexpected token `" + (target ? target.op : 'newline') + "'");
        cur.redir = { path: target.w, append: k.op === '>>' }; i++;
        continue;
      }
      if (k.op === '<' || k.op === '&') return fail(res, "This simulator doesn't support '" + k.op + "'.");
      if (empty()) return fail(res, "bash: syntax error near unexpected token `" + k.op + "'");
      pipe.push(cur); cur = { words: [], redir: null };
      if (k.op !== '|') { lists.push({ pipe: pipe, joiner: joiner }); pipe = []; joiner = k.op; }
    }
    if (!empty()) { pipe.push(cur); lists.push({ pipe: pipe, joiner: joiner }); }
    else if (pipe.length || joiner === '&&' || joiner === '||') return fail(res, 'bash: syntax error: unexpected end of file');

    var ok = true;
    for (var j = 0; j < lists.length; j++) {
      var l = lists[j];
      if ((l.joiner === '&&' && !ok) || (l.joiner === '||' && ok)) continue;
      var stdin = null;
      for (var n = 0; n < l.pipe.length; n++) {
        var r = this.exec(l.pipe[n], res, stdin, n < l.pipe.length - 1);
        ok = r.ok; stdin = r.text;
      }
      this.env['?'] = ok ? '0' : '1';
      if (this.pending) break;
    }
    return res;
  };

  function textOf(out) {
    return out.map(function (l) { return l.parts ? l.parts.map(function (p) { return p.t; }).join('\n') : l.s; })
      .map(function (s) { return s.slice(-1) === '\n' ? s : s + '\n'; }).join('');
  }

  P.exec = function (cmd, res, stdin, piped) {
    var self = this, words = [];
    cmd.words.forEach(function (w) {
      if (w.q) words.push(w.w);
      else self.glob(w.w).forEach(function (x) { words.push(x); });
    });
    while (words.length && /^[A-Za-z_]\w*=/.test(words[0])) {
      var a = words.shift(), eq = a.indexOf('=');
      this.env[a.slice(0, eq)] = a.slice(eq + 1);
    }
    var name = words.shift(), out = [], ok = true;
    var io = {
      stdin: stdin,
      piped: piped || !!cmd.redir,
      say: function (s) { out.push({ s: s }); },
      parts: function (p) { out.push({ parts: p }); },
      err: function (s) { ok = false; res.out.push({ s: s, err: true }); },
      fail: function () { ok = false; }
    };
    if (cmd.redir && cmd.redir.path !== '/dev/null') {
      var bad = this.write(cmd.redir.path, '', cmd.redir.append);
      if (bad) { io.err('bash: ' + cmd.redir.path + ': ' + bad); return { ok: false, text: '' }; }
    }
    if (name !== undefined) this.call(name, words, io, res);
    if (piped) return { ok: ok, text: textOf(out) };
    if (cmd.redir) { if (cmd.redir.path !== '/dev/null') this.write(cmd.redir.path, textOf(out), true); }
    else out.forEach(function (l) { res.out.push(l); });
    return { ok: ok, text: '' };
  };

  P.call = function (name, words, io, res) {
    var self = this, good = true;
    var wrapped = io.err, wrappedFail = io.fail;
    var mine = Object.create(io);
    mine.err = function (s) { good = false; wrapped(s); };
    mine.fail = function () { good = false; wrappedFail(); };
    var line = [name].concat(words).join(' '), cwd;
    if (name.indexOf('/') >= 0) { this.script(name, mine, res, true); }
    else if (!own(CMDS, name)) { mine.err('bash: ' + name + ': command not found'); }
    else {
      var c = CMDS[name], opts = Object.create(null), args = [], stop = false, badOpt = null;
      if (c.raw) args = words;
      else words.forEach(function (w) {
        if (!stop && w === '--') { stop = true; return; }
        if (!stop && w === '--help') { opts.help = true; return; }
        if (!stop && w.length > 1 && w[0] === '-') {
          if (w.indexOf('--') === 0) { badOpt = badOpt || (name + ": unrecognized option '" + w + "'"); return; }
          w.slice(1).split('').forEach(function (ch) {
            if (c.opts.indexOf(ch) < 0) badOpt = badOpt || (name + ": invalid option -- '" + ch + "'");
            opts[ch] = true;
          });
          return;
        }
        args.push(w);
      });
      if (opts.help) mine.say('Usage: ' + c.usage + (c.help ? '\n' + c.help : '') + '\n(shortened help)');
      else if (badOpt) mine.err(badOpt + "\nTry '" + name + " --help' for more information.");
      else c.fn.call(self, args, opts, mine, res);
      cwd = self.cwd;
      if (good) self.ran.push({ name: name, args: args, opts: opts, cwd: cwd, line: line, sudo: self.user === 'root' });
      return;
    }
    if (good) this.ran.push({ name: name, args: words, opts: {}, cwd: this.cwd, line: line });
  };

  P.script = function (path, io, res, direct) {
    var r = this.look(path);
    if (r.error) return io.err('bash: ' + path + ': ' + r.error);
    if (r.node.type === 'd') return io.err('bash: ' + path + ': Is a directory');
    if (!this.can(r.node, direct ? 1 : 4)) return io.err('bash: ' + path + ': Permission denied');
    if ((this.depth = (this.depth || 0) + 1) > 5) { this.depth--; return io.err('bash: too many nested scripts'); }
    var strict = false, list = lines(r.node.text);
    for (var i = 0; i < list.length; i++) {
      var l = list[i].trim();
      if (!l || l[0] === '#') continue;
      if (/^set -[a-z]*e/.test(l)) { strict = true; continue; }
      if (/^(if|for|while|case|function)\b/.test(l)) { io.err(path + ': line ' + (i + 1) + ': loops and conditions are not simulated'); break; }
      var one = this.run(l), failed = false;
      one.out.forEach(function (o) {
        if (o.err) { failed = true; res.out.push(o); }
        else io.say(o.parts ? o.parts.map(function (p) { return p.t; }).join('  ') : o.s);
      });
      if (failed) { io.fail(); if (strict) break; }
    }
    this.depth--;
  };

  P.complete = function (line) {
    var m = /(^|\s)([^\s]*)$/.exec(line), word = m[2];
    var head = line.slice(0, line.length - word.length);
    var pool, dirPart = '', part = word;
    if (head.trim() === '' && word.indexOf('/') < 0) pool = Object.keys(CMDS).filter(function (n) { return n[0] !== '_'; }).sort();
    else {
      var s = word.lastIndexOf('/');
      dirPart = word.slice(0, s + 1); part = word.slice(s + 1);
      pool = this.list(dirPart || '.').filter(function (n) { return part[0] === '.' || n[0] !== '.'; });
    }
    var hits = pool.filter(function (n) { return n.indexOf(part) === 0; });
    if (!hits.length) return { line: line, hits: [] };
    var common = hits.reduce(function (a, b) {
      var i = 0; while (i < a.length && a[i] === b[i]) i++; return a.slice(0, i);
    });
    var done = head + dirPart + common;
    if (hits.length === 1) done += this.isDir(dirPart + common) && head.trim() !== '' ? '/' : ' ';
    return { line: done, hits: hits.length > 1 ? hits : [] };
  };

  /* ---------- files ---------- */
  var add = Shell.add;
  var missing = function (n) { return n + ": missing operand\nTry '" + n + " --help' for more information."; };
  add('pwd', function (a, o, io) { io.say(this.cwd); }, { help: 'Print the current folder.' });
  add('whoami', function (a, o, io) { io.say(this.user); });
  add('id', function (a, o, io) { io.say('uid=1000(' + this.user + ') gid=1000(' + this.user + ') groups=' + this.groups.join(',')); });
  add('groups', function (a, o, io) { io.say(this.groups.join(' ')); });
  add('hostname', function (a, o, io) { io.say(this.host); });
  add('date', function (a, o, io) { io.say('Mon Dec 28 09:00:00 UTC 2026'); });
  add('clear', function (a, o, io, res) { res.clear = true; });
  add('export', function (args) { var self = this; args.forEach(function (a) { var i = a.indexOf('='); if (i > 0) self.env[a.slice(0, i)] = a.slice(i + 1); }); });
  add('cd', function (args, o, io) {
    if (args.length > 1) return io.err('bash: cd: too many arguments');
    var to = args.length ? args[0] : HOME;
    if (to === '-') { if (!this.prev) return io.err('bash: cd: OLDPWD not set'); to = this.prev; io.say(to); }
    var r = this.look(to);
    if (r.error) return io.err('bash: cd: ' + to + ': ' + r.error);
    if (r.node.type !== 'd') return io.err('bash: cd: ' + to + ': Not a directory');
    if (!this.can(r.node, 1)) return io.err('bash: cd: ' + to + ': Permission denied');
    this.prev = this.cwd; this.cwd = this.abs(to);
  }, { usage: 'cd [DIR]', help: 'cd .. goes up, cd - goes back, cd alone goes home.' });

  function longLine(n, label, o) {
    var size = n.type === 'd' ? 4096 : sizeOf(n);
    var links = n.type === 'd' ? 2 + Object.keys(n.kids).filter(function (k) { return n.kids[k].type === 'd'; }).length : 1;
    return modeString(n) + ' ' + links + ' ' + n.owner + ' ' + n.group + ' ' + ('      ' + (o.h ? human(size) : size)).slice(-6) + ' Dec 28 09:00 ' + label;
  }
  function seg(name, n) { return { t: name, cls: n.type === 'd' ? 'dir' : '' }; }
  add('ls', function (args, o, io) {
    var self = this, targets = args.length ? args : ['.'], files = [], dirs = [];
    targets.forEach(function (p) {
      var r = self.look(p);
      if (r.error) return io.err("ls: cannot access '" + p + "': " + r.error);
      if (r.node.type === 'd' && !o.d && !self.can(r.node, 4)) return io.err("ls: cannot open directory '" + p + "': Permission denied");
      (r.node.type === 'd' && !o.d ? dirs : files).push({ name: p, n: r.node });
    });
    function show(es) {
      if (o.l) es.forEach(function (e) { io.parts([{ t: longLine(e.n, e.name, o), cls: e.n.type === 'd' ? 'dir' : '' }]); });
      else if (o['1'] || io.piped) es.forEach(function (e) { io.parts([seg(e.name, e.n)]); });
      else if (es.length) io.parts(es.map(function (e) { return seg(e.name, e.n); }));
    }
    if (files.length) show(files);
    dirs.forEach(function (d) {
      if (targets.length > 1) io.say((files.length || d !== dirs[0] ? '\n' : '') + d.name + ':');
      var es = Object.keys(d.n.kids).sort(function (x, y) { return x.replace(/^\./, '').toLowerCase().localeCompare(y.replace(/^\./, '').toLowerCase()); })
        .filter(function (n) { return o.a || n[0] !== '.'; }).map(function (n) { return { name: n, n: d.n.kids[n] }; });
      if (o.S) es.sort(function (a, b) { return sizeOf(b.n) - sizeOf(a.n); });
      if (o.a) es.unshift({ name: '.', n: d.n }, { name: '..', n: self.node(self.abs(d.name) + '/..') });
      if (o.l) io.say('total ' + es.length * 4);
      show(es);
    });
  }, { opts: 'al1hdS', usage: 'ls [OPTION]... [FILE]...', help: '-a  show hidden files\n-l  long format\n-h  human sizes\n-S  sort by size' });

  /* Text from named files, or from the pipe. */
  function inputs(sim, name, args, io) {
    if (!args.length) {
      if (io.stdin === null) { io.err(name + ': this simulator needs a file name or a pipe'); return []; }
      return [{ name: '', text: io.stdin }];
    }
    var got = [];
    args.forEach(function (p) {
      var r = sim.read(p);
      if (r.error) io.err(name + ': ' + p + ': ' + r.error); else got.push({ name: p, text: r.text });
    });
    return got;
  }
  add('cat', function (args, o, io) {
    var n = 1;
    inputs(this, 'cat', args, io).forEach(function (f) {
      if (f.text === '') return;
      var t = f.text.replace(/\n$/, '');
      if (o.n) t = lines(f.text).map(function (l) { return ('     ' + n++).slice(-6) + '\t' + l; }).join('\n');
      io.say(t);
    });
  }, { opts: 'n', usage: 'cat [FILE]...', help: '-n  number all output lines' });
  add('less', function (args, o, io) { inputs(this, 'less', args, io).forEach(function (f) { io.say(f.text.replace(/\n$/, '')); }); });

  function headTail(name) {
    return function (args, o, io) {
      var count = 10, files = [];
      for (var i = 0; i < args.length; i++) {
        if (args[i] === '-n') count = parseInt(args[++i], 10);
        else if (/^-n?\d+$/.test(args[i])) count = parseInt(args[i].replace(/^-n?/, ''), 10);
        else if (args[i] !== '-f') files.push(args[i]);
      }
      if (isNaN(count)) return io.err(name + ': invalid number of lines');
      inputs(this, name, files, io).forEach(function (f) {
        var l = lines(f.text);
        l = name === 'head' ? l.slice(0, count) : l.slice(Math.max(0, l.length - count));
        if (l.length) io.say(l.join('\n'));
      });
    };
  }
  add('head', headTail('head'), { raw: true });
  add('tail', headTail('tail'), { raw: true });
  add('wc', function (args, o, io) {
    inputs(this, 'wc', args, io).forEach(function (f) {
      var l = (f.text.match(/\n/g) || []).length, w = f.text.split(/\s+/).filter(Boolean).length;
      io.say((o.l ? String(l) : o.w ? String(w) : l + ' ' + w + ' ' + f.text.length) + (f.name ? ' ' + f.name : ''));
    });
  }, { opts: 'lwc' });
  add('sort', function (args, o, io) {
    var all = [];
    inputs(this, 'sort', args, io).forEach(function (f) { all = all.concat(lines(f.text)); });
    all.sort(o.n ? function (a, b) { return parseFloat(a) - parseFloat(b); } : undefined);
    if (o.r) all.reverse();
    if (all.length) io.say(all.join('\n'));
  }, { opts: 'rnh' });
  add('uniq', function (args, o, io) {
    var out = [];
    inputs(this, 'uniq', args, io).forEach(function (f) {
      lines(f.text).forEach(function (l) { var last = out[out.length - 1]; if (last && last.l === l) last.n++; else out.push({ l: l, n: 1 }); });
    });
    if (out.length) io.say(out.map(function (e) { return o.c ? ('      ' + e.n).slice(-7) + ' ' + e.l : e.l; }).join('\n'));
  }, { opts: 'c' });

  function walk(sim, path, n, fn) {
    fn(path, n);
    if (n.type === 'd' && sim.can(n, 4)) Object.keys(n.kids).sort().forEach(function (k) { walk(sim, join(path, k), n.kids[k], fn); });
  }
  add('grep', function (args, o, io) {
    var self = this;
    if (!args.length) return io.err('Usage: grep [OPTION]... PATTERNS [FILE]...');
    var re;
    try { re = new RegExp(args[0], o.i ? 'i' : ''); } catch (e) { return io.err('grep: invalid regular expression'); }
    var sources = [], files = args.slice(1);
    if (o.r || o.R) {
      (files.length ? files : ['.']).forEach(function (p) {
        var r = self.look(p);
        if (r.error) return io.err('grep: ' + p + ': ' + r.error);
        walk(self, p, r.node, function (path, n) { if (n.type === 'f' && self.can(n, 4)) { self.seen[self.abs(path)] = true; sources.push({ name: path, text: n.text }); } });
      });
    } else sources = inputs(this, 'grep', files, io);
    var found = false;
    var many = sources.length > 1 || o.r || o.R;
    sources.forEach(function (s) {
      var count = 0, out = [];
      lines(s.text).forEach(function (l, i) {
        if (re.test(l) !== !!o.v) { count++; out.push((many ? s.name + ':' : '') + (o.n ? (i + 1) + ':' : '') + l); }
      });
      if (count) found = true;
      if (o.c) io.say((many ? s.name + ':' : '') + count);
      else if (o.l) { if (count) io.say(s.name); }
      else if (out.length) io.say(out.join('\n'));
    });
    if (!found) io.fail();
  }, { opts: 'invcrRlE', usage: 'grep [OPTION]... PATTERNS [FILE]...', help: '-i ignore case  -n line numbers  -v invert  -c count  -r search folders' });

  add('find', function (args, o, io) {
    var self = this, starts = [], tests = [], i = 0;
    while (i < args.length && args[i][0] !== '-') starts.push(args[i++]);
    if (!starts.length) starts = ['.'];
    var del = false;
    for (; i < args.length; i++) {
      var k = args[i], v = args[i + 1];
      if (k === '-delete') { del = true; continue; }
      if (v === undefined) return io.err("find: missing argument to `" + k + "'");
      i++;
      (function (k, v) {
        if (k === '-name' || k === '-iname') { var re = wild(v); if (k === '-iname') re = new RegExp(re.source, 'i'); tests.push(function (p) { return re.test(base(p)); }); }
        else if (k === '-type') tests.push(function (p, n) { return n.type === (v === 'd' ? 'd' : 'f'); });
        else if (k === '-user') tests.push(function (p, n) { return n.owner === v; });
        else if (k === '-perm') tests.push(function (p, n) { return n.mode === parseInt(v, 8); });
        else if (k === '-size') {
          var m = /^([+-]?)(\d+)([kMG]?)$/.exec(v);
          if (!m) { io.err("find: invalid argument `" + v + "' to `-size'"); return tests.push(function () { return false; }); }
          var b = +m[2] * ({ k: 1024, M: 1048576, G: 1073741824 }[m[3]] || 512);
          tests.push(function (p, n) { var s = sizeOf(n); return n.type === 'f' && (m[1] === '+' ? s > b : m[1] === '-' ? s < b : Math.abs(s - b) < b); });
        } else { io.err("find: unknown predicate `" + k + "'"); tests.push(function () { return false; }); }
      })(k, v);
    }
    starts.forEach(function (s) {
      var r = self.look(s);
      if (r.error) return io.err("find: '" + s + "': " + r.error);
      var hits = [];
      walk(self, s, r.node, function (p, n) { if (tests.every(function (t) { return t(p, n); })) hits.push(p); });
      hits.forEach(function (p) {
        if (!del) return io.say(p);
        var at = self.parentOf(p), n = at.dir && at.dir.kids[at.name];
        if (n && (n.type === 'f' || !Object.keys(n.kids).length)) delete at.dir.kids[at.name];
      });
    });
  }, { raw: true });

  add('echo', function (args, o, io) { io.say((args[0] === '-n' || args[0] === '-e' ? args.slice(1) : args).join(' ').replace(/\\n/g, args[0] === '-e' ? '\n' : '\\n')); }, { raw: true });
  add('tee', function (args, o, io) {
    var self = this, t = io.stdin || '';
    args.forEach(function (p) { var bad = self.write(p, t, o.a); if (bad) io.err('tee: ' + p + ': ' + bad); });
    io.say(t.replace(/\n$/, ''));
  }, { opts: 'a' });
  add('touch', function (args, o, io) {
    var self = this;
    if (!args.length) return io.err(missing('touch'));
    args.forEach(function (p) { if (self.exists(p)) return; var bad = self.write(p, ''); if (bad) io.err("touch: cannot touch '" + p + "': " + bad); });
  });
  add('mkdir', function (args, o, io) {
    var self = this;
    if (!args.length) return io.err(missing('mkdir'));
    args.forEach(function (p) {
      var steps = [p];
      if (o.p) { var parts = self.abs(p).split('/').filter(Boolean); steps = parts.map(function (x, i) { return '/' + parts.slice(0, i + 1).join('/'); }); }
      for (var i = 0; i < steps.length; i++) {
        var at = self.parentOf(steps[i]), head = "mkdir: cannot create directory '" + p + "': ";
        if (at.error) return io.err(head + at.error);
        var old = at.name ? at.dir.kids[at.name] : self.root;
        if (old) { if (o.p && old.type === 'd') continue; return io.err(head + 'File exists'); }
        if (!self.can(at.dir, 2)) return io.err(head + 'Permission denied');
        at.dir.kids[at.name] = mkdirNode(self.user);
        if (o.v) io.say("mkdir: created directory '" + p + "'");
      }
    });
  }, { opts: 'pv', usage: 'mkdir [OPTION]... DIRECTORY...', help: '-p  make parent folders as needed' });
  add('rmdir', function (args, o, io) {
    var self = this;
    if (!args.length) return io.err(missing('rmdir'));
    args.forEach(function (p) {
      var r = self.look(p), head = "rmdir: failed to remove '" + p + "': ";
      if (r.error) return io.err(head + r.error);
      if (r.node.type !== 'd') return io.err(head + 'Not a directory');
      if (Object.keys(r.node.kids).length) return io.err(head + 'Directory not empty');
      if (self.cwd === self.abs(p)) return io.err(head + 'simulator will not remove the folder you are standing in');
      var at = self.parentOf(p); delete at.dir.kids[at.name];
    });
  });
  add('rm', function (args, o, io) {
    var self = this;
    if (!args.length && !o.f) return io.err(missing('rm'));
    args.forEach(function (p) {
      if ((o.r || o.R) && /(^|\/)\.\.?\/?$/.test(p)) return io.err("rm: refusing to remove '.' or '..' directory: skipping '" + p + "'");
      var r = self.look(p);
      if (r.error) { if (!o.f) io.err("rm: cannot remove '" + p + "': " + r.error); return; }
      if (r.node.type === 'd' && !o.r && !o.R) return io.err("rm: cannot remove '" + p + "': Is a directory");
      var a = self.abs(p);
      if (self.cwd === a || self.cwd.indexOf(a + '/') === 0 || a === '/' || a === '/home' || a === HOME) {
        return io.err("rm: simulator blocked removing '" + p + "' (you are inside it). Real Linux might not stop you, so check before you delete.");
      }
      var at = self.parentOf(p);
      if (!self.can(at.dir, 2)) return io.err("rm: cannot remove '" + p + "': Permission denied");
      delete at.dir.kids[at.name];
      if (o.v) io.say("removed '" + p + "'");
    });
  }, { opts: 'rRfv', usage: 'rm [OPTION]... [FILE]...', help: '-r  remove folders and their contents\n-f  ignore missing files' });

  function transfer(sim, name, args, o, io) {
    var move = name === 'mv';
    if (!args.length) return io.err(name + ": missing file operand\nTry '" + name + " --help' for more information.");
    if (args.length === 1) return io.err(name + ": missing destination file operand after '" + args[0] + "'\nTry '" + name + " --help' for more information.");
    var dest = args[args.length - 1], sources = args.slice(0, -1), destIsDir = sim.isDir(dest);
    if (sources.length > 1 && !destIsDir) return io.err(name + ": target '" + dest + "' is not a directory");
    sources.forEach(function (src) {
      var from = sim.look(src);
      if (from.error) return io.err(name + ": cannot stat '" + src + "': " + from.error);
      var n = from.node;
      if (!move && !sim.can(n, 4)) return io.err("cp: cannot open '" + src + "' for reading: Permission denied");
      if (n.type === 'd' && !move && !o.r && !o.R) return io.err("cp: -r not specified; omitting directory '" + src + "'");
      var target = destIsDir ? join(dest, base(sim.abs(src))) : dest;
      var a = sim.abs(src), b = sim.abs(target);
      if (a === b) return io.err(name + ": '" + src + "' and '" + target + "' are the same file");
      if (b.indexOf(a + '/') === 0) return io.err(move ? "mv: cannot move '" + src + "' to a subdirectory of itself, '" + target + "'" : "cp: cannot copy a directory, '" + src + "', into itself, '" + target + "'");
      if (move && (sim.cwd === a || sim.cwd.indexOf(a + '/') === 0)) return io.err("mv: cannot move '" + src + "': simulator will not move the folder you are standing in");
      var to = sim.parentOf(target);
      var verb = move ? "mv: cannot move '" + src + "' to '" + target + "': " : 'cp: cannot create ' + (n.type === 'd' ? 'directory' : 'regular file') + " '" + target + "': ";
      if (to.error) return io.err(verb + to.error);
      if (n.type === 'f' && /\/$/.test(target) && !sim.isDir(target)) return io.err(verb + 'Not a directory');
      var old = to.dir.kids[to.name];
      if (!sim.can(to.dir, 2) || (move && !sim.can(sim.parentOf(src).dir, 2))) return io.err(verb + 'Permission denied');
      if (old && old.type === 'd' && n.type !== 'd') return io.err(name + ": cannot overwrite directory '" + target + "' with non-directory");
      if (old && old.type === 'f' && n.type === 'd') return io.err(name + ": cannot overwrite non-directory '" + target + "' with directory '" + src + "'");
      if (old && old.type === 'd') {
        if (move) { if (Object.keys(old.kids).length) return io.err("mv: cannot overwrite '" + target + "': Directory not empty"); to.dir.kids[to.name] = n; }
        else Object.keys(n.kids).forEach(function (k) { old.kids[k] = clone(n.kids[k], sim.user); });
      } else to.dir.kids[to.name] = move ? n : clone(n, sim.user);
      if (move) { var f = sim.parentOf(src); delete f.dir.kids[f.name]; }
      if (o.v) io.say(move ? "renamed '" + src + "' -> '" + target + "'" : "'" + src + "' -> '" + target + "'");
    });
  }
  add('cp', function (a, o, io) { transfer(this, 'cp', a, o, io); }, { opts: 'rRv', usage: 'cp [OPTION]... SOURCE... DEST', help: '-r  copy folders' });
  add('mv', function (a, o, io) { transfer(this, 'mv', a, o, io); }, { opts: 'vf', usage: 'mv [OPTION]... SOURCE... DEST', help: 'Moves and renames.' });

  add('truncate', function (args, o, io) {
    if (args[0] !== '-s' || args[1] !== '0' || !args[2]) return io.err('truncate: this simulator supports truncate -s 0 FILE');
    var bad = this.write(args[2], '');
    if (bad) io.err("truncate: cannot open '" + args[2] + "' for writing: " + bad);
  }, { raw: true });
  add('chmod', function (args, o, io) {
    var self = this, rec = args[0] === '-R';
    if (rec) args = args.slice(1);
    if (args.length < 2) return io.err(missing('chmod'));
    var spec = args[0];
    function apply(mode, n) {
      if (/^[0-7]{3,4}$/.test(spec)) return parseInt(spec, 8);
      var bad = false;
      spec.split(',').forEach(function (part) {
        var m = /^([ugoa]*)([+=-])([rwx]*)$/.exec(part);
        if (!m) { bad = true; return; }
        var who = m[1] || 'a', bits = 0;
        if (m[3].indexOf('r') >= 0) bits |= 4; if (m[3].indexOf('w') >= 0) bits |= 2; if (m[3].indexOf('x') >= 0) bits |= 1;
        [['u', 6], ['g', 3], ['o', 0]].forEach(function (w) {
          if (who.indexOf(w[0]) < 0 && who.indexOf('a') < 0) return;
          if (m[2] === '+') mode |= bits << w[1];
          else if (m[2] === '-') mode &= ~(bits << w[1]);
          else mode = (mode & ~(7 << w[1])) | (bits << w[1]);
        });
      });
      return bad ? null : mode;
    }
    args.slice(1).forEach(function (p) {
      var r = self.look(p);
      if (r.error) return io.err("chmod: cannot access '" + p + "': " + r.error);
      var each = function (path, n) {
        if (self.user !== 'root' && n.owner !== self.user) return io.err("chmod: changing permissions of '" + path + "': Operation not permitted");
        var m = apply(n.mode, n);
        if (m === null) return io.err("chmod: invalid mode: '" + spec + "'");
        n.mode = m;
      };
      if (rec) walk(self, p, r.node, each); else each(p, r.node);
    });
  }, { raw: true });
  add('chown', function (args, o, io) {
    var self = this, rec = args[0] === '-R';
    if (rec) args = args.slice(1);
    if (args.length < 2) return io.err(missing('chown'));
    var who = args[0].split(':');
    args.slice(1).forEach(function (p) {
      var r = self.look(p);
      if (r.error) return io.err("chown: cannot access '" + p + "': " + r.error);
      if (self.user !== 'root') return io.err("chown: changing ownership of '" + p + "': Operation not permitted");
      var each = function (path, n) { if (who[0]) n.owner = who[0]; if (who[1]) n.group = who[1]; };
      if (rec) walk(self, p, r.node, each); else each(p, r.node);
    });
  }, { raw: true });

  add('sudo', function (args, o, io, res) {
    if (!args.length) return io.err('usage: sudo command');
    var was = this.user; this.user = 'root';
    this.call(args[0], args.slice(1), io, res);
    this.user = was;
  }, { raw: true });
  add('bash', function (args, o, io, res) { if (!args.length) return io.err('bash: give a script name'); this.script(args[0], io, res, false); }, { raw: true });
  add('sh', function (args, o, io, res) { if (!args.length) return io.err('sh: give a script name'); this.script(args[0], io, res, false); }, { raw: true });
  add('nano', function (args, o, io, res) {
    if (!args.length) return io.err('nano: this simulator needs a file name, for example: nano notes.txt');
    var bad = this.edit(args[0], res); if (bad) io.err('nano: ' + bad);
  });
  add('vim', function (args, o, io, res) { if (!args.length) return io.err('vim: give a file name'); var bad = this.edit(args[0], res); if (bad) io.err('vim: ' + bad); });

  add('man', function (args, o, io) {
    if (!args.length) return io.err("What manual page do you want?\nFor example, try 'man man'.");
    var p = args[0], c = own(CMDS, p) ? CMDS[p] : null;
    if (!c && p !== 'man') return io.err('No manual entry for ' + p);
    this.seen['man:' + p] = true;
    io.say('NAME\n    ' + p + '\n\nSYNOPSIS\n    ' + (c ? c.usage : 'man PAGE') + (c && c.help ? '\n\n    ' + c.help.replace(/\n/g, '\n    ') : '') + '\n\n(shortened manual page: a real one is longer, and you press q to leave it)');
  });
  add('help', function (a, o, io) { io.say('Commands: ' + Object.keys(CMDS).filter(function (n) { return n[0] !== '_'; }).sort().join(', ') + '\nTry: man ls   or   ls --help\nEach simulates only the common uses.'); });

  /* ---------- processes, services, disk ---------- */
  add('ps', function (args, o, io) {
    var rows = this.procs.map(function (p) {
      return [p.user || 'root', p.pid, (p.cpu || 0).toFixed(1), (p.mem || 0.1).toFixed(1), p.cmd];
    });
    rows.push(['learner', 4242, '0.0', '0.1', 'ps ' + args.join(' ')]);
    io.say('USER         PID %CPU %MEM COMMAND\n' + rows.map(function (r) { return (r[0] + '          ').slice(0, 10) + ('      ' + r[1]).slice(-6) + ('     ' + r[2]).slice(-5) + ('     ' + r[3]).slice(-5) + ' ' + r[4]; }).join('\n'));
  }, { raw: true });
  add('top', function (args, o, io) {
    var list = this.procs.slice().sort(function (a, b) { return (b.cpu || 0) - (a.cpu || 0); });
    io.say('top - one snapshot (press q to leave the real one)\n  PID USER      %CPU %MEM COMMAND\n' + list.map(function (p) { return ('     ' + p.pid).slice(-5) + ' ' + ((p.user || 'root') + '        ').slice(0, 9) + ' ' + (p.cpu || 0).toFixed(1) + ' ' + (p.mem || 0.1).toFixed(1) + ' ' + p.cmd; }).join('\n'));
  }, { raw: true });
  add('kill', function (args, o, io) {
    var self = this, force = false;
    var ids = args.filter(function (a) { if (/^-(9|KILL|SIGKILL)$/.test(a)) { force = true; return false; } return a[0] !== '-'; });
    if (!ids.length) return io.err('kill: usage: kill [-9] pid');
    ids.forEach(function (id) {
      var p = self.procs.filter(function (x) { return String(x.pid) === id; })[0];
      if (!p) return io.err('bash: kill: (' + id + ') - No such process');
      if ((p.user || 'root') !== self.user && self.user !== 'root') return io.err('bash: kill: (' + id + ') - Operation not permitted');
      if (p.stubborn && !force) return;
      self.procs.splice(self.procs.indexOf(p), 1);
      if (p.service && self.services[p.service]) self.services[p.service].active = false;
    });
  }, { raw: true });
  P.running = function (re) { return this.procs.some(function (p) { return re.test(p.cmd); }); };

  P.serviceError = function (name) {
    var s = this.services[name];
    if (s.conf && s.bad && (this.text(s.conf) || '').indexOf(s.bad) >= 0) return s.error || ('[emerg] unknown directive "' + s.bad + '" in ' + s.conf);
    if (s.needs && !this.exists(s.needs)) return 'open() "' + s.needs + '" failed (2: No such file or directory)';
    if (s.port && this.procs.some(function (p) { return p.port === s.port && p.service !== name; })) return 'bind() to 0.0.0.0:' + s.port + ' failed (98: Address already in use)';
    return null;
  };
  P.active = function (name) { return !!(this.services[name] && this.services[name].active); };
  add('systemctl', function (args, o, io) {
    var words = args.filter(function (a) { return a[0] !== '-'; });
    var verb = words[0], name = (words[1] || '').replace(/\.service$/, ''), s = this.services[name];
    if (args.indexOf('--failed') >= 0 || verb === 'list-units') {
      var all = this.services;
      return io.say(Object.keys(all).map(function (k) { return k + '.service  ' + (all[k].active ? 'active running' : 'failed failed'); }).join('\n') || '0 loaded units listed.');
    }
    if (!verb || !name) return io.err('Usage: systemctl status|start|stop|restart|reload|enable|disable NAME');
    if (!s) return io.err('Unit ' + name + '.service could not be found.');
    if (verb === 'status') {
      io.say((s.active ? '● ' : '× ') + name + '.service - ' + name + '\n     Loaded: loaded (' + (s.enabled ? 'enabled' : 'disabled') + ')\n     Active: ' + (s.active ? 'active (running)' : s.failed ? 'failed (Result: exit-code)' : 'inactive (dead)'));
      if (!s.active) io.fail();
      this.seen['status:' + name] = true;
      return;
    }
    if (verb === 'is-active') return io.say(s.active ? 'active' : 'inactive');
    if (this.user !== 'root') return io.err('Failed to ' + verb + ' ' + name + '.service: Access denied (use sudo)');
    if (verb === 'enable' || verb === 'disable') {
      s.enabled = verb === 'enable';
      if (args.indexOf('--now') < 0) return io.say((s.enabled ? 'Created' : 'Removed') + ' symlink for ' + name + '.service.');
      verb = s.enabled ? 'start' : 'stop';
    }
    var self = this;
    var drop = function () { self.procs = self.procs.filter(function (p) { return p.service !== name; }); };
    if (verb === 'stop') { s.active = false; s.failed = false; return drop(); }
    if (verb === 'start' || verb === 'restart' || verb === 'reload') {
      if (verb === 'start' && s.active) return;
      var bad = this.serviceError(name);
      if (bad) {
        if (verb !== 'reload') { s.active = false; s.failed = true; drop(); }
        (s.log || (s.log = [])).push('Dec 28 09:00:00 ' + this.host + ' ' + name + '[900]: ' + bad);
        return io.err('Job for ' + name + '.service failed because the control process exited with error code.\nSee "systemctl status ' + name + '.service" and "journalctl -xeu ' + name + '.service" for details.');
      }
      drop(); s.active = true; s.failed = false;
      this.procs.push({ pid: 1000 + this.procs.length, cmd: name, port: s.port, service: name });
      return;
    }
    io.err('Unknown command verb ' + verb + '.');
  }, { raw: true });
  add('journalctl', function (args, o, io) {
    var i = args.map(function (a) { return /^-[a-z]*u$/.test(a); }).indexOf(true);
    var name = i >= 0 ? (args[i + 1] || '').replace(/\.service$/, '') : null;
    var all = this.services, out = [];
    Object.keys(all).forEach(function (k) { if (!name || name === k) out = out.concat(all[k].log || []); });
    if (name) this.seen['journal:' + name] = true;
    io.say(out.join('\n') || '-- No entries --');
  }, { raw: true });
  add('nginx', function (args, o, io) {
    if (args[0] !== '-t') return io.err('nginx: this simulator supports nginx -t');
    var s = this.services.nginx;
    if (!s) return io.err('bash: nginx: command not found');
    var bad = s.conf && s.bad && (this.text(s.conf) || '').indexOf(s.bad) >= 0 ? this.serviceError('nginx') : null;
    if (bad) return io.err('nginx: ' + bad + '\nnginx: configuration file ' + s.conf + ' test failed');
    io.say('nginx: configuration file test is successful');
  }, { raw: true });

  add('df', function (args, o, io) {
    var used = this.diskBase + sizeOf(this.root), total = this.diskTotal;
    used = Math.min(used, total);
    var fmt = o.h ? human : function (b) { return String(Math.round(b / 1024)); };
    io.say('Filesystem      Size  Used Avail Use% Mounted on\n/dev/sda1       ' + [fmt(total), fmt(used), fmt(total - used), Math.ceil(used * 100 / total) + '%', '/'].join('  '));
  }, { opts: 'h' });
  P.diskPercent = function () { return Math.min(100, Math.ceil((this.diskBase + sizeOf(this.root)) * 100 / this.diskTotal)); };
  add('du', function (args, o, io) {
    var self = this;
    (args.length ? args : ['.']).forEach(function (p) {
      var r = self.look(p);
      if (r.error) return io.err("du: cannot access '" + p + "': " + r.error);
      var show = function (path, n) { io.say((o.h ? human(sizeOf(n)) : Math.ceil(sizeOf(n) / 1024)) + '\t' + path); };
      if (!o.s && r.node.type === 'd') Object.keys(r.node.kids).sort().forEach(function (k) { if (r.node.kids[k].type === 'd' || o.a) show(join(p, k), r.node.kids[k]); });
      show(p, r.node);
    });
  }, { opts: 'sha' });
  add('free', function (args, o, io) { io.say('               total        used        free\nMem:           7.8Gi       3.1Gi       4.7Gi\nSwap:          2.0Gi          0B       2.0Gi'); }, { raw: true });
  add('uptime', function (args, o, io) {
    var load = this.procs.reduce(function (t, p) { return t + (p.cpu || 0) / 100; }, 0.05).toFixed(2);
    io.say(' 09:00:00 up 12 days,  1 user,  load average: ' + load + ', ' + load + ', ' + load);
  });

  /* ---------- network, ssh, cron ---------- */
  add('ss', function (args, o, io) {
    var rows = this.procs.filter(function (p) { return p.port; }).map(function (p) { return 'LISTEN 0.0.0.0:' + p.port + '  users:(("' + p.cmd.split(' ')[0] + '",pid=' + p.pid + '))'; });
    io.say('State  Local Address:Port  Process\n' + rows.join('\n'));
  }, { raw: true });
  add('ip', function (args, o, io) { io.say('1: lo: <LOOPBACK,UP>\n    inet 127.0.0.1/8 scope host lo\n2: eth0: <BROADCAST,UP>\n    inet 10.0.1.15/24 scope global eth0'); }, { raw: true });
  add('ping', function (args, o, io) {
    var h = args.filter(function (a) { return a[0] !== '-' && !/^\d+$/.test(a); })[0];
    if (!h) return io.err('ping: usage error: Destination address required');
    if (h === 'localhost' || h === '127.0.0.1' || own(this.hosts, h)) return io.say('PING ' + h + ': 3 packets transmitted, 3 received, 0% packet loss');
    io.err('ping: ' + h + ': Name or service not known');
  }, { raw: true });
  add('curl', function (args, o, io) {
    var url = args.filter(function (a) { return a[0] !== '-'; }).pop();
    if (!url) return io.err("curl: try 'curl --help' for more information");
    var m = /^(?:https?:\/\/)?([^/:?]+)(?::(\d+))?([^?]*)(\?.*)?$/.exec(url);
    if (!m) return io.err('curl: (3) URL rejected: Malformed input');
    var host = m[1], port = +(m[2] || 80), self = this;
    if (this.web) { var hit = this.web(host, port, m[3] || '/', m[4] || ''); if (hit !== null) return io.say(hit); }
    var local = host === 'localhost' || host === '127.0.0.1';
    if (!local && !own(this.hosts, host)) return io.err('curl: (6) Could not resolve host: ' + host);
    var up = local ? this.procs.filter(function (p) { return p.port === port; })[0] : (this.hosts[host].ports || []).indexOf(port) >= 0;
    if (!up) return io.err('curl: (7) Failed to connect to ' + host + ' port ' + port + ': Connection refused');
    var s = local && up.service && self.services[up.service];
    this.seen['curl:' + port] = true;
    io.say((s && s.page) || '<h1>OK</h1>');
  }, { raw: true });
  add('ssh-keygen', function (args, o, io) {
    var dir = HOME + '/.ssh';
    if (!this.isDir(dir)) { var d = mkdirNode('learner'); d.mode = 448; this.node(HOME).kids['.ssh'] = d; }
    if (this.exists(dir + '/id_ed25519')) return io.err(dir + '/id_ed25519 already exists.');
    this.write(dir + '/id_ed25519', '-----BEGIN OPENSSH PRIVATE KEY-----\n(simulated)\n');
    this.node(dir + '/id_ed25519').mode = 384;
    this.write(dir + '/id_ed25519.pub', 'ssh-ed25519 AAAAC3Simulated learner@devbox\n');
    io.say('Generating public/private ed25519 key pair.\nYour identification has been saved in ' + dir + '/id_ed25519\nYour public key has been saved in ' + dir + '/id_ed25519.pub');
  }, { raw: true });
  function hostOf(sim, a) { var h = a.indexOf('@') >= 0 ? a.split('@')[1] : a; return own(sim.hosts, h) ? sim.hosts[h] : null; }
  add('ssh-copy-id', function (args, o, io) {
    if (!args.length) return io.err('Usage: ssh-copy-id user@host');
    var h = hostOf(this, args[0]);
    if (!h) return io.err('ssh: Could not resolve hostname ' + args[0] + ': Name or service not known');
    if (!this.exists(HOME + '/.ssh/id_ed25519.pub')) return io.err('/usr/bin/ssh-copy-id: ERROR: No identities found');
    h.key = true;
    io.say('Number of key(s) added: 1');
  }, { raw: true });
  add('ssh', function (args, o, io) {
    if (!args.length) return io.err('usage: ssh user@host [command]');
    var h = hostOf(this, args[0]);
    if (!h) return io.err('ssh: Could not resolve hostname ' + args[0] + ': Name or service not known');
    if (!h.key) return io.err(args[0] + ': Permission denied (publickey).');
    var cmd = args.slice(1).join(' ');
    if (!cmd) return io.say('Connected to ' + args[0] + '. This simulator runs one command at a time: ssh ' + args[0] + ' uptime');
    var reply = h.run && h.run[cmd];
    io.say(reply !== undefined ? reply : 'bash: ' + cmd + ': no output from the simulated server');
  }, { raw: true });
  var CRON = '/var/spool/cron/crontabs/learner';
  add('crontab', function (args, o, io, res) {
    var t = this.text(CRON);
    if (args[0] === '-l') { if (!t) return io.err('no crontab for learner'); return io.say(t.replace(/\n$/, '')); }
    if (args[0] === '-e') {
      if (t === null) { this.put(CRON, mkfile('# minute hour day month weekday command\n', 'learner')); t = this.text(CRON); }
      res.edit = { path: CRON, name: 'your crontab', text: t, root: true };
      return;
    }
    if (args.length === 1) {
      var r = this.read(args[0]);
      if (r.error) return io.err(args[0] + ': ' + r.error);
      this.put(CRON, mkfile(r.text, 'learner'));
      return io.say('crontab: installed');
    }
    io.err('usage: crontab -l | -e | FILE');
  }, { raw: true });
  P.cron = function () { return lines(this.text(CRON) || '').filter(function (l) { return l.trim() && l[0] !== '#'; }); };

  g.Shell = Shell;
})(typeof window !== 'undefined' ? window : globalThis);
