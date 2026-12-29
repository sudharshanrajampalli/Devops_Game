/* Jenkins sub game. */
(function (g) {
  'use strict';
  var has = g.has;
  var stage = function (name, body) { return "    stage('" + name + "') {\n" + body + '    }\n'; };
  var steps = function (lines) { return '      steps {\n' + lines.map(function (l) { return '        ' + l + '\n'; }).join('') + '      }\n'; };
  var pipe = function (stages, top, bottom) { return (top || '') + 'pipeline {\n  agent any\n  stages {\n' + stages.join('') + '  }\n' + (bottom || '') + '}\n'; };
  var sh = function (c) { return "sh '" + c + "'"; };
  var BUILD = stage('Build', steps([sh('npm run build')]));
  var TEST = stage('Test', steps([sh('npm test')]));
  var basic = pipe([BUILD, TEST]);
  var job = function (file, ci, extra) { return { cwd: '~/shop', files: { shop: Object.assign({ Jenkinsfile: file }, extra || {}) }, ci: ci || {} }; };
  var ok = function (s) { return s.build('shop').result === 'SUCCESS'; };
  var ran = function (s, name) { return s.build('shop').stages[name] === 'SUCCESS'; };
  var read = function (s) { return s.seen['console:shop']; };
  var save = function (text) { return { write: 'Jenkinsfile', text: text }; };

  var typo = {
    t: 'Pipeline will not start', from: 'Ravi, developer (P2)', story: 'My build fails before any stage runs. Find the problem in the Jenkinsfile and get a green build.',
    setup: job(basic.replace('  agent any\n', '')),
    goals: [['Read the console log', read], ['The build succeeds', ok]],
    hints: ['jenkins-cli build shop, then jenkins-cli console shop.', 'Declarative pipelines need an agent section.'],
    sol: ['jenkins-cli build shop', 'jenkins-cli console shop', save(basic), 'jenkins-cli build shop'], mins: 6
  };
  var failingTest = {
    t: 'Tests fail on main', from: 'On-call pager (P1)', story: 'The build is red. Find the failing test in the log, fix app.js and get a green build. Do not skip the tests.',
    setup: job(basic, { breaks: [{ cmd: 'npm test', file: 'app.js', has: 'total = price\n', msg: 'FAIL cart.test.js: expected 30, received 10 (app.js: total should be price * qty)' }] }, { 'app.js': 'total = price\n' }),
    goals: [['Read the console log', read], ['The tests still run and pass', function (s) { return ok(s) && ran(s, 'Test'); }]],
    hints: ['The log names the file.', 'Fix app.js so total is price * qty.'],
    sol: ['jenkins-cli build shop', 'jenkins-cli console shop', { write: 'app.js', text: 'total = price * qty\n' }, 'jenkins-cli build shop'], mins: 7
  };
  var withPassword = pipe([stage('Deploy', steps(['sh \'echo "login with $DB_PASS"\'']))], '', '') .replace('  agent any\n', '  agent any\n  environment {\n    DB_PASS = \'Summer2026!\'\n  }\n');
  var safePassword = withPassword.replace("'Summer2026!'", "credentials('db-pass')");
  var leak = {
    t: 'A password is in the build log', from: 'Security team (P1)', story: 'The console log shows the database password. Store it as a credential with the id db-pass, use it in the Jenkinsfile, and build again.',
    setup: job(withPassword),
    goals: [['A db-pass credential exists', function (s) { return !!s.ci.creds['db-pass']; }], ['The Jenkinsfile holds no password', function (s) { return !has(s, '~/shop/Jenkinsfile', /Summer2026/) && has(s, '~/shop/Jenkinsfile', /credentials\('db-pass'\)/); }], ['The latest log is clean', function (s) { return ok(s) && s.build('shop').log.indexOf('Summer2026') < 0; }]],
    hints: ["jenkins-cli add-credential db-pass VALUE (in real Jenkins, use the Credentials screen)", "DB_PASS = credentials('db-pass') inside environment"],
    sol: ['jenkins-cli build shop', 'jenkins-cli console shop', 'jenkins-cli add-credential db-pass Rotated2027', save(safePassword), 'jenkins-cli build shop'], mins: 7
  };
  var deployK8s = pipe([BUILD, stage('Deploy', steps([sh('kubectl set image deployment/shop shop=kite/shop:v2'), sh('kubectl rollout status deployment/shop')]))]);
  var badDeploy = {
    t: 'Deploy stage fails', from: 'Priya, team lead (P2)', story: 'The deploy to Kubernetes fails. The image we built is kite/shop:v2. Fix it and check the app.',
    setup: Object.assign(job(deployK8s.replace('kite/shop:v2', 'kite/shop:v22')), { k8s: { objects: [g.k8s.deploy('shop', 'kite/shop:v1', 2)] } }),
    goals: [['The pipeline succeeds', ok], ['shop runs v2 and is healthy', function (s) { return s.image('shop') === 'kite/shop:v2' && s.healthy('shop', 2); }]],
    hints: ['Read the console log, then check the image tag in the Deploy stage.'],
    sol: ['jenkins-cli build shop', 'jenkins-cli console shop', save(deployK8s), 'jenkins-cli build shop', 'kubectl get pods'], mins: 8
  };

  var withDeploy = function (extra) { return stage('Deploy', (extra || '') + steps([sh('./deploy.sh')])); };

  g.tool({
    id: 'jenkins', name: 'Jenkins', tagline: 'Automate build, test and deploy with pipelines',
    levels: [
      {
        practice: 'Run Jenkins in Docker (docker run -p 8080:8080 jenkins/jenkins:lts), create a Pipeline job and paste a two-stage Jenkinsfile.',
        tasks: [
          { t: 'Run your first build', from: 'Priya, team lead', story: 'The shop project already has a Jenkinsfile. Read it, build the job, and read the console log.',
            setup: job(basic),
            goals: [['Read the Jenkinsfile', function (s) { return s.wasRead('~/shop/Jenkinsfile'); }], ['The build succeeds', ok], ['Read the console log', read]],
            hints: ['cat Jenkinsfile', 'jenkins-cli build shop, then jenkins-cli console shop'],
            sol: ['cat Jenkinsfile', 'jenkins-cli build shop', 'jenkins-cli console shop'] },
          { t: 'Add a test stage', from: 'Ravi, developer', story: "The pipeline only builds. Add a second stage named Test that runs sh 'npm test'.",
            setup: job(pipe([BUILD])),
            goals: [['A Test stage ran and passed', function (s) { return ran(s, 'Test') && ran(s, 'Build'); }]],
            hints: ['Copy the Build stage inside stages { }, then change the name and command.'],
            sol: [save(basic), 'jenkins-cli build shop'] },
          typo
        ],
        boss: { t: 'Write a pipeline', from: 'Priya, team lead', story: 'The Jenkinsfile is empty. Write a declarative pipeline with agent any and two stages, Build (npm run build) then Test (npm test). Get a green build.',
          setup: job(''), goals: [['Build ran before Test', function (s) { return s.build('shop').order.join() === 'Build,Test'; }], ['The build succeeds', ok]],
          sol: [save(basic), 'jenkins-cli build shop'] },
        speed: ['The file that defines a pipeline|Jenkinsfile|pipeline.yml|Jenkins.conf|build.xml', 'Run a shell command in a step|sh \'make\'|run make|cmd \'make\'|shell: make', 'The block that holds all stages|stages|steps|jobs|phases', 'Where to read what happened|Console output|The Jenkinsfile|Plugin list|Node settings', 'Choose where the pipeline runs|agent|runs-on|host|server'],
        quiz: [['What is continuous integration?', 'Merging often and building and testing every change automatically', 'Deploying once a year', 'Writing code in one branch forever', 'Monitoring servers', 'Small changes are easier to fix.'],
          ['What is a pipeline?', 'The automated stages a change goes through', 'A network cable', 'A Git branch', 'A container registry', 'Typically build, test, deploy.'],
          ['Stage versus step?', 'A stage groups steps; a step is one action', 'They are the same', 'A step contains stages', 'Stages only deploy', 'Stages show up as columns in the UI.'],
          ['Why keep the Jenkinsfile in Git?', 'The pipeline is versioned and reviewed like code', 'Jenkins cannot run otherwise', 'It runs faster', 'To hide it', 'This is called pipeline as code.'],
          ['A build fails. Where do you look first?', 'The console log, at the first error', 'The plugin store', 'The server uptime', 'The README', 'Later errors are often caused by the first one.']],
        match: ['Jenkins|An automation server', 'pipeline|Stages a change passes through', 'stage|A named part of a pipeline', 'step|One action', 'agent|The machine that runs the work', 'build|One run of a job', 'CI|Integrate and test continuously', 'CD|Deliver or deploy continuously'],
        order: [['A basic pipeline', 'Get code, build, test, then ship.', 'Checkout', 'Build', 'Test', 'Deploy'], ['Skeleton of a Jenkinsfile', 'Outside in.', 'pipeline {', 'agent any', 'stages {', "stage('Build') {", 'steps {']],
        bug: [['This pipeline will not validate', 2, 'Steps must be inside a steps block, and stages inside stages.', 'pipeline {', '  agent any', "  stage('Build') { sh 'make' }", '}'], ['This step fails', 1, 'The step is sh, not run.', 'steps {', "  run 'npm test'", '}']]
      },
      {
        practice: 'Add a post section, a pollSCM trigger and archiveArtifacts to your own job.',
        tasks: [
          { t: 'Always tidy up and report', from: 'Ravi, developer', story: "Add a post section: always run echo 'finished', and on failure run echo 'notify team'. Build it.",
            setup: job(basic),
            goals: [['post always ran', function (s) { return s.build('shop').post.indexOf('always') >= 0; }], ['There is a failure block too', function (s) { return has(s, '~/shop/Jenkinsfile', /failure\s*\{[\s\S]*notify/); }]],
            hints: ['post { always { ... } failure { ... } } goes after stages, inside pipeline.'],
            sol: [save(pipe([BUILD, TEST], '', "  post {\n    always {\n      echo 'finished'\n    }\n    failure {\n      echo 'notify team'\n    }\n  }\n")), 'jenkins-cli build shop'] },
          { t: 'Keep the build output', from: 'Meera, QA', story: "After building, keep the files in dist/** as artifacts with archiveArtifacts 'dist/**'.",
            setup: job(basic),
            goals: [['The build archived artifacts', function (s) { return ok(s) && s.build('shop').artifacts.length > 0; }]],
            hints: ['Add the step after the build command, in the same stage.'],
            sol: [save(pipe([stage('Build', steps([sh('npm run build'), "archiveArtifacts 'dist/**'"])), TEST])), 'jenkins-cli build shop'] },
          { t: 'Build on every change', from: 'Priya, team lead', story: "Make the job check the repository every five minutes: add triggers { pollSCM('H/5 * * * *') }. Validate the file.",
            setup: job(basic),
            goals: [['A pollSCM trigger is set', function (s) { return has(s, '~/shop/Jenkinsfile', /triggers\s*\{\s*pollSCM\(['"]H\/5 \* \* \* \*['"]\)/); }], ['The linter accepts the file', function (s) { return s.did(/jenkins-cli declarative-linter/); }]],
            hints: ['triggers goes after agent.', 'cat Jenkinsfile | jenkins-cli declarative-linter'],
            sol: [save(basic.replace('  agent any\n', "  agent any\n  triggers {\n    pollSCM('H/5 * * * *')\n  }\n")), 'cat Jenkinsfile | jenkins-cli declarative-linter'] },
          failingTest
        ],
        boss: { t: 'Release pipeline', from: 'Priya, team lead', story: "Make the pipeline: Build (npm run build and archiveArtifacts 'dist/**'), Test (npm test), and a post always block that echoes done.",
          setup: job(''), goals: [['Green build with Build then Test', function (s) { return ok(s) && s.build('shop').order.join() === 'Build,Test'; }], ['Artifacts archived', function (s) { return s.build('shop').artifacts.length > 0; }], ['post always ran', function (s) { return s.build('shop').post.indexOf('always') >= 0; }]],
          sol: [save(pipe([stage('Build', steps([sh('npm run build'), "archiveArtifacts 'dist/**'"])), TEST], '', "  post {\n    always {\n      echo 'done'\n    }\n  }\n")), 'jenkins-cli build shop'] },
        speed: ['Run steps after every build, pass or fail|post { always {} }|finally {}|after { all {} }|post { success {} }', 'Keep files from a build|archiveArtifacts|saveFiles|stash-all|keep', 'Publish test results|junit|testResults|reportTests|xunit-run', 'Check the repository on a schedule|pollSCM|watchGit|cronPush|gitTimer', 'Run on a timer|cron|every|schedule|timer'],
        quiz: [['Why prefer a webhook to polling?', 'The build starts at once and nothing checks needlessly', 'Polling is not allowed', 'Webhooks need no network', 'Polling deletes history', 'The Git host calls Jenkins when something changes.'],
          ['What is an artifact?', 'A file a build produces and keeps', 'A failed test', 'A Jenkins plugin', 'A branch', 'For example a jar or a bundle.'],
          ['When does post { failure } run?', 'Only when the build fails', 'Always', 'Before the stages', 'Only on main', 'Use it to notify people.'],
          ['What does H mean in H/5 * * * *?', 'A hashed offset so jobs do not all start at once', 'Hourly', 'Holiday', 'High priority', 'Jenkins spreads the load.'],
          ['A step fails in Build. What happens to later stages by default?', 'They are skipped', 'They run anyway', 'The job restarts', 'They run in parallel', 'post blocks still run.']],
        match: ['post|Actions after the stages', 'trigger|What starts a build', 'webhook|The Git host notifies Jenkins', 'artifact|A kept build output', 'junit|Records test results', 'workspace|The folder a build works in', 'build number|Counts the runs of a job', 'console log|The output of a build'],
        order: [['From push to result', 'Change, trigger, run, report.', 'Developer pushes', 'Webhook calls Jenkins', 'Build and test run', 'post actions notify']],
        bug: [['This archive step finds nothing', 1, 'Archive after the build has produced the files.', 'steps {', "  archiveArtifacts 'dist/**'", "  sh 'npm run build'", '}'], ['post is in the wrong place', 2, 'post belongs inside pipeline { }, after stages.', 'pipeline { agent any', "  stages { stage('A') { steps { echo 'a' } } } }", "post { always { echo 'x' } }"]]
      },
      {
        practice: 'Add a credential in Jenkins, run two stages in parallel, and add an input step before deploying.',
        tasks: [
          { t: 'Use a stored credential', from: 'Security team', story: "The credential api-token already exists. In an environment block set API_TOKEN = credentials('api-token') and echo it in the Deploy stage to see it is masked.",
            setup: job(pipe([stage('Deploy', steps(["sh 'echo deploying'"]))]), { creds: { 'api-token': 'tok-9931' } }),
            goals: [['The credential is used', function (s) { return has(s, '~/shop/Jenkinsfile', /API_TOKEN\s*=\s*credentials\(['"]api-token['"]\)/); }], ['The log masks it', function (s) { return ok(s) && s.build('shop').log.indexOf('****') >= 0 && s.build('shop').log.indexOf('tok-9931') < 0; }]],
            hints: ['environment goes inside pipeline, before stages.'],
            sol: [save(pipe([stage('Deploy', steps(['sh \'echo "token $API_TOKEN"\'']))]).replace('  agent any\n', "  agent any\n  environment {\n    API_TOKEN = credentials('api-token')\n  }\n")), 'jenkins-cli build shop'] },
          { t: 'Make the build faster', from: 'Ravi, developer', story: 'Lint and unit tests run one after the other. Put them in a parallel block inside a stage called Checks (npm run lint, npm test).',
            setup: job(pipe([stage('Lint', steps([sh('npm run lint')])), TEST])),
            goals: [['Lint and Test run in parallel', function (s) { return ok(s) && s.build('shop').parallel && ran(s, 'Checks'); }]],
            hints: ["stage('Checks') { parallel { stage('Lint') {...} stage('Test') {...} } }"],
            sol: [save(pipe([stage('Checks', '      parallel {\n' + stage('Lint', steps([sh('npm run lint')])) + TEST + '      }\n')])), 'jenkins-cli build shop'] },
          { t: 'Deploy only from main', from: 'Priya, team lead', story: "This build is on a feature branch. Make Deploy run only for main with when { branch 'main' }.",
            setup: job(pipe([BUILD, withDeploy()]), { branch: 'feature/cart' }),
            goals: [['Deploy is skipped on this branch', function (s) { return ok(s) && s.build('shop').stages.Deploy === 'SKIPPED' && ran(s, 'Build'); }]],
            hints: ['when goes inside the Deploy stage, before steps.'],
            sol: [save(pipe([BUILD, withDeploy("      when {\n        branch 'main'\n      }\n")])), 'jenkins-cli build shop'] },
          { t: 'Ask before production', from: 'Priya, team lead', story: 'Production deploys need a person to approve. Add an input to the Deploy stage, build, then approve it.',
            setup: job(pipe([BUILD, withDeploy()])),
            goals: [['The Deploy stage asks first', function (s) { return has(s, '~/shop/Jenkinsfile', /input\s*(\{|message|['"])/); }], ['Approved and deployed', function (s) { return ran(s, 'Deploy') && s.did(/^jenkins-cli approve/); }]],
            hints: ["input { message 'Deploy to production?' } inside the stage, before steps."],
            sol: [save(pipe([BUILD, withDeploy("      input {\n        message 'Deploy to production?'\n      }\n")])), 'jenkins-cli build shop', 'jenkins-cli approve shop'] },
          leak
        ],
        boss: { t: 'A safe delivery pipeline', from: 'Platform team', story: "Write: Build (npm run build), Test (npm test), Deploy (./deploy.sh) only when branch is main, with an input approval. Use the credential deploy-key as KEY = credentials('deploy-key'). Build and approve.",
          setup: job('', { creds: { 'deploy-key': 'k-77' } }),
          goals: [['Deployed after approval', function (s) { return ran(s, 'Deploy') && s.did(/^jenkins-cli approve/); }], ['Deploy is limited to main', function (s) { return has(s, '~/shop/Jenkinsfile', /when\s*\{\s*branch\s+['"]main['"]/); }], ['The key comes from the credential store', function (s) { return has(s, '~/shop/Jenkinsfile', /credentials\(['"]deploy-key['"]\)/) && !has(s, '~/shop/Jenkinsfile', /k-77/); }]],
          sol: [save(pipe([BUILD, TEST, withDeploy("      when {\n        branch 'main'\n      }\n      input {\n        message 'Ship it?'\n      }\n")]).replace('  agent any\n', "  agent any\n  environment {\n    KEY = credentials('deploy-key')\n  }\n")), 'jenkins-cli build shop', 'jenkins-cli approve shop'] },
        speed: ['Read a secret safely|credentials(\'id\')|password(\'id\')|env.secret(\'id\')|readFile(\'pw\')', 'Run stages at the same time|parallel|matrix-off|async|together', 'Run a stage only on one branch|when { branch \'main\' }|if branch == main|only: main|on: main', 'Wait for a person|input|pause|confirm|approve()', 'Run a stage on a labelled machine|agent { label \'linux\' }|runs-on: linux|node: linux!|host \'linux\''],
        quiz: [['Why use agents instead of building on the controller?', 'Safety and capacity: builds are isolated from Jenkins itself', 'The controller cannot run shell', 'Agents are free', 'It is required for Git', 'The controller holds secrets and configuration.'],
          ['Where should a password live?', 'In the credentials store', 'In the Jenkinsfile', 'In the job name', 'In a comment', 'Jenkins masks stored credentials in logs.'],
          ['Is masking a guarantee?', 'No, a script can still transform and print a secret', 'Yes, always', 'Only on Linux', 'Only for tokens', 'Limit which jobs can use which credentials.'],
          ['What is the benefit of parallel stages?', 'Shorter total time for independent work', 'Fewer errors', 'Less disk', 'No agents needed', 'They must not depend on each other.'],
          ['Why add a manual approval?', 'A person confirms risky deployments', 'To slow every build', 'Jenkins requires it', 'To run tests', 'Put it outside long-running agents where possible.']],
        match: ['controller|Schedules and coordinates builds', 'agent label|Selects which machine to use', 'credentials|Stored secrets', 'masking|Hiding secrets in logs', 'parallel|Stages at the same time', 'when|A condition on a stage', 'input|A manual approval', 'multibranch|A pipeline per branch'],
        order: [['Safe deploy', 'Test, approve, deploy, verify.', 'Run tests', 'Deploy to staging', 'Manual approval', 'Deploy to production', 'Smoke test']],
        bug: [['This leaks a secret', 1, 'Use credentials(), not the literal value.', 'environment {', "  TOKEN = 'ghp_abc123'", '}'], ['Deploy runs on every branch', 1, 'The condition needs a when block, not a comment.', "stage('Deploy') {", "  // only on main", "  steps { sh './deploy.sh' }", '}']]
      },
      {
        practice: 'Make your Jenkins job deploy to a local kind cluster, then move the shared steps into a small shared library.',
        tasks: [
          typo, leak, badDeploy,
          { t: 'Stop copying pipelines', from: 'Platform team', story: "A shared library kite-lib offers buildApp() and testApp(). Replace the repeated shell steps with them: add @Library('kite-lib') _ at the top.",
            setup: job(basic, { libs: { 'kite-lib': { buildApp: "sh 'npm run build'", testApp: "sh 'npm test'" } } }),
            goals: [['The library steps are used', function (s) { return ok(s) && /buildApp \(shared library\)/.test(s.build('shop').log) && /testApp \(shared library\)/.test(s.build('shop').log); }]],
            hints: ['Inside steps write buildApp() and testApp().'],
            sol: [save(pipe([stage('Build', steps(['buildApp()'])), stage('Test', steps(['testApp()']))], "@Library('kite-lib') _\n")), 'jenkins-cli build shop'] }
        ],
        incidents: [typo, failingTest, leak, badDeploy],
        boss: { t: 'Release is blocked', from: 'On-call pager (P1)', mins: 12, story: 'The release pipeline is red. The Jenkinsfile deploys to Kubernetes with image kite/shop:v2. There may be more than one problem. Get shop running v2.',
          setup: Object.assign(job(deployK8s.replace('  agent any\n', '').replace('kite/shop:v2', 'kite/shop:2.0')), { k8s: { objects: [g.k8s.deploy('shop', 'kite/shop:v1', 2)] } }),
          goals: [['The pipeline succeeds', ok], ['shop runs v2 and is healthy', function (s) { return s.image('shop') === 'kite/shop:v2' && s.healthy('shop', 2); }]],
          sol: ['jenkins-cli build shop', 'jenkins-cli console shop', save(deployK8s), 'jenkins-cli build shop'] },
        speed: ['Load a shared library|@Library(\'name\') _|import library name|include \'name\'|use: name', 'Check a Jenkinsfile without running it|declarative-linter|lint-groovy|validate-job|dry-run', 'See why a build failed|Console output|Manage plugins|Build queue|System info', 'Deploy a new image to Kubernetes|kubectl set image|kubectl push image|docker deploy|kubectl upload', 'Confirm the rollout worked|kubectl rollout status|kubectl get build|docker ps|jenkins status'],
        quiz: [['A secret appeared in a log. What first?', 'Rotate the secret, then remove the leak', 'Delete the job', 'Rename the variable', 'Nothing if the log is old', 'Treat it as compromised.'],
          ['What is a shared library for?', 'Reusing pipeline code across many jobs', 'Storing artifacts', 'Installing Linux packages', 'Caching images', 'Fix once, used everywhere.'],
          ['A build passes locally and fails in CI. A likely reason?', 'Different versions or missing environment', 'CI is always wrong', 'The code is too new', 'Git changes files', 'Pin versions and build in containers.'],
          ['How should a pipeline verify a deployment?', 'Wait for the rollout and run a health check', 'Assume success after apply', 'Check the build number', 'Email the team', 'apply succeeding does not mean the app works.'],
          ['A safe first response to a bad release?', 'Roll back to the last good version', 'Debug in production for hours', 'Disable CI', 'Delete the cluster', 'Restore service, then find the cause.']],
        match: ['shared library|Reusable pipeline code', 'linter|Checks syntax before running', 'smoke test|A quick check after deploy', 'rollback|Return to the last good release', 'flaky test|Passes and fails without code changes', 'idempotent|Safe to run again', 'blue-green|Switch traffic between two versions', 'canary|Release to a few users first'],
        order: [['A broken release', 'Restore first, then explain.', 'Read the console log', 'Roll back if users are affected', 'Fix the cause', 'Build again', 'Record what happened']],
        bug: [['This loads no library', 0, "The annotation is @Library('kite-lib') _", "import kite-lib", 'pipeline {', '  agent any'], ['This reports success too early', 1, 'Wait for the rollout before declaring success.', "sh 'kubectl set image deployment/shop shop=kite/shop:v2'", "echo 'deployed and healthy'"]]
      }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);
