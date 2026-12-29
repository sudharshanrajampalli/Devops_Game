/* Docker and Compose simulator. Images are worked out from the Dockerfile. */
(function (g) {
  'use strict';
  var Shell = g.Shell;
  var own = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  /* name: [size in MB, critical CVEs, high CVEs] */
  var BASES = {
    'ubuntu:24.04': [78, 0, 3], 'ubuntu:latest': [78, 0, 3], 'node:22': [1100, 4, 38], 'node:22-alpine': [155, 0, 1], 'node:latest': [1150, 5, 41],
    'python:3.13': [1020, 3, 30], 'python:3.13-slim': [125, 0, 2], 'python:latest': [1050, 3, 32], 'nginx:1.27': [190, 0, 4], 'nginx:alpine': [48, 0, 0], 'nginx:latest': [192, 1, 5],
    'alpine:3.21': [8, 0, 0], 'alpine:latest': [8, 0, 0], 'redis:7': [117, 0, 2], 'postgres:16': [435, 1, 6], 'golang:1.23': [840, 2, 20], 'httpd:latest': [148, 0, 3],
    'gcr.io/distroless/static': [2, 0, 0], 'scratch': [0, 0, 0]
  };
  var tagged = function (n) { return n.split('/').pop().indexOf(':') < 0 ? n + ':latest' : n; };
  var hex = function (s) { var h = 2166136261; for (var i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(16).concat('00000000').slice(0, 12); };

  Shell.pack(function (sim) { sim.d = { images: {}, containers: [], volumes: [], networks: ['bridge', 'host', 'none'], registry: {}, cache: {}, n: 0 }; });

  function baseImage(sim, name) {
    var t = tagged(name);
    if (own(sim.d.images, t)) return sim.d.images[t];
    var b = own(BASES, t) ? BASES[t] : own(BASES, name) ? BASES[name] : null;
    return b ? { size: b[0], crit: b[1], high: b[2], user: 'root', health: false, cmd: '', env: {}, port: null, base: name } : null;
  }
  /* Returns { image } or { error }, plus the printed steps. */
  function build(sim, dir, file) {
    var src = sim.read(file);
    if (src.error) return { error: 'ERROR: failed to solve: failed to read dockerfile: open Dockerfile: no such file or directory' };
    var ignore = (sim.text(dir + '/.dockerignore') || '').split('\n').map(function (l) { return l.trim().replace(/\/$/, ''); }).filter(Boolean);
    var lines = src.text.replace(/\\\n/g, ' ').split('\n').map(function (l) { return l.trim(); }).filter(function (l) { return l && l[0] !== '#'; });
    var stages = [], cur = null, out = [], step = 0, broken = false, chain = '';
    function contextSize(path) {
      var n = sim.node(path);
      if (!n) return null;
      if (n.type === 'f') return { mb: (n.size !== undefined ? n.size : n.text.length) / 1048576, sig: n.text };
      return Object.keys(n.kids).sort().reduce(function (t, k) {
        if (ignore.indexOf(k) >= 0) return t;
        var c = contextSize(path + '/' + k); return { mb: t.mb + c.mb, sig: t.sig + k + c.sig };
      }, { mb: 0, sig: '' });
    }
    for (var i = 0; i < lines.length; i++) {
      var m = /^(\w+)\s+(.*)$/.exec(lines[i]);
      if (!m) return { error: 'ERROR: failed to solve: dockerfile parse error on line ' + (i + 1) + ': unknown instruction: ' + lines[i] };
      var op = m[1].toUpperCase(), arg = m[2], extra = '';
      if (op === 'FROM') {
        var parts = arg.split(/\s+/), name = parts[0], alias = /^as$/i.test(parts[1] || '') ? parts[2] : null;
        var prior = stages.filter(function (s) { return s.alias === name; })[0];
        var b = prior || baseImage(sim, name);
        if (!b) return { error: 'ERROR: failed to solve: ' + name + ': failed to resolve source metadata: not found' };
        cur = { alias: alias, size: b.size, crit: b.crit, high: b.high, user: 'root', health: false, cmd: '', env: {}, port: null, base: name, files: [] };
        stages.push(cur); chain = hex(name);
      } else {
        if (!cur) return { error: 'ERROR: failed to solve: no build stage in current context: FROM must be first' };
        if (op === 'COPY' || op === 'ADD') {
          var words = arg.split(/\s+/), from = null;
          if (words[0].indexOf('--from=') === 0) from = words.shift().slice(7); else if (words[0].indexOf('--') === 0) words.shift();
          if (words.length < 2) return { error: 'ERROR: failed to solve: ' + op + ' requires at least two arguments' };
          if (from !== null) {
            if (!stages.some(function (s) { return s.alias === from; }) && !/^\d$/.test(from)) return { error: 'ERROR: failed to solve: ' + from + ': not found' };
            cur.size += 12; extra = from;
          } else {
            var sources = words.slice(0, -1);
            for (var j = 0; j < sources.length; j++) {
              var c = contextSize(dir + '/' + sources[j].replace(/^\.\/?/, ''));
              if (!c) return { error: 'ERROR: failed to solve: failed to compute cache key: "/' + sources[j] + '": not found' };
              cur.size += c.mb; extra += hex(c.sig);
            }
          }
        } else if (op === 'RUN') {
          if (/\b(npm (ci|install)|pip install|go mod download)\b/.test(arg)) cur.size += /--omit=dev|--only=production|--no-cache-dir/.test(arg) ? 60 : 180;
          else if (/apt-get install|apk add/.test(arg)) cur.size += /rm -rf \/var\/lib\/apt|--no-cache/.test(arg) ? 40 : 120;
          else if (/go build|npm run build/.test(arg)) cur.size += 20;
          if (/^exit 1|&& exit 1/.test(arg)) return { error: 'ERROR: failed to solve: process "/bin/sh -c ' + arg + '" did not complete successfully: exit code: 1' };
        } else if (op === 'USER') cur.user = arg;
        else if (op === 'HEALTHCHECK') cur.health = true;
        else if (op === 'CMD' || op === 'ENTRYPOINT') cur.cmd = (cur.cmd + ' ' + arg.replace(/[\[\]",]+/g, ' ')).trim();
        else if (op === 'ENV') { var kv = arg.split(/[= ](.*)/); cur.env[kv[0]] = (kv[1] || '').replace(/"/g, ''); }
        else if (op === 'EXPOSE') cur.port = parseInt(arg, 10);
        else if (['WORKDIR', 'ARG', 'LABEL', 'VOLUME'].indexOf(op) < 0) return { error: 'ERROR: failed to solve: dockerfile parse error on line ' + (i + 1) + ': unknown instruction: ' + m[1] };
      }
      chain = hex(chain + lines[i] + extra);
      if (op === 'FROM' || op === 'RUN' || op === 'COPY' || op === 'ADD' || op === 'WORKDIR') {
        var hit = own(sim.d.cache, chain) && !broken && op !== 'FROM';
        if (!hit && op !== 'FROM' && op !== 'WORKDIR') broken = true;
        sim.d.cache[chain] = true;
        out.push('#' + (++step) + ' ' + (hit ? 'CACHED ' : '') + '[' + (cur.alias || 'stage-' + (stages.length - 1)) + '] ' + op + ' ' + arg);
      }
    }
    if (!cur) return { error: 'ERROR: failed to solve: the Dockerfile cannot be empty' };
    cur.size = Math.round(cur.size); cur.id = chain;
    return { image: cur, out: out };
  }

  function flags(args, valued) {
    var f = { _: [] };
    for (var i = 0; i < args.length; i++) {
      var a = args[i];
      if (f._.length && f.stopAt) { f._.push(a); continue; }
      if (a[0] !== '-' || a === '-') { f._.push(a); continue; }
      var eq = a.indexOf('='), key = a.replace(/^--?/, '').split('=')[0];
      if (eq > 0 && a[1] === '-') (f[key] || (f[key] = [])).push(a.slice(eq + 1));
      else if (valued.indexOf(key) >= 0) (f[key] || (f[key] = [])).push(args[++i]);
      else if (a[1] !== '-') a.slice(1).split('').forEach(function (c) { f[c] = true; });
      else f[key] = true;
    }
    return f;
  }
  function one(f, a, b) { var v = f[a] || f[b]; return v ? v[v.length - 1] : undefined; }
  function getC(sim, name) { return sim.d.containers.filter(function (c) { return c.name === name || c.id.indexOf(name) === 0; })[0]; }

  /* Why a container would exit, or null. */
  function crashReason(sim, c) {
    var img = c.img;
    if (/^postgres/.test(c.image) && !c.env.POSTGRES_PASSWORD) return 'Error: Database is uninitialized and superuser password is not specified.';
    if (/kite\/api|shop-api/.test(c.image) && !c.env.DB_URL) return 'fatal: environment variable DB_URL is not set';
    if (/^(python|node|alpine|ubuntu)/.test(c.image) && !c.command) return '';
    if (/exit 1|missing\.js/.test(img.cmd + ' ' + c.command)) return "Error: Cannot find module '/app/missing.js'";
    return null;
  }
  function start(sim, c) {
    c.log = [];
    var taken = c.ports.filter(function (p) { return sim.d.containers.some(function (o) { return o !== c && o.up && o.ports.some(function (q) { return q.host === p.host; }); }) || sim.procs.some(function (q) { return q.port === p.host && !q.docker; }); })[0];
    if (taken) return 'docker: Error response from daemon: driver failed programming external connectivity: Bind for 0.0.0.0:' + taken.host + ' failed: port is already allocated.';
    var why = crashReason(sim, c);
    c.up = why === null;
    c.exit = why ? 1 : 0;
    if (why) c.log.push(why);
    else if (why === null) c.log.push(/nginx/.test(c.image) ? '/docker-entrypoint.sh: Configuration complete; ready for start up' : /postgres/.test(c.image) ? 'database system is ready to accept connections' : /redis/.test(c.image) ? 'Ready to accept connections' : 'server listening');
    return null;
  }
  function makeContainer(sim, ref, o) {
    var t = tagged(ref), img = baseImage(sim, ref) || (own(sim.d.registry, t) ? sim.d.registry[t] : null);
    if (!img) return { error: "Unable to find image '" + t + "' locally\ndocker: Error response from daemon: pull access denied for " + ref.split(':')[0] + ', repository does not exist or may require \'docker login\'.' };
    if (!own(sim.d.images, t)) sim.d.images[t] = img;
    var name = o.name || ['quiet', 'brave', 'eager', 'calm', 'sharp'][sim.d.n % 5] + '_' + ['turing', 'hopper', 'ritchie', 'lovelace'][sim.d.n % 4];
    sim.d.n++;
    if (getC(sim, name)) return { error: 'docker: Error response from daemon: Conflict. The container name "/' + name + '" is already in use.' };
    var c = { id: hex(name + sim.d.n), name: name, image: ref, img: img, ports: o.ports || [], env: Object.assign({}, img.env, o.env), volumes: o.volumes || [], network: o.network || 'bridge', command: o.command || '', restart: o.restart || 'no', up: false, log: [] };
    sim.d.containers.push(c);
    var bad = start(sim, c);
    return bad ? { error: bad } : { c: c };
  }
  function table(rows) {
    var w = rows[0].map(function (h, i) { return Math.max.apply(null, rows.map(function (r) { return String(r[i]).length; })); });
    return rows.map(function (r) { return r.map(function (c, i) { return (String(c) + new Array(80).join(' ')).slice(0, w[i] + 3); }).join('').replace(/ +$/, ''); }).join('\n');
  }
  function status(c) { return c.up ? 'Up 2 minutes' + (c.img.health ? ' (healthy)' : '') : (c.restart !== 'no' && c.exit ? 'Restarting (' : 'Exited (') + c.exit + ') 1 minute ago'; }

  g.Shell.prototype.dimage = function (n) { return this.d.images[tagged(n)] || null; };
  g.Shell.prototype.dc = function (n) { return getC(this, n) || null; };
  g.Shell.prototype.upOn = function (port) { return this.d.containers.filter(function (c) { return c.up && c.ports.some(function (p) { return p.host === port; }); })[0] || null; };
  var oldWeb = g.Shell.prototype.web;
  g.Shell.prototype.web = function (host, port, path, query) {
    if (host === 'localhost' || host === '127.0.0.1') {
      var c = this.upOn(port);
      if (c) { this.seen['curl:' + port] = true; return /nginx/.test(c.image) ? '<h1>Welcome to nginx!</h1>' : '{"status":"ok"}'; }
    }
    return oldWeb ? oldWeb.call(this, host, port, path, query) : null;
  };

  var VALUED = ['p', 'publish', 'e', 'env', 'v', 'volume', 'name', 'network', 't', 'tag', 'f', 'file', 'restart', 'tail'];
  Shell.add('docker', function (args, o, io) {
    var self = this, verb = args[0], rest = args.slice(1), d = self.d;
    if (verb === 'container' || verb === 'image') { verb = rest[0] === 'ls' ? (verb === 'image' ? 'images' : 'ps') : rest[0]; rest = rest.slice(1); }
    if (!verb) return io.say('Usage: docker COMMAND\n  run ps stop start rm logs exec build images rmi tag push pull volume network compose inspect scout');
    if (verb === 'compose') return compose.call(self, rest, io);
    if (verb === 'ps') {
      var f = flags(rest, VALUED);
      var list = d.containers.filter(function (c) { return f.a || f.all || c.up || (c.restart !== 'no' && c.exit); });
      return io.say(table([['CONTAINER ID', 'IMAGE', 'STATUS', 'PORTS', 'NAMES']].concat(list.map(function (c) { return [c.id, c.image, status(c), c.up ? c.ports.map(function (p) { return '0.0.0.0:' + p.host + '->' + p.cont + '/tcp'; }).join(', ') : '', c.name]; }))));
    }
    if (verb === 'run') {
      var i = 0, opts = { ports: [], env: {}, volumes: [] }, detach = false, rm = false;
      for (; i < rest.length && rest[i][0] === '-'; i++) {
        var a = rest[i], v;
        if (a === '-d' || a === '--detach') detach = true;
        else if (a === '--rm') rm = true;
        else if (/^-[it]+$/.test(a)) continue;
        else {
          var eq = a.indexOf('='), key = a.replace(/^--?/, '').split('=')[0];
          v = eq > 0 && a[1] === '-' ? a.slice(eq + 1) : rest[++i];
          if (v === undefined) return io.err('docker: flag needs an argument: ' + a);
          if (key === 'p' || key === 'publish') { var pp = v.split(':'); if (pp.length < 2 || !(+pp[0]) || !(+pp[1])) return io.err('docker: Invalid proto or port: ' + v); opts.ports.push({ host: +pp[pp.length - 2], cont: +pp[pp.length - 1] }); }
          else if (key === 'e' || key === 'env') { var at = v.indexOf('='); if (at > 0) opts.env[v.slice(0, at)] = v.slice(at + 1); }
          else if (key === 'v' || key === 'volume') { var vv = v.split(':'); opts.volumes.push({ src: vv[0], dst: vv[1] }); if (!/^[.\/~]/.test(vv[0]) && d.volumes.indexOf(vv[0]) < 0) d.volumes.push(vv[0]); }
          else if (key === 'name') opts.name = v;
          else if (key === 'network') { if (d.networks.indexOf(v) < 0) return io.err('docker: Error response from daemon: network ' + v + ' not found.'); opts.network = v; }
          else if (key === 'restart') opts.restart = v;
          else return io.err('unknown flag: ' + a);
        }
      }
      var ref = rest[i];
      if (!ref) return io.err('docker: "docker run" requires at least 1 argument.');
      opts.command = rest.slice(i + 1).join(' ');
      var made = makeContainer(self, ref, opts);
      if (made.error) return io.err(made.error);
      var c = made.c;
      if (detach) return io.say(c.id);
      io.say(c.log.join('\n') || (c.command ? 'ran: ' + c.command : ''));
      if (c.up) { c.up = false; io.say('(attached: the container stopped when you left. Use -d to keep it running.)'); }
      if (rm) d.containers.splice(d.containers.indexOf(c), 1);
      return;
    }
    if (verb === 'stop' || verb === 'start' || verb === 'restart' || verb === 'rm') {
      var f2 = flags(rest, []);
      if (!f2._.length) return io.err('docker: "docker ' + verb + '" requires at least 1 argument.');
      return f2._.forEach(function (n) {
        var c = getC(self, n);
        if (!c) return io.err('Error response from daemon: No such container: ' + n);
        if (verb === 'stop') { c.up = false; c.exit = 0; c.restart = 'no'; }
        else if (verb === 'rm') {
          if (c.up && !f2.f) return io.err('Error response from daemon: cannot remove container "/' + c.name + '": container is running: stop the container before removing or force remove');
          d.containers.splice(d.containers.indexOf(c), 1);
        } else { var bad = start(self, c); if (bad) return io.err(bad); }
        io.say(n);
      });
    }
    if (verb === 'logs' || verb === 'inspect' || verb === 'exec') {
      var f3 = flags(rest, ['tail']), name = verb === 'exec' ? rest.filter(function (x) { return !/^-/.test(x); })[0] : f3._[0];
      var c3 = name && getC(self, name);
      if (!c3 && verb === 'inspect' && name && self.dimage(name)) { var im = self.dimage(name); return io.say(JSON.stringify({ User: im.user === 'root' ? '' : im.user, ExposedPorts: im.port, Cmd: im.cmd, SizeMB: im.size }, null, 2)); }
      if (!c3) return io.err('Error response from daemon: No such container: ' + (name || ''));
      self.seen[verb + ':' + c3.name] = true;
      if (verb === 'logs') return io.say(c3.log.join('\n'));
      if (verb === 'inspect') return io.say(JSON.stringify({ Name: c3.name, State: { Running: c3.up, ExitCode: c3.exit }, Image: c3.image, Env: c3.env, Mounts: c3.volumes, Network: c3.network, User: c3.img.user }, null, 2));
      if (!c3.up) return io.err('Error response from daemon: container ' + c3.id + ' is not running');
      var cmd = rest.slice(rest.indexOf(name) + 1).join(' ');
      if (cmd === 'whoami') return io.say(c3.img.user);
      if (cmd === 'env') return io.say(Object.keys(c3.env).map(function (k) { return k + '=' + c3.env[k]; }).join('\n'));
      var ping = /^ping (?:-c \d+ )?(\S+)$/.exec(cmd);
      if (ping) {
        var other = getC(self, ping[1]);
        if (other && other.up && other.network === c3.network && c3.network !== 'bridge') return io.say('3 packets transmitted, 3 received, 0% packet loss');
        return io.err("ping: bad address '" + ping[1] + "'");
      }
      return io.err('OCI runtime exec failed: "' + cmd + '" is not simulated. Try whoami, env or ping NAME.');
    }
    if (verb === 'build' || verb === 'buildx') {
      var f4 = flags(rest, VALUED), dir = f4._.filter(function (x) { return x !== 'build'; })[0];
      if (!dir) return io.err('ERROR: "docker build" requires exactly 1 argument: the build context, usually .');
      if (!self.isDir(dir)) return io.err('ERROR: unable to prepare context: path "' + dir + '" not found');
      var path = self.abs(dir), res = build(self, path, one(f4, 'f', 'file') || path + '/Dockerfile');
      if (res.error) return io.err(res.error);
      var tags = (f4.t || []).concat(f4.tag || []);
      tags.forEach(function (t) { d.images[tagged(t)] = res.image; });
      if (!tags.length) d.images['<none>:' + res.image.id] = res.image;
      return io.say(res.out.concat('exporting to image', tags.map(function (t) { return 'naming to ' + tagged(t); })).join('\n') || 'done');
    }
    if (verb === 'images') {
      return io.say(table([['REPOSITORY', 'TAG', 'IMAGE ID', 'SIZE']].concat(Object.keys(d.images).map(function (k) { var at = k.lastIndexOf(':'), im = d.images[k]; return [k.slice(0, at), k.slice(at + 1), im.id || hex(k), im.size + 'MB']; }))));
    }
    if (verb === 'pull') {
      var t = rest[0] && tagged(rest[0]), im2 = t && (own(d.registry, t) ? d.registry[t] : baseImage(self, rest[0]));
      if (!im2) return io.err('Error response from daemon: manifest for ' + (t || '') + ' not found');
      d.images[t] = im2; return io.say('Status: Downloaded newer image for ' + t);
    }
    if (verb === 'tag') {
      var src = rest[0] && self.dimage(rest[0]);
      if (!src || !rest[1]) return io.err('Error response from daemon: No such image: ' + (rest[0] || ''));
      d.images[tagged(rest[1])] = src; return;
    }
    if (verb === 'push') {
      var t2 = rest[0] && tagged(rest[0]);
      if (!t2 || !own(d.images, t2)) return io.err('An image does not exist locally with the tag: ' + (rest[0] || ''));
      if (t2.indexOf('/') < 0) return io.err('denied: requested access to the resource is denied (tag it with a registry or account name first)');
      d.registry[t2] = d.images[t2]; return io.say(t2 + ': pushed');
    }
    if (verb === 'rmi') {
      var t3 = rest[0] && tagged(rest[0]);
      if (!t3 || !own(d.images, t3)) return io.err('Error response from daemon: No such image: ' + (rest[0] || ''));
      if (d.containers.some(function (c) { return tagged(c.image) === t3; })) return io.err('Error response from daemon: conflict: unable to remove repository reference: a container is using it');
      delete d.images[t3]; return io.say('Untagged: ' + t3);
    }
    if (verb === 'volume' || verb === 'network') {
      var list2 = verb === 'volume' ? d.volumes : d.networks, sub = rest[0], n4 = rest[1];
      if (sub === 'ls') return io.say(table([['DRIVER', 'NAME']].concat(list2.map(function (x) { return [verb === 'volume' ? 'local' : 'bridge', x]; }))));
      if (sub === 'create' && n4) { if (list2.indexOf(n4) < 0) list2.push(n4); return io.say(n4); }
      if (sub === 'rm' && list2.indexOf(n4) >= 0) { list2.splice(list2.indexOf(n4), 1); return io.say(n4); }
      return io.err('Usage: docker ' + verb + ' ls|create NAME|rm NAME');
    }
    if (verb === 'scout') {
      var ref2 = rest.filter(function (x) { return x[0] !== '-'; })[1], im5 = ref2 && self.dimage(ref2);
      if (rest[0] !== 'cves') return io.err('usage: docker scout cves IMAGE');
      if (!im5) return io.err('ERROR: no such image: ' + (ref2 || ''));
      self.seen['scout:' + tagged(ref2)] = true;
      return io.say('Target: ' + tagged(ref2) + ' (base: ' + im5.base + ')\n  ' + im5.crit + ' CRITICAL   ' + im5.high + ' HIGH\n' + (im5.crit + im5.high ? 'Recommendation: move to a smaller, newer base image.' : 'No high or critical vulnerabilities.'));
    }
    io.err("docker: '" + verb + "' is not a docker command.\nSee 'docker --help'");
  }, { raw: true, usage: 'docker COMMAND [OPTIONS]' });

  function compose(args, io) {
    var self = this, verb = args[0], d = self.d;
    var file = ['compose.yaml', 'compose.yml', 'docker-compose.yml'].filter(function (f) { return self.isFile(f); })[0];
    if (!file) return io.err('no configuration file provided: not found');
    if (!g.jsyaml) return io.err('compose: the YAML library did not load. Reload the page.');
    var doc;
    try { doc = g.jsyaml.load(self.read(file).text); }
    catch (e) { return io.err('yaml: line ' + (e.mark ? e.mark.line + 1 : '?') + ': ' + (e.reason || e.message)); }
    var services = doc && doc.services;
    if (!services) return io.err('no service selected');
    var project = self.cwd.split('/').pop(), net = project + '_default';
    var mine = function () { return d.containers.filter(function (c) { return c.project === project; }); };
    if (verb === 'ps') return io.say(table([['NAME', 'SERVICE', 'STATUS']].concat(mine().map(function (c) { return [c.name, c.service, status(c)]; }))));
    if (verb === 'logs') return io.say(mine().filter(function (c) { return !args[1] || c.service === args[1]; }).map(function (c) { self.seen['logs:' + c.service] = true; return c.log.map(function (l) { return c.service + '  | ' + l; }).join('\n'); }).join('\n'));
    if (verb === 'down') {
      mine().forEach(function (c) { d.containers.splice(d.containers.indexOf(c), 1); });
      return io.say('Removed the project containers and network');
    }
    if (verb !== 'up') return io.err('usage: docker compose up -d | ps | logs | down');
    mine().forEach(function (c) { d.containers.splice(d.containers.indexOf(c), 1); });
    if (d.networks.indexOf(net) < 0) d.networks.push(net);
    var names = Object.keys(services);
    for (var i = 0; i < names.length; i++) {
      var s = services[names[i]] || {}, image = s.image;
      var missing = [].concat(s.depends_on ? (Array.isArray(s.depends_on) ? s.depends_on : Object.keys(s.depends_on)) : []).filter(function (x) { return !own(services, x); })[0];
      if (missing) return io.err('service "' + names[i] + '" depends on undefined service "' + missing + '": invalid compose project');
      if (s.build !== undefined) {
        var ctx = typeof s.build === 'string' ? s.build : s.build.context || '.';
        var res = build(self, self.abs(ctx), self.abs(ctx) + '/Dockerfile');
        if (res.error) return io.err(res.error);
        image = image || project + '-' + names[i]; d.images[tagged(image)] = res.image;
      }
      if (!image) return io.err('service "' + names[i] + '" has neither an image nor a build context specified: invalid compose project');
      var env = {};
      if (Array.isArray(s.environment)) s.environment.forEach(function (e) { var at = String(e).indexOf('='); env[String(e).slice(0, at)] = String(e).slice(at + 1); });
      else Object.assign(env, s.environment || {});
      var made = makeContainer(self, image, { name: project + '-' + names[i] + '-1', env: env, ports: (s.ports || []).map(function (p) { var x = String(p).split(':'); return { host: +x[0], cont: +x[1] }; }), volumes: (s.volumes || []).map(function (v) { var x = String(v).split(':'); if (!/^[.\/]/.test(x[0]) && d.volumes.indexOf(project + '_' + x[0]) < 0) d.volumes.push(project + '_' + x[0]); return { src: x[0], dst: x[1] }; }), network: net, restart: s.restart });
      if (made.error) return io.err(made.error);
      made.c.project = project; made.c.service = names[i];
      io.say('Container ' + made.c.name + '  ' + (made.c.up ? 'Started' : 'Exited'));
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
