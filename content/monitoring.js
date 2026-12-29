/* Monitoring sub game. */
(function (g) {
  'use strict';
  var has = g.has, D = g.k8s.deploy;
  var Q = "promtool query instant http://localhost:9090 '";
  var q = function (e) { return Q + e + "'"; };
  var s = function (name, labels, value, rate) { return { name: name, labels: labels, value: value, rate: rate }; };
  var up = [s('up', { job: 'web', instance: 'web-1' }, 1), s('up', { job: 'web', instance: 'web-2' }, 0), s('up', { job: 'db', instance: 'db-1' }, 1)];
  var http = [s('http_requests_total', { job: 'shop', code: '200', path: '/' }, 90000, 40), s('http_requests_total', { job: 'shop', code: '500', path: '/pay' }, 1200, 6), s('http_requests_total', { job: 'shop', code: '200', path: '/pay' }, 30000, 4)];
  var logs = [{ time: '09:01', level: 'INFO', service: 'shop', msg: 'start' }, { time: '09:14', level: 'ERROR', service: 'pay', msg: 'connection to db refused' }, { time: '09:15', level: 'ERROR', service: 'pay', msg: 'connection to db refused' }, { time: '09:15', level: 'WARN', service: 'shop', msg: 'slow response' }];
  var rules = function (expr, extra) { return 'groups:\n  - name: shop\n    rules:\n      - alert: HighErrorRate\n        expr: ' + expr + '\n' + (extra || '        for: 5m\n        labels:\n          severity: page\n'); };
  var ERR = 'sum(rate(http_requests_total{code="500"}[5m])) / sum(rate(http_requests_total[5m])) > 0.05';
  var rule = function (sim) { return sim.rules('~/alerts.yml').list[0]; };
  var mon = function (extra, files) { return Object.assign({ files: files || {}, mon: { series: up.concat(http), logs: logs } }, extra || {}); };
  var answer = function (re) { return function (sim) { return has(sim, '~/answer.txt', re); }; };
  var search = "curl 'http://localhost:9200/logs/_search?q=";

  var down = {
    t: 'A server is not being scraped', from: 'On-call pager (P2)', story: 'One target is down. Find which instance with a query and write its name in answer.txt.',
    setup: mon(), goals: [['Queried the up metric', function (x) { return x.asked(/up/); }], ['answer.txt names the instance', answer(/web-2/)]],
    hints: ['up is 1 when a scrape works and 0 when it fails.', "Query up == 0"], sol: [q('up == 0'), 'echo web-2 > answer.txt'], mins: 4
  };
  var errorsIncident = {
    t: 'Payments are failing', from: 'On-call pager (P1)', story: 'Customers cannot pay. Find the failing path with metrics, find the reason in the logs, then fix the deployment: the database deployment db was scaled to zero.',
    setup: mon({ k8s: { objects: [D('db', 'postgres:16', 0), D('shop', 'kite/shop:v1', 2)] } }),
    goals: [['Found the failing requests', function (x) { return x.asked(/http_requests_total/); }], ['Read the error logs', function (x) { return x.asked(/^logs:.*(ERROR|pay)/i); }], ['db is running again', function (x) { return x.healthy('db', 1); }]],
    hints: ['Query rate(http_requests_total{code="500"}[5m])', "curl 'http://localhost:9200/logs/_search?q=level:ERROR', then kubectl get deploy"],
    sol: [q('rate(http_requests_total{code="500"}[5m])'), search + "level:ERROR'", 'kubectl get deploy', 'kubectl scale deploy/db --replicas=1'], mins: 10
  };
  var badRelease = {
    t: 'Errors after the 09:00 release', from: 'On-call pager (P1)', story: 'The error rate jumped right after a release of api. Confirm with a query, roll the release back, and write postmortem.md with the sections Summary, Timeline, Root cause and Action items.',
    setup: mon({ run: ['kubectl create deployment api --image=kite/web:v1', 'kubectl set image deployment/api web=kite/web:v2'] }),
    goals: [['Confirmed with a query', function (x) { return x.asked(/http_requests_total/); }], ['api is back on v1', function (x) { return x.image('api') === 'kite/web:v1'; }], ['The post-mortem has all four sections', function (x) { var t = x.text('~/postmortem.md') || ''; return ['Summary', 'Timeline', 'Root cause', 'Action items'].every(function (h) { return new RegExp('^#+ *' + h, 'mi').test(t); }); }]],
    hints: ['kubectl rollout undo', 'Start each section with ## and a heading.'],
    sol: [q('sum(rate(http_requests_total{code="500"}[5m]))'), 'kubectl rollout history deployment/api', 'kubectl rollout undo deployment/api', { write: 'postmortem.md', text: '## Summary\nBad release caused errors.\n## Timeline\n09:00 release, 09:10 rollback.\n## Root cause\nv2 bug.\n## Action items\nAdd a canary step.\n' }], mins: 12
  };
  var noisy = {
    t: 'The alert pages all night', from: 'On-call engineer (P3)', story: 'HighCPU fires on any spike and wakes people up. Make alerts.yml wait 10 minutes and use severity ticket, then check the file.',
    setup: mon({}, { 'alerts.yml': 'groups:\n  - name: hosts\n    rules:\n      - alert: HighCPU\n        expr: cpu_percent > 80\n        labels:\n          severity: page\n' }),
    goals: [['It waits 10 minutes', function (x) { var r = rule(x); return !!r && r['for'] === '10m'; }], ['It opens a ticket, not a page', function (x) { var r = rule(x); return !!r && !!r.labels && r.labels.severity === 'ticket'; }], ['The file passes the check', function (x) { return x.did(/^promtool check rules alerts\.yml/); }]],
    hints: ['for: 10m sits beside expr.'],
    sol: [{ write: 'alerts.yml', text: 'groups:\n  - name: hosts\n    rules:\n      - alert: HighCPU\n        expr: cpu_percent > 80\n        for: 10m\n        labels:\n          severity: ticket\n' }, 'promtool check rules alerts.yml'], mins: 6
  };

  var panel = function (expr) { return '{\n  "title": "Error rate",\n  "panels": [\n    { "title": "Errors per second", "expr": "' + expr + '" }\n  ]\n}\n'; };

  g.tool({
    id: 'monitoring', name: 'Monitoring', tagline: 'Know what your system is doing and why it broke',
    levels: [
      {
        practice: 'Run Prometheus and Grafana in Docker, open the Targets page, and run the query "up".',
        tasks: [
          { t: 'Is everything up?', from: 'Priya, team lead', story: 'Ask Prometheus which targets are up.',
            setup: mon(), goals: [['Queried up', function (x) { return x.asked(/^\s*up/); }]],
            hints: ["promtool query instant http://localhost:9090 'up'"], sol: [q('up')] },
          down,
          { t: 'Look at the logs', from: 'Ravi, developer', story: 'Search the central logs for errors and write the name of the failing service in answer.txt.',
            setup: mon(), goals: [['Searched for errors', function (x) { return x.asked(/^logs:.*ERROR/i); }], ['answer.txt names the service', answer(/pay/)]],
            hints: ["curl 'http://localhost:9200/logs/_search?q=level:ERROR'"], sol: [search + "level:ERROR'", 'echo pay > answer.txt'] }
        ],
        boss: { t: 'Morning health check', from: 'Priya, team lead', story: 'Find the target that is down and the service that is logging errors. Write both into answer.txt.',
          setup: mon(), goals: [['Used metrics and logs', function (x) { return x.asked(/up/) && x.asked(/^logs:/); }], ['Both are named', function (x) { return has(x, '~/answer.txt', /web-2/) && has(x, '~/answer.txt', /pay/); }]],
          sol: [q('up == 0'), search + "level:ERROR'", 'echo "web-2 pay" > answer.txt'] },
        speed: ['Numbers over time|Metrics|Logs|Traces|Tickets', 'Timestamped text events|Logs|Metrics|Traces|Dashboards', 'The path of one request across services|Traces|Metrics|Alerts|Logs only', 'Metric that says a scrape worked|up|alive|health_ok|running', 'Tool that stores and queries metrics|Prometheus|Kibana|Jenkins|Terraform'],
        quiz: [['What are the four golden signals?', 'Latency, traffic, errors, saturation', 'CPU, disk, colour, size', 'Logs, metrics, traces, events', 'Uptime, users, cost, speed', 'They describe how a service is doing for users.'],
          ['Metrics versus logs?', 'Metrics are numbers to trend and alert on; logs record individual events', 'They are the same', 'Logs are numbers only', 'Metrics hold stack traces', 'Use metrics to notice, logs to explain.'],
          ['What is a trace for?', 'Seeing where time goes in one request', 'Counting servers', 'Storing passwords', 'Building images', 'It is made of spans.'],
          ['What does up == 0 mean?', 'Prometheus could not scrape the target', 'No users', 'CPU is idle', 'The disk is empty', 'The target may be down or unreachable.'],
          ['Why monitor from the user\'s view?', 'Healthy servers can still give users errors', 'It is cheaper', 'Servers cannot be monitored', 'To avoid logs', 'Alert on symptoms first.']],
        match: ['metric|A number measured over time', 'log|A record of an event', 'trace|The journey of a request', 'scrape|Prometheus collecting metrics', 'latency|How long a request takes', 'traffic|How much demand there is', 'saturation|How full a resource is', 'dashboard|Graphs on one screen'],
        order: [['From symptom to cause', 'Alert, metrics, logs, fix.', 'Alert fires', 'Check the dashboard', 'Search the logs', 'Fix the cause']],
        bug: [['This query asks for the wrong thing', 1, 'To find failed targets compare up with 0.', q('up'), "# targets that are down: 'up == 1'"], ['This search finds no errors', 0, 'The level is ERROR; EROR matches nothing.', "curl '...q=level:EROR'", 'echo done']]
      },
      {
        practice: 'In Grafana add a Prometheus data source and build a panel showing request rate and error rate.',
        tasks: [
          { t: 'Requests per second', from: 'Priya, team lead', story: 'http_requests_total only ever goes up. Show requests per second over 5 minutes for the whole shop.',
            setup: mon(), goals: [['Used rate and sum', function (x) { return x.asked(/sum\s*\(\s*rate\(http_requests_total/); }]],
            hints: ['rate(counter[5m]) gives per-second change.'], sol: [q('sum(rate(http_requests_total[5m]))')] },
          { t: 'Which path is failing?', from: 'Ravi, developer', story: 'Break the rate of code 500 errors down by path and write the path in answer.txt.',
            setup: mon(), goals: [['Grouped errors by path', function (x) { return x.asked(/by\s*\(\s*path\s*\)/) && x.asked(/500/); }], ['answer.txt names it', answer(/\/pay/)]],
            hints: ['sum by (path) (rate(...{code="500"}[5m]))'], sol: [q('sum by (path) (rate(http_requests_total{code="500"}[5m]))'), 'echo /pay > answer.txt'] },
          { t: 'Fix the dashboard panel', from: 'Meera, product', story: 'The "Errors per second" panel in dashboard.json shows a raw counter that only climbs. Make it show the per-second rate of code 500 errors.',
            setup: mon({}, { 'dashboard.json': panel('http_requests_total') }),
            goals: [['The panel uses rate on 500s', function (x) { return has(x, '~/dashboard.json', /rate\(http_requests_total\{code=\\?"500\\?"\}\[\d+m\]\)/); }], ['The JSON is still valid', function (x) { try { JSON.parse(x.text('~/dashboard.json')); return has(x, '~/dashboard.json', /rate\(/); } catch (e) { return false; } }]],
            hints: ['Inside JSON, quotes need a backslash: code=\\"500\\"'], sol: [{ write: 'dashboard.json', text: panel('rate(http_requests_total{code=\\"500\\"}[5m])') }] },
          { t: 'Narrow the search', from: 'Support desk', story: 'Find the error log lines of the pay service only.',
            setup: mon(), goals: [['Searched level and service together', function (x) { return x.asked(/level:ERROR.*AND.*service:pay|service:pay.*AND.*level:ERROR/i); }]],
            hints: ['q=level:ERROR+AND+service:pay'], sol: [search + "level:ERROR+AND+service:pay'"] }
        ],
        boss: { t: 'Weekly numbers', from: 'Priya, team lead', story: 'Find the total request rate and the share of requests that fail with 500. Write the error share as a number in answer.txt (two decimals).',
          setup: mon(), goals: [['Calculated a ratio with PromQL', function (x) { return x.asked(/\//) && x.asked(/500/); }], ['answer.txt has the share', answer(/^0?\.12\b/)]],
          sol: [q('sum(rate(http_requests_total[5m]))'), q('sum(rate(http_requests_total{code="500"}[5m])) / sum(rate(http_requests_total[5m]))'), 'echo 0.12 > answer.txt'] },
        speed: ['Per-second rate of a counter|rate(x[5m])|x / 5m|delta(x)|persec(x)', 'Add series together|sum(x)|add(x)|total(x)|plus(x)', 'Keep one label when adding up|sum by (path) (x)|sum(x).path|group path x|sum(x, path)', 'Filter by label|x{code="500"}|x(code=500)|x[code="500"]|x where code=500', 'Tool for graphs and dashboards|Grafana|Alertmanager|Logstash|Kubelet'],
        quiz: [['Why use rate on a counter?', 'The raw total only rises; rate shows how fast now', 'To round numbers', 'Counters cannot be read', 'To save space', 'rate also handles counter resets.'],
          ['Counter versus gauge?', 'A counter only goes up; a gauge goes up and down', 'They are identical', 'A gauge only goes up', 'Counters are text', 'Memory use is a gauge.'],
          ['What does a label do?', 'Splits a metric into series you can filter and group', 'Names a dashboard', 'Sets retention', 'Encrypts data', 'Avoid labels with huge numbers of values.'],
          ['Why use percentiles for latency?', 'An average hides the slow requests', 'Averages are illegal', 'Percentiles are faster', 'They need no data', 'p95 and p99 show the tail.'],
          ['What is ELK?', 'Elasticsearch, Logstash and Kibana for logs', 'A metrics format', 'A cloud provider', 'A Git workflow', 'Often with Beats shippers.']],
        match: ['counter|Only increases', 'gauge|Goes up and down', 'histogram|Counts values in buckets', 'label|A key and value on a series', 'Grafana|Dashboards', 'Elasticsearch|Stores and searches logs', 'Kibana|Explores logs visually', 'exporter|Exposes metrics for Prometheus'],
        order: [['Build an error rate panel', 'Metric, filter, rate, sum.', 'http_requests_total', '{code="500"}', 'rate(...[5m])', 'sum(...)']],
        bug: [['This query fails', 0, 'rate needs a range such as [5m].', 'rate(http_requests_total)', '# requests per second'], ['This dashboard misleads', 0, 'Plotting a raw counter only shows a climbing line.', 'expr: http_requests_total', 'title: Requests per second']]
      },
      {
        practice: 'Write an alert rule, check it with promtool, and define an SLO of 99.9% for one endpoint.',
        tasks: [
          { t: 'Write an alert', from: 'Priya, team lead', story: 'Create alerts.yml with an alert HighErrorRate: more than 5% of requests return 500, for 5 minutes, severity page. Check the file and see it fire.',
            setup: mon(),
            goals: [['The rules file is valid', function (x) { return x.did(/^promtool check rules alerts\.yml/); }], ['It waits 5 minutes and pages', function (x) { var r = rule(x); return !!r && r['for'] === '5m' && !!r.labels && r.labels.severity === 'page'; }], ['It fires now', function (x) { return x.firing('~/alerts.yml').length === 1 && x.seen.alerts; }]],
            hints: ['groups: - name: ... rules: - alert: ... expr: ...', 'amtool alert query lists firing alerts.'],
            sol: [{ write: 'alerts.yml', text: rules(ERR) }, 'promtool check rules alerts.yml', 'amtool alert query'] },
          noisy,
          { t: 'How much failure can we afford?', from: 'Meera, product', story: 'The availability target is 99.9% over 30 days. How many minutes of full outage does that allow? Write the number (one decimal) in answer.txt.',
            setup: {}, goals: [['answer.txt has the error budget in minutes', answer(/^43\.2\b/)]],
            hints: ['30 days is 43200 minutes. 0.1% of that may fail.'], sol: ['echo 43.2 > answer.txt'] },
          { t: 'Alert when a target dies', from: 'Platform team', story: 'Add alerts.yml with an alert TargetDown for up == 0, for 2m.',
            setup: mon(), goals: [['TargetDown fires', function (x) { return x.firing('~/alerts.yml').some(function (a) { return a.alert === 'TargetDown' && a['for'] === '2m'; }); }]],
            hints: ['Same shape as before; only the name, expr and for change.'],
            sol: [{ write: 'alerts.yml', text: 'groups:\n  - name: hosts\n    rules:\n      - alert: TargetDown\n        expr: up == 0\n        for: 2m\n' }, 'promtool check rules alerts.yml'] }
        ],
        boss: { t: 'Alert on what users feel', from: 'Platform team', story: 'Write alerts.yml with HighErrorRate (ratio of 500s above 0.05, for 5m, severity page) and TargetDown (up == 0, for 2m). Validate it and check both fire.',
          setup: mon(), goals: [['Both alerts fire', function (x) { return x.firing('~/alerts.yml').length === 2; }], ['Both have a for duration', function (x) { var l = x.rules('~/alerts.yml').list; return l.length === 2 && l.every(function (r) { return r['for']; }); }], ['Validated and queried', function (x) { return x.did(/^promtool check rules/) && x.seen.alerts; }]],
          sol: [{ write: 'alerts.yml', text: rules(ERR) + '      - alert: TargetDown\n        expr: up == 0\n        for: 2m\n' }, 'promtool check rules alerts.yml', 'amtool alert query'] },
        speed: ['Check a rules file|promtool check rules|promtool lint|amtool check|prometheus -t', 'Wait before firing|for:|delay:|wait:|after:', 'Routes and groups notifications|Alertmanager|Grafana Loki|Kibana|Node exporter', 'A target for reliability|SLO|SLA only|KPI chart|TTL', 'The measurement behind an SLO|SLI|SLA|RTO|MTU'],
        quiz: [['SLI, SLO, SLA?', 'The measure, the target, and the promise with consequences', 'Three names for alerts', 'Tools from one vendor', 'Log levels', 'For example success ratio, 99.9%, and a refund.'],
          ['What is an error budget?', 'The amount of failure the SLO allows', 'Money for tools', 'A list of bugs', 'CPU headroom', 'When it is spent, slow down releases.'],
          ['What makes a good page?', 'It is urgent, actionable and affects users', 'Any CPU spike', 'Every warning', 'A daily report', 'Everything else can be a ticket.'],
          ['Why add for: to an alert?', 'To ignore brief spikes', 'To make it fire sooner', 'To set severity', 'To store data', 'The condition must hold for that long.'],
          ['What is alert fatigue?', 'People ignore alerts because there are too many', 'Slow dashboards', 'Full disks', 'Expired tokens', 'Delete or downgrade noisy alerts.']],
        match: ['SLI|A measure of service quality', 'SLO|The target for that measure', 'SLA|A promise to customers', 'error budget|Allowed failure', 'Alertmanager|Sends and groups alerts', 'severity|How urgent it is', 'silence|Mutes alerts for a while', 'runbook|What to do when it fires'],
        order: [['Set up an objective', 'Measure, target, budget, alert.', 'Choose the SLI', 'Set the SLO', 'Work out the error budget', 'Alert when it burns fast']],
        bug: [['This rule file is invalid', 3, 'An alert rule needs expr, not query.', 'groups:', '- name: a', '  rules:', '  - alert: Down\n    query: up == 0'], ['This alert is too twitchy', 1, 'Without for: any one bad sample pages someone.', 'expr: cpu_percent > 80', 'labels: {severity: page}   # no for:']]
      },
      {
        practice: 'Break your practice stack, investigate from the alert, fix it and write a one-page post-mortem.',
        tasks: [errorsIncident, badRelease, down, noisy],
        incidents: [errorsIncident, badRelease, down],
        boss: { t: 'Full incident', from: 'On-call pager (P1)', mins: 15, story: 'HighErrorRate is firing. See the alert, find the cause from metrics and logs, restore the database (deployment db), and write postmortem.md with Summary, Timeline, Root cause and Action items.',
          setup: mon({ k8s: { objects: [D('db', 'postgres:16', 0)] } }, { 'alerts.yml': rules(ERR) }),
          goals: [['Saw the alert', function (x) { return x.seen.alerts; }], ['Used metrics and logs', function (x) { return x.asked(/http_requests_total/) && x.asked(/^logs:/); }], ['db is running', function (x) { return x.healthy('db', 1); }], ['Post-mortem written', function (x) { var t = x.text('~/postmortem.md') || ''; return ['Summary', 'Timeline', 'Root cause', 'Action items'].every(function (h) { return new RegExp('^#+ *' + h, 'mi').test(t); }); }]],
          sol: ['amtool alert query', q('sum by (path) (rate(http_requests_total{code="500"}[5m]))'), search + "level:ERROR'", 'kubectl scale deploy/db --replicas=1', { write: 'postmortem.md', text: '## Summary\nPayments failed.\n## Timeline\n09:14 errors, 09:30 fixed.\n## Root cause\ndb scaled to zero.\n## Action items\nAlert on replicas.\n' }] },
        speed: ['First move on a page|Acknowledge it|Reboot everything|Delete the alert|Go back to sleep', 'List firing alerts|amtool alert query|promtool alerts|kubectl get alerts-all|grafana list', 'Undo a bad Kubernetes release|kubectl rollout undo|kubectl delete deploy|kubectl restart|helm repo remove', 'Document written after an incident|Post-mortem|Changelog|README|Invoice', 'Metric for the share of failing requests|errors / total requests|total - errors|CPU / memory|requests / second'],
        quiz: [['What is a blameless post-mortem?', 'It studies how the system allowed the failure, without blaming people', 'It names the guilty person', 'It skips the timeline', 'It is only for managers', 'People share facts when they feel safe.'],
          ['Mitigate or find root cause first?', 'Mitigate first to stop the harm, then investigate', 'Always root cause first', 'Neither', 'Write the post-mortem first', 'A rollback is often the quickest mitigation.'],
          ['Errors rose right after a deploy. Best first action?', 'Roll back and confirm the errors drop', 'Scale the database', 'Restart monitoring', 'Wait an hour', 'Recent change is the usual suspect.'],
          ['What makes a good action item?', 'Specific, owned and with a date', 'Be more careful', 'Never deploy again', 'Think about it', 'Vague items do not get done.'],
          ['MTTR measures?', 'Average time to restore service', 'Time between meetings', 'Memory throughput', 'Test coverage', 'Lower is better.']],
        match: ['incident|An unplanned disruption', 'mitigation|Reducing harm now', 'root cause|Why it could happen', 'post-mortem|Written review afterwards', 'timeline|What happened and when', 'escalation|Bringing in more help', 'MTTR|Time to restore', 'on-call|Who answers the pager'],
        order: [['Alert to post-mortem', 'Acknowledge, assess, mitigate, explain, improve.', 'Acknowledge the alert', 'Measure the impact', 'Mitigate', 'Find the root cause', 'Write the post-mortem', 'Track the actions']],
        bug: [['This post-mortem line helps nobody', 2, 'Blame hides the real cause. Describe what let it happen.', '## Root cause', 'The release had no canary stage.', 'Ravi was careless.'], ['This response makes it worse', 1, 'Changing many things at once hides what worked.', 'Acknowledge the page', 'Restart, rescale and reconfigure everything at once', 'Check the graphs']]
      }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);
