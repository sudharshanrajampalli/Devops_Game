/* Server Rescue: rules and levels of the live Linux game. The screen is in engine.js. */
(function (g) {
  'use strict';
  var NGINX = 'server {\n  listen 80;\n  location / { proxy_pass http://127.0.0.1:8080; }\n}\n';
  var LOG = '/var/log/app/app.log', CONF = '/etc/nginx/nginx.conf', ENV = '/etc/api/api.env', KEY = '/etc/app/secret.key', JOB = '/opt/app/backup.sh';
  var CORE = ['nginx', 'api', 'postgres'];

  function newSim() {
    return new g.Shell({
      host: 'web01',
      system: {
        '/etc': { nginx: { 'nginx.conf': NGINX, 'nginx.conf.bak': NGINX }, api: { 'api.env': 'DB_URL=postgres://db\n', 'api.env.example': 'DB_URL=postgres://db\n' }, app: { 'secret.key': 'k3y\n' } },
        '/var': { log: { app: { 'app.log': 'service started\n' } } },
        '/opt': { app: { 'backup.sh': '#!/bin/bash\necho backup done\n' } }
      },
      services: {
        nginx: { active: true, enabled: true, port: 80, conf: CONF, bad: 'servr' },
        api: { active: true, enabled: true, port: 8080, needs: ENV },
        postgres: { active: true, enabled: true, port: 5432 }
      },
      procs: [
        { pid: 640, cmd: 'sshd', port: 22 }, { pid: 701, cmd: 'nginx', port: 80, service: 'nginx', cpu: 2 },
        { pid: 702, cmd: 'api', port: 8080, service: 'api', cpu: 6 }, { pid: 703, cmd: 'postgres', port: 5432, service: 'postgres', cpu: 4 }
      ],
      run: ['sudo chmod 600 ' + KEY, 'sudo chmod 755 ' + JOB]
    });
  }
  var mode = function (s, p) { var n = s.node(p); return n ? n.mode : 0; };
  var up = function (name) { return function (s) { return s.active(name); }; };
  var proc = function (s, re) { return s.procs.filter(function (p) { return re.test(p.cmd); })[0]; };
  function asRoot(s, lines) { lines.forEach(function (c) { s.run('sudo ' + c); }); }

  /* about: what is affected (one incident at a time for each). fix and wrong may need the simulator, for process numbers. */
  var INCIDENTS = [
    { id: 'nginx', about: 'nginx', title: 'Website is down', story: 'nginx has stopped. Visitors get nothing.',
      hurt: function (s) { asRoot(s, ['systemctl stop nginx']); }, ok: up('nginx'), look: 'systemctl status nginx',
      fix: 'sudo systemctl start nginx', wrong: ['sudo systemctl restart api', 'systemctl status nginx'] },
    { id: 'config', about: 'nginx', title: 'Bad nginx config', story: 'Someone edited nginx.conf and nginx will not start. A backup sits next to it.',
      hurt: function (s) { s.node(CONF).text = NGINX.replace('server', 'servr'); asRoot(s, ['systemctl restart nginx']); }, ok: up('nginx'), look: 'sudo nginx -t',
      fix: 'sudo cp ' + CONF + '.bak ' + CONF + ' && sudo systemctl start nginx', wrong: ['sudo systemctl restart nginx', 'sudo nginx -t'] },
    { id: 'port', about: 'nginx', title: 'Port 80 is taken', story: 'A stray program grabbed port 80, so nginx cannot start.',
      hurt: function (s) { asRoot(s, ['systemctl stop nginx']); s.procs.push({ pid: 5150, cmd: 'python3 -m http.server 80', port: 80 }); }, ok: up('nginx'), look: 'ss -ltnp',
      fix: 'sudo kill 5150 && sudo systemctl start nginx', wrong: ['sudo systemctl start nginx', 'sudo systemctl restart api'] },
    { id: 'env', about: 'api', title: 'API will not start', story: 'The api settings file is gone. An example file is beside it.',
      hurt: function (s) { asRoot(s, ['rm ' + ENV, 'systemctl restart api']); }, ok: up('api'), look: 'journalctl -u api',
      fix: 'sudo cp ' + ENV + '.example ' + ENV + ' && sudo systemctl start api', wrong: ['sudo systemctl start api', 'sudo touch /etc/api/env'] },
    { id: 'db', about: 'postgres', title: 'Database stopped', story: 'postgres is not running and orders are failing.',
      hurt: function (s) { asRoot(s, ['systemctl stop postgres']); }, ok: up('postgres'), look: 'systemctl --failed',
      fix: 'sudo systemctl start postgres', wrong: ['sudo systemctl restart api', 'sudo systemctl start nginx'] },
    { id: 'disk', about: 'disk', title: 'Disk almost full', story: 'A log under /var/log has grown out of control.',
      hurt: function (s) { var f = s.node(LOG); f.size = 29e9; }, ok: function (s) { return s.diskPercent() < 90; }, look: 'du -h /var/log',
      fix: 'sudo truncate -s 0 ' + LOG, wrong: ['du -h /var/log', 'df -h'] },
    { id: 'miner', about: 'cpu', title: 'CPU is pinned', story: 'An unknown program is eating the processor, and it ignores a polite kill.',
      hurt: function (s) { s.procs.push({ pid: 6666, cmd: '/tmp/.x/miner', cpu: 97, stubborn: true, user: 'www-data' }); }, ok: function (s) { return !proc(s, /miner/); }, look: 'top',
      fix: 'sudo kill -9 6666', wrong: ['sudo kill 6666', 'sudo systemctl restart nginx'] },
    { id: 'script', about: 'backup', title: 'Backup cannot run', story: 'Tonight’s job /opt/app/backup.sh says “Permission denied”.',
      hurt: function (s) { asRoot(s, ['chmod 644 ' + JOB]); }, ok: function (s) { return !!(mode(s, JOB) & 64); }, look: 'ls -l /opt/app',
      fix: 'sudo chmod +x ' + JOB, wrong: ['sudo cat ' + JOB, 'sudo chown learner /opt/app'] },
    { id: 'secret', about: 'secret', title: 'Secret is exposed', story: 'Everyone on this server can read and change /etc/app/secret.key.',
      hurt: function (s) { asRoot(s, ['chmod 666 ' + KEY]); }, ok: function (s) { return !(mode(s, KEY) & 54); }, look: 'ls -l /etc/app',
      fix: 'sudo chmod 600 ' + KEY, wrong: ['sudo chmod 644 ' + KEY, 'sudo chmod +x ' + KEY] }
  ];

  var LEVELS = [
    { name: 'First shift', note: 'Start what stopped.', pool: ['nginx', 'db'], goal: 2, max: 1, gap: 16, drain: 0.4 },
    { name: 'Disk alarm', note: 'Find what fills the disk.', pool: ['disk', 'nginx', 'script'], goal: 3, max: 1, gap: 16, drain: 0.45 },
    { name: 'Locked down', note: 'Permissions.', pool: ['secret', 'script', 'db'], goal: 3, max: 2, gap: 14, drain: 0.45 },
    { name: 'Runaway', note: 'Hunt processes.', pool: ['miner', 'disk', 'db'], goal: 4, max: 2, gap: 14, drain: 0.5 },
    { name: 'Broken service', note: 'Read the logs before you restart.', pool: ['config', 'env', 'port'], goal: 4, max: 2, gap: 15, drain: 0.45 },
    { name: 'Outage night', note: 'Everything at once.', pool: INCIDENTS.map(function (x) { return x.id; }), goal: 7, max: 3, gap: 12, drain: 0.5 }
  ];
  var byId = function (id) { return INCIDENTS.filter(function (x) { return x.id === id; })[0]; };

  g.RESCUE = {
    INCIDENTS: INCIDENTS, LEVELS: LEVELS, newSim: newSim, byId: byId,
    /* The next incident, or null. level: a campaign level, or null for the endless shift. */
    pick: function (active, level, spawned) {
      var free = function (x) { return !active.some(function (a) { return a.about === x.about; }); };
      if (level && spawned < level.pool.length && free(byId(level.pool[spawned]))) return byId(level.pool[spawned]);
      var open = (level ? level.pool.map(byId) : INCIDENTS).filter(free);
      return open.length ? open[Math.floor(Math.random() * open.length)] : null;
    },
    /* Services that are down without an incident explaining it. */
    damage: function (s, active) {
      return CORE.filter(function (n) { return !s.active(n) && !active.some(function (a) { return a.about === n; }); });
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
