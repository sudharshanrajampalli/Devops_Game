/* GitHub Actions sub game. */
(function (g) {
  'use strict';
  var has = g.has;
  var F = '.github/workflows/';
  var repo = function (files, ci) {
    var wf = {};
    Object.keys(files).forEach(function (k) { wf[k] = files[k]; });
    return { cwd: '~/shop', files: { shop: { '.github': { workflows: wf }, 'package.json': '{}\n', Dockerfile: 'FROM node:22-alpine\n' } }, ci: ci || {} };
  };
  var save = function (text, file) { return { write: F + (file || 'ci.yml'), text: text }; };
  var head = function (on, extra) { return 'name: CI\non: ' + (on || 'workflow_dispatch') + '\n' + (extra || '') + 'jobs:\n'; };
  var job = function (name, lines, extra) { return '  ' + name + ':\n    runs-on: ubuntu-latest\n' + (extra || '') + '    steps:\n' + lines.map(function (l) { return '      - ' + l.replace(/\n/g, '\n        ') + '\n'; }).join(''); };
  var CO = 'uses: actions/checkout@v4';
  var testJob = job('test', [CO, 'run: npm test']);
  var basic = head() + testJob;
  var wf = function (s, f) { return s.text('~/shop/' + F + (f || 'ci.yml')) || ''; };
  var green = function (s, f) { return s.lastRun(f || 'ci.yml').result === 'success'; };
  var jobs = function (s, id, f) { return s.lastRun(f || 'ci.yml').jobs.filter(function (j) { return j.id === id; }); };
  var RUN = 'gh workflow run ci.yml';
  var PIN = 'actions/checkout@0123456789abcdef0123456789abcdef01234567';

  var broken = {
    t: 'Workflow is invalid', from: 'Ravi, developer (P2)', story: 'gh refuses to run my workflow. Fix .github/workflows/ci.yml and get a green run.',
    setup: repo({ 'ci.yml': basic.replace('    runs-on: ubuntu-latest\n', '') }),
    goals: [['The run is green', green]], hints: ['Run it and read the error.', 'Every job needs runs-on.'],
    sol: [RUN + ' || cat ' + F + 'ci.yml', save(basic), RUN], mins: 5
  };
  var noCheckout = {
    t: 'npm cannot find package.json', from: 'Ravi, developer (P2)', story: 'The test job fails at once on the runner. Read the log and fix the workflow.',
    setup: repo({ 'ci.yml': head() + job('test', ['run: npm test']) }),
    goals: [['Read the run log', function (s) { return s.seen.runlog; }], ['The run is green', green]], hints: ['gh run view --log', 'A runner starts empty. Check out the code first.'],
    sol: [RUN, 'gh run view --log', save(basic), RUN], mins: 6
  };
  var keys = head() + job('deploy', [CO, 'uses: aws-actions/configure-aws-credentials@v4\nwith:\n  role-to-assume: arn:aws:iam::111122223333:role/deploy\n  aws-region: ap-south-1', 'run: aws sts get-caller-identity']);
  var oidcFix = keys.replace('jobs:\n', 'permissions:\n  id-token: write\n  contents: read\njobs:\n');
  var oidc = {
    t: 'Cloud login fails', from: 'Platform team (P2)', story: 'The deploy job should log in to AWS with OIDC and no stored keys. It fails. Grant only what it needs.',
    setup: repo({ 'ci.yml': keys }),
    goals: [['The job logs in with OIDC', function (s) { return green(s) && jobs(s, 'deploy').some(function (j) { return j.oidc; }); }], ['Permissions are minimal', function (s) { return has(s, '~/shop/' + F + 'ci.yml', /id-token:\s*write/) && !has(s, '~/shop/' + F + 'ci.yml', /write-all|contents:\s*write/); }]],
    hints: ['OIDC needs permissions: id-token: write', 'Keep contents: read so checkout still works.'],
    sol: [RUN, 'gh run view --log', save(oidcFix), RUN], mins: 8
  };
  var release = head('\n  push:\n    tags: ["v*"]', 'permissions:\n  contents: write\n') + job('release', [CO, 'run: gh release create "$GITHUB_REF_NAME"\nenv:\n  GH_TOKEN: ${{ github.token }}']);
  var badRelease = {
    t: 'Release did not happen', from: 'Priya, team lead (P1)', story: 'Pushing the tag v1.0.0 runs release.yml but it fails with a permission error. Fix it, then run it again for the tag with: gh workflow run release.yml --ref v1.0.0',
    setup: repo({ 'release.yml': release.replace('contents: write', 'contents: read').replace('  push:', '  workflow_dispatch:\n  push:') }),
    goals: [['Release v1.0.0 exists', function (s) { return s.ci.releases.indexOf('v1.0.0') >= 0; }]],
    hints: ['Creating a release writes to the repository.', 'permissions: contents: write'],
    sol: ['gh workflow run release.yml --ref v1.0.0', 'gh run view --log', save(release.replace('  push:', '  workflow_dispatch:\n  push:'), 'release.yml'), 'gh workflow run release.yml --ref v1.0.0'], mins: 8
  };

  g.tool({
    id: 'actions', name: 'GitHub Actions', tagline: 'CI/CD that lives inside your GitHub repository',
    levels: [
      {
        practice: 'Create a repository on GitHub, add .github/workflows/ci.yml that runs echo on push, and read the run in the Actions tab.',
        tasks: [
          { t: 'Run a workflow', from: 'Priya, team lead', story: 'Read ci.yml, run it, and open the log.',
            setup: repo({ 'ci.yml': basic }),
            goals: [['Read the workflow', function (s) { return s.wasRead('~/shop/' + F + 'ci.yml'); }], ['The run is green', green], ['Read the log', function (s) { return s.seen.runlog; }]],
            hints: ['cat .github/workflows/ci.yml', 'gh workflow run ci.yml, then gh run view --log'],
            sol: ['cat ' + F + 'ci.yml', RUN, 'gh run view --log'] },
          { t: 'Add a step', from: 'Ravi, developer', story: 'Add a step to the test job that runs npm run lint, before the tests.',
            setup: repo({ 'ci.yml': basic }),
            goals: [['Lint runs before the tests, and passes', function (s) { var t = wf(s); return green(s) && t.indexOf('npm run lint') >= 0 && t.indexOf('npm run lint') < t.indexOf('npm test'); }]],
            hints: ['Each step begins with a dash, at the same indentation.'],
            sol: [save(head() + job('test', [CO, 'run: npm run lint', 'run: npm test'])), RUN] },
          { t: 'Run on every push', from: 'Priya, team lead', story: 'The workflow only runs by hand. Make it run on push as well (keep workflow_dispatch).',
            setup: repo({ 'ci.yml': basic }),
            goals: [['Both events are listed', function (s) { return /on:[\s\S]*push[\s\S]*jobs:/.test(wf(s)) && /on:[\s\S]*workflow_dispatch[\s\S]*jobs:/.test(wf(s)); }], ['It still passes', green]],
            hints: ['on: [push, workflow_dispatch]'], sol: [save(head('[push, workflow_dispatch]') + testJob), RUN] }
        ],
        boss: { t: 'First workflow', from: 'Priya, team lead', story: 'Write ci.yml from nothing: it runs on workflow_dispatch, has a job called test on ubuntu-latest that checks out the code and runs npm test.',
          setup: repo({ 'ci.yml': '' }), goals: [['A test job ran green', function (s) { return green(s) && jobs(s, 'test').length === 1; }]],
          sol: [save(basic), RUN] },
        speed: ['Where workflows live|.github/workflows/|.actions/|.github/ci/|workflows/', 'What starts a workflow|on:|when:|trigger:|run-on:', 'Choose the machine|runs-on:|agent:|machine:|host:', 'Use a published action|uses:|run:|import:|action:', 'Run a shell command|run:|uses:|sh:|cmd:'],
        quiz: [['What is a workflow?', 'An automated process defined in a YAML file', 'A Git branch', 'A server you manage', 'An issue label', 'It has events, jobs and steps.'],
          ['What is a job?', 'A set of steps that run on one runner', 'One command', 'An event', 'A repository', 'Jobs run in parallel unless they depend on each other.'],
          ['What is a runner?', 'The machine that executes a job', 'A command', 'A developer', 'A branch', 'GitHub-hosted or self-hosted.'],
          ['uses versus run?', 'uses calls an action; run executes shell commands', 'They are the same', 'run calls an action', 'uses only installs', 'A step has one of them.'],
          ['Why is actions/checkout usually first?', 'The runner starts without your code', 'It starts the runner', 'It sets secrets', 'It is billing', 'Without it there are no files to build.']],
        match: ['event|What triggers a workflow', 'workflow|The YAML automation file', 'job|Steps on one runner', 'step|A single task', 'action|A reusable step', 'runner|The machine', 'workflow_dispatch|Start it by hand', 'YAML|The file format, where spaces matter'],
        order: [['A minimal workflow', 'Name, trigger, job, runner, steps.', 'name: CI', 'on: push', 'jobs:', '  test:', '    runs-on: ubuntu-latest', '    steps:']],
        bug: [['This workflow is invalid', 2, 'The key is runs-on.', 'jobs:', '  test:', '    run-on: ubuntu-latest', '    steps:'], ['This step is wrong', 1, 'Shell commands go under run, not uses.', '- uses: actions/checkout@v4', '- uses: npm test']]
      },
      {
        practice: 'Add a matrix for two Node versions, cache npm downloads and upload a build artifact.',
        tasks: [
          { t: 'Build before deploy', from: 'Priya, team lead', story: 'Add a deploy job that runs only after test succeeds. Its step: run ./deploy.sh after checkout.',
            setup: repo({ 'ci.yml': basic }),
            goals: [['deploy waits for test', function (s) { return green(s) && jobs(s, 'deploy').some(function (j) { return j.needs.indexOf('test') >= 0; }); }]],
            hints: ['needs: test'], sol: [save(basic + job('deploy', [CO, 'run: ./deploy.sh'], '    needs: test\n')), RUN] },
          { t: 'Test on two versions', from: 'Ravi, developer', story: 'Test on Node 20 and 22 using a matrix called node, with actions/setup-node.',
            setup: repo({ 'ci.yml': basic }),
            goals: [['The test job runs twice', function (s) { return green(s) && jobs(s, 'test').length === 2; }]],
            hints: ['strategy: matrix: node: [20, 22]', 'node-version: ${{ matrix.node }}'],
            sol: [save(head() + job('test', [CO, 'uses: actions/setup-node@v4\nwith:\n  node-version: ${{ matrix.node }}', 'run: npm test'], '    strategy:\n      matrix:\n        node: [20, 22]\n')), RUN] },
          { t: 'Cache the downloads', from: 'Ravi, developer', story: 'Installs are slow. Cache ~/.npm with actions/cache (key: npm-v1), then run the workflow twice and see the cache restore.',
            setup: repo({ 'ci.yml': basic }),
            goals: [['A later run restored the cache', function (s) { return green(s) && jobs(s, 'test').some(function (j) { return j.cache === 'hit'; }); }]],
            hints: ['uses: actions/cache@v4 with path and key.'],
            sol: [save(head() + job('test', [CO, 'uses: actions/cache@v4\nwith:\n  path: ~/.npm\n  key: npm-v1', 'run: npm ci', 'run: npm test'])), RUN, RUN] },
          noCheckout
        ],
        boss: { t: 'Pass the build along', from: 'Priya, team lead', story: 'Job build: checkout, npm run build, upload dist/ as artifact app. Job deploy: needs build, download artifact app, then run ./deploy.sh.',
          setup: repo({ 'ci.yml': '' }),
          goals: [['deploy ran after build', function (s) { return green(s) && jobs(s, 'deploy').some(function (j) { return j.needs.indexOf('build') >= 0 && j.downloaded; }); }]],
          sol: [save(head() + job('build', [CO, 'run: npm run build', 'uses: actions/upload-artifact@v4\nwith:\n  name: app\n  path: dist/']) + job('deploy', ['uses: actions/download-artifact@v4\nwith:\n  name: app', 'run: ./deploy.sh'], '    needs: build\n')), RUN] },
        speed: ['Make a job wait for another|needs:|after:|depends_on:|requires:', 'Run a job over several versions|strategy.matrix|loop:|foreach:|parallel:', 'Keep a file for another job|upload-artifact|save-file|cache-push|export', 'Speed up repeated installs|actions/cache|actions/keep|upload-artifact|setup-disk', 'Read a matrix value|${{ matrix.node }}|$matrix.node$|%node%|{{ node }}'],
        quiz: [['Do jobs share files by default?', 'No, each runs on a fresh runner; use artifacts', 'Yes, always', 'Only on Linux', 'Only in one workflow', 'The cache is for speed, artifacts for results.'],
          ['Cache versus artifact?', 'A cache speeds up later runs; an artifact keeps build output', 'They are the same', 'Artifacts speed installs', 'Caches are release files', 'A cache may be evicted at any time.'],
          ['What does needs do?', 'Orders jobs and skips the job if a dependency fails', 'Installs packages', 'Requests a runner size', 'Adds secrets', 'Without it jobs run in parallel.'],
          ['Why a matrix?', 'Test many combinations from one job definition', 'To make one job faster', 'To store secrets', 'To deploy twice', 'Each combination is its own job.'],
          ['What should a cache key include?', 'Something that changes when dependencies change, such as a lock file hash', 'The current second', 'The runner name only', 'Nothing', 'Otherwise you restore stale files.']],
        match: ['needs|A job dependency', 'matrix|Combinations of values', 'artifact|A kept output of a run', 'cache|Saved downloads to reuse', 'context|Data such as github or matrix', 'expression|The ${{ }} syntax', 'lock file|Pins exact dependency versions', 'status check|The pass or fail shown on a commit'],
        order: [['A pipeline of jobs', 'Each needs the previous one.', 'lint', 'test', 'build', 'deploy']],
        bug: [['deploy does not wait', 2, 'The key is needs.', 'deploy:', '  runs-on: ubuntu-latest', '  after: test'], ['This matrix does not work', 3, 'Use ${{ matrix.node }} to read the value.', 'strategy:', '  matrix:', '    node: [20, 22]', 'node-version: matrix.node']]
      },
      {
        practice: 'Add a repository secret, protect a production environment with a reviewer, and publish an image to ghcr.io.',
        tasks: [
          { t: 'Store a secret', from: 'Security team', story: 'Set a repository secret API_TOKEN to any test value, and pass it to the deploy step as an environment variable TOKEN.',
            setup: repo({ 'ci.yml': head() + job('deploy', [CO, 'run: ./deploy.sh']) }),
            goals: [['The secret exists', function (s) { return !!s.ci.secrets.API_TOKEN; }], ['The step reads it from secrets', function (s) { return green(s) && /TOKEN:\s*\$\{\{\s*secrets\.API_TOKEN\s*\}\}/.test(wf(s)); }]],
            hints: ['gh secret set NAME --body VALUE', 'env: under the step.'],
            sol: ['gh secret set API_TOKEN --body test-123', save(head() + job('deploy', [CO, 'run: ./deploy.sh\nenv:\n  TOKEN: ${{ secrets.API_TOKEN }}'])), RUN] },
          { t: 'Protect production', from: 'Priya, team lead', story: 'The environment production requires approval. Attach the deploy job to it, run, then approve.',
            setup: repo({ 'ci.yml': head() + job('deploy', [CO, 'run: ./deploy.sh']) }, { protected: ['production'] }),
            goals: [['The job uses the production environment', function (s) { return /environment:\s*production/.test(wf(s)); }], ['Approved and deployed', function (s) { return green(s) && s.did(/^gh run approve/); }]],
            hints: ['environment: production on the job.', 'gh run approve stands in for the Review button.'],
            sol: [save(head() + job('deploy', [CO, 'run: ./deploy.sh'], '    environment: production\n')), RUN, 'gh run approve'] },
          { t: 'Reuse a workflow', from: 'Platform team', story: 'test.yml is a reusable workflow. Replace the steps in ci.yml so the job test calls it with uses.',
            setup: repo({ 'ci.yml': basic, 'test.yml': head('workflow_call') + testJob }),
            goals: [['ci.yml calls test.yml', function (s) { return green(s) && jobs(s, 'test').some(function (j) { return j.called === 'test.yml'; }); }]],
            hints: ['A job can have uses: ./.github/workflows/test.yml instead of runs-on and steps.'],
            sol: [save(head() + '  test:\n    uses: ./.github/workflows/test.yml\n'), RUN] },
          { t: 'Publish the image', from: 'Platform team', story: 'The job builds an image and pushes it to ghcr.io but is denied. Give the workflow the permission it needs, nothing more.',
            setup: repo({ 'ci.yml': head() + job('publish', [CO, 'uses: docker/login-action@v3\nwith:\n  registry: ghcr.io\n  username: ${{ github.actor }}\n  password: ${{ secrets.GITHUB_TOKEN }}', 'uses: docker/build-push-action@v6\nwith:\n  context: .\n  push: true\n  tags: ghcr.io/kite/shop:1.0']) }),
            goals: [['The image is pushed', function (s) { return green(s) && jobs(s, 'publish').some(function (j) { return j.pushed; }); }], ['No write-all', function (s) { return !/write-all/.test(wf(s)); }]],
            hints: ['Read the log with gh run view --log.', 'permissions: packages: write'],
            sol: [RUN, 'gh run view --log', { write: F + 'ci.yml', text: head('workflow_dispatch', 'permissions:\n  contents: read\n  packages: write\n') + job('publish', [CO, 'uses: docker/login-action@v3\nwith:\n  registry: ghcr.io\n  username: ${{ github.actor }}\n  password: ${{ secrets.GITHUB_TOKEN }}', 'uses: docker/build-push-action@v6\nwith:\n  context: .\n  push: true\n  tags: ghcr.io/kite/shop:1.0']) }, RUN] }
        ],
        boss: { t: 'Gated delivery', from: 'Platform team', story: 'Write ci.yml: job test (checkout, npm test), job deploy that needs test, uses environment production and passes secrets.API_TOKEN to ./deploy.sh as TOKEN. Set the secret, run, approve.',
          setup: repo({ 'ci.yml': '' }, { protected: ['production'] }),
          goals: [['deploy needs test and uses production', function (s) { return jobs(s, 'deploy').some(function (j) { return j.needs.indexOf('test') >= 0 && j.environment === 'production'; }); }], ['Approved and green', function (s) { return green(s) && s.did(/^gh run approve/); }], ['The token comes from a secret', function (s) { return !!s.ci.secrets.API_TOKEN && /TOKEN:\s*\$\{\{\s*secrets\.API_TOKEN/.test(wf(s)); }]],
          sol: ['gh secret set API_TOKEN --body test-9', save(basic + job('deploy', [CO, 'run: ./deploy.sh\nenv:\n  TOKEN: ${{ secrets.API_TOKEN }}'], '    needs: test\n    environment: production\n')), RUN, 'gh run approve'] },
        speed: ['Read a secret|${{ secrets.NAME }}|${{ env.secret }}|$SECRET.NAME|{{ vault.NAME }}', 'Require a person before a job|environment with reviewers|needs: human|if: approve|on: review', 'Make a workflow callable by others|on: workflow_call|on: reuse|export: true|on: import', 'Set a secret from the CLI|gh secret set|gh env add|gh key new|git secret', 'Permission to push to ghcr.io|packages: write|registry: write|images: write|docker: write'],
        quiz: [['How are secrets shown in logs?', 'Masked, though transformed values may slip through', 'In full', 'Never passed to steps', 'Encrypted with your password', 'Do not print secrets at all.'],
          ['What is an environment for?', 'Deployment rules, reviewers and environment secrets', 'Choosing the OS', 'Storing artifacts', 'Naming branches', 'For example staging and production.'],
          ['What is a reusable workflow?', 'A workflow other workflows call as a job', 'A workflow that runs twice', 'A cached workflow', 'An action marketplace', 'It needs on: workflow_call.'],
          ['What is GITHUB_TOKEN?', 'A short-lived token created for the run', 'Your password', 'A permanent admin key', 'An SSH key', 'Its rights are set with permissions.'],
          ['Where should a production password live?', 'As a secret on the production environment', 'In the YAML', 'In a repository variable', 'In the README', 'Then only approved jobs can read it.']],
        match: ['secret|An encrypted value for workflows', 'environment|A named deploy target with rules', 'reviewer|Approves a deployment', 'workflow_call|Makes a workflow reusable', 'GITHUB_TOKEN|A per-run access token', 'ghcr.io|GitHub\'s container registry', 'concurrency|Stops overlapping runs', 'variable|A non-secret setting'],
        order: [['Deploy with approval', 'Test, wait, approve, deploy.', 'Tests run', 'Job waits for review', 'Reviewer approves', 'Deploy runs with environment secrets']],
        bug: [['This leaks a secret', 0, 'Never write the value in the file.', 'env: {TOKEN: "ghp_1234abcd"}', 'run: ./deploy.sh'], ['This reusable workflow cannot be called', 0, 'The trigger must be workflow_call.', 'on: push', 'jobs:', '  test:']]
      },
      {
        practice: 'Set permissions: contents: read at the top, pin one action to a full commit SHA, and release from a tag.',
        tasks: [
          { t: 'Least privilege', from: 'Security team', story: 'The workflow has permissions: write-all but only reads code and runs tests. Fix it.',
            setup: repo({ 'ci.yml': head('workflow_dispatch', 'permissions: write-all\n') + testJob }),
            goals: [['Only contents: read', function (s) { return /permissions:\s*\n\s+contents:\s*read/.test(wf(s)) && !/write/.test(wf(s).replace(/workflow_dispatch/g, '')) && green(s); }]],
            hints: ['permissions:\\n  contents: read'], sol: [save(head('workflow_dispatch', 'permissions:\n  contents: read\n') + testJob), RUN] },
          { t: 'Pin the action', from: 'Security team', story: 'A tag can be moved to different code. Pin actions/checkout to this full commit SHA: 0123456789abcdef0123456789abcdef01234567 (a practice value).',
            setup: repo({ 'ci.yml': basic }),
            goals: [['checkout is pinned by SHA', function (s) { return wf(s).indexOf(PIN) >= 0 && green(s); }]],
            hints: ['uses: actions/checkout@<40 characters>'], sol: [save(head() + job('test', ['uses: ' + PIN, 'run: npm test'])), RUN] },
          oidc,
          { t: 'Release from a tag', from: 'Priya, team lead', story: 'Write release.yml: on push of tags v*, permissions contents: write, and a step that runs gh release create "$GITHUB_REF_NAME" with GH_TOKEN: ${{ github.token }}. Then tag v1.0.0 and push the tag.',
            setup: (function () {
              var s = repo({ 'ci.yml': basic });
              s.run = ['git init', 'git add .', 'git commit -m "first"', 'git remote add origin git@github.com:kite/shop.git', 'git push -u origin main'];
              return s;
            })(),
            goals: [['Release v1.0.0 was created by the workflow', function (s) { return s.ci.releases.indexOf('v1.0.0') >= 0; }]],
            hints: ['git tag v1.0.0 then git push origin v1.0.0'],
            sol: [save(release, 'release.yml'), 'git add .', 'git commit -m "release workflow"', 'git push', 'git tag v1.0.0', 'git push origin v1.0.0'] }
        ],
        incidents: [broken, noCheckout, oidc, badRelease],
        boss: { t: 'Secure the deploy', from: 'Security team', mins: 12, story: 'Fix ci.yml so that it: passes, grants only id-token write and contents read, pins checkout to 0123456789abcdef0123456789abcdef01234567, and logs in to AWS with the role (no keys).',
          setup: repo({ 'ci.yml': keys.replace('jobs:\n', 'permissions: write-all\njobs:\n').replace('role-to-assume: arn:aws:iam::111122223333:role/deploy', 'aws-access-key-id: ${{ secrets.AWS_KEY }}') }),
          goals: [['Green with OIDC', function (s) { return green(s) && jobs(s, 'deploy').some(function (j) { return j.oidc; }); }], ['No broad permissions', function (s) { return /id-token:\s*write/.test(wf(s)) && /contents:\s*read/.test(wf(s)) && !/write-all/.test(wf(s)); }], ['checkout is pinned', function (s) { return wf(s).indexOf(PIN) >= 0; }]],
          sol: [RUN, save(oidcFix.replace('actions/checkout@v4', PIN)), RUN] },
        speed: ['Allow requesting an OIDC token|id-token: write|oidc: true|token: read|aws: write', 'Safest way to reference a third-party action|full commit SHA|@main|@latest|no version', 'Run on version tags|on: push: tags: ["v*"]|on: release-tag|on: tag: v|when: tagged', 'Read a run\'s log from the CLI|gh run view --log|gh logs|gh workflow cat|git run log', 'Default you should set|permissions: contents: read|permissions: write-all|permissions: admin|no permissions key'],
        quiz: [['Why use OIDC for cloud access?', 'Short-lived credentials and no stored keys', 'It is faster to type', 'It removes IAM', 'It works without permissions', 'The cloud trusts the run\'s identity.'],
          ['Why pin actions to a SHA?', 'A tag can be moved to malicious code; a SHA cannot', 'SHAs are shorter', 'It speeds the run', 'GitHub requires it', 'Update pins deliberately.'],
          ['What is least privilege?', 'Grant only the access a job needs', 'Give admin to one person', 'Use write-all carefully', 'Never use tokens', 'It limits the damage of a compromise.'],
          ['Why be careful with pull_request_target?', 'It runs with repository secrets while handling outside changes', 'It never runs', 'It is slow', 'It deletes branches', 'Never check out and run untrusted code with it.'],
          ['A workflow gets 403 creating a release. Likely cause?', 'The token lacks contents: write', 'The tag is too long', 'No runner', 'Cache miss', 'Add only that permission.']],
        match: ['OIDC|Short-lived identity instead of keys', 'role|The cloud permissions you assume', 'SHA pin|Fixes an action to exact code', 'permissions|Rights of GITHUB_TOKEN', 'release|A published version from a tag', 'supply chain|Everything your build depends on', 'Dependabot|Proposes dependency updates', 'self-hosted runner|A runner you operate'],
        order: [['Release from a tag', 'Commit, tag, push, verify.', 'Merge to main', 'git tag v1.2.0', 'git push origin v1.2.0', 'Workflow builds and publishes', 'Check the release']],
        bug: [['This grants too much', 0, 'write-all gives every permission.', 'permissions: write-all', 'jobs:'], ['OIDC will fail here', 1, 'id-token needs write to request a token.', 'permissions:', '  id-token: read', '  contents: read']]
      }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);
