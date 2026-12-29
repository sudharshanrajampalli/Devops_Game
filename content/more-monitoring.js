(function (g) {
  'use strict';
  var G = g.G, D = g.k8s.deploy;
  var Q = "promtool query instant http://localhost:9090 '";
  var q = function (e) { return Q + e + "'"; };
  var s = function (name, labels, value, rate) { return { name: name, labels: labels, value: value, rate: rate }; };
  var series = [
    s('up', { job: 'web', instance: 'web-1' }, 1), s('up', { job: 'web', instance: 'web-2' }, 0), s('up', { job: 'db', instance: 'db-1' }, 1),
    s('http_requests_total', { job: 'shop', code: '200', path: '/' }, 90000, 40), s('http_requests_total', { job: 'shop', code: '500', path: '/pay' }, 1200, 6),
    s('http_requests_total', { job: 'shop', code: '200', path: '/pay' }, 30000, 4), s('http_requests_total', { job: 'shop', code: '404', path: '/old' }, 500, 2),
    s('cpu_percent', { instance: 'web-1' }, 35), s('cpu_percent', { instance: 'web-2' }, 92), s('cpu_percent', { instance: 'db-1' }, 60),
    s('memory_percent', { instance: 'web-1' }, 50), s('memory_percent', { instance: 'db-1' }, 88),
    s('disk_percent', { instance: 'db-1' }, 95), s('disk_percent', { instance: 'web-1' }, 40)
  ];
  var L = function (time, level, service, msg) { return { time: time, level: level, service: service, msg: msg }; };
  var logs = [L('09:01', 'INFO', 'shop', 'start'), L('09:10', 'WARN', 'shop', 'slow response'), L('09:14', 'ERROR', 'pay', 'connection to db refused'), L('09:20', 'ERROR', 'mail', 'smtp timeout'), L('09:22', 'ERROR', 'auth', 'token expired'), L('09:25', 'FATAL', 'search', 'out of memory')];
  var mon = function (extra, files) { return Object.assign({ files: files || {}, mon: { series: series, logs: logs } }, extra || {}); };
  var asked = function (text, re) { return [text, function (x) { return x.asked(re); }]; };
  var answer = function (text, re) { return [text, function (x) { return re.test((x.text('~/answer.txt') || '').trim()); }]; };
  var search = function (query) { return "curl 'http://localhost:9200/logs/_search?q=" + query + "'"; };

  /* Find something with a query, then write the answer down. */
  var find = function (title, story, expr, re, value) { return [title, story, mon(), [asked('Queried the metric', new RegExp(expr.replace(/[^a-z_].*$/i, ''))), answer('answer.txt is right', re)], [q(expr), 'echo ' + value + ' > answer.txt'], 'Query, then echo VALUE > answer.txt']; };
  var logFind = function (title, story, query, re, value) { return [title, story, mon(), [asked('Searched the logs', /^logs:/), answer('answer.txt is right', re)], [search(query), 'echo ' + value + ' > answer.txt'], 'Search the central logs with curl.']; };

  g.more('monitoring', 0, [
    find('CPU right now', 'Which instance has the highest CPU use? Write its name in answer.txt.', 'cpu_percent', /^web-2$/, 'web-2'),
    find('Memory check', 'Which instance uses the most memory?', 'memory_percent', /^db-1$/, 'db-1'),
    find('Disk check', 'Which instance has an almost full disk?', 'disk_percent', /^db-1$/, 'db-1'),
    find('One instance only', 'What is the CPU value of web-1? Filter with a label.', 'cpu_percent{instance="web-1"}', /^35$/, '35'),
    find('Web targets', 'How many web targets are up?', 'sum(up{job="web"})', /^1$/, '1'),
    find('Count the targets', 'How many targets does Prometheus have?', 'count(up)', /^3$/, '3'),
    logFind('Mail problem', 'What is the mail service complaining about? Write one word: the protocol.', 'service:mail', /^smtp$/i, 'smtp'),
    logFind('The worst log line', 'Find the FATAL entry and write the service name.', 'level:FATAL', /^search$/, 'search'),
    logFind('Warnings', 'Which service logged a warning?', 'level:WARN', /^shop$/, 'shop'),
    logFind('Login failures', 'Users cannot log in. Find the auth error and write the word that describes the token.', 'service:auth', /^expired$/, 'expired'),
    logFind('Search by text', 'Find the lines containing timeout and write the service.', 'timeout', /^mail$/, 'mail'),
    ['All the logs', 'Run a search with no filter to see everything.', mon(), [asked('Searched all logs', /^logs:\*/)], ["curl 'http://localhost:9200/logs/_search'"], 'Leave out ?q=']
  ]);

  g.more('monitoring', 1, [
    find('Total traffic', 'How many requests per second does the shop serve in total? (rate over 5m)', 'sum(rate(http_requests_total[5m]))', /^52$/, '52'),
    find('Payment traffic', 'Requests per second on path /pay?', 'sum(rate(http_requests_total{path="/pay"}[5m]))', /^10$/, '10'),
    find('Broken links', 'How many 404 responses per second?', 'sum(rate(http_requests_total{code="404"}[5m]))', /^2$/, '2'),
    find('Busiest path', 'Which path gets the most requests per second?', 'sum by (path) (rate(http_requests_total[5m]))', /^\/$/, '/'),
    find('Errors by code', 'Group the request rate by code. Which non-200 code is the most frequent?', 'sum by (code) (rate(http_requests_total[5m]))', /^500$/, '500'),
    find('Average CPU', 'What is the average CPU across instances? (round down)', 'avg(cpu_percent)', /^62$/, '62'),
    find('Peak memory', 'What is the highest memory percentage?', 'max(memory_percent)', /^88$/, '88'),
    find('Over the line', 'Which instance is above 80 percent CPU? Use a comparison.', 'cpu_percent > 80', /^web-2$/, 'web-2'),
    find('Requests in 5 minutes', 'How many requests failed with 500 in the last 5 minutes? (use increase)', 'increase(http_requests_total{code="500"}[5m])', /^1800$/, '1800'),
    ['Errors of two services', 'Find ERROR lines of the mail service only.', mon(), [asked('Combined two filters', /level:ERROR.*AND.*service:mail|service:mail.*AND.*level:ERROR/i)], [search('level:ERROR+AND+service:mail')], 'field:value+AND+field:value'],
    ['A CPU panel', 'Add dashboard.json with a panel whose expr is cpu_percent.', mon(), [G.is('Valid JSON with a cpu_percent panel', function (x) { try { return JSON.parse(x.text('~/dashboard.json')).panels.some(function (p) { return /cpu_percent/.test(p.expr); }); } catch (e) { return false; } })], [{ write: 'dashboard.json', text: '{ "title": "CPU", "panels": [ { "title": "CPU", "expr": "cpu_percent" } ] }\n' }], 'title and panels, each with expr.']
  ]);

  var yml = function (name, expr, dur, sev) { return 'groups:\n  - name: g\n    rules:\n      - alert: ' + name + '\n        expr: ' + expr + '\n        for: ' + dur + '\n        labels:\n          severity: ' + sev + '\n'; };
  var alert = function (name, what, expr, dur, sev) {
    return ['Alert ' + name, 'Write alerts.yml: alert ' + name + ' when ' + what + ', for ' + dur + ', severity ' + sev + '. Check it.', mon(),
      [G.is('The alert fires with the right settings', function (x) { var f = x.firing('~/alerts.yml')[0]; return !!f && f.alert === name && f['for'] === dur && !!f.labels && f.labels.severity === sev; }), G.did('Validated the file', /^promtool check rules alerts\.yml/)],
      [{ write: 'alerts.yml', text: yml(name, expr, dur, sev) }, 'promtool check rules alerts.yml'], 'groups, rules, alert, expr, for, labels.'];
  };
  g.more('monitoring', 2, [
    alert('HighCPU', 'CPU is above 80', 'cpu_percent > 80', '10m', 'ticket'),
    alert('HighMemory', 'memory is above 85', 'memory_percent > 85', '15m', 'ticket'),
    alert('DiskAlmostFull', 'disk is above 90', 'disk_percent > 90', '5m', 'page'),
    alert('TargetMissing', 'a target is down', 'up == 0', '1m', 'page'),
    alert('PayErrors', 'errors on /pay are above 1 per second', 'sum(rate(http_requests_total{code="500", path="/pay"}[5m])) > 1', '5m', 'page'),
    alert('NotFoundSpike', '404s are above 1 per second', 'sum(rate(http_requests_total{code="404"}[5m])) > 1', '30m', 'ticket'),
    ['Invalid rules file', 'The check fails on alerts.yml. Fix it.', mon({}, { 'alerts.yml': 'groups:\n  - name: g\n    rules:\n      - alert: Down\n        query: up == 0\n' }), [G.did('The check passes', /^promtool check rules alerts\.yml/)], ['promtool check rules alerts.yml || ls', { write: 'alerts.yml', text: yml('Down', 'up == 0', '2m', 'page') }, 'promtool check rules alerts.yml'], 'The key is expr.'],
    ['Bad duration', 'for: 5 minutes is rejected. Correct it.', mon({}, { 'alerts.yml': yml('Down', 'up == 0', '5minutes', 'page') }), [G.did('The check passes', /^promtool check rules alerts\.yml/)], [{ write: 'alerts.yml', text: yml('Down', 'up == 0', '5m', 'page') }, 'promtool check rules alerts.yml'], 'Durations look like 5m.'],
    ['What is firing?', 'List the alerts that are firing now and write the alert name in answer.txt.', mon({}, { 'alerts.yml': yml('DiskAlmostFull', 'disk_percent > 90', '5m', 'page') }), [G.seen('Listed alerts', 'alerts'), answer('answer.txt names it', /^DiskAlmostFull$/)], ['amtool alert query', 'echo DiskAlmostFull > answer.txt'], 'amtool alert query'],
    ['99% budget', 'An SLO of 99% over 30 days allows how many minutes of downtime? Write it in answer.txt.', null, [answer('The error budget is right', /^432$/)], ['echo 432 > answer.txt'], '1% of 43200.'],
    ['Threshold too low', 'HighCPU fires on normal load because it triggers above 30. Raise it to 90.', mon({}, { 'alerts.yml': yml('HighCPU', 'cpu_percent > 30', '10m', 'ticket') }), [G.is('Only the hot instance fires', function (x) { return x.has !== null && /> 90/.test(x.text('~/alerts.yml')) && x.firing('~/alerts.yml').length === 1; })], [{ write: 'alerts.yml', text: yml('HighCPU', 'cpu_percent > 90', '10m', 'ticket') }, 'promtool check rules alerts.yml'], 'Change the number.']
  ]);

  var down = function (title, name, query) {
    return [title, 'The ' + name + ' service is down. Check the logs, then restore its deployment (it was scaled to zero).', mon({ k8s: { objects: [D(name, 'nginx:1.27', 0)] } }),
      [asked('Read the logs', /^logs:/), [name + ' is running', function (x) { return x.healthy(name, 1); }]], [search(query), 'kubectl get deploy', 'kubectl scale deploy/' + name + ' --replicas=2'], 'Logs, then kubectl.'];
  };
  var bad = function (title, name) {
    return [title, 'Errors started right after a release of ' + name + '. Confirm with a metric and roll back.', mon({ run: ['kubectl create deployment ' + name + ' --image=nginx:1.27', 'kubectl set image deploy/' + name + ' nginx=nginx:broken'] }),
      [asked('Looked at the metrics', /http_requests_total/), [name + ' is healthy again', function (x) { return x.image(name) === 'nginx:1.27' && x.healthy(name, 1); }]], [q('sum by (code) (rate(http_requests_total[5m]))'), 'kubectl rollout undo deploy/' + name], 'rollout undo'];
  };
  var pm = '## Summary\nOutage.\n## Timeline\n09:14 to 09:30.\n## Root cause\nBad change.\n## Action items\nAdd a check.\n';
  var report = function (title, what) {
    return [title, 'The incident is over: ' + what + '. Gather the error logs and write postmortem.md with Summary, Timeline, Root cause and Action items.', mon(),
      [asked('Gathered the logs', /^logs:/), ['All four sections are written', function (x) { var t = x.text('~/postmortem.md') || ''; return ['Summary', 'Timeline', 'Root cause', 'Action items'].every(function (h) { return new RegExp('^#+ *' + h, 'mi').test(t); }); }]], [search('level:ERROR'), { write: 'postmortem.md', text: pm }], 'Start each section with ##.'];
  };
  g.more('monitoring', 3, [
    down('Payments are down', 'pay', 'service:pay'), down('Mail is not sending', 'mail', 'service:mail'), down('Login is broken', 'auth', 'service:auth'), down('Search is gone', 'search', 'service:search'),
    bad('API release went wrong', 'api'), bad('Checkout release went wrong', 'checkout'),
    find('Which path to page for?', 'An error alert fired. Which path returns 500s?', 'sum by (path) (rate(http_requests_total{code="500"}[5m]))', /^\/pay$/, '/pay'),
    find('Disk alert', 'A disk alert fired. Which instance?', 'disk_percent > 90', /^db-1$/, 'db-1'),
    find('Scrape failure', 'A target-down alert fired. Which instance is it?', 'up == 0', /^web-2$/, 'web-2'),
    report('Write it up: payments', 'payments failed for 16 minutes'),
    report('Write it up: search', 'search ran out of memory')
  ]);
})(typeof window !== 'undefined' ? window : globalThis);
