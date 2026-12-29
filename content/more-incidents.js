/* Real-incident tasks: Java dumps, Git rollbacks and broken pipelines. */
(function (g) {
  'use strict';
  var G = g.G;
  var answer = function (re) { return ['answer.txt is right', function (s) { return re.test((s.text('~/answer.txt') || '').trim()); }]; };

  /* ---------- Java: thread and heap dumps ---------- */
  var shop = function (app, extra) {
    return Object.assign({ procs: [{ pid: 4242, cmd: 'java -jar shop.jar', user: 'learner', app: app, cpu: app === 'cpu' ? 98 : 3 }, { pid: 800, cmd: 'postgres', cpu: 2 }],
      services: { shop: { active: true, enabled: true, log: ['WARN requests are timing out'] } } }, extra || {});
  };
  var dumped = function (file, re, text) { return G.has(text, '~/' + file, re); };
  var TD = /Full thread dump/;
  var restarted = G.did('Restarted the shop service', /^systemctl restart shop/);

  g.more('linux', 2, [
    ['Find the Java process', 'The shop is a Java app. Find its process ID and write it in answer.txt.', shop('ok'), [G.did('Listed Java processes', /^jps/), answer(/^4242$/)], ['jps -l', 'echo 4242 > answer.txt'], 'jps -l'],
    ['Take a thread dump', 'The shop feels slow. Save a thread dump to threads.txt.', shop('ok'), [dumped('threads.txt', TD, 'threads.txt holds a thread dump')], ['jps -l', 'jstack 4242 > threads.txt'], 'jstack PID, redirected to a file.'],
    ['Thread dump with jcmd', 'This team uses jcmd. Save the thread dump to threads.txt with it.', shop('ok'), [G.did('Used jcmd', /^jcmd 4242 Thread\.print/), dumped('threads.txt', TD, 'threads.txt holds a thread dump')], ['jcmd 4242 Thread.print > threads.txt'], 'jcmd PID Thread.print'],
    ['See what fills the heap', 'Memory is climbing. Print the class histogram and write the class with the most bytes in answer.txt.', shop('leak'), [G.seen('Read the histogram', 'histo'), answer(/^kite\.SessionCache\$Entry$/)], ['jmap -histo 4242', "echo 'kite.SessionCache$Entry' > answer.txt"], 'jmap -histo PID. Keep the class name in single quotes.'],
    ['Take a heap dump', 'Developers want to analyse memory. Create heap.hprof.', shop('leak'), [G.exists('heap.hprof exists', '~/heap.hprof')], ['jmap -dump:live,format=b,file=heap.hprof 4242'], 'jmap -dump:live,format=b,file=NAME PID']
  ]);

  g.more('linux', 3, [
    ['Orders are frozen', 'No order has been saved for 10 minutes. Take a thread dump as evidence in threads.txt, confirm a deadlock, then restart shop.', shop('deadlock'),
      [dumped('threads.txt', /deadlock/, 'threads.txt shows the deadlock'), restarted], ['jstack 4242 > threads.txt', 'grep deadlock threads.txt', 'sudo systemctl restart shop'], 'Evidence first: the restart destroys it.'],
    ['All requests time out', 'Every request hangs. Save a thread dump to threads.txt and write how many threads are BLOCKED in answer.txt.', shop('pool'),
      [dumped('threads.txt', TD, 'The dump is saved'), answer(/^6$/)], ['jstack 4242 > threads.txt', 'grep -c BLOCKED threads.txt', 'echo 6 > answer.txt'], 'grep -c counts matching lines.'],
    ['CPU stuck at 98%', 'One Java thread is burning the CPU. Find the name of the RUNNABLE thread and write it in answer.txt.', shop('cpu'),
      [G.seen('Took a thread dump', 'tdump'), answer(/^report-builder$/)], ['top', 'jstack 4242', 'echo report-builder > answer.txt'], 'Look for RUNNABLE.'],
    ['Out of memory soon', 'The heap is nearly full. Capture heap.hprof for the developers, then restart shop.', shop('leak'),
      [G.exists('heap.hprof exists', '~/heap.hprof'), restarted], ['jcmd 4242 GC.heap_dump heap.hprof', 'sudo systemctl restart shop'], 'Dump first, restart second.']
  ]);

  /* ---------- Git: undo things during an incident ---------- */
  var URL = 'git@github.com:kite/shop.git';
  var good = { 'app.py': 'print("shop v1")\n', 'config.yml': 'port: 8080\n', 'db.yml': 'host: db\n' };
  var w = function (name, text) { return { write: name, text: text }; };
  var remote = ['git init', 'git add .', 'git commit -m "first version"', 'git remote add origin ' + URL, 'git push -u origin main'];
  var repo = function (more) { return { cwd: '~/shop', files: { shop: good }, run: remote.concat(more || []) }; };
  var server = function (text, file, re) { return [text, function (s) { var c = s.pushed(URL, 'main'); return !!c && re.test(c.files[file] || ''); }]; };
  var reverted = ['Undone with a revert commit', function (s) { return /^Revert/.test((s.commits('~/shop')[0] || {}).msg); }];
  var bad = function (file, text, msg) { return [w(file, text), 'git commit -am "' + msg + '"', 'git push']; };

  g.more('git', 2, [
    ['Pop after the hotfix', 'You stashed work to fix something urgent. The fix is done: pop your work back.', repo([w('app.py', 'print("new feature")\n'), 'git stash']),
      [G.has('Your work is back', '~/shop/app.py', /new feature/), G.is('The stash is empty', function (s) { return s.repo('~/shop').stash.length === 0; })], ['git stash list', 'git stash pop'], 'git stash pop applies and removes.'],
    ['Copy one fix across', 'The fix is the last commit on branch hotfix. Bring only that commit onto main and push.', repo(['git switch -c hotfix', w('config.yml', 'port: 443\n'), 'git commit -am "use 443"', 'git switch main']),
      [server('main on the server has port 443', 'config.yml', /443/), G.did('Used cherry-pick', /^git cherry-pick/)], ['git log --oneline hotfix', 'git cherry-pick hotfix', 'git push'], 'git cherry-pick COMMIT']
  ]);
  g.more('git', 3, [
    ['P1: database host broken', 'Production cannot reach the database since the last push. Revoke that change and push.', repo(bad('db.yml', 'host: localhost\n', 'tune database')),
      [server('The server points at db again', 'db.yml', /host: db\n/), reverted], ['git log --oneline', 'git show', 'git revert HEAD', 'git push'], 'git show tells you what changed.'],
    ['P1: the bad commit is hidden', 'The app broke two commits ago; the newer commit is good. Revert only the bad one and push.', repo(bad('app.py', 'crash()\n', 'refactor').concat(bad('config.yml', 'port: 8081\n', 'move port'))),
      [server('app.py works again', 'app.py', /shop v1/), server('The newer port change stays', 'config.yml', /8081/), reverted], ['git log --oneline', 'git revert HEAD~1', 'git push'], 'HEAD~1 is one commit back.'],
    ['P2: undo the undo', 'Yesterday a change was reverted by mistake. Revert the revert and push.', repo(bad('config.yml', 'port: 443\n', 'use https').concat(['git revert HEAD', 'git push'])),
      [server('Port 443 is back on the server', 'config.yml', /443/)], ['git log --oneline', 'git revert HEAD', 'git push'], 'A revert is a commit, so it can be reverted.']
  ]);

  /* ---------- pipelines that fail ---------- */
  var stage = function (name, cmd) { return "    stage('" + name + "') {\n      steps {\n        sh '" + cmd + "'\n      }\n    }\n"; };
  var JF = 'pipeline {\n  agent any\n  stages {\n' + stage('Install', 'npm ci') + stage('Test', 'npm test') + stage('Deploy', './deploy.sh') + '  }\n}\n';
  var BUILD = 'jenkins-cli build shop';
  var passes = ['The pipeline is green', function (s) { return s.build('shop').result === 'SUCCESS'; }];
  var read = G.seen('Read the console log', 'console:shop');
  var net = function (title, story, cmd, file, broken, fixed, msg) {
    var files = { Jenkinsfile: JF }; files[file] = broken;
    return [title, story, { cwd: '~/shop', files: { shop: files }, ci: { breaks: [{ cmd: cmd, file: file, has: broken, msg: msg }] } },
      [read, passes], [BUILD, 'jenkins-cli console shop', 'cat ' + file, w(file, fixed), BUILD], 'The error names the address it could not reach.'];
  };
  g.more('jenkins', 3, [
    net('Pipeline cannot reach the registry', 'Install times out. The registry moved to https://registry.npmjs.org/.', 'npm ci', '.npmrc', 'registry=http://npm.old.kite/\n', 'registry=https://registry.npmjs.org/\n', 'npm ERR! code ETIMEDOUT\nnpm ERR! request to http://npm.old.kite/ failed'),
    net('Deploy: connection refused', 'Deploy cannot connect. The server is now app.kite.internal.', './deploy.sh', 'deploy.env', 'HOST=10.0.0.9\n', 'HOST=app.kite.internal\n', 'ssh: connect to host 10.0.0.9 port 22: Connection refused'),
    net('Tests cannot resolve the database', 'Tests fail with a DNS error. The database service is called db.', 'npm test', 'test.env', 'DB_HOST=databse\n', 'DB_HOST=db\n', 'Error: getaddrinfo ENOTFOUND databse'),
    ['Roll back a red pipeline', 'The last commit broke the tests and the release is blocked. Revert it and get the pipeline green.',
      { cwd: '~/shop', files: { shop: { Jenkinsfile: JF, 'cart.js': 'total = price + tax\n' } }, run: ['git init', 'git add .', 'git commit -m "good"', w('cart.js', 'total = price\n'), 'git commit -am "speed up cart"'], ci: { breaks: [{ cmd: 'npm test', file: 'cart.js', has: 'total = price\n', msg: 'FAIL cart: expected price + tax' }] } },
      [passes, reverted], [BUILD, 'git log --oneline', 'git revert HEAD', BUILD], 'git revert HEAD, then build again.']
  ]);

  var F = '.github/workflows/ci.yml';
  var WF = 'name: CI\non:\n  workflow_dispatch:\n  push:\n    branches: [main]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: npm ci\n      - run: npm test\n';
  var RUN = 'gh workflow run ci.yml';
  var green = ['The latest run is green', function (s) { return s.lastRun().result === 'success'; }];
  var log = G.seen('Read the run log', 'runlog');
  var wnet = function (title, story, cmd, file, broken, fixed, msg) {
    var files = { '.github': { workflows: { 'ci.yml': WF } } }; files[file] = broken;
    return [title, story, { cwd: '~/shop', files: { shop: files }, ci: { breaks: [{ cmd: cmd, file: file, has: broken, msg: msg }] } },
      [log, green], [RUN, 'gh run view --log', 'cat ' + file, w(file, fixed), RUN], 'Read the failing step in the log.'];
  };
  g.more('actions', 3, [
    wnet('Runner cannot reach the registry', 'npm ci times out on the runner. The old mirror is gone; use https://registry.npmjs.org/.', 'npm ci', '.npmrc', 'registry=http://mirror.kite.local/\n', 'registry=https://registry.npmjs.org/\n', 'npm ERR! code ECONNRESET\nnpm ERR! network request to http://mirror.kite.local/ failed'),
    wnet('Tests cannot connect to Redis', 'The tests cannot connect. On this runner Redis is on localhost.', 'npm test', 'test.env', 'REDIS_HOST=redis.old\n', 'REDIS_HOST=localhost\n', 'Error: connect ECONNREFUSED redis.old:6379'),
    ['Push broke the pipeline', 'The last push turned the pipeline red. Revert it and push; the push runs the pipeline again.',
      { cwd: '~/shop', files: { shop: { '.github': { workflows: { 'ci.yml': WF } }, 'cart.js': 'total = price + tax\n' } }, run: remote.concat([w('cart.js', 'total = price\n'), 'git commit -am "speed up cart"', 'git push']), ci: { breaks: [{ cmd: 'npm test', file: 'cart.js', has: 'total = price\n', msg: 'FAIL cart: expected price + tax' }] } },
      [green, reverted], ['gh run list', 'git log --oneline', 'git revert HEAD', 'git push'], 'git revert, then git push.']
  ]);
})(typeof window !== 'undefined' ? window : globalThis);
