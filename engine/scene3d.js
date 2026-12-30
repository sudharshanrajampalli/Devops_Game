/* The 3D architecture view: what runs where, what talks to what, and why it matters.
   model() reads a simulator and returns plain data (tested in Node). view() draws it on a canvas in real perspective. */
(function (g) {
  'use strict';

  var APP_LINKS = { web: ['api'], api: ['db', 'cache'], shop: ['db', 'cache'], worker: ['cache'] };

  /* Spreads n things along x, centred. */
  function spread(i, n, gap) { return (i - (n - 1) / 2) * gap; }

  /* Where each thing goes: z is depth (users in front, control plane at the back), y is height. */
  /* The namespace to draw: the current one if it runs anything, else one that does. */
  function space(sim) {
    var used = sim.k.objects.filter(function (o) { return o.kind === 'Deployment' || o.kind === 'Pod'; }).map(function (o) { return o.metadata.namespace; }).filter(function (n) { return n !== 'kube-system'; });
    return [sim.k.ns, 'default'].filter(function (n) { return used.indexOf(n) >= 0; })[0] || used[0] || 'default';
  }
  function k8sModel(sim) {
    var ns = space(sim);
    var items = [], links = [], byId = {};
    function put(o) { items.push(o); byId[o.id] = o; return o; }
    function link(a, b, state, what) { if (byId[a] && byId[b]) links.push({ from: a, to: b, state: state || 'ok', what: what || 'traffic' }); }
    var objs = function (kind) { return sim.k.objects.filter(function (o) { return o.kind === kind && (kind === 'Node' || o.metadata.namespace === ns); }); };
    var pods = sim.kpods(ns), nodes = objs('Node'), services = objs('Service'), deps = objs('Deployment');

    put({ id: 'users', label: 'Users', kind: 'users', x: 0, y: 30, z: -330, w: 60, h: 34, d: 34, state: 'ok', info: ['Real people opening your app. They never talk to a pod directly: they reach a Service.'] });

    services.forEach(function (s, i) {
      var name = s.metadata.name, ends = sim.endpoints(name, ns).length;
      put({ id: 'svc:' + name, label: 'svc ' + name, kind: 'service', x: spread(i, services.length, 150), y: 70, z: -200, w: 80, h: 18, d: 40, state: ends ? 'ok' : 'bad',
        info: ['Service: one stable address in front of changing pods.', 'Endpoints ready: ' + ends + (ends ? '' : '. Nothing is behind it, so requests fail.'),
          'It picks pods by label: ' + Object.keys(s.spec.selector || {}).map(function (k) { return k + '=' + s.spec.selector[k]; }).join(', ')],
        commands: ['kubectl describe svc ' + name, 'kubectl get endpoints'] });
      link('users', 'svc:' + name, ends ? 'ok' : 'bad');
    });

    var wide = 150, names = nodes.map(function (n) { return n.metadata.name; });
    var waiting = pods.filter(function (p) { return !p.node; });
    var platforms = names.concat(waiting.length ? ['waiting'] : []);
    var height = {};
    platforms.forEach(function (name, i) {
      var node = nodes[i], off = node && node.spec.unschedulable, bad = node && sim.k.badNodes[name];
      var x = spread(i, platforms.length, wide + 24), here = pods.filter(function (p) { return node ? p.node === name : !p.node; });
      var used = here.reduce(function (n, p) { var c = p.container.resources && p.container.resources.requests && p.container.resources.requests.cpu; return n + (c ? (/m$/.test(c) ? parseFloat(c) : c * 1000) : 0); }, 0);
      put({ id: 'node:' + name, label: node ? name + (off ? ' (cordoned)' : '') : 'Not scheduled', kind: 'platform', x: x, y: 0, z: 0, w: wide, h: 10, d: 170, state: !node || bad ? 'bad' : off ? 'off' : 'ok',
        info: node ? ['Node: a machine that runs pods. Its kubelet starts the containers.', 'Pods here: ' + here.length + '. CPU requested: ' + used + 'm of ' + node.cpu + 'm.',
          off ? 'Cordoned: no new pods are placed here.' : 'Open for new pods.'] : ['The scheduler found no node with room for these pods.'],
        commands: node ? ['kubectl describe node ' + name] : ['kubectl get pods'] });
      here.forEach(function (p, j) {
        var state = p.ready ? 'ok' : p.status === 'Pending' ? 'wait' : 'bad';
        var col = j % 3, row = Math.floor(j / 3) % 3, level = Math.floor(j / 9);
        put({ id: 'pod:' + p.name, label: p.deploy || p.name, kind: 'pod', x: x + spread(col, 3, 46), y: 24 + level * 40, z: spread(row, 3, 52), w: 34, h: 28, d: 34, state: state,
          info: ['Pod ' + p.name + ': ' + (p.ready ? 'Running and ready' : p.status), 'Image: ' + p.container.image, p.node ? 'On ' + p.node : 'Not on any node yet',
            p.ready ? 'A pod is disposable: its Deployment replaces it if it dies.' : 'Look at describe and logs to find why.'],
          commands: ['kubectl describe pod ' + p.name, 'kubectl logs ' + p.name] });
      });
      height[name] = 1;
    });

    services.forEach(function (s) {
      var sel = s.spec.selector || {};
      pods.forEach(function (p) {
        if (Object.keys(sel).every(function (k) { return p.labels[k] === sel[k]; })) link('svc:' + s.metadata.name, 'pod:' + p.name, p.ready ? 'ok' : 'bad');
      });
    });
    /* Which app calls which: one line from a pod of the caller to a pod of the callee. */
    Object.keys(APP_LINKS).forEach(function (from) {
      var a = pods.filter(function (p) { return p.deploy === from; })[0];
      APP_LINKS[from].forEach(function (to) {
        if (!a || !deps.some(function (d) { return d.metadata.name === to; })) return;
        var ups = pods.filter(function (p) { return p.deploy === to; }), b = ups.filter(function (p) { return p.ready; })[0] || ups[0];
        if (b) link('pod:' + a.name, 'pod:' + b.name, b.ready ? 'ok' : 'bad', 'app');
      });
    });

    var plane = [['api', 'API server', 'Every kubectl command and every component goes through it.', 'kubectl get all'],
      ['etcd', 'etcd', 'The database of the cluster: the desired state is stored here.', 'kubectl get deploy'],
      ['sched', 'Scheduler', 'Chooses a node for each new pod, based on free CPU and memory.', 'kubectl get pods -o wide'],
      ['ctrl', 'Controllers', 'Compare the desired state with what runs, and close the gap: ' + deps.length + ' deployments.', 'kubectl get deploy']];
    plane.forEach(function (c, i) {
      put({ id: 'cp:' + c[0], label: c[1], kind: 'control', x: spread(i, plane.length, 130), y: 90, z: 240, w: 76, h: 40, d: 40, state: 'ok', info: ['Control plane. ' + c[2]], commands: [c[3]] });
    });
    link('cp:api', 'cp:etcd', 'ok', 'control'); link('cp:api', 'cp:sched', 'ok', 'control'); link('cp:api', 'cp:ctrl', 'ok', 'control');
    names.forEach(function (n) { link('cp:api', 'node:' + n, sim.k.badNodes[n] ? 'bad' : 'ok', 'control'); });

    var configs = objs('ConfigMap').concat(objs('Secret'));
    configs.forEach(function (c, i) {
      var name = c.metadata.name;
      put({ id: c.kind + ':' + name, label: name, kind: 'config', x: spread(i, configs.length, 90), y: 30, z: 150, w: 34, h: 30, d: 34, state: 'ok',
        info: [c.kind + ': settings kept outside the image, given to pods when they start.'], commands: ['kubectl describe ' + c.kind.toLowerCase() + ' ' + name] });
      pods.forEach(function (p) { if ((p.container.envFrom || []).some(function (e) { var r = e.configMapRef || e.secretRef; return r && r.name === name; })) link(c.kind + ':' + name, 'pod:' + p.name, 'ok', 'config'); });
    });

    var ready = pods.filter(function (p) { return p.ready; }).length;
    var insights = ['namespace ' + ns, nodes.length + ' nodes', ready + ' of ' + pods.length + ' pods ready', services.length + ' services'];
    deps.forEach(function (d) {
      var mine = pods.filter(function (p) { return p.deploy === d.metadata.name; });
      if (mine.length < 1) insights.push('⚠ ' + d.metadata.name + ' has no pods');
      else if (mine.some(function (p) { return !p.ready; })) insights.push('⚠ ' + d.metadata.name + ' is not healthy');
      else if (mine.length === 1) insights.push(d.metadata.name + ' has one copy: a single point of failure');
    });
    services.forEach(function (s) { if (!sim.endpoints(s.metadata.name, ns).length) insights.push('⚠ service ' + s.metadata.name + ' has no endpoints'); });
    return { items: items, links: links, insights: insights };
  }

  function dockerModel(sim) {
    var items = [], links = [], byId = {}, d = sim.d;
    function put(o) { items.push(o); byId[o.id] = o; return o; }
    function link(a, b, state, what) { if (byId[a] && byId[b]) links.push({ from: a, to: b, state: state || 'ok', what: what || 'traffic' }); }
    var nets = d.networks.filter(function (n) { return n !== 'none' && n !== 'host' || d.containers.some(function (c) { return c.network === n; }); });
    var up = d.containers.filter(function (c) { return c.up; }).length;

    put({ id: 'users', label: 'Your browser', kind: 'users', x: 0, y: 30, z: -320, w: 60, h: 34, d: 34, state: 'ok', info: ['Outside Docker. It reaches a container only through a published port.'] });
    put({ id: 'engine', label: 'Docker engine', kind: 'control', x: -200, y: 80, z: 230, w: 90, h: 40, d: 40, state: 'ok', info: ['The daemon that the docker command talks to. It builds images and runs containers.'], commands: ['docker ps -a'] });

    var images = Object.keys(d.images);
    images.forEach(function (tag, i) {
      put({ id: 'img:' + tag, label: tag, kind: 'image', x: spread(i % 5, Math.min(5, images.length), 95) + 60, y: 40 + Math.floor(i / 5) * 40, z: 210, w: 56, h: 24, d: 44, state: 'ok',
        info: ['Image ' + tag + ': a read-only template. Containers are started from it.'], commands: ['docker history ' + tag, 'docker images'] });
      link('engine', 'img:' + tag, 'ok', 'control');
    });

    var widths = nets.map(function (n) { return Math.max(1, Math.min(3, d.containers.filter(function (c) { return c.network === n; }).length)) * 62 + 30; });
    var total = widths.reduce(function (a, b) { return a + b + 24; }, -24), left = -total / 2;
    nets.forEach(function (net, i) {
      var here = d.containers.filter(function (c) { return c.network === net; }), x = left + widths[i] / 2;
      left += widths[i] + 24;
      put({ id: 'net:' + net, label: 'network ' + net, kind: 'platform', x: x, y: 0, z: 0, w: widths[i], h: 10, d: 140, state: 'ok',
        info: ['Network ' + net + ': containers on it can reach each other.', net === 'bridge' ? 'On the default bridge they cannot find each other by name.' : 'On your own network, containers find each other by name.', 'Containers: ' + here.length],
        commands: ['docker network ls'] });
      here.forEach(function (c, j) {
        var looping = !c.up && c.restart !== 'no' && c.exit;
        put({ id: 'c:' + c.name, label: c.name, kind: 'container', x: x + spread(j % 3, Math.min(3, here.length), 62), y: 26 + Math.floor(j / 6) * 42, z: spread(Math.floor(j / 3) % 2, Math.min(2, Math.ceil(here.length / 3)), 62), w: 42, h: 32, d: 42,
          state: c.up ? 'ok' : c.exit ? 'bad' : 'off',
          info: ['Container ' + c.name + ': ' + (c.up ? 'running' : looping ? 'restarting again and again' : 'stopped, exit code ' + c.exit), 'Image: ' + c.image,
            c.ports.length ? 'Published: ' + c.ports.map(function (p) { return 'host ' + p.host + ' to ' + p.cont; }).join(', ') : 'No published port: unreachable from outside.'],
          commands: ['docker logs ' + c.name, 'docker inspect ' + c.name] });
        c.ports.forEach(function (p) {
          var id = 'port:' + p.host;
          if (!byId[id]) { put({ id: id, label: ':' + p.host, kind: 'service', x: x + spread(j % 3, Math.min(3, here.length), 62), y: 40, z: -170, w: 44, h: 18, d: 30, state: c.up ? 'ok' : 'bad', info: ['Port ' + p.host + ' of your machine, forwarded to port ' + p.cont + ' in the container.'], commands: ['docker ps'] }); link('users', id, c.up ? 'ok' : 'bad'); }
          link(id, 'c:' + c.name, c.up ? 'ok' : 'bad');
        });
        if (images.indexOf(c.image.indexOf(':') > 0 ? c.image : c.image + ':latest') >= 0) link('img:' + (c.image.indexOf(':') > 0 ? c.image : c.image + ':latest'), 'c:' + c.name, 'ok', 'config');
      });
    });

    d.volumes.forEach(function (v, i) {
      put({ id: 'vol:' + v, label: 'volume ' + v, kind: 'config', x: spread(i, d.volumes.length, 100), y: -70, z: 30, w: 50, h: 26, d: 50, state: 'ok',
        info: ['Volume ' + v + ': data that stays when a container is removed.'], commands: ['docker volume ls'] });
      d.containers.forEach(function (c) { if (c.volumes.some(function (m) { return m.src === v; })) link('c:' + c.name, 'vol:' + v, 'ok', 'config'); });
    });

    var insights = [up + ' of ' + d.containers.length + ' containers running', images.length + ' images', d.volumes.length + ' volumes'];
    d.containers.forEach(function (c) {
      if (!c.up && c.exit) insights.push('⚠ ' + c.name + ' crashed');
      else if (c.up && /postgres|mysql/.test(c.image) && !c.volumes.length) insights.push('⚠ ' + c.name + ' has no volume: its data is lost when removed');
    });
    if (!d.containers.length) insights.push('No containers yet: run one and watch it appear');
    return { items: items, links: links, insights: insights };
  }

  /* A Linux server: who reaches which port, what runs, how full the disk is, and the files around you. */
  function linuxModel(sim) {
    var items = [], links = [], byId = {};
    function put(o) { items.push(o); byId[o.id] = o; return o; }
    function link(a, b, state, what) { if (byId[a] && byId[b]) links.push({ from: a, to: b, state: state || 'ok', what: what || 'traffic' }); }
    var procs = sim.procs.slice(0, 10), services = Object.keys(sim.services), pct = sim.diskPercent();
    put({ id: 'users', label: 'Users', kind: 'users', x: 0, y: 30, z: -320, w: 60, h: 34, d: 34, state: 'ok', info: ['People and programs that connect to this server through a port.'] });
    put({ id: 'host', label: sim.host, kind: 'platform', x: 0, y: 0, z: 0, w: 420, h: 10, d: 220, state: 'ok', info: ['This server: one kernel running every process you see on it.'], commands: ['uptime', 'free'] });
    services.forEach(function (name, i) {
      var s = sim.services[name];
      put({ id: 'svc:' + name, label: name, kind: 'pod', x: spread(i, services.length, 130), y: 36, z: -60, w: 66, h: 44, d: 50, state: s.active ? 'ok' : 'bad',
        info: ['Service ' + name + ': ' + (s.active ? 'running' : s.failed ? 'failed to start' : 'stopped'), 'systemd starts, stops and restarts it.', s.port ? 'It listens on port ' + s.port + '.' : 'It has no port.'],
        commands: ['systemctl status ' + name, 'journalctl -u ' + name] });
    });
    procs.forEach(function (p, i) {
      var hot = (p.cpu || 0) > 50;
      if (p.port) {
        var id = 'port:' + p.port;
        if (!byId[id]) { put({ id: id, label: ':' + p.port, kind: 'service', x: spread(Object.keys(byId).filter(function (k) { return k.indexOf('port:') === 0; }).length, 4, 100), y: 40, z: -180, w: 46, h: 16, d: 26, state: 'ok', info: ['Port ' + p.port + ': the door where ' + p.cmd + ' is listening.'], commands: ['ss -ltnp'] }); link('users', id); }
      }
      if (p.service && byId['svc:' + p.service]) { link('port:' + p.port, 'svc:' + p.service); return; }
      put({ id: 'pid:' + p.pid, label: p.cmd.split(' ')[0].split('/').pop(), kind: 'pod', x: spread(i % 5, 5, 76), y: 24 + Math.floor(i / 5) * 40, z: 40, w: 36, h: hot ? 60 : 26, d: 36, state: hot ? 'bad' : 'ok',
        info: ['Process ' + p.pid + ': ' + p.cmd, 'CPU ' + (p.cpu || 0) + '%, owner ' + (p.user || 'root'), hot ? 'It is taking most of the processor.' : 'A process is a running program.'],
        commands: ['ps aux', 'top'] });
      if (p.port) link('port:' + p.port, 'pid:' + p.pid);
    });
    var tall = Math.max(10, pct * 1.4);
    put({ id: 'disk', label: 'disk ' + pct + '%', kind: 'pod', x: 265, y: tall / 2, z: 60, w: 50, h: tall, d: 50, state: pct >= 90 ? 'bad' : pct >= 75 ? 'wait' : 'ok',
      info: ['The disk is ' + pct + '% full.', 'When it fills up, programs can no longer write and start to fail.'], commands: ['df -h', 'du -h /var/log'] });
    var here = sim.list(sim.cwd).slice(0, 12);
    if (here.length) put({ id: 'cwd', label: sim.cwd, kind: 'platform', x: 0, y: 0, z: 230, w: 420, h: 8, d: 110, state: 'ok', info: ['The folder you are in. Its files and folders stand on this shelf.'], commands: ['ls -l'] });
    here.forEach(function (name, i) {
      var path = sim.cwd.replace(/\/$/, '') + '/' + name, n = sim.node(path), dir = n.type === 'd';
      var mode = ('00' + (n.mode & 511).toString(8)).slice(-3), open = !dir && (n.mode & 2);
      put({ id: 'file:' + name, label: name, kind: dir ? 'image' : 'config', x: spread(i % 6, Math.min(6, here.length), 68), y: 22 + Math.floor(i / 6) * 34, z: 230, w: dir ? 40 : 28, h: dir ? 28 : 34, d: dir ? 34 : 14, state: 'ok',
        info: [(dir ? 'Folder ' : 'File ') + path, 'Owner ' + n.owner + ', permissions ' + mode + (open ? ': anyone can change it.' : '.')], commands: ['ls -l ' + (dir ? path : sim.cwd)] });
    });
    var down = services.filter(function (n) { return !sim.services[n].active; });
    var insights = [procs.length + ' processes', (services.length - down.length) + ' of ' + services.length + ' services running', 'disk ' + pct + '%'];
    down.forEach(function (n) { insights.push('⚠ ' + n + ' is down'); });
    if (pct >= 90) insights.push('⚠ disk almost full');
    procs.forEach(function (p) { if ((p.cpu || 0) > 50) insights.push('⚠ process ' + p.pid + ' is using ' + p.cpu + '% CPU'); });
    return { items: items, links: links, insights: insights };
  }

  var MODELS = { docker: dockerModel, linux: linuxModel, k8s: k8sModel };

  /* Every picture gets your terminal, wired to the part your commands talk to first. */
  function withYou(model) {
    var hub = model.hub || ['cp:api', 'engine', 'host'].filter(function (id) { return model.items.some(function (o) { return o.id === id; }); })[0];
    var at = model.items.filter(function (o) { return o.id === hub; })[0];
    if (!at) return model;
    model.items.push({ id: 'you', label: 'You', kind: 'users', x: Math.max(-330, at.x - 90), y: 130, z: -90, w: 56, h: 26, d: 26, state: 'ok', info: ['Your terminal. Run a command and watch where it goes.'] });
    model.links.push({ from: 'you', to: hub, state: 'ok', what: 'control' });
    return model;
  }
  /* The parts a command touched: new or changed ones, else those it names, else the part it talks to. */
  function touched(before, after, line) {
    var old = {};
    before.items.forEach(function (o) { old[o.id] = o.state + '|' + o.label + '|' + o.info.join('|'); });
    var ids = after.items.filter(function (o) { return o.id !== 'you' && old[o.id] !== o.state + '|' + o.label + '|' + o.info.join('|'); }).map(function (o) { return o.id; });
    var changed = ids.length > 0, gone = before.items.filter(function (o) { return !after.items.some(function (n) { return n.id === o.id; }); }).map(function (o) { return o.label; });
    if (!ids.length) {
      var words = line.split(/[\s\/=:]+/);
      ids = after.items.filter(function (o) { return o.id !== 'you' && words.indexOf(o.label) >= 0; }).map(function (o) { return o.id; });
    }
    if (!ids.length) { var first = after.links.filter(function (l) { return l.from === 'you'; })[0]; if (first) ids = [first.to]; }
    return { ids: ids.slice(0, 8), changed: changed, gone: gone };
  }
  /* The route from your terminal to a part, along the connections. */
  function route(model, to) {
    var from = { you: null }, queue = ['you'];
    while (queue.length && !(to in from)) {
      var at = queue.shift();
      model.links.forEach(function (l) {
        var next = l.from === at ? l.to : l.to === at ? l.from : null;
        if (next !== null && !(next in from)) { from[next] = at; queue.push(next); }
      });
    }
    if (!(to in from)) return ['you', to];
    var path = [to];
    while (from[path[0]]) path.unshift(from[path[0]]);
    return path;
  }

  /* ---------- drawing ---------- */
  var COLORS = { ok: [63, 185, 119], bad: [229, 83, 83], wait: [224, 160, 0], off: [125, 138, 150], users: [150, 120, 230], service: [56, 150, 230], control: [110, 120, 210], platform: [86, 110, 135], config: [215, 150, 60], image: [70, 170, 185] };
  var LINKS = { traffic: '#3fb977', app: '#3896e6', control: 'rgba(140,150,220,.45)', config: 'rgba(215,150,60,.7)', bad: '#e55353' };
  function colorOf(o) {
    if (o.color && o.state === 'ok') return o.color;
    if (o.kind === 'users') return COLORS.users;
    if (o.kind === 'pod' || o.kind === 'container') return COLORS[o.state];
    return o.state === 'bad' ? COLORS.bad : o.state === 'off' ? COLORS.off : COLORS[o.kind];
  }
  function shade(c, k) { return 'rgb(' + c.map(function (v) { return Math.min(255, Math.round(v * k)); }).join(',') + ')'; }

  /* host: element to fill. opt: { type: 'k8s'|'docker', sim: function, run: function(command) or null, paused: function }.
     Returns { stop } to end the animation. */
  function view(host, opt) {
    var doc = g.document, el = function (tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
    var caption = el('p', 'scene-command'), flight = null, born = {}, known = null, tour = null, canvas = el('canvas'), strip = el('div', 'scene-insights'), panel = el('div', 'scene-info'), bar = el('div', 'scene-bar');
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', '3D architecture. Arrow keys turn it, plus and minus zoom, Enter steps through the parts.');
    var ctx = canvas.getContext('2d');
    var yaw = -0.35, pitch = 0.52, zoom = 1, picked = null, model = null, shown = '', drawn = [], alive = true, frame = 0, last = 0;
    var still = g.matchMedia && g.matchMedia('(prefers-reduced-motion: reduce)').matches;
    function button(text, label, fn) { var b = el('button', 'btn', text); b.type = 'button'; b.setAttribute('aria-label', label); b.onclick = fn; bar.appendChild(b); }
    button('⟲', 'Turn left', function () { yaw -= 0.3; });
    button('⟳', 'Turn right', function () { yaw += 0.3; });
    button('＋', 'Zoom in', function () { zoom = Math.min(2.6, zoom * 1.2); });
    button('－', 'Zoom out', function () { zoom = Math.max(0.6, zoom / 1.2); });
    button('⌂', 'Reset the view', function () { yaw = -0.35; pitch = 0.52; zoom = 1; });
    function stopTour() { if (tour) g.clearInterval(tour); tour = null; play.textContent = '▶ Tour'; }
    function step(steps, i) {
      var found = null;
      while (i < steps.length && !found) {
        found = model.items.filter(function (o) { return o.id.indexOf(steps[i][0]) === 0; })[0];
        if (!found) i++;
      }
      if (!found) { stopTour(); caption.textContent = 'End of the tour.'; flight = null; return steps.length; }
      picked = found.id; info();
      caption.className = 'scene-command';
      caption.textContent = (i + 1) + '/' + steps.length + '  ' + steps[i][1];
      flight = { start: null, ids: [found.id], failed: false, paths: [route(model, found.id)] };
      return i + 1;
    }
    var play = el('button', 'btn', '▶ Tour');
    play.type = 'button';
    play.onclick = function () {
      if (tour) return stopTour();
      var steps = model.tour || [], i = step(steps, 0);
      if (i >= steps.length) return;
      play.textContent = '■ Stop tour';
      tour = g.setInterval(function () { i = step(steps, i); }, 3500);
    };
    bar.appendChild(play);
    var legend = el('p', 'muted scene-legend', 'Drag to turn. Tap a part to learn what it does. Dots show live connections. Red means broken.');
    host.textContent = '';
    [strip, caption, canvas, bar, panel, legend].forEach(function (e) { host.appendChild(e); });

    function info() {
      var o = picked && model.items.filter(function (x) { return x.id === picked; })[0];
      var text = o ? o.id + o.info.join('|') : 'none';
      if (text === shown) return;
      shown = text;
      panel.textContent = '';
      if (!o) { panel.appendChild(el('p', 'muted', 'Tap any box for its story.')); return; }
      panel.appendChild(el('strong', null, o.label));
      o.info.forEach(function (line) { panel.appendChild(el('p', null, line)); });
      (o.commands || []).forEach(function (c) {
        var b = el(opt.run ? 'button' : 'code', opt.run ? 'choice' : null, c);
        if (opt.run) { b.type = 'button'; b.onclick = function () { opt.run(c); }; }
        panel.appendChild(b);
      });
    }
    function refresh() {
      model = MODELS[opt.type](opt.sim());
      withYou(model);
      var have = {};
      model.items.forEach(function (o) {
        have[o.id] = o;
        if (!known || known[o.id] || o.kind === 'platform') return;
        var from = model.links.filter(function (l) { return l.to === o.id && known[l.from] && l.from !== 'you' && l.what !== 'control'; })[0];
        born[o.id] = { start: null, from: from ? known[from.from] : null };
      });
      known = have;
      var text = model.insights.join('\n');
      if (strip.getAttribute('data-text') !== text) {
        strip.setAttribute('data-text', text);
        strip.textContent = '';
        model.insights.forEach(function (i) { strip.appendChild(el('span', i.indexOf('⚠') === 0 ? 'warn' : null, i)); });
      }
      info();
    }

    function draw(time) {
      var dpr = g.devicePixelRatio || 1, W = canvas.clientWidth, H = canvas.clientHeight;
      if (!W) return;
      if (canvas.width !== Math.round(W * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      var far = 900, reach = model.items.reduce(function (m, o) { return Math.max(m, Math.abs(o.x) + o.w / 2); }, 230);
      var scale = Math.min(W / (reach * 2.15), H / 520) * zoom;
      var cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
      function project(x, y, z) {
        var x1 = x * cy - z * sy, z1 = x * sy + z * cy;
        var y1 = y * cp + z1 * sp, z2 = z1 * cp - y * sp;
        var k = far / (far + z2) * scale;
        return { x: W / 2 + x1 * k, y: H * 0.56 - y1 * k, z: z2, k: k };
      }
      /* floor grid */
      ctx.strokeStyle = 'rgba(120,150,180,.18)'; ctx.lineWidth = 1;
      for (var i = -8; i <= 8; i++) {
        [[i * 60, -360, i * 60, 300], [-480, i * 41 - 30, 480, i * 41 - 30]].forEach(function (l) {
          var a = project(l[0], -90, l[1]), b = project(l[2], -90, l[3]);
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        });
      }
      function paint(o, k) { ctx.fillStyle = shade(colorOf(o), k); ctx.fill(); ctx.strokeStyle = picked === o.id ? '#fff' : 'rgba(0,0,0,.35)'; ctx.lineWidth = picked === o.id ? 2 : 1; ctx.stroke(); }
      function path(points) { ctx.beginPath(); points.forEach(function (p, n) { ctx[n ? 'lineTo' : 'moveTo'](p.x, p.y); }); ctx.closePath(); }
      function solid(item) {
        /* new parts grow as they travel out from whatever made them */
        var o = item, at = born[item.id];
        if (at !== undefined && !still) {
          if (at.start === null) at.start = time;
          var t = Math.min(1, (time - at.start) / 900), ease = 1 - Math.pow(1 - t, 3), from = at.from || { x: item.x, y: item.y + 70, z: item.z };
          if (t === 1) delete born[item.id];
          else o = Object.assign({}, item, { x: from.x + (item.x - from.x) * ease, y: from.y + (item.y - from.y) * ease, z: from.z + (item.z - from.z) * ease, w: item.w * (0.3 + 0.7 * ease), h: item.h * (0.3 + 0.7 * ease), d: item.d * (0.3 + 0.7 * ease) });
        }
        if (o.kind !== 'platform' && o.y - o.h / 2 > -40) {
          /* a soft shadow on the floor under it */
          ctx.beginPath();
          for (var n = 0; n <= 12; n++) { var p = project(o.x + Math.cos(n / 12 * 6.283) * o.w * 0.6, 6, o.z + Math.sin(n / 12 * 6.283) * o.d * 0.6); ctx[n ? 'lineTo' : 'moveTo'](p.x, p.y); }
          ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.fill();
        }
        if (o.shape === 'sphere') {
          var c = project(o.x, o.y, o.z), r = o.w / 2 * c.k, grad = ctx.createRadialGradient(c.x - r * 0.35, c.y - r * 0.4, r * 0.1, c.x, c.y, r);
          grad.addColorStop(0, shade(colorOf(o), 1.55)); grad.addColorStop(1, shade(colorOf(o), 0.65));
          ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, 7); ctx.fillStyle = grad; ctx.fill();
          if (picked === o.id) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke(); }
          return hit(o, c);
        }
        if (o.shape === 'cylinder') {
          var ring = function (y) { var out = []; for (var i = 0; i < 18; i++) out.push(project(o.x + Math.cos(i / 18 * 6.283) * o.w / 2, y, o.z + Math.sin(i / 18 * 6.283) * o.d / 2)); return out; };
          var top = ring(o.y + o.h / 2), low = ring(o.y - o.h / 2);
          top.map(function (p, i) { var j = (i + 1) % 18; return { q: [p, top[j], low[j], low[i]], z: p.z + top[j].z, l: 0.62 + 0.45 * Math.abs(Math.cos(i / 18 * 6.283 + yaw)) }; })
            .sort(function (a, b) { return b.z - a.z; }).forEach(function (f) { path(f.q); ctx.fillStyle = shade(colorOf(o), f.l); ctx.fill(); });
          path(top); paint(o, 1.2);
          return hit(o, project(o.x, o.y, o.z));
        }
        box(o);
        if (o.shape === 'doc') {
          /* lines of writing on the front */
          ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 1;
          [0.22, 0, -0.22].forEach(function (up) {
            var a = project(o.x - o.w * 0.32, o.y + o.h * up, o.z - o.d / 2), b = project(o.x + o.w * (up < 0 ? 0.05 : 0.32), o.y + o.h * up, o.z - o.d / 2);
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
          });
        }
      }
      function box(o) {
        var hw = o.w / 2, hh = o.h / 2, hd = o.d / 2, pulse = o.state === 'bad' && !still ? 1 + 0.18 * Math.sin(time / 160) : 1;
        var P = [[-hw, -hh, -hd], [hw, -hh, -hd], [hw, hh, -hd], [-hw, hh, -hd], [-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd], [-hw, hh, hd]]
          .map(function (v) { return project(o.x + v[0], o.y + v[1], o.z + v[2]); });
        var faces = [[[3, 2, 6, 7], 1.15], [[0, 1, 2, 3], 0.9], [[5, 4, 7, 6], 0.9], [[1, 5, 6, 2], 0.68], [[4, 0, 3, 7], 0.68]];
        faces.map(function (f) { return { p: f[0].map(function (n) { return P[n]; }), l: f[1], z: f[0].reduce(function (s, n) { return s + P[n].z; }, 0) }; })
          .sort(function (a, b) { return b.z - a.z; }).slice(2).forEach(function (f) {
            ctx.beginPath(); f.p.forEach(function (p, n) { ctx[n ? 'lineTo' : 'moveTo'](p.x, p.y); }); ctx.closePath();
            ctx.fillStyle = shade(colorOf(o), f.l * pulse * (o.kind === 'platform' ? 0.6 : 1)); ctx.fill();
            ctx.strokeStyle = picked === o.id ? '#fff' : 'rgba(0,0,0,.35)'; ctx.lineWidth = picked === o.id ? 2 : 1; ctx.stroke();
          });
        var c = project(o.x, o.y, o.z);
        hit(o, c);
      }
      function hit(o, c) {
        drawn.push({ id: o.id, x: c.x, y: c.y, r: Math.max(16, o.w * c.k * 0.55), z: c.z, kind: o.kind });
      }
      drawn = [];
      model.items.filter(function (o) { return o.kind === 'platform'; }).map(function (o) { return { o: o, z: project(o.x, o.y, o.z).z }; })
        .sort(function (a, b) { return b.z - a.z; }).forEach(function (e) { box(e.o); });
      var at = {};
      model.items.forEach(function (o) { at[o.id] = project(o.x, o.kind === 'platform' ? o.y + 6 : o.y, o.z); });
      model.links.forEach(function (l, n) {
        var a = at[l.from], b = at[l.to];
        if (!a || !b) return;
        var color = l.state === 'bad' ? LINKS.bad : LINKS[l.what];
        ctx.strokeStyle = color; ctx.lineWidth = l.what === 'control' ? 1 : 1.6; ctx.globalAlpha = 0.65;
        ctx.setLineDash(l.state === 'bad' || l.what === 'control' || l.what === 'config' ? [5, 5] : []);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        ctx.setLineDash([]); ctx.globalAlpha = 1;
        /* packets travel only along healthy links */
        if (l.state === 'ok' && !still) {
          var t = ((time / (l.what === 'control' ? 2600 : 1500)) + n * 0.137) % 1;
          ctx.fillStyle = l.what === 'control' ? '#aab4f0' : color;
          ctx.beginPath(); ctx.arc(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, l.what === 'control' ? 2 : 3.2, 0, 7); ctx.fill();
        }
      });
      model.items.filter(function (o) { return o.kind !== 'platform'; }).map(function (o) { return { o: o, z: project(o.x, o.y, o.z).z }; })
        .sort(function (a, b) { return b.z - a.z; }).forEach(function (e) { solid(e.o); });
      fly(time, at);
      ctx.textAlign = 'center';
      var ink = g.getComputedStyle(canvas).color;
      model.items.forEach(function (o) {
        if (!o.label) return;
        var lit = flight && flight.ids.indexOf(o.id) >= 0;
        if ((o.kind === 'pod' || o.kind === 'image' || o.kind === 'config') && W < 560 && picked !== o.id && !lit) return;
        var p = o.kind === 'platform' ? project(o.x, o.y - 30, o.z - o.d / 2) : project(o.x, o.y + o.h / 2 + 9, o.z);
        ctx.font = (picked === o.id ? '700 ' : '600 ') + (o.kind === 'pod' ? 10 : 11) + 'px ui-monospace, Consolas, monospace';
        ctx.fillStyle = ink;
        ctx.fillText(o.label.length > 18 ? o.label.slice(0, 17) + '…' : o.label, p.x, p.y);
      });
    }

    /* Flies your command through the picture to whatever it changed. */
    function command(line, failed) {
      stopTour();
      var before = model;
      refresh();
      var hit = touched(before, model, line);
      flight = { start: null, ids: hit.ids, failed: failed, paths: hit.ids.map(function (id) { return route(model, id); }) };
      var names = hit.ids.map(function (id) { var o = model.items.filter(function (x) { return x.id === id; })[0]; return o ? o.label : ''; }).filter(Boolean).slice(0, 4).join(', ');
      caption.textContent = '$ ' + line + (failed ? '  ✗ failed' : hit.changed ? '  → changed ' + names : hit.gone.length ? '  → removed ' + hit.gone.slice(0, 3).join(', ') : '  → looked at ' + names);
      caption.className = 'scene-command' + (failed ? ' bad' : '');
    }
    function fly(time, at) {
      if (!flight) return;
      if (flight.start === null) flight.start = time;
      var age = time - flight.start;
      if (age > 4000) { flight = null; return; }
      var color = flight.failed ? '#e55353' : '#ffd23f';
      flight.paths.forEach(function (path) {
        var pts = path.map(function (id) { return at[id]; }).filter(Boolean);
        if (pts.length < 2) return;
        ctx.strokeStyle = color; ctx.lineWidth = 3.5; ctx.globalAlpha = Math.min(1, (4000 - age) / 900);
        ctx.beginPath(); pts.forEach(function (p, i) { ctx[i ? 'lineTo' : 'moveTo'](p.x, p.y); }); ctx.stroke();
        var t = still ? 1 : Math.min(1, age / 1400), seg = Math.min(pts.length - 2, Math.floor(t * (pts.length - 1))), k = t * (pts.length - 1) - seg;
        var x = pts[seg].x + (pts[seg + 1].x - pts[seg].x) * k, y = pts[seg].y + (pts[seg + 1].y - pts[seg].y) * k;
        ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.fill();
        if (t === 1) {
          var end = pts[pts.length - 1];
          ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(end.x, end.y, 20 + (still ? 0 : (age / 40) % 16), 0, 7); ctx.stroke();
        }
        ctx.globalAlpha = 1;
      });
    }

    function loop(time) {
      if (!alive) return;
      frame = g.requestAnimationFrame(loop);
      if (!model || time - last > 500) { last = time; refresh(); }
      draw(time);
    }
    function pick(x, y) {
      var best = null;
      drawn.forEach(function (d) {
        var dist = Math.hypot(d.x - x, d.y - y);
        if (dist > d.r) return;
        /* small things win over the platform under them */
        var score = dist + (d.kind === 'platform' ? 1000 : 0);
        if (!best || score < best.score) best = { id: d.id, score: score };
      });
      picked = best ? best.id : null; info();
    }
    var drag = null;
    canvas.addEventListener('pointerdown', function (e) { drag = { x: e.clientX, y: e.clientY, moved: 0 }; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      yaw -= dx * 0.008; pitch = Math.max(0.12, Math.min(1.25, pitch + dy * 0.006));
      drag.x = e.clientX; drag.y = e.clientY;
    });
    canvas.addEventListener('pointerup', function (e) {
      if (drag && drag.moved < 6) { var r = canvas.getBoundingClientRect(); pick(e.clientX - r.left, e.clientY - r.top); }
      drag = null;
    });
    canvas.addEventListener('pointercancel', function () { drag = null; });
    canvas.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') yaw -= 0.2;
      else if (e.key === 'ArrowRight') yaw += 0.2;
      else if (e.key === 'ArrowUp') pitch = Math.min(1.25, pitch + 0.12);
      else if (e.key === 'ArrowDown') pitch = Math.max(0.12, pitch - 0.12);
      else if (e.key === '+' || e.key === '=') zoom = Math.min(2.6, zoom * 1.2);
      else if (e.key === '-') zoom = Math.max(0.6, zoom / 1.2);
      else if (e.key === 'Enter') {
        var ids = model.items.map(function (o) { return o.id; });
        picked = ids[(ids.indexOf(picked) + 1) % ids.length]; info();
      } else return;
      e.preventDefault();
    });
    refresh();
    frame = g.requestAnimationFrame(loop);
    return { command: command, stop: function () { stopTour(); alive = false; g.cancelAnimationFrame(frame); } };
  }

  g.SCENE = { space: space, k8s: k8sModel, docker: dockerModel, linux: linuxModel, models: MODELS, touched: touched, route: route, withYou: withYou, view: view };
})(typeof window !== 'undefined' ? window : globalThis);
