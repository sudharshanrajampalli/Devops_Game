/* A pretend Ansible: an inventory, ad-hoc commands and playbooks acting on pretend servers. */
(function (g) {
  'use strict';
  var Shell = g.Shell, P = Shell.prototype;
  var PACKAGES = ['nginx', 'apache2', 'git', 'curl', 'htop', 'postgresql', 'redis-server', 'nodejs', 'python3', 'docker.io', 'ufw', 'fail2ban', 'chrony', 'unzip'];
  var SERVICES = { nginx: 'nginx', apache2: 'apache2', postgresql: 'postgresql', 'redis-server': 'redis-server', 'docker.io': 'docker', fail2ban: 'fail2ban', chrony: 'chrony', ufw: 'ufw' };
  var MODULES = { ping: 'Check that a host answers and can run Ansible.', apt: 'Install or remove packages. name, state=present|absent|latest, update_cache.', service: 'Start, stop or restart a service. name, state=started|stopped|restarted, enabled.',
    copy: 'Put a file on the host. src or content, dest, mode, owner.', template: 'Like copy, but fills {{ variables }} in the file first. src, dest.', file: 'Make or remove files and folders. path, state=directory|touch|absent, mode.',
    user: 'Manage users. name, state=present|absent, groups.', lineinfile: 'Make sure one line is in a file. path, line, regexp.', debug: 'Print a message or a variable. msg or var.', command: 'Run a command on the host.', shell: 'Like command, through a shell.', setup: 'Collect facts about a host.' };

  var copy = function (x) { return JSON.parse(JSON.stringify(x)); };
  var own = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };

  Shell.pack(function (sim, setup) {
    var a = setup.ansible || {};
    sim.ans = { given: copy(a.hosts || {}), hosts: {}, runs: [], last: null };
  });

  /* The state of one server, made the first time it is used. */
  P.ahost = function (name) {
    var h = this.ans.hosts[name];
    if (h) return h;
    var given = own(this.ans.given, name) ? this.ans.given[name] : {};
    h = this.ans.hosts[name] = { down: !!given.down, ip: given.ip || null, packages: {}, services: {}, files: Object.assign({}, given.files || {}), modes: Object.assign({}, given.modes || {}), users: {} };
    (given.packages || []).forEach(function (p) { h.packages[p] = true; if (SERVICES[p]) h.services[SERVICES[p]] = { running: true, enabled: true }; });
    Object.keys(given.services || {}).forEach(function (s) { h.services[s] = Object.assign({ running: false, enabled: false }, given.services[s]); });
    (given.users || []).forEach(function (u) { h.users[u] = true; });
    return h;
  };

  /* ---------- inventory ---------- */
  function inventory(sim, file) {
    var r = sim.read(file);
    if (r.error) return { error: '[WARNING]: Unable to parse ' + file + ': ' + r.error };
    var groups = { all: [] }, vars = {}, group = 'ungrouped', kind = 'hosts', bad = null;
    r.text.split('\n').forEach(function (raw, i) {
      var line = raw.replace(/[#;].*$/, '').trim(), m;
      if (!line || bad) return;
      if ((m = /^\[([\w-]+)(?::(children|vars))?\]$/.exec(line))) { group = m[1]; kind = m[2] || 'hosts'; groups[group] = groups[group] || []; return; }
      if (line.charAt(0) === '[') { bad = '[WARNING]: ' + file + ' line ' + (i + 1) + ': invalid section ' + line; return; }
      if (kind === 'children') { (groups[line] || []).forEach(function (h) { if (groups[group].indexOf(h) < 0) groups[group].push(h); }); return; }
      if (kind === 'vars') { var kv = line.split('='); (vars['group:' + group] = vars['group:' + group] || {})[kv[0].trim()] = kv.slice(1).join('=').trim(); return; }
      var parts = line.split(/\s+/), name = parts[0];
      parts.slice(1).forEach(function (p) { var e = p.split('='); (vars[name] = vars[name] || {})[e[0]] = e.slice(1).join('='); });
      groups[group] = groups[group] || [];
      if (groups[group].indexOf(name) < 0) groups[group].push(name);
      if (groups.all.indexOf(name) < 0) groups.all.push(name);
    });
    return bad ? { error: bad } : { groups: groups, vars: vars };
  }
  /* The inventory in the current folder, for the pictures and the goals. */
  P.ainventory = function (file) {
    var f = file || ['inventory.ini', 'inventory', 'hosts.ini'].filter(function (n) { return this.isFile(n); }, this)[0];
    return f ? inventory(this, f) : { error: 'no inventory' };
  };
  function match(inv, pattern) {
    var out = [];
    String(pattern).split(/[:,]/).forEach(function (p) {
      var not = p.charAt(0) === '!'; if (not) p = p.slice(1);
      var list = own(inv.groups, p) ? inv.groups[p] : inv.groups.all.filter(function (h) { return p.indexOf('*') >= 0 ? new RegExp('^' + p.replace(/\*/g, '.*') + '$').test(h) : h === p; });
      if (not) out = out.filter(function (h) { return list.indexOf(h) < 0; });
      else list.forEach(function (h) { if (out.indexOf(h) < 0) out.push(h); });
    });
    return out;
  }
  function reachable(sim, inv, name) {
    var h = sim.ahost(name), ip = (inv.vars[name] || {}).ansible_host;
    return !h.down && !(h.ip && ip && h.ip !== ip);
  }

  /* ---------- variables ---------- */
  function yaml(sim, path) {
    var r = sim.read(path);
    if (r.error) return { error: path + ': ' + r.error };
    var text = r.text;
    if (text.indexOf('$ANSIBLE_VAULT') === 0) {
      if (!sim.ans.pass) return { error: 'Attempting to decrypt but no vault secrets found' };
      var plain = open(text, sim.ans.pass);
      if (plain === null) return { error: 'Decryption failed (no vault secrets were found that could decrypt)' };
      text = plain;
    }
    try { return { doc: g.jsyaml.load(text) }; }
    catch (e) { return { error: 'Syntax Error while loading YAML: ' + (e.reason || e.message) + (e.mark ? ' (line ' + (e.mark.line + 1) + ')' : '') }; }
  }
  function variables(sim, inv, base, host, extra) {
    var v = { inventory_hostname: host, ansible_hostname: host, ansible_distribution: 'Ubuntu', ansible_os_family: 'Debian', groups: inv.groups };
    var mine = Object.keys(inv.groups).filter(function (n) { return inv.groups[n].indexOf(host) >= 0; });
    var files = [['all', 'group_vars/all.yml']].concat(mine.filter(function (n) { return n !== 'all'; }).map(function (n) { return [n, 'group_vars/' + n + '.yml']; }), [[null, 'host_vars/' + host + '.yml']]);
    Object.assign(v, base);
    mine.forEach(function (n) { Object.assign(v, inv.vars['group:' + n] || {}); });
    var error = null;
    files.forEach(function (f) {
      if (!sim.isFile(f[1])) return;
      var y = yaml(sim, f[1]);
      if (y.error) error = y.error; else Object.assign(v, y.doc || {});
    });
    Object.assign(v, inv.vars[host] || {}, extra || {});
    return { v: v, error: error };
  }
  function lookup(v, path) {
    var at = v;
    String(path).replace(/\[['"]?([\w-]+)['"]?\]/g, '.$1').split('.').forEach(function (k) { at = at === undefined || at === null ? undefined : at[k]; });
    return at;
  }
  function render(text, v, missing) {
    return String(text).replace(/\{\{\s*([^}|]+?)\s*(?:\|\s*default\(\s*'?([^')]*)'?\s*\))?\s*\}\}/g, function (all, name, fallback) {
      var value = lookup(v, name);
      if (value === undefined && fallback !== undefined) return fallback;
      if (value === undefined) { missing.push(name); return all; }
      return typeof value === 'object' ? JSON.stringify(value) : render(value, v, missing);
    });
  }
  function fill(value, v, missing) {
    if (typeof value === 'string') return render(value, v, missing);
    if (Array.isArray(value)) return value.map(function (x) { return fill(x, v, missing); });
    if (value && typeof value === 'object') { var out = {}; Object.keys(value).forEach(function (k) { out[k] = fill(value[k], v, missing); }); return out; }
    return value;
  }
  function truth(expr, v) {
    var e = String(expr).trim();
    if (e.indexOf(' and ') >= 0) return e.split(' and ').every(function (x) { return truth(x, v); });
    if (e.indexOf(' or ') >= 0) return e.split(' or ').some(function (x) { return truth(x, v); });
    if (e.indexOf('not ') === 0) return !truth(e.slice(4), v);
    var val = function (s) { s = s.trim(); var q = /^(['"])(.*)\1$/.exec(s); return q ? q[2] : s === 'true' || s === 'True' ? true : s === 'false' || s === 'False' ? false : !isNaN(Number(s)) ? Number(s) : lookup(v, s); };
    var m = /^(.+?)\s*(==|!=)\s*(.+)$/.exec(e);
    if (m) return (String(val(m[1])) === String(val(m[3]))) === (m[2] === '==');
    if ((m = /^(.+?)\s+(not in|in)\s+(.+)$/.exec(e))) return ([].concat(val(m[3]) || []).indexOf(val(m[1])) >= 0) === (m[2] === 'in');
    if ((m = /^(.+?)\s+is\s+(not\s+)?defined$/.exec(e))) return (lookup(v, m[1]) !== undefined) !== !!m[2];
    var x = val(e);
    return !!x && x !== 'false' && x !== 'no';
  }

  /* ---------- modules ---------- */
  function kv(text) {
    var out = {}, re = /(\w+)=("[^"]*"|'[^']*'|\{\{.*?\}\}|\S+)/g, m;
    while ((m = re.exec(text))) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
    return out;
  }
  var yes = function (x) { return x === true || x === 'yes' || x === 'true' || x === 'True'; };
  /* Runs one module on one host. Returns { changed, failed, msg, out }. */
  function act(sim, name, mod, args, become, check, base) {
    var h = sim.ahost(name), free = typeof args === 'string' ? args : null;
    var a = free !== null && mod !== 'command' && mod !== 'shell' ? kv(free) : args || {};
    var fail = function (msg) { return { failed: true, msg: msg }; };
    var done = function (changed, change, out) { if (changed && !check && change) change(); return { changed: changed, out: out }; };
    var need = function (k) { return a[k] === undefined || a[k] === '' ? 'missing required arguments: ' + k : null; };
    var root = function () { return become ? null : fail('Permission denied. Are you root? Use become: true (or -b).'); };
    var system = function (path) { return /^\/(etc|var|usr|opt|root)\b/.test(path) && !become ? fail('Destination ' + path + ' not writable. Use become: true (or -b).') : null; };

    if (mod === 'ping') return { out: 'pong' };
    if (mod === 'setup') return { out: 'ansible_hostname: ' + name + ', ansible_distribution: Ubuntu, ansible_memtotal_mb: 4096, ansible_processor_vcpus: 2' };
    if (mod === 'debug') return { out: a.var !== undefined ? String(a.var) + ': ' + JSON.stringify(a.value) : 'msg: ' + (a.msg === undefined ? 'Hello world!' : a.msg) };
    if (mod === 'apt' || mod === 'package' || mod === 'yum') {
      if (need('name')) return fail(need('name'));
      if (mod === 'yum') return fail('This server runs Ubuntu: use the apt or package module, not yum.');
      var names = [].concat(a.name), state = a.state || 'present', unknown = names.filter(function (p) { return PACKAGES.indexOf(p) < 0; })[0];
      if (unknown) return fail("No package matching '" + unknown + "' is available");
      if (['present', 'installed', 'latest', 'absent', 'removed'].indexOf(state) < 0) return fail('value of state must be one of: present, absent, latest');
      var gone = state === 'absent' || state === 'removed', todo = names.filter(function (p) { return !!h.packages[p] === gone; });
      if (todo.length && root()) return root();
      return done(todo.length > 0, function () {
        todo.forEach(function (p) {
          var s = SERVICES[p];
          if (gone) { delete h.packages[p]; if (s) delete h.services[s]; } else { h.packages[p] = true; if (s && !h.services[s]) h.services[s] = { running: false, enabled: false }; }
        });
      });
    }
    if (mod === 'service' || mod === 'systemd') {
      if (need('name')) return fail(need('name'));
      var s = h.services[a.name];
      if (!s) return fail('Could not find the requested service ' + a.name + ': host');
      var want = a.state, starts = want === 'started' && !s.running || want === 'restarted' || want === 'reloaded';
      if (want && ['started', 'stopped', 'restarted', 'reloaded'].indexOf(want) < 0) return fail('value of state must be one of: started, stopped, restarted, reloaded');
      var changes = starts || want === 'stopped' && s.running || a.enabled !== undefined && yes(a.enabled) !== s.enabled;
      if (changes && root()) return root();
      if (starts && s.bad && (h.files[s.conf] || '').indexOf(s.bad) >= 0) return fail('Unable to start service ' + a.name + ': ' + s.conf + " has an unknown directive '" + s.bad + "'");
      return done(changes, function () { if (starts) s.running = true; if (want === 'stopped') s.running = false; if (a.enabled !== undefined) s.enabled = yes(a.enabled); });
    }
    if (mod === 'copy' || mod === 'template') {
      if (need('dest')) return fail(need('dest'));
      var text = a.content;
      if (a.src !== undefined) {
        var tries = [a.src, base + a.src, base + (mod === 'copy' ? 'files/' : 'templates/') + a.src, (mod === 'copy' ? 'files/' : 'templates/') + a.src];
        var src = tries.filter(function (p) { return sim.isFile(p); })[0];
        if (!src) return fail("Could not find or access '" + a.src + "'");
        text = sim.text(src);
        if (mod === 'template') {
          var missing = [];
          text = render(text, a.__vars || {}, missing);
          if (missing.length) return fail("AnsibleUndefinedVariable: '" + missing[0] + "' is undefined");
        }
      }
      if (text === undefined) return fail('src (or content) is required');
      var dest = /\/$/.test(a.dest) && a.src ? a.dest + a.src.split('/').pop().replace(/\.j2$/, '') : a.dest;
      var differs = h.files[dest] !== String(text) || a.mode !== undefined && h.modes[dest] !== String(a.mode);
      if (differs && system(dest)) return system(dest);
      return done(differs, function () { h.files[dest] = String(text); if (a.mode !== undefined) h.modes[dest] = String(a.mode); });
    }
    if (mod === 'file') {
      var path = a.path || a.dest, st = a.state || 'file';
      if (!path) return fail('missing required arguments: path');
      var exists = own(h.files, path);
      var diff = st === 'absent' ? exists : (st === 'directory' || st === 'touch') && !exists || a.mode !== undefined && h.modes[path] !== String(a.mode);
      if (st === 'file' && !exists) return fail('file (' + path + ') is absent, cannot continue');
      if (diff && system(path)) return system(path);
      return done(!!diff, function () { if (st === 'absent') { delete h.files[path]; delete h.modes[path]; return; } if (!exists) h.files[path] = st === 'directory' ? '<dir>' : ''; if (a.mode !== undefined) h.modes[path] = String(a.mode); });
    }
    if (mod === 'lineinfile') {
      var file = a.path || a.dest;
      if (!file || a.line === undefined) return fail('missing required arguments: path, line');
      var rows = (h.files[file] || '').split('\n').filter(function (x) { return x !== ''; });
      if (rows.indexOf(a.line) >= 0) return done(false);
      if (system(file)) return system(file);
      return done(true, function () {
        var at = -1;
        if (a.regexp) { var re = new RegExp(a.regexp); rows.forEach(function (x, i) { if (re.test(x)) at = i; }); }
        if (at >= 0) rows[at] = a.line; else rows.push(a.line);
        h.files[file] = rows.join('\n') + '\n';
      });
    }
    if (mod === 'user') {
      if (need('name')) return fail(need('name'));
      var out = a.state === 'absent', change = !!h.users[a.name] === out;
      if (change && root()) return root();
      return done(change, function () { if (out) delete h.users[a.name]; else h.users[a.name] = true; });
    }
    if (mod === 'command' || mod === 'shell') {
      var cmd = (free !== null ? free : a.cmd || '').trim(), m;
      if (!cmd) return fail('no command given');
      var say = function (x) { return { changed: true, out: x }; };
      if (cmd === 'uptime') return say('09:00:00 up 12 days, load average: 0.08');
      if (cmd === 'hostname') return say(name);
      if (cmd === 'df -h') return say('/dev/sda1  40G  8.4G  31G  22% /');
      if ((m = /^systemctl is-active (\S+)$/.exec(cmd))) return h.services[m[1]] && h.services[m[1]].running ? say('active') : fail('inactive (non-zero return code 3)');
      if ((m = /^cat (\S+)$/.exec(cmd))) return own(h.files, m[1]) ? say(h.files[m[1]].replace(/\n$/, '')) : fail('cat: ' + m[1] + ': No such file or directory');
      if ((m = /^which (\S+)$/.exec(cmd))) return h.packages[m[1]] ? say('/usr/bin/' + m[1]) : fail('non-zero return code 1');
      return fail('[Errno 2] this simulator runs: uptime, hostname, df -h, cat FILE, which NAME, systemctl is-active NAME');
    }
    return fail("couldn't resolve module/action '" + mod + "'");
  }

  /* ---------- playbooks ---------- */
  var KEYS = ['name', 'when', 'loop', 'with_items', 'notify', 'tags', 'register', 'ignore_errors', 'become', 'vars', 'listen', 'changed_when'];
  function moduleOf(task) { return Object.keys(task).filter(function (k) { return KEYS.indexOf(k) < 0; })[0]; }
  /* Reads a playbook and its roles into a list of plays, or { error }. */
  function load(sim, file) {
    var y = yaml(sim, file);
    if (y.error) return y;
    if (!Array.isArray(y.doc)) return { error: 'ERROR! A playbook must be a list of plays (start each play with "- ").' };
    var error = null;
    var plays = y.doc.map(function (p) {
      if (!p || !p.hosts) { error = error || "ERROR! 'hosts' is required in a play"; return null; }
      var play = { name: p.name || p.hosts, hosts: p.hosts, become: yes(p.become), vars: p.vars || {}, defaults: {}, tasks: [], handlers: [] };
      var add = function (list, into, base) {
        [].concat(list || []).forEach(function (t) {
          var mod = t && moduleOf(t);
          if (!mod) { error = error || 'ERROR! no module/action detected in task'; return; }
          var short = mod.replace(/^ansible\.builtin\./, '');
          if (!own(MODULES, short) && ['package', 'yum', 'systemd'].indexOf(short) < 0) { error = error || "ERROR! couldn't resolve module/action '" + mod + "'. Check the spelling."; return; }
          into.push({ t: t, mod: short, args: t[mod], base: base });
        });
      };
      [].concat(p.roles || []).forEach(function (r) {
        var role = typeof r === 'string' ? r : r.role || r.name, dir = 'roles/' + role + '/';
        if (!sim.isDir('roles/' + role)) { error = error || "ERROR! the role '" + role + "' was not found"; return; }
        [['tasks', play.tasks], ['handlers', play.handlers]].forEach(function (part) {
          var f = dir + part[0] + '/main.yml';
          if (!sim.isFile(f)) return;
          var got = yaml(sim, f);
          if (got.error) error = error || got.error; else add(got.doc, part[1], dir);
        });
        if (sim.isFile(dir + 'defaults/main.yml')) { var d = yaml(sim, dir + 'defaults/main.yml'); if (d.error) error = error || d.error; else Object.assign(play.defaults, d.doc || {}); }
      });
      add(p.tasks, play.tasks, '');
      add(p.handlers, play.handlers, '');
      return play;
    });
    return error ? { error: error } : { plays: plays };
  }
  P.aplaybook = function (file) { return load(this, file || 'site.yml'); };

  var stars = function (s) { return s + ' ' + new Array(Math.max(4, 60 - s.length)).join('*'); };
  function playbook(sim, inv, plays, opt, io) {
    var recap = {}, dead = {}, failed = false;
    var row = function (h) { return recap[h] || (recap[h] = { ok: 0, changed: 0, unreachable: 0, failed: 0, skipped: 0 }); };
    plays.forEach(function (play) {
      io.say(stars('PLAY [' + play.name + ']'));
      var hosts = match(inv, play.hosts).filter(function (h) { return !opt.limit || match(inv, opt.limit).indexOf(h) >= 0; });
      if (!hosts.length) return io.say('skipping: no hosts matched');
      hosts.forEach(function (h) {
        if (!reachable(sim, inv, h) && !dead[h]) { row(h).unreachable++; dead[h] = true; failed = true; io.say('fatal: [' + h + ']: UNREACHABLE! => Failed to connect to the host via ssh'); }
      });
      var notified = {}, registered = {};
      function runTask(x, h, handler) {
        var t = x.t, got = variables(sim, inv, Object.assign({}, play.defaults, play.vars, t.vars || {}), h, opt.extra);
        var r = row(h);
        var stop = function (msg) { if (yes(t.ignore_errors)) { io.say('fatal: [' + h + ']: FAILED! => ' + msg + ' ...ignoring'); r.ok++; return; } r.failed++; dead[h] = true; failed = true; io.say('fatal: [' + h + ']: FAILED! => ' + msg); };
        if (got.error) return stop(got.error);
        var v = Object.assign(got.v, registered[h] || {});
        var loop = t.loop || t.with_items;
        if (typeof loop === 'string') loop = lookup(v, loop.replace(/[{}\s]/g, ''));
        var items = loop === undefined ? [undefined] : [].concat(loop), changed = false, ran = false, last = null;
        for (var i = 0; i < items.length; i++) {
          var scope = items[i] === undefined ? v : Object.assign({}, v, { item: items[i] });
          if (t.when !== undefined && ![].concat(t.when).every(function (w) { return truth(w, scope); })) continue;
          var missing = [], args = fill(x.args, scope, missing);
          if (missing.length) return stop("The task includes an option with an undefined variable: '" + missing[0] + "' is undefined");
          if (x.mod === 'debug' && args && args.var !== undefined) args = { var: args.var, value: lookup(scope, args.var) };
          if (x.mod === 'template') args = Object.assign({}, typeof args === 'string' ? kv(args) : args, { __vars: scope });
          var res = act(sim, h, x.mod, args, t.become !== undefined ? yes(t.become) : play.become || opt.become, opt.check, x.base);
          if (res.failed) return stop(res.msg);
          ran = true; last = res;
          var did = res.changed && t.changed_when !== false;
          changed = changed || did;
          io.say((did ? 'changed' : 'ok') + ': [' + h + ']' + (items[i] === undefined ? '' : ' => (item=' + items[i] + ')'));
          if (x.mod === 'debug') io.say('    ' + res.out);
        }
        if (!ran) { r.skipped++; return io.say('skipping: [' + h + ']'); }
        r.ok++;
        if (t.register) (registered[h] = registered[h] || {})[t.register] = { changed: changed, stdout: last.out || '' };
        if (changed) { r.changed++; [].concat(t.notify || []).forEach(function (n) { notified[n + '|' + h] = true; }); }
      }
      play.tasks.forEach(function (x) {
        var tags = [].concat(x.t.tags || []);
        if (opt.tags && !tags.some(function (t) { return opt.tags.indexOf(t) >= 0; })) return;
        var live = hosts.filter(function (h) { return !dead[h]; });
        if (!live.length) return;
        io.say(stars('TASK [' + (x.t.name || x.mod) + ']'));
        live.forEach(function (h) { runTask(x, h); });
      });
      play.handlers.forEach(function (x) {
        var live = hosts.filter(function (h) { return !dead[h] && (notified[x.t.name + '|' + h] || notified[x.t.listen + '|' + h]); });
        if (!live.length) return;
        io.say(stars('RUNNING HANDLER [' + x.t.name + ']'));
        live.forEach(function (h) { runTask(x, h, true); });
      });
    });
    io.say(stars('PLAY RECAP'));
    Object.keys(recap).forEach(function (h) { var r = recap[h]; io.say((h + '          ').slice(0, 10) + ': ok=' + r.ok + '  changed=' + r.changed + '  unreachable=' + r.unreachable + '  failed=' + r.failed + '  skipped=' + r.skipped); });
    sim.ans.last = { recap: recap, failed: failed, check: !!opt.check, changed: Object.keys(recap).reduce(function (n, h) { return n + recap[h].changed; }, 0) };
    sim.ans.runs.push(sim.ans.last);
    if (failed) io.fail();
  }

  /* ---------- vault (not real encryption: it only hides the text in this game) ---------- */
  var HEAD = '$ANSIBLE_VAULT;1.1;AES256\n';
  function seal(text, pass) { return HEAD + encodeURIComponent(pass + '\u0001' + text).split('').map(function (c) { return (c.charCodeAt(0) + 0x100).toString(16).slice(1); }).join('').replace(/(.{60})/g, '$1\n') + '\n'; }
  function open(text, pass) {
    var hex = text.slice(text.indexOf('\n') + 1).replace(/\s/g, ''), out = '';
    for (var i = 0; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.substr(i, 2), 16));
    var parts = decodeURIComponent(out).split('\u0001');
    return parts[0] === pass ? parts.slice(1).join('\u0001') : null;
  }
  P.avaulted = function (path) { return (this.text(path) || '').indexOf('$ANSIBLE_VAULT') === 0; };

  /* ---------- commands ---------- */
  function options(args) {
    var o = { rest: [], extra: {} }, i = 0;
    var WITH = { '-i': 'inv', '--inventory': 'inv', '-m': 'module', '-a': 'args', '-l': 'limit', '--limit': 'limit', '-t': 'tags', '--tags': 'tags', '-e': 'e', '--extra-vars': 'e', '--vault-password-file': 'passfile' };
    var FLAG = { '-b': 'become', '--become': 'become', '--check': 'check', '-C': 'check', '--syntax-check': 'syntax', '--list-hosts': 'hosts', '--list-tasks': 'tasks', '--list': 'list', '--graph': 'graph' };
    for (; i < args.length; i++) {
      var a = args[i];
      if (WITH[a]) { if (WITH[a] === 'e') Object.assign(o.extra, kv(args[++i] || '')); else o[WITH[a]] = args[++i]; }
      else if (FLAG[a]) o[FLAG[a]] = true;
      else if (a.charAt(0) === '-') o.bad = a;
      else o.rest.push(a);
    }
    if (o.tags) o.tags = o.tags.split(',');
    return o;
  }
  function vaultPass(sim, o, io) {
    sim.ans.pass = null;
    if (!o.passfile) return true;
    var r = sim.read(o.passfile);
    if (r.error) { io.err('ERROR! The vault password file ' + o.passfile + ' was not found'); return false; }
    sim.ans.pass = r.text.trim();
    return true;
  }
  function getInventory(sim, o, io) {
    var inv = sim.ainventory(o.inv);
    if (inv.error) { io.err(inv.error === 'no inventory' ? '[WARNING]: No inventory was parsed. Use -i inventory.ini' : inv.error); return null; }
    return inv;
  }

  Shell.add('ansible', function (args, opts, io) {
    var o = options(args);
    if (o.bad) return io.err('ansible: error: unrecognized arguments: ' + o.bad);
    if (!o.rest.length) return io.err('usage: ansible PATTERN -i inventory.ini -m MODULE [-a "ARGS"] [-b]');
    var inv = getInventory(this, o, io);
    if (!inv) return;
    var hosts = match(inv, o.rest[0]).filter(function (h) { return !o.limit || match(inv, o.limit).indexOf(h) >= 0; });
    if (!hosts.length) return io.err('[WARNING]: Could not match supplied host pattern: ' + o.rest[0]);
    if (o.hosts) return io.say('  hosts (' + hosts.length + '):\n' + hosts.map(function (h) { return '    ' + h; }).join('\n'));
    var mod = (o.module || 'command').replace(/^ansible\.builtin\./, ''), self = this, bad = false;
    hosts.forEach(function (h) {
      if (!reachable(self, inv, h)) { bad = true; return io.say(h + ' | UNREACHABLE! => Failed to connect to the host via ssh'); }
      var res = act(self, h, mod, mod === 'command' || mod === 'shell' ? o.args || '' : kv(o.args || ''), o.become, o.check, '');
      if (res.failed) { bad = true; return io.say(h + ' | FAILED! => ' + res.msg); }
      io.say(h + ' | ' + (res.changed ? 'CHANGED' : 'SUCCESS') + (res.out ? ' => ' + res.out : ''));
    });
    this.seen['adhoc:' + mod] = true;
    if (bad) io.fail();
  }, { raw: true, usage: 'ansible PATTERN -i inventory.ini -m MODULE -a "ARGS"' });

  Shell.add('ansible-playbook', function (args, opts, io) {
    var o = options(args);
    if (o.bad) return io.err('ansible-playbook: error: unrecognized arguments: ' + o.bad);
    if (!o.rest.length) return io.err('usage: ansible-playbook -i inventory.ini PLAYBOOK.yml');
    if (!vaultPass(this, o, io)) return;
    var got = load(this, o.rest[0]);
    if (got.error) return io.err('ERROR! ' + got.error.replace(/^ERROR! /, ''));
    if (o.syntax) { this.seen.syntax = true; return io.say('\nplaybook: ' + o.rest[0]); }
    if (o.tasks) {
      this.seen.listTasks = true;
      return io.say(got.plays.map(function (p) { return 'play: ' + p.name + '\n' + p.tasks.map(function (x) { return '    ' + (x.t.name || x.mod) + '   TAGS: [' + [].concat(x.t.tags || []).join(', ') + ']'; }).join('\n'); }).join('\n'));
    }
    var inv = getInventory(this, o, io);
    if (!inv) return;
    if (o.hosts) { this.seen.listHosts = true; return io.say(got.plays.map(function (p) { return 'play: ' + p.name + '\n' + match(inv, p.hosts).map(function (h) { return '    ' + h; }).join('\n'); }).join('\n')); }
    if (o.check) this.seen.check = true;
    playbook(this, inv, got.plays, o, io);
  }, { raw: true, usage: 'ansible-playbook -i inventory.ini PLAYBOOK.yml [--check]' });

  Shell.add('ansible-inventory', function (args, opts, io) {
    var o = options(args), inv = getInventory(this, o, io);
    if (!inv) return;
    this.seen.inventory = true;
    if (o.graph) return io.say('@all:\n' + Object.keys(inv.groups).filter(function (n) { return n !== 'all'; }).map(function (n) { return '  |--@' + n + ':\n' + inv.groups[n].map(function (h) { return '  |  |--' + h; }).join('\n'); }).join('\n'));
    if (o.list) return io.say(JSON.stringify(inv.groups, null, 2));
    io.err('usage: ansible-inventory -i inventory.ini --graph | --list');
  }, { raw: true, usage: 'ansible-inventory -i inventory.ini --graph' });

  Shell.add('ansible-vault', function (args, opts, io) {
    var verb = args[0], o = options(args.slice(1)), file = o.rest[0];
    if (['encrypt', 'decrypt', 'view'].indexOf(verb) < 0 || !file) return io.err('usage: ansible-vault encrypt|view|decrypt FILE --vault-password-file FILE');
    if (!o.passfile) return io.err('ERROR! this simulator needs --vault-password-file FILE (the real tool can also ask you)');
    if (!vaultPass(this, o, io)) return;
    var r = this.read(file);
    if (r.error) return io.err('ERROR! ' + file + ': ' + r.error);
    var sealed = r.text.indexOf('$ANSIBLE_VAULT') === 0;
    if (verb === 'encrypt') { if (sealed) return io.err('ERROR! input is already encrypted'); this.write(file, seal(r.text, this.ans.pass)); return io.say('Encryption successful'); }
    if (!sealed) return io.err('ERROR! input is not vault encrypted data');
    var plain = open(r.text, this.ans.pass);
    if (plain === null) return io.err('ERROR! Decryption failed');
    if (verb === 'view') { this.seen['vault:' + this.abs(file)] = true; return io.say(plain.replace(/\n$/, '')); }
    this.write(file, plain); io.say('Decryption successful');
  }, { raw: true, usage: 'ansible-vault encrypt|view|decrypt FILE --vault-password-file FILE' });

  Shell.add('ansible-galaxy', function (args, opts, io) {
    var words = args.filter(function (a) { return a !== 'role'; });
    if (words[0] !== 'init' || !words[1]) return io.err('usage: ansible-galaxy init roles/NAME');
    var dir = words[1];
    if (this.exists(dir)) return io.err('ERROR! ' + dir + ' already exists');
    var self = this;
    var made = [dir.split('/').slice(0, -1).join('/'), dir].concat(['tasks', 'handlers', 'defaults', 'templates', 'files'].map(function (p) { return dir + '/' + p; }));
    made.forEach(function (p) { if (p && !self.exists(p)) self.run('mkdir -p ' + p); });
    ['tasks', 'handlers', 'defaults'].forEach(function (p) { self.write(dir + '/' + p + '/main.yml', '---\n'); });
    io.say('- Role ' + dir + ' was created successfully');
  }, { raw: true, usage: 'ansible-galaxy init roles/NAME' });

  Shell.add('ansible-doc', function (args, opts, io) {
    var name = (args[0] || '').replace(/^ansible\.builtin\./, '');
    if (args[0] === '-l') return io.say(Object.keys(MODULES).join('\n'));
    if (!own(MODULES, name)) return io.err('usage: ansible-doc MODULE   (or ansible-doc -l)');
    this.seen['doc:' + name] = true;
    io.say('> ansible.builtin.' + name + '\n  ' + MODULES[name]);
  }, { raw: true, usage: 'ansible-doc MODULE' });
})(typeof window !== 'undefined' ? window : globalThis);
