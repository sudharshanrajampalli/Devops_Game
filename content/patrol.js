/* Pod Patrol: rules and campaign levels of the live-cluster game. The screen is in engine.js. */
(function (g) {
  'use strict';

  /* A small cluster for the early levels, a bigger one (big = true) with a shop and a database. */
  function newSim(big) {
    var run = [
      'kubectl create deployment web --image=nginx:1.27 --replicas=3',
      'kubectl create deployment cache --image=redis:7',
      'kubectl create deployment api --image=kite/api:v1',
      'kubectl set env deployment/api DB_URL=postgres://db',
      'kubectl create deployment worker --image=kite/worker:v1 --replicas=2',
      'kubectl expose deployment/web --port=80'
    ];
    var nodes = ['node-1', 'node-2', 'node-3'];
    var core = { web: 3, cache: 1, api: 1, worker: 2 };
    if (big) {
      run.push('kubectl create deployment db --image=postgres:16', 'kubectl create deployment shop --image=kite/shop:v1 --replicas=2', 'kubectl expose deployment/shop --port=80');
      nodes.push('node-4');
      core.db = 1; core.shop = 2;
    }
    var sim = new g.Shell({ k8s: { nodes: nodes }, run: run });
    sim.patrolCore = core;
    return sim;
  }
  var dep = function (s, name) { return s.kget('Deployment', name); };
  /* Changes a deployment the way a bad release would, so that "rollout undo" can take it back. */
  function release(s, name, change) {
    var d = dep(s, name);
    change(d.spec.template.spec.containers[0]);
    d.history.push(JSON.parse(JSON.stringify(d.spec.template)));
  }
  var drop = function (s, obj) { if (obj) s.k.objects.splice(s.k.objects.indexOf(obj), 1); };
  var scaled = function (name, n) { return function (s) { return s.healthy(name, n); }; };
  function nodeFault(name) {
    var node = function (s) { return s.kget('Node', name); };
    return { id: name, about: name, title: 'Disk errors on ' + name, story: name + ' is failing. Move its pods away safely.',
      hurt: function (s) { node(s).spec.unschedulable = false; }, ok: function (s) { return !node(s) || !!node(s).spec.unschedulable; },
      /* The disk is replaced shortly after, and the node returns. */
      after: function (s) { if (node(s)) node(s).spec.unschedulable = false; },
      look: 'kubectl describe node ' + name, fix: 'kubectl drain ' + name + ' --ignore-daemonsets', wrong: ['kubectl uncordon ' + name, 'kubectl rollout restart deployment/web'] };
  }

  /* about: what is affected (one incident at a time for each). wrong: tempting commands that do not help. */
  var INCIDENTS = [
    { id: 'image', about: 'web', title: 'web will not start', story: 'A release just went out and new web pods are failing.',
      hurt: function (s) { release(s, 'web', function (c) { c.image = 'nginx:oops'; }); }, ok: scaled('web', 3),
      look: 'kubectl get pods', fix: 'kubectl rollout undo deployment/web', wrong: ['kubectl scale deployment/web --replicas=6', 'kubectl rollout restart deployment/web'] },
    { id: 'spike', about: 'web', title: 'Traffic spike', story: 'A sale started. web needs 6 replicas to keep up.',
      hurt: function (s) { dep(s, 'web').spec.replicas = 3; }, ok: scaled('web', 6),
      look: 'kubectl get deploy', fix: 'kubectl scale deployment/web --replicas=6', wrong: ['kubectl rollout undo deployment/web', 'kubectl rollout restart deployment/web'] },
    { id: 'route', about: 'web', title: 'Nobody can reach web', story: 'The pods run, but the web Service has disappeared.',
      hurt: function (s) { drop(s, s.kget('Service', 'web')); }, ok: function (s) { return s.endpoints('web').length > 0; },
      look: 'kubectl get svc', fix: 'kubectl expose deployment/web --port=80', wrong: ['kubectl scale deployment/web --replicas=5', 'kubectl rollout restart deployment/web'] },
    { id: 'cache', about: 'cache', title: 'Cache is gone', story: 'Pages are slow: someone scaled cache to zero.',
      hurt: function (s) { dep(s, 'cache').spec.replicas = 0; }, ok: scaled('cache', 1),
      look: 'kubectl get deploy', fix: 'kubectl scale deployment/cache --replicas=1', wrong: ['kubectl rollout restart deployment/cache', 'kubectl delete pod cache'] },
    { id: 'env', about: 'api', title: 'api is crash looping', story: 'api restarts again and again. Its database setting is DB_URL=postgres://db.',
      hurt: function (s) { release(s, 'api', function (c) { c.env = []; }); }, ok: scaled('api', 1),
      look: 'kubectl logs deployment/api', fix: 'kubectl set env deployment/api DB_URL=postgres://db', wrong: ['kubectl rollout restart deployment/api', 'kubectl scale deployment/api --replicas=3'] },
    { id: 'crash', about: 'worker', title: 'Workers keep dying', story: 'The newest worker release exits as soon as it starts.',
      hurt: function (s) { release(s, 'worker', function (c) { c.command = ['sh', '-c', 'exit 1']; }); }, ok: scaled('worker', 2),
      look: 'kubectl logs deployment/worker', fix: 'kubectl rollout undo deployment/worker', wrong: ['kubectl rollout restart deployment/worker', 'kubectl scale deployment/worker --replicas=4'] },
    { id: 'config', about: 'worker', title: 'Missing config', story: 'worker now needs a ConfigMap named worker-config (MODE=prod) that nobody created.',
      hurt: function (s) { drop(s, s.kget('ConfigMap', 'worker-config')); release(s, 'worker', function (c) { c.envFrom = [{ configMapRef: { name: 'worker-config' } }]; }); }, ok: scaled('worker', 2),
      look: 'kubectl get pods', fix: 'kubectl create configmap worker-config --from-literal=MODE=prod', wrong: ['kubectl create secret generic worker-config --from-literal=MODE=prod', 'kubectl rollout restart deployment/worker'] },
    { id: 'miner', about: 'miner', title: 'Intruder in the cluster', story: 'A deployment called miner appeared. It is not yours.',
      hurt: function (s) { s.run('kubectl create deployment miner --image=busybox --replicas=3'); }, ok: function (s) { return !dep(s, 'miner'); },
      look: 'kubectl get deploy', fix: 'kubectl delete deployment miner', wrong: ['kubectl rollout undo deployment/miner', 'kubectl delete pod miner'] },
    nodeFault('node-2'),
    { id: 'db', about: 'db', big: true, title: 'Database is down', story: 'The db deployment was scaled to zero during a clean-up.',
      hurt: function (s) { dep(s, 'db').spec.replicas = 0; }, ok: scaled('db', 1),
      look: 'kubectl get deploy', fix: 'kubectl scale deployment/db --replicas=1', wrong: ['kubectl rollout restart deployment/db', 'kubectl delete pod db'] },
    { id: 'shopimage', about: 'shop', big: true, title: 'Bad shop release', story: 'The new shop image cannot be pulled.',
      hurt: function (s) { release(s, 'shop', function (c) { c.image = 'kite/shop:v9'; }); }, ok: scaled('shop', 2),
      look: 'kubectl get pods', fix: 'kubectl rollout undo deployment/shop', wrong: ['kubectl scale deployment/shop --replicas=4', 'kubectl rollout restart deployment/shop'] },
    { id: 'shopspike', about: 'shop', big: true, title: 'Checkout rush', story: 'Orders are piling up. shop needs 5 replicas.',
      hurt: function (s) { dep(s, 'shop').spec.replicas = 2; }, ok: scaled('shop', 5),
      look: 'kubectl get deploy', fix: 'kubectl scale deployment/shop --replicas=5', wrong: ['kubectl rollout undo deployment/shop', 'kubectl rollout restart deployment/shop'] },
    { id: 'resources', about: 'worker', title: 'Workers stuck Pending', story: 'A change asks for far more CPU than any node has.',
      hurt: function (s) { release(s, 'worker', function (c) { c.resources = { requests: { cpu: '8' } }; }); }, ok: scaled('worker', 2),
      look: 'kubectl describe pod worker', fix: 'kubectl rollout undo deployment/worker', wrong: ['kubectl scale deployment/worker --replicas=4', 'kubectl rollout restart deployment/worker'] },
    Object.assign(nodeFault('node-3'), { big: true })
  ];

  /* The campaign. Each incident of a level shows up once, in order, before any repeats.
     goal: fixes needed. max: incidents at once. gap: seconds between them. drain: health lost each second by each. */
  var LEVELS = [
    { name: 'First night', note: 'Learn to scale.', pool: ['spike', 'cache'], goal: 2, max: 1, gap: 14, drain: 0.4 },
    { name: 'Bad release', note: 'Roll back what broke.', pool: ['image', 'cache', 'spike'], goal: 3, max: 1, gap: 14, drain: 0.5 },
    { name: 'Lost traffic', note: 'Services and endpoints.', pool: ['route', 'image', 'spike'], goal: 3, max: 2, gap: 13, drain: 0.5 },
    { name: 'Crash loop', note: 'Read the logs.', pool: ['env', 'crash', 'cache'], goal: 3, max: 2, gap: 13, drain: 0.5 },
    { name: 'Intruder', note: 'Find what does not belong.', pool: ['miner', 'config', 'route'], goal: 4, max: 2, gap: 12, drain: 0.6 },
    { name: 'Failing node', note: 'Drain it safely.', pool: ['node-2', 'spike', 'crash'], goal: 4, max: 2, gap: 12, drain: 0.6 },
    { name: 'Bigger cluster', note: 'A shop and a database join.', big: true, pool: ['db', 'shopimage', 'route', 'shopspike'], goal: 4, max: 2, gap: 12, drain: 0.6 },
    { name: 'No room', note: 'Pods that cannot be scheduled.', big: true, pool: ['resources', 'node-3', 'db', 'env'], goal: 5, max: 3, gap: 11, drain: 0.6 },
    { name: 'Black Friday', note: 'Everyone is shopping.', big: true, pool: ['shopspike', 'spike', 'shopimage', 'cache', 'route'], goal: 6, max: 3, gap: 9, drain: 0.6 },
    { name: 'Meltdown', note: 'Anything can happen.', big: true, pool: INCIDENTS.map(function (x) { return x.id; }), goal: 8, max: 3, gap: 8, drain: 0.7 }
  ];

  var byId = function (id) { return INCIDENTS.filter(function (x) { return x.id === id; })[0]; };
  /* An incident only makes sense while the thing it breaks still exists. */
  function possible(s, x) {
    if (x.id.indexOf('node-') === 0) return !!s.kget('Node', x.about);
    return x.id === 'miner' || !!dep(s, x.about);
  }
  function free(s, x, active) { return possible(s, x) && !active.some(function (a) { return a.about === x.about; }); }

  g.PATROL = {
    INCIDENTS: INCIDENTS, LEVELS: LEVELS, newSim: newSim, byId: byId,
    /* The next incident, or null. level: a campaign level, or null for the endless night shift.
       spawned: how many this game has had. */
    pick: function (s, active, level, spawned) {
      if (level && spawned < level.pool.length) {
        var next = byId(level.pool[spawned]);
        if (free(s, next, active)) return next;
      }
      var pool = level ? level.pool.map(byId) : INCIDENTS;
      var open = pool.filter(function (x) { return free(s, x, active); });
      return open.length ? open[Math.floor(Math.random() * open.length)] : null;
    },
    /* Core apps that are down without an incident explaining it (for example, deleted by the player). */
    damage: function (s, active) {
      return Object.keys(s.patrolCore).filter(function (n) { return !s.healthy(n, 1) && !active.some(function (a) { return a.about === n; }); });
    },
    stars: function (health) { return health >= 70 ? 3 : health >= 40 ? 2 : 1; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
