(function (g) {
  'use strict';
  var G = g.G;
  var F = '.github/workflows/';
  var CO = 'uses: actions/checkout@v4';
  var job = function (name, lines, extra) { return '  ' + name + ':\n    runs-on: ubuntu-latest\n' + (extra || '') + '    steps:\n' + lines.map(function (l) { return '      - ' + l.replace(/\n/g, '\n        ') + '\n'; }).join(''); };
  var wf = function (jobs, on, top) { return 'name: CI\non: ' + (on || 'workflow_dispatch') + '\n' + (top || '') + 'jobs:\n' + jobs; };
  var T = job('test', [CO, 'run: npm test']);
  var basic = wf(T);
  var repo = function (text, ci) { return { cwd: '~/shop', files: { shop: { '.github': { workflows: { 'ci.yml': text } }, 'package.json': '{}\n', Dockerfile: 'FROM node:22-alpine\n' } }, ci: ci || {} }; };
  var RUN = 'gh workflow run ci.yml';
  var save = function (t) { return { write: F + 'ci.yml', text: t }; };
  var green = function (s) { return s.lastRun().result === 'success'; };
  var jobs = function (s, id) { return s.lastRun().jobs.filter(function (j) { return j.id === id; }); };
  var ran = ['The run is green', green];
  var file = function (text, re) { return [text, function (s) { return green(s) && re.test(s.text('~/shop/' + F + 'ci.yml') || ''); }]; };
  var logged = function (text, re) { return [text, function (s) { return green(s) && s.lastRun().jobs.some(function (j) { return j.log.some(function (l) { return re.test(l); }); }); }]; };
  var hasJob = function (id, test) { return [id + ' job passes', function (s) { return green(s) && jobs(s, id).length > 0 && (!test || jobs(s, id).every(test)); }]; };
  var needs = function (a, b) { return [a + ' waits for ' + b, function (s) { return green(s) && jobs(s, a).some(function (j) { return j.needs.indexOf(b) >= 0; }); }]; };
  var edit = function (title, story, from, to, goals, hint, ci) { return [title, story, repo(from, ci), goals, [save(to), RUN], hint]; };
  var fix = function (title, story, bad, good, ci) { return [title, story, repo(bad, ci), [G.seen('Read the run log', 'runlog'), ran], [RUN + ' || ls', 'gh run view --log', save(good), RUN], 'Read the log with gh run view --log.']; };

  /* An invalid file never starts a run, so there is no log: the error is printed at once. */
  var invalid = function (title, story, bad, good) { return [title, story, repo(bad), [G.read('Read the workflow', '~/shop/' + F + 'ci.yml'), ran], [RUN + ' || cat ' + F + 'ci.yml', save(good), RUN], 'Run it and read the error.']; };

  g.more('actions', 0, [
    ['List the workflows', 'Find out which workflows this repository has.', repo(basic), [G.did('Listed workflows', /^gh workflow list/)], ['gh workflow list'], 'gh workflow list'],
    ['See past runs', 'Run the workflow twice, then list the runs.', repo(basic), [['Two runs exist', function (s) { return s.ci.runs.length >= 2; }], G.did('Listed runs', /^gh run list/)], [RUN, RUN, 'gh run list'], 'gh run list'],
    edit('A hello job', 'Add a job hello that runs echo hello.', basic, wf(T + job('hello', ['run: echo hello'])), [hasJob('hello'), logged('It said hello', /^hello$/)], 'Jobs sit under jobs:'),
    edit('Two commands', 'Make the test job run npm ci before npm test.', basic, wf(job('test', [CO, 'run: npm ci', 'run: npm test'])), [logged('npm ci ran', /npm ci/), file('npm test is still there', /npm test/)], 'Another step.'),
    edit('Multi-line run', 'Combine npm ci and npm test in one step using run: |.', basic, wf(job('test', [CO, 'run: |\n  npm ci\n  npm test'])), [logged('npm ci ran', /npm ci/), file('A block is used', /run: \|/)], 'The | keeps several lines.'),
    edit('Choose the runner', 'The job must run on ubuntu-24.04.', basic, basic.replace('ubuntu-latest', 'ubuntu-24.04'), [file('It runs on ubuntu-24.04', /runs-on: ubuntu-24\.04/)], 'runs-on'),
    edit('Set up Node', 'Add actions/setup-node with node-version 22 before the tests.', basic, wf(job('test', [CO, 'uses: actions/setup-node@v4\nwith:\n  node-version: 22', 'run: npm test'])), [logged('Node 22 was set up', /node 22/)], 'uses with with:'),
    edit('A variable for the whole file', 'Define APP: shop under env and echo it.', basic, wf(job('test', [CO, 'run: echo "app $APP"', 'run: npm test']), null, 'env:\n  APP: shop\n'), [logged('It printed the name', /app shop/)], 'env at the top.'),
    invalid('Missing steps', 'The workflow is invalid: a job has no steps.', wf('  test:\n    runs-on: ubuntu-latest\n'), basic),
    invalid('Missing runner', 'The workflow is invalid: something is missing from the job.', wf('  test:\n    steps:\n      - run: echo hi\n'), basic),
    edit('Run on push to main only', 'Also run on push, but only for the main branch.', basic, wf(T, '\n  workflow_dispatch:\n  push:\n    branches: [main]'), [file('Push is limited to main', /push:\s*\n\s+branches: \[main\]/)], 'on: push: branches'),
    edit('Show who started it', 'Echo ${{ github.actor }} in a step.', basic, wf(job('test', [CO, 'run: echo "by ${{ github.actor }}"', 'run: npm test'])), [logged('The log shows the actor', /by learner/)], '${{ github.actor }}')
  ]);

  var B = job('build', [CO, 'run: npm run build']);
  var L = job('lint', [CO, 'run: npm run lint']);
  var matrix = function (key, values) { return '    strategy:\n      matrix:\n        ' + key + ': [' + values + ']\n'; };
  var up = 'uses: actions/upload-artifact@v4\nwith:\n  name: app\n  path: dist/';
  g.more('actions', 1, [
    edit('Three in a chain', 'lint, then test, then build.', wf(L + T + B), wf(L + job('test', [CO, 'run: npm test'], '    needs: lint\n') + job('build', [CO, 'run: npm run build'], '    needs: test\n')), [needs('test', 'lint'), needs('build', 'test')], 'needs:'),
    edit('Wait for both', 'deploy must wait for lint and test.', wf(L + T), wf(L + T + job('deploy', [CO, 'run: ./deploy.sh'], '    needs: [lint, test]\n')), [needs('deploy', 'lint'), needs('deploy', 'test')], 'needs takes a list.'),
    edit('Three Python versions', 'Run the tests on Python 3.11, 3.12 and 3.13 with a matrix called py.', basic, wf(job('test', [CO, 'uses: actions/setup-python@v5\nwith:\n  python-version: ${{ matrix.py }}', 'run: pytest'], matrix('py', '"3.11", "3.12", "3.13"'))), [['Three test jobs pass', function (s) { return green(s) && jobs(s, 'test').length === 3; }]], 'strategy.matrix'),
    edit('Two operating systems', 'Test on ubuntu-latest and windows-latest using a matrix called os.', basic, wf(job('test', [CO, 'run: npm test'], matrix('os', 'ubuntu-latest, windows-latest')).replace('runs-on: ubuntu-latest', 'runs-on: ${{ matrix.os }}')), [['Two jobs pass', function (s) { return green(s) && jobs(s, 'test').length === 2; }]], 'runs-on can use the matrix.'),
    edit('Keep the build', 'Upload dist/ as an artifact named app after building.', wf(B), wf(job('build', [CO, 'run: npm run build', up])), [['The artifact app exists', function (s) { return green(s) && s.lastRun().artifacts.indexOf('app') >= 0; }]], 'upload-artifact'),
    fix('Nothing to upload', 'The upload step fails: there are no files. Fix the job.', wf(job('build', [CO, up])), wf(job('build', [CO, 'run: npm run build', up]))),
    fix('Artifact not found', 'deploy cannot download the artifact it expects.', wf(job('build', [CO, 'run: npm run build', up.replace('name: app', 'name: build')]) + job('deploy', ['uses: actions/download-artifact@v4\nwith:\n  name: app'], '    needs: build\n')),
      wf(job('build', [CO, 'run: npm run build', up]) + job('deploy', ['uses: actions/download-artifact@v4\nwith:\n  name: app'], '    needs: build\n'))),
    invalid('A broken dependency', 'The workflow is invalid: a job waits for a job that does not exist.', wf(T + job('deploy', ['run: ./deploy.sh'], '    needs: tests\n')), wf(T + job('deploy', ['run: ./deploy.sh'], '    needs: test\n'))),
    edit('Run tags only', 'Run this workflow on pushes of tags that start with v (keep manual runs).', basic, wf(T, '\n  workflow_dispatch:\n  push:\n    tags: ["v*"]'), [file('The tag filter is set', /tags: \["v\*"\]/)], 'on.push.tags'),
    edit('Lint alongside tests', 'Add a lint job that runs at the same time as test.', basic, wf(T + L), [hasJob('lint', function (j) { return !j.needs.length; }), hasJob('test')], 'Jobs without needs run in parallel.'),
    edit('Cache by version', 'Cache ~/.npm with a key that includes ${{ matrix.node }}, over Node 20 and 22.', basic, wf(job('test', [CO, 'uses: actions/cache@v4\nwith:\n  path: ~/.npm\n  key: npm-${{ matrix.node }}', 'run: npm test'], matrix('node', '20, 22'))), [logged('Each version has its own key', /key: npm-2[02]/), file('The key uses the matrix', /key: npm-\$\{\{ matrix\.node \}\}/)], 'key: npm-${{ matrix.node }}')
  ]);

  var deploy = function (lines, extra) { return wf(job('deploy', [CO].concat(lines), extra)); };
  var secretTask = function (name, envName) {
    return ['Use the secret ' + name, 'Store the secret ' + name + ' and give it to ./deploy.sh as ' + envName + '.', repo(deploy(['run: ./deploy.sh'])),
      [['The secret is stored', function (s) { return !!s.ci.secrets[name]; }], file('The step reads it', new RegExp(envName + ':\\s*\\$\\{\\{\\s*secrets\\.' + name))],
      ['gh secret set ' + name + ' --body test-1', save(deploy(['run: ./deploy.sh\nenv:\n  ' + envName + ': ${{ secrets.' + name + ' }}'])), RUN], 'gh secret set, then env:'];
  };
  var envTask = function (envName) {
    return ['Gate ' + envName, 'The environment ' + envName + ' needs a reviewer. Point the deploy job at it, run and approve.', repo(deploy(['run: ./deploy.sh']), { protected: [envName] }),
      [file('The job uses ' + envName, new RegExp('environment: ' + envName)), G.did('Approved the run', /^gh run approve/)], [save(deploy(['run: ./deploy.sh'], '    environment: ' + envName + '\n')), RUN, 'gh run approve'], 'environment: NAME'];
  };
  var login = 'uses: docker/login-action@v3\nwith:\n  registry: ghcr.io\n  password: ${{ secrets.GITHUB_TOKEN }}';
  var push = function (tag) { return 'uses: docker/build-push-action@v6\nwith:\n  push: true\n  tags: ghcr.io/kite/shop:' + tag; };
  var perms = 'permissions:\n  contents: read\n  packages: write\n';
  var pub = function (tag, top, lines) { return wf(job('publish', lines || [CO, login, push(tag)]), null, top === undefined ? perms : top); };
  var reusable = function (name, step) {
    var s = repo(basic);
    s.files.shop['.github'].workflows[name + '.yml'] = wf(job(name, [CO, 'run: ' + step]), 'workflow_call');
    return ['Call ' + name + '.yml', 'Add a job ' + name + ' to ci.yml that calls the reusable workflow ' + name + '.yml.', s, [hasJob(name, function (j) { return j.called === name + '.yml'; })], [save(basic + '  ' + name + ':\n    uses: ./.github/workflows/' + name + '.yml\n'), RUN], 'jobs.ID.uses'];
  };
  g.more('actions', 2, [
    secretTask('DEPLOY_KEY', 'KEY'), secretTask('DB_PASSWORD', 'PGPASSWORD'),
    envTask('staging'), envTask('production'),
    reusable('lint', 'npm run lint'), reusable('scan', 'trivy fs .'),
    edit('Publish a tagged image', 'Log in to ghcr.io and push ghcr.io/kite/shop:2.0.', basic, pub('2.0'), [['The image was pushed', function (s) { return green(s) && jobs(s, 'publish').some(function (j) { return /shop:2\.0/.test(j.pushed || ''); }); }]], 'login-action, then build-push-action.'),
    fix('Push without logging in', 'Publishing is denied: the job never logs in.', pub('1', perms, [CO, push('1')]), pub('1')),
    fix('Push without permission', 'Publishing is denied although the job logs in.', pub('1', ''), pub('1')),
    fix('Build without the code', 'The image build cannot find the Dockerfile.', pub('1', perms, [login, push('1')]), pub('1')),
    edit('Keys for AWS', 'Store AWS_KEY and pass it to configure-aws-credentials, then call aws sts get-caller-identity.', basic, deploy(['uses: aws-actions/configure-aws-credentials@v4\nwith:\n  aws-access-key-id: ${{ secrets.AWS_KEY }}', 'run: aws sts get-caller-identity']), [logged('The AWS call worked', /learner|Arn/), file('No key is written in the file', /secrets\.AWS_KEY/)], 'Practise with keys, then move to OIDC.', { secrets: { AWS_KEY: 'test-key' } })
  ]);

  var role = 'uses: aws-actions/configure-aws-credentials@v4\nwith:\n  role-to-assume: arn:aws:iam::111122223333:role/deploy\n  aws-region: ap-south-1';
  var oidc = 'permissions:\n  id-token: write\n  contents: read\n';
  var cloud = function (top, lines) { return wf(job('deploy', lines || [CO, role, 'run: aws sts get-caller-identity']), null, top); };
  var PIN = '0123456789abcdef0123456789abcdef01234567';
  var scoped = function (title, story, cmd) {
    return [title, story, repo(wf(job('test', [CO, 'run: ' + cmd]), null, 'permissions: write-all\n')), [file('Only contents: read', /permissions:\s*\n\s+contents: read/), ['No write access', function (s) { return green(s) && !/write-all|: write/.test(s.text('~/shop/' + F + 'ci.yml')); }]], [save(wf(job('test', [CO, 'run: ' + cmd]), null, 'permissions:\n  contents: read\n')), RUN], 'permissions block'];
  };
  g.more('actions', 3, [
    fix('OIDC with no permissions', 'The deploy cannot get an AWS token.', cloud(''), cloud(oidc)),
    fix('Read-only token for OIDC', 'id-token is set wrongly and login fails.', cloud('permissions:\n  id-token: read\n  contents: read\n'), cloud(oidc)),
    fix('AWS call with no login', 'The deploy says it cannot locate credentials.', cloud(oidc, [CO, 'run: aws sts get-caller-identity']), cloud(oidc)),
    fix('Secret never set', 'Login fails: the key the workflow reads is empty. Switch to the role instead.', cloud('', [CO, 'uses: aws-actions/configure-aws-credentials@v4\nwith:\n  aws-access-key-id: ${{ secrets.OLD_KEY }}', 'run: aws sts get-caller-identity']), cloud(oidc)),
    fix('Release denied', 'The release step gets a 403.', wf(job('release', [CO, 'run: gh release create v1\nenv:\n  GH_TOKEN: ${{ github.token }}'])), wf(job('release', [CO, 'run: gh release create v1\nenv:\n  GH_TOKEN: ${{ github.token }}']), null, 'permissions:\n  contents: write\n')),
    fix('gh has no token', 'The release step says GH_TOKEN is not set.', wf(job('release', [CO, 'run: gh release create v2']), null, 'permissions:\n  contents: write\n'), wf(job('release', [CO, 'run: gh release create v2\nenv:\n  GH_TOKEN: ${{ github.token }}']), null, 'permissions:\n  contents: write\n')),
    fix('Action without a version', 'The run fails to resolve an action.', wf(job('test', ['uses: actions/checkout', 'run: npm test'])), basic),
    scoped('Lock down the tests', 'The test workflow has full write access. Cut it to reading code.', 'npm test'),
    scoped('Lock down the linter', 'The lint workflow has full write access. Cut it to reading code.', 'npm run lint'),
    edit('Pin every action', 'Pin both checkout steps to the commit ' + PIN + '.', wf(L + T), wf(L + T).split('actions/checkout@v4').join('actions/checkout@' + PIN), [['No @v4 is left and it passes', function (s) { var t = s.text('~/shop/' + F + 'ci.yml'); return green(s) && t.split(PIN).length === 3; }]], 'Both jobs.'),
    invalid('YAML indentation', 'A bad edit broke the file and nothing runs.', 'name: CI\non: workflow_dispatch\njobs:\n  test:\n    runs-on: ubuntu-latest\n     steps:\n      - run: echo hi\n', basic)
  ]);
})(typeof window !== 'undefined' ? window : globalThis);
