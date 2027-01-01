/* 3D models for Git, Jenkins, GitHub Actions, Terraform, AWS and Monitoring. Drawing is in scene3d.js. */
(function (g) {
  'use strict';

  function builder() {
    var items = [], links = [], byId = {};
    function put(o) {
      if (byId[o.id]) return byId[o.id];
      o.w = o.w || 44; o.h = o.h || 30; o.d = o.d || 40; o.y = o.y === undefined ? 24 : o.y; o.z = o.z || 0;
      o.kind = o.kind || 'pod'; o.state = o.state || 'ok';
      items.push(o); byId[o.id] = o; return o;
    }
    return {
      put: put,
      floor: function (id, label, x, w, info, d, z) { return put({ id: id, label: label, kind: 'platform', x: x, y: 0, z: z || 0, w: w, h: 10, d: d || 200, info: [info] }); },
      link: function (a, b, state, what) { if (byId[a] && byId[b]) links.push({ from: a, to: b, state: state || 'ok', what: what || 'traffic' }); },
      done: function (hub, insights) { return { items: items, links: links, insights: insights, hub: hub }; }
    };
  }
  /* The i-th of many things on a floor centred at x. */
  function grid(i, x, columns) { return { x: x + (i % columns - (columns - 1) / 2) * 52, z: (Math.floor(i / columns) % 4 - 1.5) * 50, y: 24 + Math.floor(i / (columns * 4)) * 38 }; }
  function place(o, at) { o.x = at.x; o.z = at.z; o.y = at.y; return o; }
  /* The working folder if it has what is wanted, else the first folder under home that does. */
  function findDir(sim, has) {
    var tries = [sim.cwd, '/home/learner'].concat(sim.list('/home/learner').map(function (n) { return '/home/learner/' + n; }));
    return tries.filter(function (d) { return sim.isDir(d) && has(d); })[0] || null;
  }

  function gitModel(sim) {
    var b = builder(), r = sim.repo(sim.cwd) || sim.git.repos[Object.keys(sim.git.repos)[0]];
    b.floor('wd', 'Working folder', -300, 170, 'The files you edit. Git sees changes here but has not saved them.');
    b.floor('stage', 'Staging area', -100, 170, 'What the next commit will contain: filled by git add.');
    b.floor('repo', 'Local repository', 100, 170, 'Saved history on your machine: filled by git commit.');
    b.floor('remote', 'Remote repository', 300, 170, 'The shared copy your team sees: filled by git push.');
    b.link('wd', 'stage'); b.link('stage', 'repo'); b.link('repo', 'remote');
    if (!r) return b.done('wd', ['No repository yet: git init or git clone starts one']);
    var head = r.detached || r.branches[r.head], saved = head ? r.commits[head].files : {}, conflicts = r.merging ? r.merging.conflicts : [];
    var work = {};
    (function walk(dir, rel) {
      var n = sim.node(dir);
      if (!n) return;
      Object.keys(n.kids).forEach(function (k) {
        if (k === '.git') return;
        if (n.kids[k].type === 'd') walk(dir + '/' + k, rel + k + '/'); else work[rel + k] = n.kids[k].text;
      });
    })(r.root, '');
    var changed = 0, staged = 0;
    Object.keys(work).sort().slice(0, 16).forEach(function (f, i) {
      var dirty = work[f] !== r.index[f], bad = conflicts.indexOf(f) >= 0;
      if (dirty) changed++;
      b.put(place({ id: 'work:' + f, label: f, kind: 'config', w: 26, h: 34, d: 14, state: bad ? 'bad' : dirty ? 'wait' : 'ok',
        info: [f + (bad ? ': merge conflict. Edit it, then git add.' : r.index[f] === undefined ? ': untracked, Git is not saving it.' : dirty ? ': changed since it was staged or committed.' : ': unchanged.')], commands: ['git status', 'git diff'] }, grid(i, -300, 3)));
    });
    Object.keys(r.index).filter(function (f) { return r.index[f] !== saved[f]; }).forEach(function (f, i) {
      staged++;
      b.put(place({ id: 'index:' + f, label: f, kind: 'image', w: 30, info: [f + ' is staged: it goes into the next commit.'], commands: ['git status'] }, grid(i, -100, 3)));
      b.link('work:' + f, 'index:' + f, 'ok', 'app');
    });
    function history(store, prefix, x, heads) {
      var list = Object.keys(store).slice(-10);
      list.forEach(function (id, i) {
        var c = store[id], names = Object.keys(heads).filter(function (n) { return heads[n] === id; });
        b.put({ id: prefix + id, label: names.length ? names.join(',') : id.slice(0, 5), kind: 'service', w: 30, h: 22, d: 26, x: x + (i % 2 ? 36 : -36), z: 85 - i * 19, y: 18 + i * 9,
          info: ['Commit ' + id + ': ' + c.msg, names.length ? 'Branch here: ' + names.join(', ') : 'An older commit.', prefix === 'commit:' && id === head ? 'HEAD: you are here.' : ''].filter(Boolean), commands: ['git log --oneline'] });
      });
      list.forEach(function (id) { (store[id].parents || []).forEach(function (p) { b.link(prefix + id, prefix + p, 'ok', 'control'); }); });
    }
    history(r.commits, 'commit:', 100, r.branches);
    var server = r.remotes.origin && sim.git.remotes[r.remotes.origin];
    if (server) history(server.commits, 'origin:', 300, server.branches);
    var insights = ['on branch ' + (r.detached ? '(detached)' : r.head), changed + ' changed files', staged + ' staged', Object.keys(r.commits).length + ' commits', (r.stash || []).length + ' stashed'];
    if (conflicts.length) insights.push('⚠ merge conflict');
    if (!server) insights.push('no remote yet');
    else if (head && !server.commits[head]) insights.push('commits not pushed yet');
    return b.done('wd', insights);
  }

  var RESULT = { SUCCESS: 'ok', success: 'ok', FAILURE: 'bad', failure: 'bad', PAUSED: 'wait', waiting: 'wait', SKIPPED: 'off', skipped: 'off', cancelled: 'off' };

  function jenkinsModel(sim) {
    var b = builder(), dir = findDir(sim, function (d) { return sim.isFile(d + '/Jenkinsfile'); });
    var job = dir ? dir.split('/').pop() : null, builds = job && sim.ci.builds[job] || [], last = builds[builds.length - 1];
    b.floor('src', 'Source', -300, 130, 'Your project folder, with the Jenkinsfile that describes the pipeline.');
    b.floor('line', 'Pipeline stages', 20, 420, 'Each box is a stage. They run from left to right, and a failure stops the ones after it.');
    b.put({ id: 'file', label: 'Jenkinsfile', kind: 'config', x: -300, w: 34, h: 42, d: 14, state: dir ? 'ok' : 'off', info: [dir ? 'The pipeline written as code, in ' + dir : 'No Jenkinsfile yet.'], commands: dir ? ['cat Jenkinsfile'] : ['ls'] });
    b.put({ id: 'jenkins', label: 'Jenkins', kind: 'control', x: -200, y: 80, z: 110, w: 70, h: 44, info: ['The controller: it reads the Jenkinsfile and runs the stages.'] });
    b.link('file', 'jenkins');
    var names = last && last.order && last.order.length ? last.order.slice() : [];
    var written = dir ? (sim.text(dir + '/Jenkinsfile').match(/stage\s*\(\s*['"][^'"]+['"]/g) || []).map(function (s) { return s.replace(/^[^'"]*['"]|['"]$/g, ''); }) : [];
    written.forEach(function (n) { if (names.indexOf(n) < 0) names.push(n); });
    var prev = 'jenkins', gap = Math.min(90, 400 / Math.max(1, names.length));
    names.slice(0, 8).forEach(function (n, i) {
      var result = last && last.stages[n], state = result ? RESULT[result] : 'off';
      b.put({ id: 'stage:' + n, label: n, x: 20 + (i - (Math.min(8, names.length) - 1) / 2) * gap, w: Math.min(50, gap - 10), h: 36, state: state,
        info: ['Stage ' + n + ': ' + (result || 'has not run yet')], commands: job ? ['jenkins-cli build ' + job, 'jenkins-cli console ' + job] : [] });
      b.link(prev, 'stage:' + n, state === 'bad' ? 'bad' : 'ok', state === 'off' ? 'config' : 'traffic');
      prev = 'stage:' + n;
    });
    var made = last && last.artifacts || [];
    b.floor('out', 'Results', 310, 130, 'What the build leaves behind.');
    made.slice(0, 6).forEach(function (a, i) {
      var name = typeof a === 'string' ? a : a.name || 'artifact';
      b.put(place({ id: 'art:' + name, label: name, kind: 'image', info: ['Artifact ' + name + ': kept after the build.'] }, grid(i, 310, 2)));
      b.link(prev, 'art:' + name);
    });
    var insights = [builds.length + ' builds', last ? 'last result ' + last.result : 'not built yet', names.length + ' stages'];
    if (last && last.result === 'FAILURE') insights.push('⚠ the last build failed: read the console');
    if (last && last.result === 'PAUSED') insights.push('⚠ waiting for approval');
    return b.done('jenkins', insights);
  }

  function actionsModel(sim) {
    var b = builder(), flows = '/.github/workflows';
    var dir = findDir(sim, function (d) { return sim.isDir(d + flows) && sim.list(d + flows).length; });
    var files = dir ? sim.list(dir + flows) : [];
    b.floor('src', 'Repository', -300, 130, 'Your code and its workflow files.');
    b.floor('line', 'Runners', 40, 460, 'Each job gets a fresh machine. Jobs run together unless one "needs" another.');
    b.put({ id: 'repo', label: 'repository', kind: 'config', x: -320, w: 40, h: 40, info: ['A push or a pull request here can start workflows.'], commands: ['ls .github/workflows'] });
    b.put({ id: 'github', label: 'GitHub', kind: 'control', x: -220, y: 80, z: 110, w: 70, h: 44, info: ['Receives the event and starts the matching workflows.'] });
    b.link('repo', 'github');
    var failed = 0, total = 0;
    files.slice(0, 4).forEach(function (f, row) {
      var runs = sim.ci.runs.filter(function (r) { return r.file.split('/').pop() === f; }), last = runs[runs.length - 1], jobs = {};
      try {
        var doc = g.jsyaml.load(sim.text(dir + flows + '/' + f));
        Object.keys(doc && doc.jobs || {}).forEach(function (j) { jobs[j] = { needs: [].concat(doc.jobs[j] && doc.jobs[j].needs || []), result: null }; });
      } catch (e) { /* a broken file shows as one red box below */ }
      (last ? last.jobs : []).forEach(function (j) { (jobs[j.id] || (jobs[j.id] = { needs: [] })).result = j.result; });
      var z = (row - (Math.min(4, files.length) - 1) / 2) * 70, ids = Object.keys(jobs), depth = {};
      function deep(j, seen) { return depth[j] !== undefined ? depth[j] : (depth[j] = !jobs[j] || seen > 8 ? 0 : jobs[j].needs.reduce(function (m, n) { return Math.max(m, deep(n, seen + 1) + 1); }, 0)); }
      var used = {};
      if (!ids.length) {
        b.put({ id: 'job:' + f, label: f, x: -100, z: z, state: 'bad', info: [f + ' has no jobs that can be read.', last && last.error ? last.error : 'Check the YAML.'], commands: ['cat .github/workflows/' + f] });
        b.link('github', 'job:' + f, 'bad');
      }
      ids.forEach(function (j) {
        var d = deep(j, 0), side = used[d] = (used[d] || 0) + 1, result = jobs[j].result, state = result ? RESULT[result] || 'wait' : 'off';
        total++; if (state === 'bad') failed++;
        b.put({ id: 'job:' + f + ':' + j, label: j, x: -100 + d * 110, z: z + (side - 1) * 46, h: 34, state: state,
          info: ['Job ' + j + ' in ' + f + ': ' + (result || 'has not run yet'), jobs[j].needs.length ? 'Waits for: ' + jobs[j].needs.join(', ') : 'Starts as soon as the workflow does.'], commands: ['cat .github/workflows/' + f, 'gh run list'] });
      });
      ids.forEach(function (j) {
        var to = 'job:' + f + ':' + j, state = jobs[j].result === 'failure' ? 'bad' : 'ok';
        if (!jobs[j].needs.length) b.link('github', to, state);
        jobs[j].needs.forEach(function (n) { b.link('job:' + f + ':' + n, to, state, 'app'); });
      });
    });
    var insights = [files.length + ' workflow files', total + ' jobs', sim.ci.runs.length + ' runs'];
    if (failed) insights.push('⚠ ' + failed + ' failed jobs');
    if (!files.length) insights.push('No workflow yet: create one in .github/workflows');
    return b.done('github', insights);
  }

  function terraformModel(sim) {
    var b = builder(), dir = findDir(sim, function (d) { return sim.list(d).some(function (n) { return /\.tf$/.test(n); }); }) || sim.cwd;
    b.floor('code', 'Code (.tf files)', -260, 180, 'What you want to exist.');
    b.floor('state', 'State', 0, 180, 'What Terraform remembers it created.');
    b.floor('cloud', 'Real cloud', 260, 180, 'What actually exists right now.');
    b.put({ id: 'tf', label: 'terraform', kind: 'control', x: -130, y: 90, z: 130, w: 80, h: 40, info: ['Compares code, state and the cloud, then changes the cloud to match the code.'], commands: ['terraform plan'] });
    b.link('code', 'tf', 'ok', 'control'); b.link('tf', 'state', 'ok', 'control');
    var code = [];
    sim.list(dir).filter(function (n) { return /\.tf$/.test(n); }).forEach(function (f) {
      var re = /resource\s+"(\w+)"\s+"([\w-]+)"/g, m, text = sim.text(dir + '/' + f) || '';
      while ((m = re.exec(text))) code.push({ addr: m[1] + '.' + m[2], file: f });
    });
    var state = sim.tfState(dir), pending = 0;
    code.forEach(function (c, i) {
      var made = !!state[c.addr];
      if (!made) pending++;
      b.put(place({ id: 'code:' + c.addr, label: c.addr.split('.').pop(), kind: 'config', w: 30, state: made ? 'ok' : 'wait', info: [c.addr + ' in ' + c.file, made ? 'Already in state.' : 'Not created yet: run plan, then apply.'], commands: ['cat ' + c.file, 'terraform plan'] }, grid(i, -260, 3)));
    });
    Object.keys(state).forEach(function (a, i) {
      var real = sim.cloud.some(function (r) { return r.id === state[a].id; });
      b.put(place({ id: 'state:' + a, label: a.split('.').pop(), kind: 'image', w: 30, state: real ? 'ok' : 'bad', info: [a + ' with id ' + state[a].id, real ? 'It exists in the cloud.' : 'Deleted outside Terraform: this is drift.'], commands: ['terraform state list'] }, grid(i, 0, 3)));
      b.link('code:' + a, 'state:' + a, 'ok', 'app');
    });
    var managed = {};
    Object.keys(state).forEach(function (a) { managed[state[a].id] = a; });
    sim.cloud.slice(0, 36).forEach(function (r, i) {
      b.put(place({ id: 'real:' + r.id, label: r.name, kind: 'service', w: 32, info: [r.kind + ' ' + r.name + ' (' + r.id + ')', managed[r.id] ? 'Managed by Terraform as ' + managed[r.id] : 'Made outside this Terraform state.'] }, grid(i, 260, 3)));
      if (managed[r.id]) b.link('state:' + managed[r.id], 'real:' + r.id);
    });
    var insights = [code.length + ' resources in code', Object.keys(state).length + ' in state', sim.cloud.length + ' in the cloud'];
    if (pending) insights.push(pending + ' waiting to be created');
    if (sim.tf.locked) insights.push('⚠ the state is locked');
    return b.done('tf', insights);
  }

  function awsModel(sim) {
    var b = builder(), of = function (k) { return sim.cloud.filter(function (r) { return r.kind === k; }); };
    b.put({ id: 'internet', label: 'Internet', kind: 'users', x: 0, z: -300, y: 30, w: 60, h: 34, info: ['Your customers.'] });
    var subnets = of('subnet'), groups = subnets.length ? subnets.map(function (s) { return { id: s.id, label: s.name, info: 'Subnet ' + s.name + ': ' + (s.attrs.CidrBlock || '') + ' ' + (s.attrs.AvailabilityZone || '') }; }) : [];
    var servers = of('ec2'), loose = servers.filter(function (s) { return !subnets.some(function (n) { return n.id === s.attrs.SubnetId || n.name === s.attrs.SubnetId; }); });
    if (loose.length || !groups.length) groups.push({ id: null, label: 'Compute', info: 'Servers with no subnet shown here.' });
    groups.slice(0, 4).forEach(function (grp, i) {
      var x = (i - (Math.min(4, groups.length) - 1) / 2) * 180;
      b.floor('net:' + i, grp.label, x, 160, grp.info);
      var here = grp.id === null ? loose : servers.filter(function (s) { var n = subnets.filter(function (q) { return q.id === grp.id; })[0]; return s.attrs.SubnetId === n.id || s.attrs.SubnetId === n.name; });
      here.slice(0, 12).forEach(function (s, j) {
        var on = s.state === 'running';
        b.put(place({ id: 'ec2:' + s.id, label: s.name, state: on ? 'ok' : 'off', info: ['EC2 server ' + s.name + ' (' + s.id + ')', 'State: ' + s.state, s.attrs.InstanceType ? 'Size: ' + s.attrs.InstanceType : ''].filter(Boolean), commands: ['aws ec2 describe-instances'] }, grid(j, x, 3)));
      });
    });
    var balancers = of('elb');
    balancers.forEach(function (l, i) {
      b.put({ id: 'elb:' + l.name, label: l.name, kind: 'service', x: (i - (balancers.length - 1) / 2) * 110, z: -180, y: 60, w: 80, h: 18, info: ['Load balancer ' + l.name + ': spreads requests over healthy servers.'], commands: ['aws elbv2 describe-load-balancers'] });
      b.link('internet', 'elb:' + l.name);
      servers.forEach(function (s) { if (s.state === 'running') b.link('elb:' + l.name, 'ec2:' + s.id); });
    });
    var rest = sim.cloud.filter(function (r) { return ['ec2', 'subnet', 'elb'].indexOf(r.kind) < 0; }), count = {};
    var ROW = { vpc: 0, sg: 0, user: 0, role: 0, policy: 0, rds: 1, s3: 1 };
    rest.slice(0, 30).forEach(function (r) {
      var row = ROW[r.kind] === undefined ? 2 : ROW[r.kind], n = count[row] = (count[row] || 0) + 1;
      var id = r.kind + ':' + r.name;
      b.put({ id: id, label: r.name, kind: r.kind === 'rds' || r.kind === 's3' ? 'image' : r.kind === 'sg' || r.kind === 'user' || r.kind === 'role' || r.kind === 'policy' ? 'config' : 'control',
        x: -260 + (n - 1) % 8 * 74, z: 140 + row * 60, y: 24 + Math.floor((n - 1) / 8) * 38, info: [r.kind.toUpperCase() + ' ' + r.name, r.kind === 's3' ? 'Objects: ' + ((r.attrs.objects || []).join(', ') || 'none') : r.kind === 'rds' ? 'A managed database.' : 'State: ' + (r.state || 'present')] });
      if (r.kind === 'rds') servers.forEach(function (s) { b.link('ec2:' + s.id, id, 'ok', 'app'); });
    });
    var running = servers.filter(function (s) { return s.state === 'running'; }).length;
    var insights = [running + ' of ' + servers.length + ' servers running', subnets.length + ' subnets', of('s3').length + ' buckets', of('rds').length + ' databases'];
    if (balancers.length && !running) insights.push('⚠ the load balancer has no running server');
    else if (running === 1) insights.push('one server only: a single point of failure');
    return b.done(balancers.length ? 'elb:' + balancers[0].name : 'internet', insights);
  }

  function monitoringModel(sim) {
    var b = builder(), targets = {};
    sim.mon.series.forEach(function (s) {
      var name = s.labels && (s.labels.instance || s.labels.job || s.labels.service) || 'app';
      var t = targets[name] || (targets[name] = { up: true, names: [] });
      if (s.name === 'up' && s.value === 0) t.up = false;
      if (t.names.indexOf(s.name) < 0) t.names.push(s.name);
    });
    var list = Object.keys(targets).slice(0, 12);
    b.floor('targets', 'Targets', -260, 180, 'The things being watched. Each one exposes numbers.');
    b.put({ id: 'prom', label: 'Prometheus', kind: 'control', x: 0, y: 46, w: 90, h: 70, d: 70, info: ['Collects the numbers from every target and checks the alert rules.'], commands: ['amtool alert query'] });
    list.forEach(function (name, i) {
      var t = targets[name];
      b.put(place({ id: 'target:' + name, label: name, state: t.up ? 'ok' : 'bad', info: [name + (t.up ? ': being scraped.' : ': down.'), 'Metrics: ' + t.names.slice(0, 6).join(', ')] }, grid(i, -260, 3)));
      b.link('target:' + name, 'prom', t.up ? 'ok' : 'bad');
    });
    b.floor('alerts', 'Alerts', 250, 160, 'Rules that are true right now.');
    b.put({ id: 'you:phone', label: 'On call', kind: 'users', x: 380, y: 34, w: 40, h: 40, info: ['The person who gets paged.'] });
    var firing = [], rules = [];
    ['alerts.yml', 'rules.yml'].forEach(function (f) {
      if (!sim.isFile(f)) return;
      var before = JSON.stringify(sim.seen);
      var r = sim.rules(f);
      rules = rules.concat(r.list.filter(function (x) { return x.alert; }));
      firing = firing.concat(sim.firing(f).map(function (x) { return x.alert; }));
      /* drawing the picture must not count as the learner reading the file */
      var was = JSON.parse(before);
      Object.keys(sim.seen).forEach(function (k) { if (!(k in was)) delete sim.seen[k]; });
    });
    rules.slice(0, 8).forEach(function (x, i) {
      var on = firing.indexOf(x.alert) >= 0;
      b.put(place({ id: 'alert:' + x.alert, label: x.alert, kind: 'pod', state: on ? 'bad' : 'ok', info: ['Alert ' + x.alert + (on ? ' is firing.' : ' is quiet.'), 'Rule: ' + x.expr], commands: ['amtool alert query'] }, grid(i, 250, 2)));
      b.link('prom', 'alert:' + x.alert, 'ok', on ? 'traffic' : 'control');
      if (on) b.link('alert:' + x.alert, 'you:phone');
    });
    if (sim.mon.logs.length) {
      b.put({ id: 'logs', label: 'Log store', kind: 'image', x: 0, z: 190, w: 80, h: 34, info: [sim.mon.logs.length + ' log lines you can search.'] });
      list.forEach(function (name) { b.link('target:' + name, 'logs', 'ok', 'config'); });
    }
    var insights = [list.length + ' targets', rules.length + ' alert rules', sim.mon.logs.length + ' log lines'];
    if (firing.length) insights.push('⚠ ' + firing.length + ' alerts firing');
    return b.done('prom', insights);
  }

  function ansibleModel(sim) {
    var b = builder(), before = JSON.stringify(sim.seen);
    var inv = sim.ainventory(), play = sim.isFile('site.yml') ? sim.aplaybook('site.yml') : { error: 'none' };
    /* drawing the picture must not count as the learner reading the files */
    var was = JSON.parse(before);
    Object.keys(sim.seen).forEach(function (k) { if (!(k in was)) delete sim.seen[k]; });
    var hosts = inv.error ? [] : inv.groups.all.slice(0, 8), last = sim.ans.last;
    b.floor('ctl', 'Control node', -280, 150, 'Your machine. Ansible runs here and reaches the servers over SSH. The servers need no agent.');
    b.floor('fleet', 'Managed servers', 120, 400, 'The servers in your inventory.');
    b.put({ id: 'control', label: 'Ansible', kind: 'control', x: -280, y: 50, w: 70, h: 60, d: 60, info: ['Runs your commands and playbooks, one task at a time on every chosen server.'], commands: ['ansible all -i inventory.ini -m ping'] });
    b.put({ id: 'inventory', label: 'inventory', kind: 'config', x: -330, y: 40, z: -75, w: 34, h: 42, d: 14, state: inv.error ? 'bad' : 'ok',
      info: [inv.error ? 'No readable inventory.' : 'The list of servers and groups: ' + Object.keys(inv.groups).join(', ') + '.'], commands: ['ansible-inventory -i inventory.ini --graph'] });
    b.link('inventory', 'control', 'ok', 'config');
    if (sim.isFile('site.yml')) {
      var tasks = play.error ? [] : play.plays.reduce(function (all, p) { return all.concat(p.tasks); }, []);
      var broken = play.error && !!sim.text('site.yml').trim();
      b.put({ id: 'playbook', label: 'site.yml', kind: 'config', x: -330, y: 112, z: 75, w: 34, h: 42, d: 14, state: broken ? 'bad' : tasks.length ? 'ok' : 'off',
        info: [broken ? 'The playbook does not load.' : 'The playbook: ' + tasks.length + ' tasks.'], commands: ['ansible-playbook -i inventory.ini site.yml --check'] });
      b.link('playbook', 'control', broken ? 'bad' : 'ok', 'config');
      tasks.slice(0, 6).forEach(function (x, i) {
        b.put({ id: 'task:' + i, label: String(i + 1), kind: 'image', x: -230 + (i % 2) * 34, y: 18 + Math.floor(i / 2) * 20, z: 90, w: 28, h: 14, d: 28, info: ['Task ' + (i + 1) + ': ' + (x.t.name || x.mod) + ' (module ' + x.mod + ').'] });
      });
    }
    var down = 0, installed = 0;
    hosts.forEach(function (name, i) {
      var h = sim.ahost(name), vars = inv.vars[name] || {}, x = -30 + (i % 4) * 100, z = i < 4 ? -45 : 65;
      var dead = h.down || !!(h.ip && vars.ansible_host && h.ip !== vars.ansible_host), stopped = Object.keys(h.services).filter(function (s) { return !h.services[s].running; });
      var groups = Object.keys(inv.groups).filter(function (n) { return n !== 'all' && inv.groups[n].indexOf(name) >= 0; });
      var pkgs = Object.keys(h.packages), files = Object.keys(h.files);
      if (dead) down++;
      installed += pkgs.length;
      b.put({ id: 'host:' + name, label: name, kind: 'pod', x: x, y: 30, z: z, w: 60, h: 40, d: 50, state: dead ? 'bad' : stopped.length ? 'wait' : 'ok',
        info: [name + (dead ? ': unreachable.' : ' in ' + (groups.join(', ') || 'no group') + '.'), 'Packages: ' + (pkgs.join(', ') || 'none'), 'Stopped services: ' + (stopped.join(', ') || 'none'), 'Files: ' + (files.join(', ') || 'none') + '. Users added: ' + (Object.keys(h.users).join(', ') || 'none')],
        commands: ['ansible ' + name + ' -i inventory.ini -m ping'] });
      b.link('control', 'host:' + name, dead ? 'bad' : 'ok', last && last.recap[name] && last.recap[name].changed ? 'traffic' : 'app');
      Object.keys(h.services).slice(0, 3).forEach(function (s, n) {
        var on = h.services[s].running;
        b.put({ id: 'svc:' + name + ':' + s, label: s, kind: 'pod', x: x, y: 62 + n * 22, z: z, w: 40, h: 16, d: 32, state: on ? 'ok' : 'bad', info: [s + ' on ' + name + (on ? ' is running.' : ' is stopped.') + (h.services[s].enabled ? ' It starts at boot.' : ' It does not start at boot.')] });
      });
    });
    var insights = [hosts.length + ' servers', installed + ' packages installed', sim.ans.runs.length + ' playbook runs'];
    if (last) insights.push('last run: ' + last.changed + ' changed' + (last.check ? ' (check only)' : ''));
    if (down) insights.push('⚠ ' + down + ' unreachable');
    return b.done('control', insights);
  }

  Object.assign(g.SCENE.models, { ansible: ansibleModel, git: gitModel, jenkins: jenkinsModel, actions: actionsModel, terraform: terraformModel, aws: awsModel, monitoring: monitoringModel });
})(typeof window !== 'undefined' ? window : globalThis);
