/* Kubernetes and Helm simulator. The cluster is a list of manifests; pods are worked out from them. */
(function (g) {
  'use strict';
  var Shell = g.Shell, P = Shell.prototype;
  var own = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  var copy = function (o) { return JSON.parse(JSON.stringify(o)); };
  var IMAGES = /^(nginx|redis|postgres|httpd|busybox|kite\/(shop|api|web|worker))(:(latest|alpine|1\.\d+|16|7|v1|v2|v3))?$/;
  var KINDS = {
    po: 'Pod', pod: 'Pod', pods: 'Pod', deploy: 'Deployment', deployment: 'Deployment', deployments: 'Deployment',
    svc: 'Service', service: 'Service', services: 'Service', cm: 'ConfigMap', configmap: 'ConfigMap', configmaps: 'ConfigMap',
    secret: 'Secret', secrets: 'Secret', ns: 'Namespace', namespace: 'Namespace', namespaces: 'Namespace', no: 'Node', node: 'Node', nodes: 'Node',
    ing: 'Ingress', ingress: 'Ingress', pvc: 'PersistentVolumeClaim', persistentvolumeclaim: 'PersistentVolumeClaim', hpa: 'HorizontalPodAutoscaler',
    role: 'Role', roles: 'Role', rolebinding: 'RoleBinding', rolebindings: 'RoleBinding', sa: 'ServiceAccount', serviceaccount: 'ServiceAccount',
    endpoints: 'Endpoints', ep: 'Endpoints'
  };
  var ALIAS = { Deployment: 'deployment.apps', Service: 'service', ConfigMap: 'configmap', Ingress: 'ingress.networking.k8s.io', HorizontalPodAutoscaler: 'horizontalpodautoscaler.autoscaling', Role: 'role.rbac.authorization.k8s.io', RoleBinding: 'rolebinding.rbac.authorization.k8s.io' };
  var shown = function (kind) { return ALIAS[kind] || kind.toLowerCase(); };
  var clusterWide = { Namespace: 1, Node: 1 };

  Shell.pack(function (sim, setup) {
    var k = setup.k8s || {};
    sim.k = { objects: [], releases: {}, ns: 'default', badNodes: k.badNodes || {} };
    ['default', 'kube-system'].forEach(function (n) { sim.k.objects.push({ kind: 'Namespace', metadata: { name: n } }); });
    (k.nodes || ['node-1', 'node-2']).forEach(function (n) { sim.k.objects.push({ kind: 'Node', metadata: { name: n }, spec: {}, cpu: 2000 }); });
    (k.objects || []).forEach(function (o) { applyObj(sim, copy(o)); });
  });

  function find(sim, kind, name, ns) {
    return sim.k.objects.filter(function (o) { return o.kind === kind && o.metadata.name === name && (clusterWide[kind] || o.metadata.namespace === ns); })[0] || null;
  }
  function all(sim, kind, ns) {
    return sim.k.objects.filter(function (o) { return o.kind === kind && (clusterWide[kind] || ns === '*' || o.metadata.namespace === ns); });
  }
  function applyObj(sim, o, ns) {
    if (!clusterWide[o.kind]) o.metadata.namespace = o.metadata.namespace || ns || 'default';
    var old = find(sim, o.kind, o.metadata.name, o.metadata.namespace);
    if (o.kind === 'Deployment') {
      o.history = old ? old.history : [];
      o.spec.replicas = o.spec.replicas === undefined ? 1 : o.spec.replicas;
      if (!old || JSON.stringify(old.spec.template) !== JSON.stringify(o.spec.template)) o.history.push(copy(o.spec.template));
    }
    if (old) {
      if (JSON.stringify(old) === JSON.stringify(o)) return 'unchanged';
      sim.k.objects[sim.k.objects.indexOf(old)] = o; return 'configured';
    }
    sim.k.objects.push(o); return 'created';
  }
  function cpu(v) { if (v === undefined) return 0; v = String(v); return /m$/.test(v) ? parseFloat(v) : parseFloat(v) * 1000; }

  /* Every pod that the deployments (and bare pods) should have, with its status. */
  function pods(sim, ns) {
    var free = {}, nodes = all(sim, 'Node').filter(function (n) { return !n.spec.unschedulable && !sim.k.badNodes[n.metadata.name]; }), list = [], rr = 0;
    all(sim, 'Node').forEach(function (n) { free[n.metadata.name] = n.cpu; });
    var sources = all(sim, 'Deployment', '*').map(function (d) { return { d: d, spec: d.spec.template.spec, labels: d.spec.template.metadata.labels || {}, n: d.spec.replicas, ns: d.metadata.namespace, name: d.metadata.name + '-' + (7000 + d.history.length * 13) }; })
      .concat(all(sim, 'Pod', '*').map(function (p) { return { spec: p.spec, labels: p.metadata.labels || {}, n: 1, ns: p.metadata.namespace, name: p.metadata.name, bare: true }; }));
    sources.forEach(function (s) {
      for (var i = 0; i < s.n; i++) {
        var c = s.spec.containers[0], p = { name: s.bare ? s.name : s.name + '-' + 'abcdefghij'.charAt(i % 10) + (i + 1) + 'x', ns: s.ns, labels: s.labels, container: c, deploy: s.d && s.d.metadata.name, status: 'Running', ready: true, restarts: 0, node: '', events: [], log: [] };
        var need = cpu(c.resources && c.resources.requests && c.resources.requests.cpu);
        var node = null;
        for (var j = 0; j < nodes.length; j++) { var cand = nodes[(rr + j) % nodes.length]; if (free[cand.metadata.name] >= need) { node = cand; break; } }
        rr++;
        var claim = (s.spec.volumes || []).filter(function (v) { return v.persistentVolumeClaim; })[0];
        if (!node || (claim && !find(sim, 'PersistentVolumeClaim', claim.persistentVolumeClaim.claimName, s.ns))) {
          p.status = 'Pending'; p.ready = false;
          p.events.push('Warning  FailedScheduling  0/' + all(sim, 'Node').length + ' nodes are available: ' + (claim && node ? 'persistentvolumeclaim "' + claim.persistentVolumeClaim.claimName + '" not found.' : need > 2000 ? 'Insufficient cpu.' : 'node(s) were unschedulable or had insufficient cpu.'));
          list.push(p); continue;
        }
        free[node.metadata.name] -= need; p.node = node.metadata.name;
        var missing = null;
        var refs = (c.envFrom || []).map(function (e) { return e.configMapRef ? ['ConfigMap', e.configMapRef.name] : ['Secret', (e.secretRef || {}).name]; })
          .concat((c.env || []).filter(function (e) { return e.valueFrom; }).map(function (e) { var v = e.valueFrom; return v.configMapKeyRef ? ['ConfigMap', v.configMapKeyRef.name] : ['Secret', (v.secretKeyRef || {}).name]; }));
        refs.forEach(function (r) { if (!find(sim, r[0], r[1], s.ns)) missing = r; });
        if (!IMAGES.test(c.image)) {
          p.status = 'ImagePullBackOff'; p.ready = false;
          p.events.push('Warning  Failed  Failed to pull image "' + c.image + '": not found', 'Warning  Failed  Error: ImagePullBackOff');
        } else if (missing) {
          p.status = 'CreateContainerConfigError'; p.ready = false;
          p.events.push('Warning  Failed  Error: ' + missing[0].toLowerCase() + ' "' + missing[1] + '" not found');
        } else {
          var env = {}; (c.env || []).forEach(function (e) { env[e.name] = e.value === undefined ? '(from reference)' : e.value; });
          (c.envFrom || []).forEach(function (e) { var src = e.configMapRef && find(sim, 'ConfigMap', e.configMapRef.name, s.ns); if (src) Object.assign(env, src.data); });
          var crash = null;
          if (/kite\/api/.test(c.image) && !env.DB_URL && !(c.envFrom || []).length && !(c.env || []).some(function (e) { return e.name === 'DB_URL'; })) crash = 'fatal: environment variable DB_URL is not set';
          var cmd = (c.command || []).join(' ');
          if (/exit 1/.test(cmd)) crash = 'startup failed, exiting with code 1';
          if (crash) { p.status = 'CrashLoopBackOff'; p.ready = false; p.restarts = 6; p.log.push(crash); p.events.push('Warning  BackOff  Back-off restarting failed container'); }
          else p.log.push(/nginx/.test(c.image) ? 'start worker processes' : /api/.test(c.image) ? 'listening on :8080, database connected' : 'started');
          var probe = c.readinessProbe && c.readinessProbe.httpGet;
          if (!crash && probe && c.ports && c.ports[0] && probe.port !== c.ports[0].containerPort) { p.ready = false; p.events.push('Warning  Unhealthy  Readiness probe failed: connect: connection refused on port ' + probe.port); }
        }
        if (sim.k.badNodes[p.node]) { p.status = 'Unknown'; p.ready = false; }
        list.push(p);
      }
    });
    return list.filter(function (p) { return ns === '*' || p.ns === ns; });
  }
  function matches(labels, sel) { return !!sel && Object.keys(sel).every(function (k) { return labels[k] === sel[k]; }); }
  function endpoints(sim, svc) {
    var port = svc.spec.ports && svc.spec.ports[0], target = port && (port.targetPort || port.port);
    return pods(sim, svc.metadata.namespace).filter(function (p) { return p.ready && matches(p.labels, svc.spec.selector); })
      .filter(function (p) { var cp = p.container.ports && p.container.ports[0]; return !cp || cp.containerPort === target; })
      .map(function (p, i) { return '10.1.0.' + (i + 10) + ':' + target; });
  }

  /* Checks used by goals. */
  P.kget = function (kind, name, ns) { return find(this, kind, name, ns || 'default'); };
  P.kpods = function (ns) { return pods(this, ns || 'default'); };
  P.healthy = function (name, n, ns) {
    var d = find(this, 'Deployment', name, ns || 'default');
    var ps = pods(this, ns || 'default').filter(function (p) { return p.deploy === name; });
    return !!d && ps.length >= (n || 1) && ps.every(function (p) { return p.ready; });
  };
  P.endpoints = function (name, ns) { var s = find(this, 'Service', name, ns || 'default'); return s ? endpoints(this, s) : []; };
  P.image = function (name, ns) { var d = find(this, 'Deployment', name, ns || 'default'); return d ? d.spec.template.spec.containers[0].image : ''; };

  function table(rows) {
    var w = rows[0].map(function (h, i) { return Math.max.apply(null, rows.map(function (r) { return String(r[i]).length; })); });
    return rows.map(function (r) { return r.map(function (c, i) { return i === r.length - 1 ? String(c) : (String(c) + new Array(80).join(' ')).slice(0, w[i] + 3); }).join(''); }).join('\n');
  }
  /* Splits kubectl words into positionals and flags. */
  function parse(args) {
    var pos = [], f = {}, i, boolean = { A: 1, previous: 1, all: 1, 'all-namespaces': 1, 'ignore-daemonsets': 1, force: 1, 'delete-emptydir-data': 1, current: 1, 'dry-run': 1, w: 1, watch: 1, install: 1 };
    for (i = 0; i < args.length; i++) {
      var a = args[i];
      if (a === '--') { f.cmd = args.slice(i + 1); break; }
      if (a[0] !== '-') { pos.push(a); continue; }
      var eq = a.indexOf('='), key = a.replace(/^--?/, '').split('=')[0], val;
      if (a.indexOf('--') === 0 && eq > 0) val = a.slice(eq + 1);
      else if (boolean[key]) val = true;
      else val = args[++i];
      if (key === 'from-literal' || key === 'set') (f[key] || (f[key] = [])).push(val);
      else f[key] = val;
    }
    return { pos: pos, f: f };
  }
  function target(pos, at) {
    var a = pos[at] || '', b = pos[at + 1];
    if (a.indexOf('/') > 0) { var s = a.split('/'); return { kind: KINDS[s[0]], name: s[1] }; }
    return { kind: KINDS[a], name: b };
  }
  function deployment(name, image, replicas) {
    return { apiVersion: 'apps/v1', kind: 'Deployment', metadata: { name: name }, spec: { replicas: replicas, selector: { matchLabels: { app: name } }, template: { metadata: { labels: { app: name } }, spec: { containers: [{ name: image.split('/').pop().split(':')[0], image: image }] } } } };
  }
  function validate(o) {
    if (!o || typeof o !== 'object') return 'error: error validating data: not a Kubernetes object';
    if (!o.apiVersion || !o.kind) return 'error: error validating data: apiVersion and kind are required';
    if (!o.metadata || !o.metadata.name) return 'error: error validating data: metadata.name is required';
    if (o.kind === 'Deployment') {
      if (o.apiVersion !== 'apps/v1') return 'error: no matches for kind "Deployment" in version "' + o.apiVersion + '"';
      var s = o.spec;
      if (!s || !s.template || !s.template.spec || !s.template.spec.containers) return 'The Deployment "' + o.metadata.name + '" is invalid: spec.template.spec.containers: Required value';
      if (!s.selector || !matches((s.template.metadata || {}).labels || {}, s.selector.matchLabels)) return 'The Deployment "' + o.metadata.name + '" is invalid: spec.template.metadata.labels: `selector` does not match template `labels`';
    }
    if ((o.kind === 'Pod') && !(o.spec && o.spec.containers)) return 'error: spec.containers is required';
    return null;
  }

  Shell.add('kubectl', function (args, o, io, res) {
    var self = this, p = parse(args), verb = p.pos[0], f = p.f;
    var ns = f.n || f.namespace || self.k.ns, allNs = f.A || f['all-namespaces'];
    var notFound = function (kind, name) { io.err('Error from server (NotFound): ' + (ALIAS[kind] ? shown(kind).replace('.', 's.') : kind.toLowerCase() + 's') + ' "' + name + '" not found'); };
    if (!verb) return io.say('kubectl controls the cluster. Try: get, describe, logs, apply, create, scale, set, rollout, expose, delete');
    if (!clusterWide[ns] && !find(self, 'Namespace', ns) && verb !== 'create' && verb !== 'config') return io.err('Error from server (NotFound): namespaces "' + ns + '" not found');

    if (verb === 'get') {
      var kinds = (p.pos[1] || '').split(',');
      if (!p.pos[1]) return io.err('error: you must specify the type of resource to get');
      if (kinds[0] === 'all') kinds = ['pods', 'svc', 'deploy'];
      var printed = false;
      for (var i = 0; i < kinds.length; i++) {
        var t = target([kinds[i], p.pos[2]], 0), kind = t.kind;
        if (!kind) return io.err('error: the server doesn\'t have a resource type "' + kinds[i] + '"');
        var scope = allNs ? '*' : ns;
        if (t.name && kind !== 'Pod' && kind !== 'Endpoints' && !find(self, kind, t.name, ns)) return notFound(kind, t.name);
        if (f.o === 'yaml' && t.name) {
          var obj = copy(find(self, kind, t.name, ns)); if (!obj) return notFound(kind, t.name); delete obj.history; delete obj.cpu;
          io.say(g.jsyaml ? g.jsyaml.dump(obj).replace(/\n$/, '') : JSON.stringify(obj, null, 2)); continue;
        }
        var list = kind === 'Pod' ? pods(self, scope) : kind === 'Endpoints' ? all(self, 'Service', scope) : all(self, kind, scope);
        if (t.name) list = list.filter(function (x) { return (x.name || x.metadata.name) === t.name; });
        if (f.l) { var kv = f.l.split('='); list = list.filter(function (x) { return (x.labels || (x.metadata.labels || {}))[kv[0]] === kv[1]; }); }
        if (!list.length) { if (t.name) return notFound(kind, t.name); continue; }
        printed = true;
        var rows;
        if (kind === 'Pod') {
          rows = [['NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE']].concat(list.map(function (x) { return [x.name, (x.ready ? 1 : 0) + '/1', x.status, x.restarts, '5m']; }));
          if (f.o === 'wide') rows = rows.map(function (r, n) { return r.concat(n ? list[n - 1].node || '<none>' : 'NODE'); });
        } else if (kind === 'Deployment') {
          rows = [['NAME', 'READY', 'UP-TO-DATE', 'AVAILABLE', 'AGE']].concat(list.map(function (d) {
            var ready = pods(self, d.metadata.namespace).filter(function (x) { return x.deploy === d.metadata.name && x.ready; }).length;
            return [d.metadata.name, ready + '/' + d.spec.replicas, d.spec.replicas, ready, '5m'];
          }));
        } else if (kind === 'Service') {
          rows = [['NAME', 'TYPE', 'CLUSTER-IP', 'PORT(S)', 'AGE']].concat(list.map(function (s, n) { return [s.metadata.name, s.spec.type || 'ClusterIP', '10.96.0.' + (20 + n), (s.spec.ports || []).map(function (q) { return q.port + '/TCP'; }).join(','), '5m']; }));
        } else if (kind === 'Endpoints') {
          rows = [['NAME', 'ENDPOINTS', 'AGE']].concat(list.map(function (s) { return [s.metadata.name, endpoints(self, s).join(',') || '<none>', '5m']; }));
        } else if (kind === 'Node') {
          rows = [['NAME', 'STATUS', 'AGE']].concat(list.map(function (n) { return [n.metadata.name, (self.k.badNodes[n.metadata.name] ? 'NotReady' : 'Ready') + (n.spec.unschedulable ? ',SchedulingDisabled' : ''), '30d']; }));
        } else if (kind === 'HorizontalPodAutoscaler') {
          rows = [['NAME', 'REFERENCE', 'MINPODS', 'MAXPODS']].concat(list.map(function (h) { return [h.metadata.name, 'Deployment/' + h.spec.scaleTargetRef.name, h.spec.minReplicas, h.spec.maxReplicas]; }));
        } else rows = [['NAME', 'AGE']].concat(list.map(function (x) { return [x.metadata.name, '5m']; }));
        if (allNs) rows = rows.map(function (r, n) { return [n ? (list[n - 1].ns || list[n - 1].metadata.namespace || '') : 'NAMESPACE'].concat(r); });
        io.say(table(rows));
      }
      if (!printed) io.say('No resources found' + (allNs ? '' : ' in ' + ns + ' namespace') + '.');
      return;
    }

    if (verb === 'describe') {
      var t = target(p.pos, 1);
      if (!t.kind) return io.err('error: the server doesn\'t have a resource type "' + p.pos[1] + '"');
      if (t.kind === 'Pod') {
        var hits = pods(self, ns).filter(function (x) { return !t.name || x.name === t.name || x.name.indexOf(t.name) === 0; });
        if (!hits.length) return notFound('Pod', t.name || '');
        var x = hits[0];
        self.seen['describe:pod'] = true;
        return io.say('Name:    ' + x.name + '\nNamespace: ' + x.ns + '\nNode:    ' + (x.node || '<none>') + '\nLabels:  ' + Object.keys(x.labels).map(function (k) { return k + '=' + x.labels[k]; }).join(',') + '\nStatus:  ' + x.status + '\nContainers:\n  ' + x.container.name + ':\n    Image: ' + x.container.image + '\n    Restart Count: ' + x.restarts + (x.container.resources ? '\n    Requests/Limits: ' + JSON.stringify(x.container.resources) : '') + '\nEvents:\n  ' + (x.events.join('\n  ') || '<none>'));
      }
      var obj = find(self, t.kind, t.name, ns);
      if (!obj) return notFound(t.kind, t.name || '');
      self.seen['describe:' + t.kind.toLowerCase()] = true;
      if (t.kind === 'Service') return io.say('Name: ' + t.name + '\nSelector: ' + Object.keys(obj.spec.selector || {}).map(function (k) { return k + '=' + obj.spec.selector[k]; }).join(',') + '\nPort: ' + obj.spec.ports[0].port + '\nTargetPort: ' + (obj.spec.ports[0].targetPort || obj.spec.ports[0].port) + '\nEndpoints: ' + (endpoints(self, obj).join(',') || '<none>'));
      if (t.kind === 'Node') return io.say('Name: ' + t.name + '\nUnschedulable: ' + !!obj.spec.unschedulable + '\nConditions:\n  Ready: ' + (self.k.badNodes[t.name] ? 'Unknown (' + self.k.badNodes[t.name] + ')' : 'True') + '\nAllocatable: cpu ' + obj.cpu + 'm');
      var view = copy(obj); delete view.history;
      return io.say(g.jsyaml ? g.jsyaml.dump(view).replace(/\n$/, '') : JSON.stringify(view, null, 2));
    }

    if (verb === 'logs') {
      var want = (p.pos[1] || '').replace(/^(deploy|deployment|pod)\//, '');
      if (!want) return io.err('error: expected POD or TYPE/NAME');
      var pod = pods(self, ns).filter(function (x) { return x.name === want || x.deploy === want; })[0];
      if (!pod) return notFound('Pod', want);
      if (pod.status === 'Pending' || pod.status === 'ImagePullBackOff' || pod.status === 'CreateContainerConfigError') return io.err('Error from server (BadRequest): container "' + pod.container.name + '" in pod "' + pod.name + '" is waiting to start: ' + pod.status);
      self.seen['logs:' + (pod.deploy || pod.name)] = true;
      return io.say(pod.log.join('\n'));
    }

    if (verb === 'apply' || verb === 'create' && f.f) {
      if (!f.f) return io.err('error: must specify -f');
      if (!g.jsyaml) return io.err('error: the YAML library did not load. Reload the page.');
      var names = self.isDir(f.f) ? self.list(f.f).filter(function (n) { return /\.ya?ml$/.test(n); }).map(function (n) { return f.f.replace(/\/$/, '') + '/' + n; }) : [f.f];
      return names.forEach(function (file) {
        var r = self.read(file);
        if (r.error) return io.err('error: the path "' + file + '" does not exist');
        var docs;
        try { docs = g.jsyaml.loadAll(r.text).filter(Boolean); }
        catch (e) { return io.err('error: error parsing ' + file + ': ' + String(e.reason || e.message) + (e.mark ? ' (line ' + (e.mark.line + 1) + ')' : '')); }
        docs.forEach(function (d) {
          var bad = validate(d);
          if (bad) return io.err(bad);
          var did = applyObj(self, copy(d), ns);
          io.say(shown(d.kind) + '/' + d.metadata.name + ' ' + did);
        });
      });
    }

    if (verb === 'create') {
      var type = p.pos[1], name = p.pos[2], obj2 = null;
      if (type === 'secret') { name = p.pos[3]; }
      if (!name) return io.err('error: a name is required');
      var kv = {}; (f['from-literal'] || []).forEach(function (s) { var i = s.indexOf('='); kv[s.slice(0, i)] = s.slice(i + 1); });
      if (type === 'deployment' || type === 'deploy') { if (!f.image) return io.err('error: required flag(s) "image" not set'); obj2 = deployment(name, f.image, +(f.replicas || 1)); }
      else if (type === 'configmap' || type === 'cm') obj2 = { kind: 'ConfigMap', metadata: { name: name }, data: kv };
      else if (type === 'secret') obj2 = { kind: 'Secret', metadata: { name: name }, type: 'Opaque', data: kv };
      else if (type === 'namespace' || type === 'ns') obj2 = { kind: 'Namespace', metadata: { name: name } };
      else if (type === 'serviceaccount' || type === 'sa') obj2 = { kind: 'ServiceAccount', metadata: { name: name } };
      else if (type === 'role') obj2 = { kind: 'Role', metadata: { name: name }, rules: [{ verbs: String(f.verb || '').split(','), resources: String(f.resource || '').split(',') }] };
      else if (type === 'rolebinding') obj2 = { kind: 'RoleBinding', metadata: { name: name }, roleRef: f.role, subject: f.serviceaccount ? 'system:serviceaccount:' + f.serviceaccount : f.user };
      else return io.err('error: unknown resource type "' + type + '"');
      if (find(self, obj2.kind, name, ns)) return io.err('Error from server (AlreadyExists): ' + obj2.kind.toLowerCase() + 's "' + name + '" already exists');
      applyObj(self, obj2, ns);
      return io.say(shown(obj2.kind) + '/' + name + ' created');
    }
    if (verb === 'run') {
      if (!p.pos[1] || !f.image) return io.err('error: usage: kubectl run NAME --image=IMAGE');
      applyObj(self, { kind: 'Pod', metadata: { name: p.pos[1], labels: { run: p.pos[1] } }, spec: { containers: [{ name: p.pos[1], image: f.image }] } }, ns);
      return io.say('pod/' + p.pos[1] + ' created');
    }

    if (verb === 'delete') {
      if (f.f) {
        var r2 = self.read(f.f); if (r2.error || !g.jsyaml) return io.err('error: the path "' + f.f + '" does not exist');
        return g.jsyaml.loadAll(r2.text).filter(Boolean).forEach(function (d) { var h = find(self, d.kind, d.metadata.name, ns); if (!h) return notFound(d.kind, d.metadata.name); self.k.objects.splice(self.k.objects.indexOf(h), 1); io.say(shown(d.kind) + ' "' + d.metadata.name + '" deleted'); });
      }
      var t2 = target(p.pos, 1);
      if (!t2.kind || !t2.name) return io.err('error: resource type and name are required');
      if (t2.kind === 'Pod') {
        var found = pods(self, ns).filter(function (x) { return x.name === t2.name; })[0];
        if (!found) return notFound('Pod', t2.name);
        var bare = find(self, 'Pod', t2.name, ns);
        if (bare) self.k.objects.splice(self.k.objects.indexOf(bare), 1);
        return io.say('pod "' + t2.name + '" deleted');
      }
      var hit = find(self, t2.kind, t2.name, ns);
      if (!hit) return notFound(t2.kind, t2.name);
      self.k.objects.splice(self.k.objects.indexOf(hit), 1);
      return io.say(shown(t2.kind) + ' "' + t2.name + '" deleted');
    }

    var dep = function (t) {
      if (t.kind !== 'Deployment' || !t.name) { io.err('error: name a deployment, for example deployment/web'); return null; }
      var d = find(self, 'Deployment', t.name, ns); if (!d) notFound('Deployment', t.name); return d;
    };
    var roll = function (d, change) { change(d.spec.template.spec.containers[0]); d.history.push(copy(d.spec.template)); };
    if (verb === 'scale') {
      var d = dep(target(p.pos, 1)); if (!d) return;
      var n = Number(f.replicas); if (!(n >= 0 && n <= 50)) return io.err('error: --replicas=COUNT is required (0 to 50 here)');
      d.spec.replicas = n; return io.say('deployment.apps/' + d.metadata.name + ' scaled');
    }
    if (verb === 'set') {
      var what = p.pos[1], d3 = dep(target(p.pos, 2)); if (!d3) return;
      if (what === 'image') {
        var pair = p.pos.filter(function (x) { return x.indexOf('=') > 0; })[0];
        if (!pair) return io.err('error: at least one image update is required: container=image');
        var cname = pair.split('=')[0], cur = d3.spec.template.spec.containers[0];
        if (cname !== cur.name && cname !== '*') return io.err('error: unable to find container named "' + cname + '"');
        roll(d3, function (c) { c.image = pair.slice(cname.length + 1); });
        return io.say('deployment.apps/' + d3.metadata.name + ' image updated');
      }
      if (what === 'env') {
        var from = f.from && f.from.split('/');
        roll(d3, function (c) {
          if (from) (c.envFrom || (c.envFrom = [])).push(from[0] === 'secret' ? { secretRef: { name: from[1] } } : { configMapRef: { name: from[1] } });
          p.pos.filter(function (x) { return x.indexOf('=') > 0; }).forEach(function (x) { var i = x.indexOf('='); c.env = (c.env || []).filter(function (e) { return e.name !== x.slice(0, i); }); c.env.push({ name: x.slice(0, i), value: x.slice(i + 1) }); });
        });
        return io.say('deployment.apps/' + d3.metadata.name + ' env updated');
      }
      if (what === 'resources') {
        var res2 = function (s) { var r = {}; String(s).split(',').forEach(function (x) { var y = x.split('='); r[y[0]] = y[1]; }); return r; };
        roll(d3, function (c) { c.resources = c.resources || {}; if (f.limits) c.resources.limits = res2(f.limits); if (f.requests) c.resources.requests = res2(f.requests); });
        return io.say('deployment.apps/' + d3.metadata.name + ' resource requirements updated');
      }
      return io.err('error: this simulator supports set image, set env and set resources');
    }
    if (verb === 'rollout') {
      var sub = p.pos[1], d4 = dep(target(p.pos, 2)); if (!d4) return;
      if (sub === 'status') {
        if (self.healthy(d4.metadata.name, d4.spec.replicas, ns)) return io.say('deployment "' + d4.metadata.name + '" successfully rolled out');
        return io.err('Waiting for deployment "' + d4.metadata.name + '" rollout to finish: pods are not ready\nerror: timed out waiting for the condition');
      }
      if (sub === 'history') return io.say('deployment.apps/' + d4.metadata.name + '\nREVISION  IMAGE\n' + d4.history.map(function (h, i) { return (i + 1) + '         ' + h.spec.containers[0].image; }).join('\n'));
      if (sub === 'undo') {
        var to = f['to-revision'] ? d4.history[+f['to-revision'] - 1] : d4.history[d4.history.length - 2];
        if (!to) return io.err('error: no rollout history found for deployment "' + d4.metadata.name + '"');
        d4.spec.template = copy(to); d4.history.push(copy(to));
        return io.say('deployment.apps/' + d4.metadata.name + ' rolled back');
      }
      if (sub === 'restart') return io.say('deployment.apps/' + d4.metadata.name + ' restarted');
      return io.err('error: unknown rollout command "' + sub + '"');
    }
    if (verb === 'expose') {
      var d5 = dep(target(p.pos, 1)); if (!d5) return;
      if (!f.port) return io.err('error: couldn\'t find port via --port flag');
      var sname = f.name || d5.metadata.name;
      applyObj(self, { kind: 'Service', metadata: { name: sname }, spec: { type: f.type || 'ClusterIP', selector: copy(d5.spec.selector.matchLabels), ports: [{ port: +f.port, targetPort: +(f['target-port'] || f.port) }] } }, ns);
      return io.say('service/' + sname + ' exposed');
    }
    if (verb === 'autoscale') {
      var d6 = dep(target(p.pos, 1)); if (!d6) return;
      if (!f.max) return io.err('error: required flag(s) "max" not set');
      applyObj(self, { kind: 'HorizontalPodAutoscaler', metadata: { name: d6.metadata.name }, spec: { scaleTargetRef: { name: d6.metadata.name }, minReplicas: +(f.min || 1), maxReplicas: +f.max, cpu: f['cpu-percent'] || f.cpu || '80%' } }, ns);
      return io.say('horizontalpodautoscaler.autoscaling/' + d6.metadata.name + ' autoscaled');
    }
    if (verb === 'cordon' || verb === 'uncordon' || verb === 'drain') {
      var nn = p.pos[1], node = find(self, 'Node', nn);
      if (!node) return notFound('Node', nn || '');
      node.spec.unschedulable = verb !== 'uncordon';
      if (verb === 'drain') {
        if (!f['ignore-daemonsets']) { node.spec.unschedulable = true; return io.err('node/' + nn + ' cordoned\nerror: unable to drain node: cannot delete DaemonSet-managed Pods (use --ignore-daemonsets to ignore)'); }
        return io.say('node/' + nn + ' cordoned\nnode/' + nn + ' drained');
      }
      return io.say('node/' + nn + (verb === 'cordon' ? ' cordoned' : ' uncordoned'));
    }
    if (verb === 'auth' && p.pos[1] === 'can-i') {
      var v = p.pos[2], r = p.pos[3], who = f.as;
      if (!who) return io.say('yes');
      var ok = all(self, 'RoleBinding', ns).some(function (b) {
        var role = find(self, 'Role', b.roleRef, ns);
        return b.subject === who && role && role.rules.some(function (rl) { return rl.verbs.indexOf(v) >= 0 && rl.resources.indexOf(r) >= 0; });
      });
      if (!ok) io.fail();
      return io.say(ok ? 'yes' : 'no');
    }
    if (verb === 'config' && p.pos[1] === 'set-context') {
      if (f.namespace) self.k.ns = f.namespace;
      return io.say('Context "kite" modified.');
    }
    io.err('error: unknown command "' + verb + '" for this simulator');
  }, { raw: true, usage: 'kubectl <command> [TYPE] [NAME] [flags]' });

  /* A chart is a folder with Chart.yaml and values.yaml; it renders one deployment and service. */
  Shell.add('helm', function (args, o, io) {
    var self = this, p = parse(args), verb = p.pos[0], name = p.pos[1], chart = p.pos[2], ns = p.f.n || this.k.ns;
    var rel = self.k.releases[name];
    if (verb === 'list' || verb === 'ls') return io.say(table([['NAME', 'REVISION', 'STATUS', 'CHART']].concat(Object.keys(self.k.releases).map(function (n) { var r = self.k.releases[n]; return [n, r.revs.length, 'deployed', r.chart]; }))));
    function deploy(v) {
      applyObj(self, deployment(name, v.image, v.replicas), ns);
    }
    if (verb === 'install' || verb === 'upgrade') {
      if (!name || !chart) return io.err('Error: "helm ' + verb + '" requires a release name and a chart');
      if (verb === 'install' && rel) return io.err('Error: INSTALLATION FAILED: cannot re-use a name that is still in use');
      if (verb === 'upgrade' && !rel && !p.f.install) return io.err('Error: UPGRADE FAILED: "' + name + '" has no deployed releases');
      var file = self.read(chart.replace(/\/$/, '') + '/values.yaml');
      if (file.error) return io.err('Error: chart "' + chart + '" not found');
      if (!g.jsyaml) return io.err('Error: the YAML library did not load. Reload the page.');
      var values;
      try { values = g.jsyaml.load(file.text) || {}; if (p.f.f) values = Object.assign(values, g.jsyaml.load(self.read(p.f.f).text)); }
      catch (e) { return io.err('Error: cannot parse values: ' + (e.reason || e.message)); }
      (p.f.set || []).forEach(function (s) { var kv = s.split('='); values[kv[0]] = /^\d+$/.test(kv[1]) ? +kv[1] : kv[1]; });
      var v = { image: values.image || 'nginx', replicas: values.replicaCount === undefined ? 1 : values.replicaCount };
      rel = rel || (self.k.releases[name] = { chart: chart.replace(/\/$/, '').split('/').pop(), revs: [] });
      rel.revs.push(v); deploy(v);
      return io.say('Release "' + name + '" ' + (verb === 'install' ? 'has been installed' : 'has been upgraded') + '.\nREVISION: ' + rel.revs.length + '\nSTATUS: deployed');
    }
    if (!rel) return io.err(name ? 'Error: release: not found' : 'Helm: try install, upgrade, rollback, list, history, uninstall');
    if (verb === 'history') return io.say(table([['REVISION', 'IMAGE', 'REPLICAS']].concat(rel.revs.map(function (r, i) { return [i + 1, r.image, r.replicas]; }))));
    if (verb === 'rollback') {
      var to = rel.revs[chart ? +chart - 1 : rel.revs.length - 2];
      if (!to) return io.err('Error: release has no such revision');
      rel.revs.push(to); deploy(to);
      return io.say('Rollback was a success! Happy Helming!');
    }
    if (verb === 'uninstall') {
      var d = find(self, 'Deployment', name, ns); if (d) self.k.objects.splice(self.k.objects.indexOf(d), 1);
      delete self.k.releases[name];
      return io.say('release "' + name + '" uninstalled');
    }
    io.err('Error: unknown command "' + verb + '" for "helm"');
  }, { raw: true, usage: 'helm <install|upgrade|rollback|list|history|uninstall>' });

  /* Setup helpers for content files. */
  g.k8s = {
    deploy: function (name, image, replicas, extra) {
      var d = deployment(name, image, replicas);
      if (extra) Object.assign(d.spec.template.spec.containers[0], extra);
      return d;
    },
    svc: function (name, app, port, targetPort) { return { kind: 'Service', metadata: { name: name }, spec: { selector: { app: app }, ports: [{ port: port, targetPort: targetPort || port }] } }; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
