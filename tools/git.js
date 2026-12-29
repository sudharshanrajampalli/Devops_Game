/* Git simulator: commits are full snapshots, enough for everyday commands. */
(function (g) {
  'use strict';
  var Shell = g.Shell, P = Shell.prototype;
  var own = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  var copy = function (o) { return JSON.parse(JSON.stringify(o)); };

  Shell.pack(function (sim) { sim.git = { repos: {}, remotes: {}, n: 0 }; });

  function newId(sim) { sim.git.n++; return ((sim.git.n * 2654435761) >>> 0).toString(16).concat('0000000').slice(0, 7); }

  /* The repository that contains the current folder. */
  P.repo = function (path) {
    var p = this.abs(path || '.');
    while (p) {
      if (own(this.git.repos, p) && this.isDir(p + '/.git')) return this.git.repos[p];
      p = p.slice(0, p.lastIndexOf('/'));
    }
    return null;
  };
  /* Working tree as { relativePath: text }. */
  function tree(sim, r) {
    var out = {}, ignore = (sim.text(r.root + '/.gitignore') || '').split('\n').map(function (l) { return l.trim().replace(/\/$/, ''); }).filter(Boolean);
    var ignored = function (rel) {
      return ignore.some(function (pat) {
        var re = new RegExp('(^|/)' + pat.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*') + '($|/)');
        return re.test(rel);
      });
    };
    (function walk(dir, rel) {
      var n = sim.node(dir);
      if (!n) return;
      Object.keys(n.kids).sort().forEach(function (k) {
        if (k === '.git') return;
        var path = rel + k;
        if (n.kids[k].type === 'd') walk(dir + '/' + k, path + '/');
        else if (!ignored(path) || own(r.index, path)) out[path] = n.kids[k].text;
      });
    })(r.root, '');
    return out;
  }
  function setTree(sim, r, from, to) {
    Object.keys(from).forEach(function (f) {
      if (!own(to, f)) { var at = sim.parentOf(r.root + '/' + f); if (at.dir) delete at.dir.kids[at.name]; }
    });
    Object.keys(to).forEach(function (f) {
      if (from[f] === to[f]) return;
      var parts = f.split('/'), d = r.root;
      for (var i = 0; i < parts.length - 1; i++) { d += '/' + parts[i]; if (!sim.exists(d)) sim.run('mkdir -p ' + d); }
      sim.write(r.root + '/' + f, to[f]);
    });
  }
  function headId(r) { return r.detached || r.branches[r.head] || null; }
  function files(r, id) { return id ? r.commits[id].files : {}; }
  function resolve(r, name) {
    var m = /^(.*?)((?:~\d*|\^)*)$/.exec(name), base = m[1] || 'HEAD', id = null;
    if (base === 'HEAD') id = headId(r);
    else if (own(r.branches, base)) id = r.branches[base];
    else if (own(r.tags, base)) id = r.tags[base];
    else if (own(r.tracking, base)) id = r.tracking[base];
    else if (base.length >= 4) id = Object.keys(r.commits).filter(function (k) { return k.indexOf(base) === 0; })[0] || null;
    (m[2].match(/~\d*|\^/g) || []).forEach(function (step) {
      var n = step === '^' || step === '~' ? 1 : +step.slice(1);
      while (n-- > 0 && id) id = r.commits[id].parents[0] || null;
    });
    return id;
  }
  function ancestors(r, id) {
    var seen = {}, queue = [id], list = [];
    while (queue.length) {
      var c = queue.shift();
      if (!c || seen[c]) continue;
      seen[c] = true; list.push(c);
      queue = queue.concat(r.commits[c].parents);
    }
    return list;
  }
  function changes(a, b) {
    var out = [];
    Object.keys(a).concat(Object.keys(b)).filter(function (f, i, all) { return all.indexOf(f) === i; }).sort().forEach(function (f) {
      if (!own(a, f)) out.push({ f: f, kind: 'new file' });
      else if (!own(b, f)) out.push({ f: f, kind: 'deleted' });
      else if (a[f] !== b[f]) out.push({ f: f, kind: 'modified' });
    });
    return out;
  }
  function diffText(a, b) {
    return changes(a, b).map(function (c) {
      var x = (a[c.f] || '').replace(/\n$/, '').split('\n'), y = (b[c.f] || '').replace(/\n$/, '').split('\n');
      var s = 0; while (s < x.length && s < y.length && x[s] === y[s]) s++;
      var e = 0; while (e < x.length - s && e < y.length - s && x[x.length - 1 - e] === y[y.length - 1 - e]) e++;
      return 'diff --git a/' + c.f + ' b/' + c.f + '\n--- a/' + c.f + '\n+++ b/' + c.f + '\n@@ line ' + (s + 1) + ' @@\n' +
        x.slice(s, x.length - e).filter(function (l) { return own(a, c.f); }).map(function (l) { return '-' + l; })
          .concat(y.slice(s, y.length - e).filter(function () { return own(b, c.f); }).map(function (l) { return '+' + l; })).join('\n');
    }).join('\n');
  }
  function makeCommit(sim, r, msg, snapshot, parents) {
    var id = newId(sim);
    r.commits[id] = { id: id, msg: msg, parents: parents, files: copy(snapshot) };
    if (r.detached) r.detached = id; else r.branches[r.head] = id;
    return id;
  }
  /* Three-way merge of snapshots. Conflicted files get markers. */
  function merge3(base, ours, theirs, label) {
    var out = {}, conflicts = [];
    Object.keys(ours).concat(Object.keys(theirs)).filter(function (f, i, a) { return a.indexOf(f) === i; }).forEach(function (f) {
      var b = base[f], o = ours[f], t = theirs[f], v;
      if (o === t) v = o; else if (o === b) v = t; else if (t === b) v = o;
      else {
        var x = (o || '').replace(/\n$/, '').split('\n'), y = (t || '').replace(/\n$/, '').split('\n');
        var s = 0; while (s < x.length && s < y.length && x[s] === y[s]) s++;
        var e = 0; while (e < x.length - s && e < y.length - s && x[x.length - 1 - e] === y[y.length - 1 - e]) e++;
        v = x.slice(0, s).concat('<<<<<<< HEAD', x.slice(s, x.length - e), '=======', y.slice(s, y.length - e), '>>>>>>> ' + label, x.slice(x.length - e)).join('\n') + '\n';
        conflicts.push(f);
      }
      if (v !== undefined) out[f] = v;
    });
    return { files: out, conflicts: conflicts };
  }
  function doMerge(sim, r, other, label, io) {
    var mine = headId(r);
    if (!mine) { r.branches[r.head] = other; setTree(sim, r, {}, files(r, other)); r.index = copy(files(r, other)); return; }
    if (ancestors(r, mine).indexOf(other) >= 0) return io.say('Already up to date.');
    var theirsBack = ancestors(r, other);
    if (theirsBack.indexOf(mine) >= 0) {
      setTree(sim, r, tree(sim, r), files(r, other)); r.index = copy(files(r, other));
      r.branches[r.head] = other;
      return io.say('Updating ' + mine + '..' + other + '\nFast-forward');
    }
    var base = ancestors(r, mine).filter(function (c) { return theirsBack.indexOf(c) >= 0; })[0];
    var m = merge3(files(r, base), files(r, mine), files(r, other), label);
    setTree(sim, r, tree(sim, r), m.files);
    if (m.conflicts.length) {
      r.merging = { other: other, label: label, conflicts: m.conflicts.slice() };
      r.index = copy(m.files);
      m.conflicts.forEach(function (f) { r.index[f] = files(r, mine)[f]; });
      io.err(m.conflicts.map(function (f) { return 'Auto-merging ' + f + '\nCONFLICT (content): Merge conflict in ' + f; }).join('\n') + '\nAutomatic merge failed; fix conflicts and then commit the result.');
      return;
    }
    r.index = copy(m.files);
    makeCommit(sim, r, "Merge branch '" + label + "'", m.files, [mine, other]);
    io.say("Merge made by the 'ort' strategy.");
  }
  function blank(root) { return { root: root, commits: {}, branches: {}, head: 'main', detached: null, index: {}, tags: {}, stash: [], remotes: {}, tracking: {}, upstream: {}, merging: null, config: {} }; }
  function server(sim, url) { return sim.git.remotes[url] || (sim.git.remotes[url] = { commits: {}, branches: {}, tags: {}, head: 'main' }); }
  function fetch(sim, r, name) {
    var s = server(sim, r.remotes[name]);
    Object.assign(r.commits, copy(s.commits));
    Object.keys(s.branches).forEach(function (b) { r.tracking[name + '/' + b] = s.branches[b]; });
    Object.assign(r.tags, s.tags);
  }

  var SUB = {};
  SUB.init = function (a, io) {
    var dir = a[0] || '.';
    if (a[0] && !this.exists(dir)) this.run('mkdir -p ' + dir);
    var root = this.abs(dir);
    if (this.isDir(root + '/.git')) return io.say('Reinitialized existing Git repository in ' + root + '/.git/');
    this.run('mkdir ' + root + '/.git');
    this.git.repos[root] = blank(root);
    io.say('Initialized empty Git repository in ' + root + '/.git/');
  };
  SUB.clone = function (a, io) {
    var url = a[0];
    if (!url) return io.err('fatal: You must specify a repository to clone.');
    if (!own(this.git.remotes, url)) return io.err("fatal: repository '" + url + "' does not exist");
    var dir = a[1] || url.replace(/\.git$/, '').split(/[\/:]/).pop();
    if (this.exists(dir) && this.list(dir).length) return io.err("fatal: destination path '" + dir + "' already exists and is not an empty directory.");
    SUB.init.call(this, [dir], { say: function () {}, err: io.err });
    var r = this.git.repos[this.abs(dir)], s = server(this, url);
    r.remotes.origin = url; fetch(this, r, 'origin');
    r.head = s.head; r.branches[r.head] = s.branches[r.head]; r.upstream[r.head] = 'origin/' + r.head;
    setTree(this, r, {}, files(r, headId(r))); r.index = copy(files(r, headId(r)));
    io.say("Cloning into '" + dir + "'...\ndone.");
  };
  SUB.status = function (a, io, r) {
    var work = tree(this, r), head = files(r, headId(r)), out = [r.detached ? 'HEAD detached at ' + r.detached : 'On branch ' + r.head];
    var up = r.upstream[r.head];
    if (up && r.tracking[up]) {
      var mine = ancestors(r, headId(r)), theirs = ancestors(r, r.tracking[up]);
      var ahead = mine.filter(function (c) { return theirs.indexOf(c) < 0; }).length, behind = theirs.filter(function (c) { return mine.indexOf(c) < 0; }).length;
      out.push(ahead && behind ? "Your branch and '" + up + "' have diverged." : ahead ? "Your branch is ahead of '" + up + "' by " + ahead + ' commit(s).' : behind ? "Your branch is behind '" + up + "' by " + behind + ' commit(s).' : "Your branch is up to date with '" + up + "'.");
    }
    if (r.merging) out.push(r.merging.conflicts.length ? 'You have unmerged paths.' : 'All conflicts fixed but you are still merging.');
    var unmerged = r.merging ? r.merging.conflicts : [];
    var staged = changes(head, r.index).filter(function (c) { return unmerged.indexOf(c.f) < 0; });
    var unstaged = changes(r.index, work).filter(function (c) { return c.kind !== 'new file' && unmerged.indexOf(c.f) < 0; });
    var untracked = Object.keys(work).filter(function (f) { return !own(r.index, f); });
    var rows = function (list) { return list.map(function (c) { return '\t' + (c.kind + ':   ') + c.f; }).join('\n'); };
    if (staged.length) out.push('Changes to be committed:\n' + rows(staged));
    if (unmerged.length) out.push('Unmerged paths:\n' + unmerged.map(function (f) { return '\tboth modified:   ' + f; }).join('\n'));
    if (unstaged.length) out.push('Changes not staged for commit:\n' + rows(unstaged));
    if (untracked.length) out.push('Untracked files:\n' + untracked.map(function (f) { return '\t' + f; }).join('\n'));
    if (!staged.length && !unstaged.length && !unmerged.length) out.push(untracked.length ? 'nothing added to commit but untracked files present' : 'nothing to commit, working tree clean');
    io.say(out.join('\n'));
  };
  SUB.add = function (a, io, r) {
    var self = this, work = tree(this, r);
    if (!a.length) return io.say('Nothing specified, nothing added.');
    a.forEach(function (p) {
      var all = p === '-A' || p === '.';
      var abs = p === '-A' ? r.root : self.abs(p), rel = abs === r.root ? '' : abs.slice(r.root.length + 1);
      var match = function (f) { return (all && !rel) || f === rel || f.indexOf(rel + '/') === 0 || !rel; };
      var hits = Object.keys(work).concat(Object.keys(r.index)).filter(match);
      if (!hits.length && !all) return io.err("fatal: pathspec '" + p + "' did not match any files");
      hits.forEach(function (f) {
        if (own(work, f)) r.index[f] = work[f]; else delete r.index[f];
        if (r.merging) { var i = r.merging.conflicts.indexOf(f); if (i >= 0) r.merging.conflicts.splice(i, 1); }
      });
    });
  };
  SUB.rm = function (a, io, r) {
    var cached = a.indexOf('--cached') >= 0, self = this;
    a.filter(function (x) { return x[0] !== '-'; }).forEach(function (p) {
      var rel = self.abs(p).slice(r.root.length + 1);
      var hits = Object.keys(r.index).filter(function (f) { return f === rel || f.indexOf(rel + '/') === 0; });
      if (!hits.length) return io.err("fatal: pathspec '" + p + "' did not match any files");
      hits.forEach(function (f) { delete r.index[f]; if (!cached) { var at = self.parentOf(r.root + '/' + f); delete at.dir.kids[at.name]; } io.say("rm '" + f + "'"); });
    });
  };
  SUB.commit = function (a, io, r) {
    var msg = null, amend = a.indexOf('--amend') >= 0;
    for (var i = 0; i < a.length; i++) {
      if (/^-a?m$/.test(a[i])) msg = a[i + 1];
      if (/^-a/.test(a[i])) { var w = tree(this, r); Object.keys(r.index).forEach(function (f) { if (own(w, f)) r.index[f] = w[f]; else delete r.index[f]; }); }
    }
    if (r.merging && r.merging.conflicts.length) return io.err('error: Committing is not possible because you have unmerged files.\nhint: Fix them up in the work tree, and then use git add.');
    if (msg === null && r.merging) msg = "Merge branch '" + r.merging.label + "'";
    if (amend && msg === null) msg = headId(r) && r.commits[headId(r)].msg;
    if (!msg) return io.err('error: this simulator needs a message: git commit -m "what changed"');
    var head = headId(r), changed = changes(files(r, head), r.index);
    if (!changed.length && !r.merging && !amend) return io.err('nothing to commit, working tree clean');
    var parents = amend ? r.commits[head].parents : head ? [head] : [];
    if (r.merging) { parents = [head, r.merging.other]; r.merging = null; }
    var id = makeCommit(this, r, msg, r.index, parents);
    io.say('[' + (r.detached ? 'detached HEAD' : r.head) + ' ' + id + '] ' + msg + '\n ' + changed.length + ' file(s) changed');
  };
  SUB.log = function (a, io, r) {
    var from = a.filter(function (x) { return x[0] !== '-' && !/^\d+$/.test(x); })[0];
    var id = from ? resolve(r, from) : headId(r);
    if (!id) return io.err("fatal: your current branch '" + r.head + "' does not have any commits yet");
    var limit = 50;
    a.forEach(function (x, i) { if (x === '-n') limit = +a[i + 1]; else if (/^-\d+$/.test(x)) limit = +x.slice(1); });
    var labels = function (c) {
      var l = [];
      if (c === headId(r)) l.push(r.detached ? 'HEAD' : 'HEAD -> ' + r.head);
      Object.keys(r.branches).forEach(function (b) { if (r.branches[b] === c && !(b === r.head && !r.detached)) l.push(b); });
      Object.keys(r.tracking).forEach(function (b) { if (r.tracking[b] === c) l.push(b); });
      Object.keys(r.tags).forEach(function (t) { if (r.tags[t] === c) l.push('tag: ' + t); });
      return l.length ? ' (' + l.join(', ') + ')' : '';
    };
    io.say(ancestors(r, id).slice(0, limit).map(function (c) {
      return a.indexOf('--oneline') >= 0 ? c + labels(c) + ' ' + r.commits[c].msg : 'commit ' + c + labels(c) + '\nAuthor: learner <learner@kite.example>\n\n    ' + r.commits[c].msg + '\n';
    }).join('\n'));
  };
  SUB.show = function (a, io, r) {
    var id = resolve(r, a[0] || 'HEAD');
    if (!id) return io.err("fatal: ambiguous argument '" + a[0] + "': unknown revision or path not in the working tree.");
    var c = r.commits[id];
    io.say('commit ' + id + '\n\n    ' + c.msg + '\n\n' + diffText(files(r, c.parents[0]), c.files));
  };
  SUB.diff = function (a, io, r) {
    var staged = a.indexOf('--staged') >= 0 || a.indexOf('--cached') >= 0;
    var work = tree(this, r);
    Object.keys(work).forEach(function (f) { if (!own(r.index, f)) delete work[f]; });
    var t = staged ? diffText(files(r, headId(r)), r.index) : diffText(r.index, work);
    if (t) io.say(t);
  };
  SUB.branch = function (a, io, r) {
    if (!a.length || a[0] === '-a' || a[0] === '-v') {
      var list = Object.keys(r.branches).sort().map(function (b) { return (b === r.head && !r.detached ? '* ' : '  ') + b; });
      if (a[0] === '-a') list = list.concat(Object.keys(r.tracking).map(function (b) { return '  remotes/' + b; }));
      return io.say(list.join('\n'));
    }
    if (a[0] === '-d' || a[0] === '-D') {
      var b = a[1];
      if (!own(r.branches, b)) return io.err("error: branch '" + b + "' not found");
      if (b === r.head) return io.err("error: cannot delete branch '" + b + "' checked out at '" + r.root + "'");
      if (a[0] === '-d' && ancestors(r, headId(r)).indexOf(r.branches[b]) < 0) return io.err("error: the branch '" + b + "' is not fully merged");
      delete r.branches[b]; return io.say('Deleted branch ' + b + '.');
    }
    if (!headId(r)) return io.err("fatal: not a valid object name: '" + r.head + "'");
    if (own(r.branches, a[0])) return io.err("fatal: a branch named '" + a[0] + "' already exists");
    r.branches[a[0]] = a[1] ? resolve(r, a[1]) : headId(r);
  };
  function switchTo(sim, r, id, io) {
    var work = tree(sim, r), head = files(r, headId(r)), target = files(r, id);
    var blocked = changes(head, work).filter(function (c) { return own(r.index, c.f) && target[c.f] !== head[c.f]; });
    if (blocked.length) { io.err('error: Your local changes to the following files would be overwritten by checkout:\n\t' + blocked.map(function (c) { return c.f; }).join('\n\t') + '\nPlease commit your changes or stash them before you switch branches.\nAborting'); return false; }
    var next = copy(work);
    changes(head, target).forEach(function (c) { if (own(target, c.f)) next[c.f] = target[c.f]; else delete next[c.f]; });
    setTree(sim, r, work, next); r.index = copy(target);
    return true;
  }
  SUB.switch = function (a, io, r) {
    var create = a[0] === '-c' || a[0] === '-b', name = create ? a[1] : a[0];
    if (!name) return io.err('fatal: missing branch or commit argument');
    if (create) {
      if (own(r.branches, name)) return io.err("fatal: a branch named '" + name + "' already exists");
      var from = a[2] ? resolve(r, a[2]) : headId(r);
      if (from && !switchTo(this, r, from, io)) return;
      if (from) r.branches[name] = from;
      r.head = name; r.detached = null;
      return io.say("Switched to a new branch '" + name + "'");
    }
    if (!own(r.branches, name) && own(r.tracking, 'origin/' + name)) { r.branches[name] = r.tracking['origin/' + name]; r.upstream[name] = 'origin/' + name; }
    if (!own(r.branches, name)) return io.err('fatal: invalid reference: ' + name);
    if (name === r.head && !r.detached) return io.say("Already on '" + name + "'");
    if (!switchTo(this, r, r.branches[name], io)) return;
    r.head = name; r.detached = null;
    io.say("Switched to branch '" + name + "'");
  };
  SUB.checkout = function (a, io, r) {
    if (a[0] === '--') return SUB.restore.call(this, a.slice(1), io, r);
    if (a[0] === '-b' || own(r.branches, a[0]) || own(r.tracking, 'origin/' + a[0])) return SUB.switch.call(this, a, io, r);
    var id = resolve(r, a[0] || '');
    if (id) {
      if (!switchTo(this, r, id, io)) return;
      r.detached = id; return io.say("Note: switching to '" + a[0] + "'.\nYou are in 'detached HEAD' state.");
    }
    SUB.restore.call(this, a, io, r);
  };
  SUB.restore = function (a, io, r) {
    var self = this, staged = a.indexOf('--staged') >= 0, source = null;
    a = a.filter(function (x) { if (x.indexOf('--source=') === 0) { source = x.slice(9); return false; } return x !== '--staged' && x !== '--'; });
    if (!a.length) return io.err('fatal: you must specify path(s) to restore');
    var from = source ? files(r, resolve(r, source)) : staged ? files(r, headId(r)) : r.index;
    a.forEach(function (p) {
      var rel = self.abs(p).slice(r.root.length + 1);
      var hits = Object.keys(from).concat(Object.keys(r.index)).filter(function (f, i, all) { return (p === '.' && !rel) || f === rel || f.indexOf(rel + '/') === 0 || !rel; });
      if (!hits.length) return io.err("error: pathspec '" + p + "' did not match any file(s) known to git");
      hits.forEach(function (f) {
        if (staged) { if (own(from, f)) r.index[f] = from[f]; else delete r.index[f]; }
        else if (own(from, f)) { var old = {}; var now = {}; now[f] = from[f]; setTree(self, r, old, now); }
      });
    });
  };
  SUB.merge = function (a, io, r) {
    if (a[0] === '--abort') {
      if (!r.merging) return io.err('fatal: There is no merge to abort (MERGE_HEAD missing).');
      setTree(this, r, tree(this, r), files(r, headId(r))); r.index = copy(files(r, headId(r))); r.merging = null; return;
    }
    var name = a.filter(function (x) { return x[0] !== '-'; })[0];
    var id = name && resolve(r, name);
    if (!id) return io.err('merge: ' + name + ' - not something we can merge');
    doMerge(this, r, id, name, io);
  };
  SUB.reset = function (a, io, r) {
    var mode = 'mixed';
    a = a.filter(function (x) { if (/^--(hard|soft|mixed)$/.test(x)) { mode = x.slice(2); return false; } return true; });
    var id = resolve(r, a[0] || 'HEAD');
    if (!id) {
      var self = this, head = files(r, headId(r));
      return a.forEach(function (p) {
        var rel = self.abs(p).slice(r.root.length + 1);
        if (!own(head, rel) && !own(r.index, rel)) return io.err("fatal: ambiguous argument '" + p + "': unknown revision or path not in the working tree.");
        if (own(head, rel)) r.index[rel] = head[rel]; else delete r.index[rel];
      });
    }
    var work = tree(this, r);
    if (mode === 'hard') {
      var tracked = {};
      Object.keys(work).forEach(function (f) { if (own(r.index, f)) tracked[f] = work[f]; });
      setTree(this, r, tracked, files(r, id));
      Object.keys(files(r, id)).forEach(function (f) { var o = {}; o[f] = files(r, id)[f]; setTree(this, r, {}, o); }, this);
    }
    if (mode !== 'soft') r.index = copy(files(r, id));
    if (r.detached) r.detached = id; else r.branches[r.head] = id;
    r.merging = null;
    if (mode === 'hard') io.say('HEAD is now at ' + id + ' ' + r.commits[id].msg);
  };
  SUB.revert = function (a, io, r) {
    var name = a.filter(function (x) { return x[0] !== '-'; })[0], id = name && resolve(r, name);
    if (!id) return io.err("fatal: bad revision '" + name + "'");
    var c = r.commits[id], m = merge3(c.files, files(r, headId(r)), files(r, c.parents[0]), 'parent of ' + id);
    if (m.conflicts.length) return io.err('error: could not revert ' + id + '... ' + c.msg + '\nThis simulator does not resolve revert conflicts. Revert newer commits first.');
    setTree(this, r, tree(this, r), m.files); r.index = copy(m.files);
    var nid = makeCommit(this, r, 'Revert "' + c.msg + '"', m.files, [headId(r)]);
    io.say('[' + r.head + ' ' + nid + '] Revert "' + c.msg + '"');
  };
  SUB['cherry-pick'] = function (a, io, r) {
    var name = a.filter(function (x) { return x[0] !== '-'; })[0], id = name && resolve(r, name);
    if (!id) return io.err("fatal: bad revision '" + name + "'");
    var c = r.commits[id], m = merge3(files(r, c.parents[0]), files(r, headId(r)), c.files, id);
    if (m.conflicts.length) return io.err('error: could not apply ' + id + '... ' + c.msg + '\nThis simulator does not resolve cherry-pick conflicts.');
    setTree(this, r, tree(this, r), m.files); r.index = copy(m.files);
    var nid = makeCommit(this, r, c.msg, m.files, [headId(r)]);
    io.say('[' + r.head + ' ' + nid + '] ' + c.msg);
  };
  SUB.stash = function (a, io, r) {
    var work = tree(this, r), head = files(r, headId(r));
    if (a[0] === 'list') return io.say(r.stash.map(function (s, i) { return 'stash@{' + i + '}: WIP on ' + s.on; }).join('\n'));
    if (a[0] === 'pop' || a[0] === 'apply') {
      var s = r.stash[0];
      if (!s) return io.err('No stash entries found.');
      var m = merge3(s.base, work, s.files, 'Stashed changes');
      setTree(this, r, work, m.files);
      if (a[0] === 'pop' && !m.conflicts.length) r.stash.shift();
      return io.say(m.conflicts.length ? 'CONFLICT (content): Merge conflict in ' + m.conflicts.join(', ') : 'Restored your changes.');
    }
    var dirty = changes(head, work).filter(function (c) { return own(r.index, c.f); });
    if (!dirty.length) return io.say('No local changes to save');
    var saved = copy(head), next = copy(work);
    dirty.forEach(function (c) { if (own(work, c.f)) saved[c.f] = work[c.f]; else delete saved[c.f]; if (own(head, c.f)) next[c.f] = head[c.f]; else delete next[c.f]; });
    r.stash.unshift({ on: r.head, base: copy(head), files: saved });
    setTree(this, r, work, next); r.index = copy(head);
    io.say('Saved working directory and index state WIP on ' + r.head);
  };
  SUB.tag = function (a, io, r) {
    if (!a.length) return io.say(Object.keys(r.tags).sort().join('\n'));
    var name = a[0] === '-a' ? a[1] : a[0];
    if (own(r.tags, name)) return io.err("fatal: tag '" + name + "' already exists");
    if (!headId(r)) return io.err('fatal: Failed to resolve HEAD as a valid ref.');
    r.tags[name] = headId(r);
  };
  SUB.remote = function (a, io, r) {
    if (a[0] === 'add') {
      if (own(r.remotes, a[1])) return io.err('error: remote ' + a[1] + ' already exists.');
      r.remotes[a[1]] = a[2]; return;
    }
    io.say(Object.keys(r.remotes).map(function (n) { return a[0] === '-v' ? n + '\t' + r.remotes[n] + ' (fetch)\n' + n + '\t' + r.remotes[n] + ' (push)' : n; }).join('\n'));
  };
  SUB.fetch = function (a, io, r) { if (!r.remotes.origin) return io.err("fatal: 'origin' does not appear to be a git repository"); fetch(this, r, 'origin'); };
  SUB.push = function (a, io, r) {
    var tags = a.indexOf('--tags') >= 0, up = a.indexOf('-u') >= 0 || a.indexOf('--set-upstream') >= 0, force = a.indexOf('--force') >= 0 || a.indexOf('-f') >= 0;
    var rest = a.filter(function (x) { return x[0] !== '-'; }), name = rest[0] || 'origin', ref = rest[1];
    if (!r.remotes[name]) return io.err("fatal: '" + name + "' does not appear to be a git repository");
    var s = server(this, r.remotes[name]);
    Object.assign(s.commits, copy(r.commits));
    if (tags) { Object.assign(s.tags, r.tags); if (!ref) return io.say('To ' + r.remotes[name] + '\n * [new tag]'); }
    if (ref && own(r.tags, ref)) { s.tags[ref] = r.tags[ref]; io.say('To ' + r.remotes[name] + '\n * [new tag]         ' + ref + ' -> ' + ref); if (this.onPush) this.onPush(ref, io); return; }
    if (!ref) {
      if (!r.upstream[r.head] && !up) return io.err('fatal: The current branch ' + r.head + ' has no upstream branch.\nTo push the current branch and set the remote as upstream, use\n\n    git push --set-upstream origin ' + r.head);
      ref = r.head;
    }
    if (!own(r.branches, ref)) return io.err('error: src refspec ' + ref + ' does not match any');
    var old = s.branches[ref], id = r.branches[ref];
    if (old && !force && ancestors(r, id).indexOf(old) < 0) return io.err(' ! [rejected]        ' + ref + ' -> ' + ref + " (fetch first)\nerror: failed to push some refs to '" + r.remotes[name] + "'\nhint: Updates were rejected because the remote contains work that you do not have locally.");
    s.branches[ref] = id; r.tracking[name + '/' + ref] = id;
    if (up) r.upstream[ref] = name + '/' + ref;
    io.say(old === id ? 'Everything up-to-date' : 'To ' + r.remotes[name] + '\n   ' + (old || '[new branch]') + '..' + id + '  ' + ref + ' -> ' + ref);
    if (old !== id && this.onPush) this.onPush(ref, io);
  };
  SUB.pull = function (a, io, r) {
    var up = r.upstream[r.head];
    if (!r.remotes.origin || !up) return io.err('There is no tracking information for the current branch.');
    fetch(this, r, 'origin');
    doMerge(this, r, r.tracking[up], up, io);
  };
  SUB.config = function (a, io, r) {
    var p = a.filter(function (x) { return x[0] !== '-'; });
    if (p.length > 1) r.config[p[0]] = p[1]; else if (p.length) io.say(r.config[p[0]] || '');
  };

  Shell.add('git', function (args, o, io) {
    var verb = args[0], rest = args.slice(1);
    if (!verb || verb === '--help') return io.say('usage: git <command>\n  ' + Object.keys(SUB).join(' '));
    if (!own(SUB, verb)) return io.err("git: '" + verb + "' is not a git command. See 'git --help'.");
    var r = this.repo();
    if (!r && verb !== 'init' && verb !== 'clone') return io.err('fatal: not a git repository (or any of the parent directories): .git');
    SUB[verb].call(this, rest, io, r);
  }, { raw: true, usage: 'git <command> [options]' });

  /* Setup only: a teammate pushes a change to the server. */
  Shell.add('_teammate', function (a) {
    var s = server(this, a[0]), branch = a[1], tip = s.branches[branch] || s.branches[s.head];
    var snap = copy(s.commits[tip].files), id = newId(this);
    snap[a[2]] = a[3].replace(/\\n/g, '\n') + '\n';
    s.commits[id] = { id: id, msg: a[4], parents: [tip], files: snap };
    s.branches[branch] = id;
  }, { raw: true });

  /* Checks used by goals. */
  P.commits = function (path, branch) {
    var r = this.repo(path);
    if (!r) return [];
    var id = branch ? r.branches[branch] : headId(r);
    return id ? ancestors(r, id).map(function (c) { return r.commits[c]; }) : [];
  };
  P.committed = function (path, file, branch) { var c = this.commits(path, branch)[0]; return c ? c.files[file] : undefined; };
  P.pushed = function (url, branch) { var s = this.git.remotes[url]; return s && s.branches[branch] ? s.commits[s.branches[branch]] : null; };
  P.isClean = function (path) {
    var r = this.repo(path);
    if (!r) return false;
    var head = files(r, headId(r));
    return !r.merging && !changes(head, r.index).length && !changes(r.index, tree(this, r)).length;
  };
})(typeof window !== 'undefined' ? window : globalThis);
