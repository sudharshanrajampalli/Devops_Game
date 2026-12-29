(function (g) {
  'use strict';
  var G = g.G;
  var sh = function (c) { return "sh '" + c + "'"; };
  var steps = function (lines) { return '      steps {\n' + lines.map(function (l) { return '        ' + l + '\n'; }).join('') + '      }\n'; };
  var st = function (name, lines, extra) { return "    stage('" + name + "') {\n" + (extra || '') + steps(lines) + '    }\n'; };
  var pipe = function (stages, top, bottom) { return 'pipeline {\n  agent any\n' + (top || '') + '  stages {\n' + stages.join('') + '  }\n' + (bottom || '') + '}\n'; };
  var B = st('Build', [sh('npm run build')]), T = st('Test', [sh('npm test')]);
  var job = function (file, ci, extra) { return { cwd: '~/shop', files: { shop: Object.assign({ Jenkinsfile: file }, extra || {}) }, ci: ci || {} }; };
  var save = function (t) { return { write: 'Jenkinsfile', text: t }; };
  var BUILD = 'jenkins-cli build shop';
  var ok = function (s) { return s.build('shop').result === 'SUCCESS'; };
  var green = ['The build succeeds', ok];
  var stageOk = function (n) { return [n + ' stage passes', function (s) { return ok(s) && s.build('shop').stages[n] === 'SUCCESS'; }]; };
  var logs = function (text, re) { return [text, function (s) { return ok(s) && re.test(s.build('shop').log); }]; };
  var file = function (text, re) { return G.has(text, '~/shop/Jenkinsfile', re); };
  var looked = G.seen('Read the console log', 'console:shop');

  /* A task where the learner edits the Jenkinsfile and builds. */
  var edit = function (title, story, from, to, goals, hint, ci) { return [title, story, job(from, ci), goals, [save(to), BUILD], hint]; };

  g.more('jenkins', 0, [
    edit('Say hello', "Add a stage named Hello that runs echo 'hello' and build.", pipe([B]), pipe([B, st('Hello', ["echo 'hello'"])]), [stageOk('Hello')], 'echo is a step.'),
    edit('Two commands in one stage', "Make the Build stage run npm ci and then npm run build.", pipe([B]), pipe([st('Build', [sh('npm ci'), sh('npm run build')])]), [logs('Both commands ran', /\+ npm ci[\s\S]*\+ npm run build/)], 'Two sh steps.'),
    edit('Add a lint stage first', 'Check code style before building: add a Lint stage (npm run lint) ahead of Build.', pipe([B]), pipe([st('Lint', [sh('npm run lint')]), B]), [['Lint runs before Build', function (s) { return s.build('shop').order.join() === 'Lint,Build'; }]], 'Stages run top to bottom.'),
    edit('Rename a stage', 'The stage called Stuff should be called Test.', pipe([B, st('Stuff', [sh('npm test')])]), pipe([B, T]), [stageOk('Test')], 'Change the text in stage( ).'),
    edit('Wrong order', 'The pipeline tests before it builds. Fix the order.', pipe([T, B]), pipe([B, T]), [['Build runs before Test', function (s) { return s.build('shop').order.join() === 'Build,Test'; }]], 'Move the whole stage block.'),
    ['Check before you push', 'Validate the Jenkinsfile without running it.', job(pipe([B, T])), [G.did('Ran the linter', /^jenkins-cli declarative-linter/)], ['cat Jenkinsfile | jenkins-cli declarative-linter'], 'declarative-linter'],
    ['Missing stages', 'The file has an agent but no stages. Add a Build stage and get a green build.', job('pipeline {\n  agent any\n}\n'), [looked, stageOk('Build')], [BUILD, 'jenkins-cli console shop', save(pipe([B])), BUILD], 'Read the error in the console.'],
    ['Missing steps', 'A stage holds a command without a steps block.', job(pipe(["    stage('Build') {\n      sh 'npm run build'\n    }\n"])), [stageOk('Build')], [BUILD, save(pipe([B])), BUILD], 'Commands go inside steps { }.'],
    edit('Check out the code', 'Add a first stage Checkout with the step checkout scm.', pipe([B]), pipe([st('Checkout', ['checkout scm']), B]), [stageOk('Checkout'), stageOk('Build')], 'checkout scm'),
    ['Build twice', 'Build the job twice and read the latest log.', job(pipe([B])), [['Two builds ran', function (s) { return (s.ci.builds.shop || []).length >= 2; }], looked], [BUILD, BUILD, 'jenkins-cli console shop'], 'Every run gets a number.'],
    edit('Show the build number', 'Echo the build number: echo "build ${BUILD_NUMBER}".', pipe([B]), pipe([st('Build', ['echo "build ${BUILD_NUMBER}"', sh('npm run build')])]), [logs('The log shows the number', /build 1\b/)], 'BUILD_NUMBER is set by Jenkins.'),
    edit('Package the app', 'Add a Package stage after Test that runs make package.', pipe([B, T]), pipe([B, T, st('Package', [sh('make package')])]), [['Build, Test, Package in order', function (s) { return s.build('shop').order.join() === 'Build,Test,Package'; }]], 'One more stage.')
  ]);

  var post = function (body) { return '  post {\n' + body + '  }\n'; };
  var when = function (name, cmd) { return st(name, [cmd]); };
  g.more('jenkins', 1, [
    edit('Report success', "Add post { success { echo 'ship it' } }.", pipe([B]), pipe([B], '', post("    success {\n      echo 'ship it'\n    }\n")), [logs('The success message appears', /ship it/)], 'post goes after stages.'),
    ['Failure message', "The tests fail today. Make the pipeline print 'call the team' when a build fails.", job(pipe([T]), { breaks: [{ cmd: 'npm test', msg: 'FAIL: 1 test' }] }),
      [['The failure block ran', function (s) { return s.build('shop').post.indexOf('failure') >= 0 && /call the team/.test(s.build('shop').log); }]], [save(pipe([T], '', post("    failure {\n      echo 'call the team'\n    }\n"))), BUILD], 'post { failure { } }'],
    edit('Record test results', "After testing, publish results with junit 'reports/*.xml'.", pipe([T]), pipe([st('Test', [sh('npm test'), "junit 'reports/*.xml'"])]), [logs('Results were recorded', /Recording test results/)], 'junit is a step.'),
    edit('Clean the workspace', 'Always call cleanWs() after the build.', pipe([B]), pipe([B], '', post('    always {\n      cleanWs()\n    }\n')), [logs('The workspace was cleaned', /\[cleanWs\]/)], 'post { always { } }'),
    edit('An environment variable', "Define APP_NAME = 'shop' in environment and echo it.", pipe([B]), pipe([st('Build', ['echo "building ${APP_NAME}"', sh('npm run build')])], "  environment {\n    APP_NAME = 'shop'\n  }\n"), [logs('The log shows the name', /building shop/)], 'environment sits before stages.'),
    edit('Nightly build', "Run the job every night: triggers { cron('H 2 * * *') }. Validate and build.", pipe([B]), pipe([B], "  triggers {\n    cron('H 2 * * *')\n  }\n"), [file('A nightly cron trigger is set', /cron\(['"]H 2 \* \* \*['"]\)/), green], 'triggers'),
    edit('Keep the package', "Archive dist/** after building.", pipe([B]), pipe([st('Build', [sh('npm run build'), "archiveArtifacts 'dist/**'"])]), [['An artifact was archived', function (s) { return s.build('shop').artifacts.length === 1; }]], 'archiveArtifacts'),
    ['Archive finds nothing', 'The build fails at archiveArtifacts because nothing was built. Fix the pipeline.', job(pipe([st('Package', ["archiveArtifacts 'dist/**'"])])),
      [looked, ['Artifacts are archived', function (s) { return ok(s) && s.build('shop').artifacts.length === 1; }]], [BUILD, 'jenkins-cli console shop', save(pipe([st('Package', [sh('npm run build'), "archiveArtifacts 'dist/**'"])])), BUILD], 'Build first, archive after.'],
    ['Lint is failing', 'The Lint stage fails on a semicolon in app.js. Fix the file.', job(pipe([st('Lint', [sh('npm run lint')])]), { breaks: [{ cmd: 'npm run lint', file: 'app.js', has: 'x = 1\n', msg: 'app.js:1 missing semicolon' }] }, { 'app.js': 'x = 1\n' }),
      [looked, stageOk('Lint')], [BUILD, 'jenkins-cli console shop', { write: 'app.js', text: 'x = 1;\n' }, BUILD], 'The log gives file and line.'],
    ['Failing unit test', 'A test in the cart fails: the total ignores tax. Fix cart.js so it says total = price + tax.', job(pipe([B, T]), { breaks: [{ cmd: 'npm test', file: 'cart.js', has: 'total = price\n', msg: 'FAIL cart: expected price + tax (cart.js)' }] }, { 'cart.js': 'total = price\n' }),
      [looked, stageOk('Test')], [BUILD, 'jenkins-cli console shop', { write: 'cart.js', text: 'total = price + tax\n' }, BUILD], 'Fix the code, never delete the test.'],
    edit('Build then test then archive', 'Add a Test stage and archive only after tests pass, in a Publish stage.', pipe([B]), pipe([B, T, st('Publish', ["archiveArtifacts 'dist/**'"])]), [stageOk('Publish'), ['Test ran before Publish', function (s) { return s.build('shop').order.join() === 'Build,Test,Publish'; }]], 'Three stages.')
  ]);

  var env = function (name, id) { return '  environment {\n    ' + name + " = credentials('" + id + "')\n  }\n"; };
  var cred = function (title, name, id, value) {
    return edit(title, 'The credential ' + id + ' exists. Expose it as ' + name + ' and use it in a Deploy stage with echo "using ${' + name + '}".', pipe([B]), pipe([B, st('Deploy', ['echo "using ${' + name + '}"'])], env(name, id)),
      [file(name + ' comes from the store', new RegExp(name + "\\s*=\\s*credentials\\(['\"]" + id)), logs('It is masked in the log', /using \*{4}/)], 'environment plus credentials()', { creds: (function () { var c = {}; c[id] = value; return c; })() });
  };
  var branchWhen = function (b) { return "      when {\n        branch '" + b + "'\n      }\n"; };
  var approve = "      input {\n        message 'Continue?'\n      }\n";
  var D = st('Deploy', [sh('./deploy.sh')]);
  g.more('jenkins', 2, [
    cred('Registry password', 'REG_PASS', 'registry', 'r-123'),
    cred('Cloud key', 'CLOUD_KEY', 'cloud-key', 'ck-999'),
    ['Add the missing credential', 'The build fails: credential npm-token is not found. Store it (any test value) and build.', job(pipe([B], env('NPM', 'npm-token'))),
      [looked, green], [BUILD, 'jenkins-cli console shop', 'jenkins-cli add-credential npm-token test-1', BUILD], 'add-credential ID VALUE'],
    edit('Staging from develop', "This build is on develop. Deploy to staging only for develop, and to production only for main.", pipe([B]), pipe([B, st('Staging', [sh('./deploy.sh staging')], branchWhen('develop')), st('Production', [sh('./deploy.sh prod')], branchWhen('main'))]),
      [stageOk('Staging'), ['Production is skipped', function (s) { return s.build('shop').stages.Production === 'SKIPPED'; }]], 'when { branch }', { branch: 'develop' }),
    edit('Three checks at once', 'Run lint, unit and security checks in parallel under Checks.', pipe([B]), pipe([B, "    stage('Checks') {\n      parallel {\n" + st('Lint', [sh('npm run lint')]) + T + st('Scan', [sh('trivy fs .')]) + '      }\n    }\n']),
      [stageOk('Checks'), stageOk('Scan')], 'parallel { stage... }'),
    edit('A dedicated agent', "Run the Build stage on an agent labelled linux: agent { label 'linux' } inside the stage.", pipe([B]), pipe([st('Build', [sh('npm run build')], "      agent {\n        label 'linux'\n      }\n")]), [logs('It ran on the linux agent', /Running on agent linux/)], 'agent inside stage'),
    ['Approve the release', 'A release is waiting for approval. Start the build and approve it.', job(pipe([B, st('Deploy', [sh('./deploy.sh')], approve)])),
      [['Deploy passed after approval', function (s) { return s.build('shop').stages.Deploy === 'SUCCESS'; }]], [BUILD, 'jenkins-cli approve shop'], 'approve stands for the Proceed button.'],
    edit('Remove the approval from staging', 'Staging should deploy without waiting, but production must still ask.', pipe([st('Staging', [sh('./deploy.sh staging')], approve), st('Production', [sh('./deploy.sh prod')], approve)]), pipe([st('Staging', [sh('./deploy.sh staging')]), st('Production', [sh('./deploy.sh prod')], approve)]),
      [['Staging passes and Production waits', function (s) { var b = s.build('shop'); return b.stages.Staging === 'SUCCESS' && b.result === 'PAUSED'; }]], 'Delete one input block.'),
    edit('Deploy only when tests pass', 'Deploy currently comes first. Make it the last stage, limited to main.', pipe([D, B, T]), pipe([B, T, st('Deploy', [sh('./deploy.sh')], branchWhen('main'))]),
      [['Deploy is last and passes', function (s) { return s.build('shop').order.join() === 'Build,Test,Deploy'; }], file('Deploy is limited to main', /branch ['"]main/)], 'Order plus when.'),
    ['Secret typed into a command', 'A token sits in a sh line and is printed in the log. Store it as api-key and use the credential.', job(pipe([st('Call', ["sh 'echo key=XY-442'"])])),
      [file('The token is out of the file', /^(?![\s\S]*XY-442)[\s\S]*credentials\(/), ['The log no longer shows it', function (s) { return ok(s) && s.build('shop').log.indexOf('XY-442') < 0; }]], ['jenkins-cli add-credential api-key XY-443', save(pipe([st('Call', ["sh 'echo key=$KEY'"])], env('KEY', 'api-key'))), BUILD], 'Rotate, store, reference.']
  ]);

  var app = function (tag) { return pipe([B, st('Deploy', [sh('kubectl set image deployment/shop shop=kite/shop:' + tag), sh('kubectl rollout status deployment/shop')])]); };
  var deployBroken = function (title, bad, good) {
    return [title, 'The Deploy stage fails. The image that was built is kite/shop:' + good + '.', Object.assign(job(app(bad)), { k8s: { objects: [g.k8s.deploy('shop', 'kite/shop:v1', 2)] } }),
      [looked, ['shop runs ' + good, function (s) { return ok(s) && s.image('shop') === 'kite/shop:' + good; }]], [BUILD, 'jenkins-cli console shop', save(app(good)), BUILD], 'Check the tag in the Deploy stage.'];
  };
  var codeBug = function (title, fileName, bad, good, msg) {
    var extra = {}; extra[fileName] = bad;
    return [title, 'The release pipeline is red. Find the cause in the log and fix ' + fileName + '.', job(pipe([B, T]), { breaks: [{ cmd: 'npm test', file: fileName, has: bad, msg: msg }] }, extra),
      [looked, green], [BUILD, 'jenkins-cli console shop', { write: fileName, text: good }, BUILD], 'The first error in the log matters.'];
  };
  var broken = function (title, bad) {
    return [title, 'Nobody can build since the last edit of the Jenkinsfile. Fix it.', job(bad), [looked, ['Build and Test pass', function (s) { return ok(s) && s.build('shop').order.join() === 'Build,Test'; }]], [BUILD, 'jenkins-cli console shop', save(pipe([B, T])), BUILD], 'Lint it and read the message.'];
  };
  g.more('jenkins', 3, [
    deployBroken('Release tag does not exist', 'v9', 'v2'),
    deployBroken('Hotfix image not found', 'v3-final', 'v3'),
    codeBug('Checkout total is wrong', 'total.js', 'sum = 0\n', 'sum = price * qty\n', 'FAIL total.test.js: expected 40, got 0'),
    codeBug('Login test fails', 'auth.js', 'ok = false\n', 'ok = check(user)\n', 'FAIL auth.test.js: valid user was rejected'),
    codeBug('Config points at localhost', 'config.js', "db = 'localhost'\n", "db = 'db'\n", 'FAIL config.test.js: connect ECONNREFUSED localhost'),
    broken('Lost closing brace', pipe([B, T]).replace(/}\n$/, '')),
    broken('Misspelt step', pipe([B, st('Test', ["shh 'npm test'"])])),
    broken('Steps block deleted', pipe([B, "    stage('Test') {\n      sh 'npm test'\n    }\n"])),
    ['Library was renamed', "The build says the shared library is missing. The library is now called kite-ci and offers buildApp().", job("@Library('kite-old') _\n" + pipe([st('Build', ['buildApp()'])]), { libs: { 'kite-ci': { buildApp: "sh 'npm run build'" } } }),
      [looked, green], [BUILD, 'jenkins-cli console shop', save("@Library('kite-ci') _\n" + pipe([st('Build', ['buildApp()'])])), BUILD], 'Change the @Library line.'],
    ['Credential id typo', 'The deploy says a credential is missing. The stored one is prod-token.', job(pipe([B], env('T', 'prod-tokn')), { creds: { 'prod-token': 'p-1' } }),
      [looked, green, file('It uses prod-token', /credentials\(['"]prod-token['"]\)/)], [BUILD, 'jenkins-cli console shop', save(pipe([B], env('T', 'prod-token'))), BUILD], 'Read the id in the error.'],
    ['Release stuck waiting', 'The release has been waiting since last night for someone to approve. Check the log, then approve it.', job(pipe([B, st('Deploy', [sh('./deploy.sh')], approve)])),
      [looked, ['The release is deployed', function (s) { return s.build('shop').stages.Deploy === 'SUCCESS'; }]], [BUILD, 'jenkins-cli console shop', 'jenkins-cli approve shop'], 'The log shows what it waits for.']
  ]);
})(typeof window !== 'undefined' ? window : globalThis);
