/* Extra detail for every 3D picture: more parts, better shapes and a guided tour. Drawing is in scene3d.js. */
(function (g) {
  'use strict';
  var M = g.SCENE.models;
  var BRANCH = [[56, 150, 230], [150, 120, 230], [224, 110, 160], [70, 190, 180], [215, 150, 60]];

  function tools(model) {
    var byId = {};
    model.items.forEach(function (o) { byId[o.id] = o; });
    return {
      get: function (id) { return byId[id]; },
      put: function (o) {
        if (byId[o.id]) return byId[o.id];
        o.w = o.w || 40; o.h = o.h || 30; o.d = o.d || 36; o.x = o.x || 0; o.y = o.y === undefined ? 30 : o.y; o.z = o.z || 0;
        o.kind = o.kind || 'control'; o.state = o.state || 'ok';
        model.items.push(o); byId[o.id] = o; return o;
      },
      link: function (a, b, state, what) { if (byId[a] && byId[b]) model.links.push({ from: a, to: b, state: state || 'ok', what: what || 'traffic' }); },
      unlink: function (from, to) { model.links = model.links.filter(function (l) { return !(l.from.indexOf(from) === 0 && l.to === to); }); }
    };
  }

  var EXTRA = {
    ansible: function () {},
    git: function (sim, t) {
      var r = sim.repo(sim.cwd) || sim.git.repos[Object.keys(sim.git.repos)[0]];
      if (!r) return;
      Object.keys(r.branches).forEach(function (name, i) {
        var c = t.get('commit:' + r.branches[name]);
        if (c) c.color = BRANCH[i % BRANCH.length];
      });
      var head = t.get('commit:' + (r.detached || r.branches[r.head]));
      if (head) {
        t.put({ id: 'head', label: 'HEAD', kind: 'users', shape: 'sphere', x: head.x, y: head.y + 46, z: head.z, w: 20, h: 20, d: 20, info: ['HEAD marks where you are: ' + (r.detached ? 'a commit, not a branch.' : 'branch ' + r.head + '.')], commands: ['git log --oneline'] });
        t.link('head', head.id, 'ok', 'control');
      }
      (r.stash || []).slice(-4).forEach(function (s, i) {
        t.put({ id: 'stash:' + i, label: 'stash ' + i, kind: 'config', x: -200, y: 12 + i * 22, z: 150, w: 44, h: 16, info: ['Stashed changes: set aside, not committed. git stash pop brings them back.'], commands: ['git stash list'] });
      });
    },
    k8s: function (sim, t, model) {
      var ns = g.SCENE.space(sim), flag = ns === 'default' ? '' : ' -n ' + ns;
      var deps = sim.k.objects.filter(function (o) { return o.kind === 'Deployment' && o.metadata.namespace === ns; });
      var pods = sim.kpods(ns);
      deps.forEach(function (d, i) {
        var name = d.metadata.name, mine = pods.filter(function (p) { return p.deploy === name; });
        var ready = mine.filter(function (p) { return p.ready; }).length, want = d.spec.replicas;
        t.put({ id: 'dep:' + name, label: name + ' ' + ready + '/' + want, shape: 'sphere', x: (i - (deps.length - 1) / 2) * 90, y: 120, z: 90, w: 30, h: 30, d: 30, state: ready >= want && want > 0 ? 'ok' : 'bad',
          info: ['Deployment ' + name + ': keeps ' + want + ' copies running. Ready now: ' + ready + '.', 'It remembers ' + (d.history || []).length + ' versions, so you can roll back.'],
          commands: ['kubectl rollout history deployment/' + name + flag, 'kubectl describe deployment ' + name + flag] });
        t.link('cp:ctrl', 'dep:' + name, 'ok', 'control');
        mine.forEach(function (p) { t.link('dep:' + name, 'pod:' + p.name, p.ready ? 'ok' : 'bad', 'config'); });
      });
    },
    docker: function (sim, t, model) {
      t.put({ id: 'registry', label: 'Registry', shape: 'cylinder', kind: 'image', x: 270, y: 70, z: 230, w: 60, h: 54, d: 60, info: ['Where images are stored and shared, such as Docker Hub. docker pull downloads, docker push uploads.'], commands: ['docker images'] });
      model.items.filter(function (o) { return o.id.indexOf('img:') === 0; }).forEach(function (img) {
        t.link('registry', img.id, 'ok', 'config');
        [1, 2].forEach(function (n) {
          t.put({ id: 'layer' + n + ':' + img.id, label: '', kind: 'image', x: img.x, y: img.y - n * 11 - 8, z: img.z, w: img.w, h: 8, d: img.d, info: ['A layer of ' + img.label.toString() + '. Layers are shared between images and cached by builds.'] });
        });
      });
    },
    linux: function (sim, t) {
      var cpu = Math.min(100, sim.procs.reduce(function (n, p) { return n + (p.cpu || 0); }, 0)), mem = Math.min(100, sim.procs.reduce(function (n, p) { return n + (p.mem || 0.1); }, 0) + 20);
      [['cpu', 'CPU', cpu, -270, 'The processor, shared by all processes.', ['top']], ['mem', 'memory', mem, -270, 'Working memory. It is emptied when the machine restarts.', ['free']]].forEach(function (m, i) {
        var tall = Math.max(8, m[2] * 1.3);
        t.put({ id: m[0], label: m[1] + ' ' + Math.round(m[2]) + '%', shape: 'cylinder', kind: 'pod', x: m[3], y: tall / 2, z: 20 + i * 80, w: 40, h: tall, d: 40, state: m[2] > 80 ? 'bad' : m[2] > 50 ? 'wait' : 'ok', info: [m[4]], commands: m[5] });
      });
      t.put({ id: 'kernel', label: 'kernel', x: 0, y: -46, z: 0, w: 240, h: 16, d: 90, info: ['The core of Linux: it shares the processor, memory, disk and network between processes.'], commands: ['uptime'] });
      t.link('kernel', 'host', 'ok', 'control');
    },
    jenkins: function (sim, t, model) {
      var stages = model.items.filter(function (o) { return o.id.indexOf('stage:') === 0; });
      t.put({ id: 'agent', label: 'Build agent', x: 20, y: 90, z: 130, w: 90, h: 34, info: ['The machine that actually runs the stages. Jenkins only gives it orders.'] });
      t.link('jenkins', 'agent', 'ok', 'control');
      stages.forEach(function (s) { t.link('agent', s.id, 'ok', 'control'); });
      t.put({ id: 'creds', label: 'Credentials', shape: 'cylinder', kind: 'config', x: -200, y: 24, z: 130, w: 44, h: 40, d: 44, info: [Object.keys(sim.ci.creds).length + ' secrets stored. A pipeline asks for them by name, so they are never written in the code.'] });
      t.link('creds', 'jenkins', 'ok', 'config');
      var last = stages.length ? stages[stages.length - 1] : null;
      var failed = model.insights.join(' ').indexOf('failed') >= 0;
      t.put({ id: 'post', label: 'Notify team', kind: 'users', shape: 'sphere', x: 310, y: 90, z: 100, w: 30, h: 30, d: 30, state: failed ? 'bad' : 'ok', info: ['The post section: what happens after the stages, such as a message to the team.'] });
      if (last) t.link(last.id, 'post', failed ? 'bad' : 'ok', 'app');
    },
    actions: function (sim, t, model) {
      var jobs = model.items.filter(function (o) { return o.id.indexOf('job:') === 0; });
      t.put({ id: 'secrets', label: 'Secrets', shape: 'cylinder', kind: 'config', x: -200, y: 24, z: -20, w: 44, h: 40, d: 44, info: [Object.keys(sim.ci.secrets).length + ' repository secrets. Jobs read them; logs hide them.'] });
      t.put({ id: 'cache', label: 'Cache', shape: 'cylinder', kind: 'image', x: 40, y: 24, z: 170, w: 50, h: 36, d: 50, info: [Object.keys(sim.ci.caches).length + ' saved caches, so later runs do not download everything again.'] });
      jobs.forEach(function (j) { t.link('cache', j.id, 'ok', 'config'); });
      if (jobs[0]) t.link('secrets', jobs[0].id, 'ok', 'config');
      sim.ci.releases.slice(-4).forEach(function (tag, i) {
        t.put({ id: 'release:' + tag, label: tag, kind: 'image', x: 330, y: 24 + i * 40, z: 40, info: ['Release ' + tag + ': a version published for users.'] });
        if (jobs.length) t.link(jobs[jobs.length - 1].id, 'release:' + tag);
      });
    },
    terraform: function (sim, t, model) {
      t.put({ id: 'provider', label: 'Provider', x: 130, y: 90, z: 130, w: 70, h: 34, info: ['The plugin that turns Terraform resources into calls to the cloud.'], commands: ['terraform init'] });
      t.link('tf', 'provider', 'ok', 'control');
      model.items.filter(function (o) { return o.id.indexOf('real:') === 0; }).forEach(function (r) { t.link('provider', r.id, 'ok', 'control'); });
      t.put({ id: 'lock', label: sim.tf.locked ? 'LOCKED' : 'unlocked', shape: 'sphere', kind: 'pod', x: 0, y: 100, z: -80, w: 24, h: 24, d: 24, state: sim.tf.locked ? 'bad' : 'ok', info: ['The state lock stops two people applying at the same time.'] });
      t.link('lock', 'state', sim.tf.locked ? 'bad' : 'ok', 'config');
    },
    aws: function (sim, t, model) {
      t.put({ id: 'igw', label: 'Internet gateway', shape: 'cylinder', x: 0, y: 30, z: -240, w: 80, h: 22, d: 50, info: ['The door between your private network and the internet.'] });
      t.link('internet', 'igw');
      var balancers = model.items.filter(function (o) { return o.id.indexOf('elb:') === 0; });
      t.unlink('internet', balancers[0] ? balancers[0].id : '');
      balancers.forEach(function (b) { t.unlink('internet', b.id); t.link('igw', b.id); });
      t.put({ id: 'iam', label: 'IAM', kind: 'config', x: 300, y: 80, z: -120, w: 46, h: 46, d: 30, info: ['Decides who may do what. Every command is checked here first.'], commands: ['aws iam list-users'] });
      t.put({ id: 'cloudwatch', label: 'CloudWatch', shape: 'cylinder', x: -300, y: 40, z: -120, w: 54, h: 46, d: 54, info: ['Collects metrics and logs from your resources and raises alarms.'] });
      model.items.filter(function (o) { return o.id.indexOf('ec2:') === 0; }).forEach(function (s) { t.link(s.id, 'cloudwatch', 'ok', 'config'); });
    },
    monitoring: function (sim, t, model) {
      var alerts = model.items.filter(function (o) { return o.id.indexOf('alert:') === 0; });
      t.put({ id: 'manager', label: 'Alertmanager', x: 320, y: 90, z: -60, w: 80, h: 30, info: ['Groups alerts, silences repeats and sends them to the right person.'] });
      t.unlink('alert:', 'you:phone');
      alerts.forEach(function (a) { if (a.state === 'bad') t.link(a.id, 'manager'); });
      t.link('manager', 'you:phone', 'ok', alerts.some(function (a) { return a.state === 'bad'; }) ? 'traffic' : 'control');
      t.put({ id: 'grafana', label: 'Grafana', kind: 'platform', x: 0, y: 14, z: -170, w: 260, h: 10, d: 80, info: ['Dashboards drawn from the numbers Prometheus collects.'] });
      t.link('prom', 'grafana', 'ok', 'app');
      var seen = {}, series = sim.mon.series.filter(function (s) { if (seen[s.name]) return false; return (seen[s.name] = true); }).slice(0, 6);
      series.forEach(function (s, i) {
        var v = Math.abs(Number(s.rate !== undefined ? s.rate : s.value) || 0);
        var tall = 8 + Math.min(70, Math.log(1 + v) * 14);
        t.put({ id: 'metric:' + s.name, label: s.name, kind: 'service', x: (i - (series.length - 1) / 2) * 42, y: 19 + tall / 2, z: -170, w: 22, h: tall, d: 22, info: ['Metric ' + s.name + ', now ' + v + (s.rate !== undefined ? ' per second.' : '.'), 'The bar height is on a squeezed scale, so small and large values both show.'] });
      });
    }
  };

  /* Each step: the start of a part's id, and what to say about it. Missing parts are skipped. */
  var TOURS = {
    ansible: [['you', 'You type an ansible command.'], ['control', 'Ansible runs it from the control node.'], ['inventory', 'The inventory says which servers.'], ['playbook', 'A playbook lists what they should look like.'], ['task:', 'Tasks run in order.'], ['host:', 'Each server is reached over SSH and changed only if needed.'], ['svc:', 'Services end up running.']],
    git: [['work:', 'You edit files in the working folder.'], ['stage', 'git add puts chosen changes in the staging area.'], ['commit:', 'git commit saves them as a snapshot in your repository.'], ['head', 'HEAD shows which commit and branch you are on.'], ['remote', 'git push shares your commits with the team.']],
    k8s: [['you', 'kubectl sends your request to the cluster.'], ['cp:api', 'The API server checks it.'], ['cp:etcd', 'etcd stores what you want.'], ['dep:', 'A Deployment keeps the right number of copies.'], ['cp:sched', 'The scheduler picks a node for each new pod.'], ['pod:', 'The pod runs your container.'], ['svc:', 'A Service gives the pods one stable address.'], ['users', 'Users reach your app through the Service.']],
    docker: [['you', 'The docker command talks to the engine.'], ['engine', 'The engine does the work.'], ['registry', 'Images come from a registry.'], ['img:', 'An image is a template made of layers.'], ['c:', 'A container is a running copy of an image.'], ['port:', 'A published port lets outside traffic in.'], ['vol:', 'A volume keeps data after the container is gone.']],
    linux: [['you', 'You type in a shell.'], ['kernel', 'The kernel shares the hardware between programs.'], ['svc:', 'Services run in the background.'], ['port:', 'A service listens on a port.'], ['cpu', 'Watch the processor.'], ['disk', 'Watch the disk: a full one breaks things.'], ['file:', 'Files have an owner and permissions.']],
    jenkins: [['file', 'The Jenkinsfile describes the pipeline.'], ['jenkins', 'Jenkins reads it.'], ['creds', 'Secrets come from the credential store.'], ['agent', 'An agent runs the work.'], ['stage:', 'Stages run in order.'], ['post', 'Afterwards the team is told the result.']],
    actions: [['repo', 'A push starts it.'], ['github', 'GitHub picks the workflows.'], ['secrets', 'Secrets are handed to jobs.'], ['job:', 'Each job runs on a fresh machine.'], ['cache', 'A cache makes the next run faster.'], ['release:', 'A release publishes the result.']],
    terraform: [['code:', 'You describe what you want.'], ['tf', 'Terraform plans the difference.'], ['lock', 'The lock protects the state.'], ['state', 'State records what it created.'], ['provider', 'The provider calls the cloud.'], ['real:', 'The real resource appears.']],
    aws: [['internet', 'A customer sends a request.'], ['igw', 'It enters through the internet gateway.'], ['elb:', 'The load balancer picks a healthy server.'], ['ec2:', 'The server does the work.'], ['rds:', 'Data is kept in a database.'], ['cloudwatch', 'CloudWatch watches it all.'], ['iam', 'IAM controls who may change it.']],
    monitoring: [['target:', 'A target exposes numbers.'], ['prom', 'Prometheus collects them.'], ['grafana', 'Grafana draws them.'], ['alert:', 'A rule turns a bad number into an alert.'], ['manager', 'Alertmanager decides who to tell.'], ['you:phone', 'The person on call gets the message.']]
  };

  var SHAPES = [[/^(vol:|cp:etcd|rds:|s3:|logs$|disk$)/, 'cylinder'], [/^(commit:|origin:)/, 'sphere'], [/^(inventory$|playbook$|work:|index:|file:|code:|Jenkinsfile|file$|ConfigMap:|Secret:)/, 'doc']];

  Object.keys(EXTRA).forEach(function (type) {
    var base = M[type];
    M[type] = function (sim) {
      var model = base(sim);
      EXTRA[type](sim, tools(model), model);
      model.items.forEach(function (o) {
        if (!o.shape) SHAPES.forEach(function (s) { if (s[0].test(o.id)) o.shape = s[1]; });
      });
      model.tour = TOURS[type];
      return model;
    };
  });
})(typeof window !== 'undefined' ? window : globalThis);
