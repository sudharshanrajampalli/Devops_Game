/* Jenkins (declarative pipeline) and GitHub Actions simulators. */
(function (g) {
  'use strict';
  var Shell = g.Shell, P = Shell.prototype;
  var own = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  var copy = function (o) { return JSON.parse(JSON.stringify(o)); };

  Shell.pack(function (sim, setup) {
    var c = setup.ci || {};
    sim.ci = { builds: {}, breaks: c.breaks || [], creds: copy(c.creds || {}), libs: c.libs || {}, branch: c.branch || 'main', runs: [], secrets: copy(c.secrets || {}), protected: c.protected || [], caches: {}, releases: [] };
  });

  /* Runs one build command. Returns { out: [], ok }. Shared by both CI tools. */
  function command(sim, line, env, built) {
    var out = [], ok = true;
    var shown = line.replace(/\$\{?(\w+)\}?/g, function (m, v) { return own(env, v) ? env[v].value : m; });
    var broken = sim.ci.breaks.filter(function (b) { return line.indexOf(b.cmd) >= 0 && (!b.file || (sim.text(b.file) || '').indexOf(b.has) >= 0); })[0];
    if (broken) return { out: [broken.msg], ok: false };
    var first = shown.trim().split(/\s+/)[0];
    if (first === 'echo') out.push(shown.trim().slice(5).replace(/^["']|["']$/g, ''));
    else if (first === 'kubectl' || first === 'docker' || first === 'terraform' || first === 'aws') {
      var r = sim.run(shown);
      r.out.forEach(function (o) { out.push(o.s); if (o.err) ok = false; });
    } else if (/^(npm|make|mvn|pytest|go|sh|bash|\.\/|trivy|gh)/.test(first)) {
      if (/build|^make|mvn (package|verify)/.test(shown)) built.dist = true;
      out.push(/test/.test(shown) ? 'Tests: 24 passed' : 'done');
    } else if (first === 'sleep' || first === 'mkdir') out.push('done');
    else return { out: [first + ': not found'], ok: false };
    Object.keys(env).forEach(function (k) { if (env[k].secret && env[k].value) out = out.map(function (s) { return String(s).split(env[k].value).join('***'); }); });
    return { out: out, ok: ok };
  }

  /* ---------- Jenkins ---------- */
  /* Groovy-like text into nodes { head, body }. */
  function parse(text) {
    var i = 0, n = text.length;
    function block(depth) {
      var nodes = [], head = '', paren = 0;
      var push = function () { if (head.trim()) nodes.push({ head: head.trim(), body: null }); head = ''; };
      while (i < n) {
        var c = text[i];
        if (c === '"' || c === "'") {
          var q = text.substr(i, 3) === c + c + c ? c + c + c : c, end = text.indexOf(q, i + q.length);
          if (end < 0) throw new Error('unterminated string');
          head += text.slice(i, end + q.length); i = end + q.length; continue;
        }
        if (text.substr(i, 2) === '//') { while (i < n && text[i] !== '\n') i++; continue; }
        i++;
        if (c === '(' || c === '[') paren++;
        if (c === ')' || c === ']') paren--;
        if (c === '{' && paren === 0) { var h = head.trim(); head = ''; nodes.push({ head: h, body: block(depth + 1) }); continue; }
        if (c === '}' && paren === 0) { if (!depth) throw new Error("unexpected '}'"); push(); return nodes; }
        if ((c === '\n' || c === ';') && paren === 0) { push(); continue; }
        head += c;
      }
      if (depth) throw new Error("expecting '}', found end of file");
      push(); return nodes;
    }
    return block(0);
  }
  var str = function (s) { var m = /'''([\s\S]*?)'''|"""([\s\S]*?)"""|'([^']*)'|"([^"]*)"/.exec(s); return m ? [m[1], m[2], m[3], m[4]].filter(function (x) { return x !== undefined; })[0] : null; };
  var kid = function (nodes, name) { return (nodes || []).filter(function (x) { return new RegExp('^' + name + '(?![\\w])').test(x.head); })[0]; };

  function lint(text) {
    var tree;
    try { tree = parse(text); } catch (e) { return { error: 'WorkflowScript: ' + e.message }; }
    var p = kid(tree, 'pipeline');
    if (!p || !p.body) return { error: 'WorkflowScript: no pipeline { } block found' };
    if (!kid(p.body, 'agent')) return { error: 'WorkflowScript: Missing required section "agent"' };
    var stages = kid(p.body, 'stages');
    if (!stages || !stages.body || !stages.body.length) return { error: 'WorkflowScript: Missing required section "stages"' };
    var bad = null;
    (function check(list) {
      list.forEach(function (s) {
        if (!/^stage\s*\(/.test(s.head) || !s.body) { bad = bad || 'WorkflowScript: Expected a stage, found "' + s.head + '"'; return; }
        var par = kid(s.body, 'parallel') || kid(s.body, 'stages');
        if (par) return check(par.body);
        if (!kid(s.body, 'steps')) bad = bad || 'WorkflowScript: Expected one of "steps", "stages", or "parallel" for stage "' + str(s.head) + '"';
      });
    })(stages.body);
    return bad ? { error: bad } : { pipeline: p.body, tree: tree };
  }

  function buildJob(sim, job) {
    var src = sim.read('Jenkinsfile');
    if (src.error) return { result: 'FAILURE', log: 'ERROR: Jenkinsfile: ' + src.error, stages: {}, artifacts: [], order: [] };
    var parsed = lint(src.text);
    var b = { result: 'SUCCESS', log: [], stages: {}, artifacts: [], order: [], post: [], tests: false };
    var finish = function () { b.log.push('Finished: ' + b.result); b.log = b.log.join('\n'); return b; };
    if (parsed.error) { b.result = 'FAILURE'; b.log.push(parsed.error); return finish(); }
    var p = parsed.pipeline, env = { BRANCH_NAME: { value: sim.ci.branch }, BUILD_NUMBER: { value: String((sim.ci.builds[job] || []).length + 1) } }, built = {};
    var library = {};
    var lib = /@Library\(\s*['"]([\w-]+)/.exec(src.text);
    if (lib) {
      if (!own(sim.ci.libs, lib[1])) { b.result = 'FAILURE'; b.log.push('ERROR: No library named ' + lib[1] + ' found'); return finish(); }
      library = sim.ci.libs[lib[1]]; b.log.push('Loading library ' + lib[1]);
    }
    var fail = function (msg) { b.result = 'FAILURE'; b.log.push(msg); };
    /* Credentials stay masked; a password typed into the Jenkinsfile does not. */
    var fill = function (text) { return String(text).replace(/\$\{?(\w+)\}?/g, function (m, v) { return env[v] ? (env[v].secret ? '****' : env[v].value) : m; }); };
    var environment = kid(p, 'environment');
    if (environment) environment.body.forEach(function (x) {
      var m = /^(\w+)\s*=\s*(.*)$/.exec(x.head);
      if (!m) return;
      var cred = /^credentials\(\s*['"]([^'"]+)/.exec(m[2]);
      if (cred) { if (!own(sim.ci.creds, cred[1])) fail('ERROR: ' + cred[1] + ': credential not found'); else env[m[1]] = { value: sim.ci.creds[cred[1]], secret: true }; }
      else env[m[1]] = { value: str(m[2]) || m[2] };
    });
    function steps(list) {
      for (var i = 0; i < list.length && b.result === 'SUCCESS'; i++) {
        var h = list[i].head, word = (/^[\w.]+/.exec(h) || [''])[0], arg = str(h);
        if (word === 'sh') {
          var cmds = (arg || '').split('\n').filter(function (x) { return x.trim(); });
          for (var j = 0; j < cmds.length; j++) {
            b.log.push('+ ' + fill(cmds[j].trim()));
            var r = command(sim, cmds[j].trim(), env, built);
            b.log = b.log.concat(r.out);
            if (!r.ok) { fail('ERROR: script returned exit code 1'); break; }
          }
        } else if (word === 'echo') b.log.push(fill(arg || ''));
        else if (word === 'checkout' || word === 'cleanWs' || word === 'deleteDir') b.log.push('[' + word + '] done');
        else if (word === 'archiveArtifacts') {
          if (!built.dist) fail('ERROR: No artifacts found that match the file pattern "' + arg + '". Configuration error?');
          else { b.artifacts.push(arg); b.log.push('Archiving artifacts'); }
        } else if (word === 'junit') { b.tests = true; b.log.push('Recording test results'); }
        else if (word === 'input') {
          if (!sim.ci.approved) { b.result = 'PAUSED'; b.log.push('Input requested: ' + (arg || 'Proceed?') + '\nProceed or Abort'); return; }
          b.log.push('Approved');
        } else if (list[i].body) steps(list[i].body);
        else if (own(library, word)) { b.log.push('> ' + word + ' (shared library)'); steps(parse(library[word])); }
        else fail("java.lang.NoSuchMethodError: No such DSL method '" + word + "' found among steps");
      }
    }
    function stage(s) {
      var name = str(s.head), when = kid(s.body, 'when');
      if (b.result !== 'SUCCESS') { b.stages[name] = 'SKIPPED'; return; }
      if (when) {
        var cond = (when.body[0] || { head: '' }).head;
        if (/^branch/.test(cond) && str(cond) !== sim.ci.branch) { b.stages[name] = 'SKIPPED'; b.log.push('Stage "' + name + '" skipped due to when conditional'); return; }
      }
      b.log.push('[Pipeline] stage (' + name + ')');
      var agent = kid(s.body, 'agent');
      if (agent) b.log.push('Running on agent ' + (str((agent.body && agent.body[0] || agent).head) || 'any'));
      var input = kid(s.body, 'input');
      if (input && !sim.ci.approved) { b.result = 'PAUSED'; b.stages[name] = 'PAUSED'; b.log.push('Input requested: ' + (str((input.body[0] || { head: '' }).head) || 'Proceed?')); return; }
      var par = kid(s.body, 'parallel'), nested = kid(s.body, 'stages');
      if (par) {
        b.log.push('[Pipeline] parallel'); b.parallel = true;
        var worst = 'SUCCESS';
        par.body.forEach(function (x) { b.result = 'SUCCESS'; stage(x); if (b.result !== 'SUCCESS') worst = b.result; });
        b.result = worst;
      } else if (nested) nested.body.forEach(stage);
      else { b.order.push(name); steps(kid(s.body, 'steps').body); }
      b.stages[name] = b.result;
    }
    if (b.result === 'SUCCESS') kid(p, 'stages').body.forEach(stage);
    else kid(p, 'stages').body.forEach(function (s) { b.stages[str(s.head)] = 'SKIPPED'; });
    var post = kid(p, 'post');
    if (post && b.result !== 'PAUSED') {
      var final = b.result;
      ['always', final === 'SUCCESS' ? 'success' : 'failure'].forEach(function (k) {
        var block = kid(post.body, k);
        if (!block) return;
        b.log.push('[Pipeline] post ' + k);
        b.result = 'SUCCESS'; steps(block.body);
        if (b.result !== 'SUCCESS') final = 'FAILURE';
        b.post.push(k);
      });
      b.result = final;
    }
    return finish();
  }

  Shell.add('jenkins-cli', function (args, o, io) {
    var verb = args[0], job = args.slice(1).filter(function (a) { return a[0] !== '-'; })[0];
    var self = this;
    if (verb === 'declarative-linter') {
      var text = io.stdin !== null ? io.stdin : job ? this.text(job) : null;
      if (text === null) return io.err('usage: cat Jenkinsfile | jenkins-cli declarative-linter');
      var r = lint(text);
      return r.error ? io.err('Errors encountered validating Jenkinsfile:\n' + r.error) : io.say('Jenkinsfile successfully validated.');
    }
    if (verb === 'add-credential') {
      if (args.length < 3) return io.err('usage: jenkins-cli add-credential ID SECRET   (simplified: real Jenkins uses Manage Jenkins > Credentials)');
      this.ci.creds[args[1]] = args[2]; return io.say('Credential ' + args[1] + ' stored.');
    }
    if (!verb || !job) return io.say('usage: jenkins-cli build JOB | console JOB | approve JOB | declarative-linter\n(JOB is the folder that holds the Jenkinsfile. "approve" stands in for the Proceed button.)');
    if (verb !== 'build' && verb !== 'console' && verb !== 'approve') return io.err('ERROR: No such command ' + verb);
    var list = this.ci.builds[job] || (this.ci.builds[job] = []);
    var run = function () {
      var here = self.cwd, dir = here.split('/').pop() === job ? here : self.abs(job);
      if (!self.isDir(dir)) { io.err("ERROR: No such job '" + job + "'"); return; }
      self.cwd = dir;
      var b = buildJob(self, job);
      self.cwd = here; list.push(b);
      io.say('Started ' + job + ' #' + list.length + '\nResult: ' + b.result + '   (see: jenkins-cli console ' + job + ')');
    };
    if (verb === 'build') { this.ci.approved = false; return run(); }
    if (verb === 'approve') {
      if (!list.length || list[list.length - 1].result !== 'PAUSED') return io.err('ERROR: nothing is waiting for input');
      this.ci.approved = true; list.pop(); return run();
    }
    if (!list.length) return io.err('ERROR: ' + job + ' has no builds yet');
    this.seen['console:' + job] = true;
    io.say(list[list.length - 1].log);
  }, { raw: true, usage: 'jenkins-cli build|console|approve JOB' });

  P.build = function (job) { var l = this.ci.builds[job]; return l && l.length ? l[l.length - 1] : { result: '', stages: {}, artifacts: [], log: '', order: [], post: [] }; };

  /* ---------- GitHub Actions ---------- */
  var DIR = '.github/workflows/';
  function findRoot(sim) {
    var p = sim.cwd;
    while (p) { if (sim.isDir(p + '/.github/workflows')) return p; p = p.slice(0, p.lastIndexOf('/')); }
    return null;
  }
  function load(sim, root, file) {
    var r = sim.read(root + '/' + DIR + file);
    if (r.error) return { error: 'could not find any workflows named ' + file };
    if (!g.jsyaml) return { error: 'the YAML library did not load. Reload the page.' };
    var d;
    try { d = g.jsyaml.load(r.text); }
    catch (e) { return { error: 'Invalid workflow file: ' + file + (e.mark ? ' (line ' + (e.mark.line + 1) + ')' : '') + ': ' + (e.reason || e.message) }; }
    var bad = function (m) { return { error: 'Invalid workflow file: ' + file + ': ' + m }; };
    if (!d || !d.on) return bad('a workflow needs "on"');
    if (!d.jobs) return bad('a workflow needs "jobs"');
    for (var id in d.jobs) {
      var j = d.jobs[id] || {};
      if (j.uses) continue;
      if (!j['runs-on']) return bad('job "' + id + '" is missing "runs-on"');
      if (!Array.isArray(j.steps)) return bad('job "' + id + '" is missing "steps"');
      if (j.steps.some(function (s) { return !s || (!s.uses && s.run === undefined); })) return bad('every step needs "uses" or "run"');
      var needs = [].concat(j.needs || []);
      for (var k = 0; k < needs.length; k++) if (!d.jobs[needs[k]]) return bad('job "' + id + '" needs unknown job "' + needs[k] + '"');
    }
    return { doc: d };
  }
  function events(d) {
    var on = d.on, o = {};
    if (typeof on === 'string') o[on] = null;
    else if (Array.isArray(on)) on.forEach(function (e) { o[e] = null; });
    else o = on;
    return o;
  }
  function expand(s, ctx) {
    return String(s).replace(/\$\{\{\s*([\w.-]+)[^}]*\}\}/g, function (m, path) {
      var v = path.split('.').reduce(function (o, k) { return o && o[k]; }, ctx);
      return v === undefined ? '' : v;
    });
  }

  function runWorkflow(sim, root, file, event, ref) {
    var w = load(sim, root, file);
    var run = { id: 1000 + sim.ci.runs.length, file: file, event: event, ref: ref, result: 'success', jobs: [], artifacts: [] };
    if (w.error) { run.result = 'failure'; run.error = w.error; sim.ci.runs.push(run); return run; }
    var d = w.doc, done = {}, names = Object.keys(d.jobs), guard = 0;
    while (Object.keys(done).length < names.length && guard++ < 20) {
      names.forEach(function (id) {
        if (own(done, id)) return;
        var j = d.jobs[id], needs = [].concat(j.needs || []);
        if (needs.some(function (n) { return !own(done, n); })) return;
        if (needs.some(function (n) { return done[n] !== 'success'; })) { done[id] = 'skipped'; run.jobs.push({ id: id, name: id, result: 'skipped', log: [], needs: needs }); return; }
        var envName = typeof j.environment === 'object' && j.environment ? j.environment.name : j.environment;
        if (envName && sim.ci.protected.indexOf(envName) >= 0 && !sim.ci.approved) { done[id] = 'waiting'; run.jobs.push({ id: id, name: id, result: 'waiting', log: ['Waiting for review: environment "' + envName + '" requires approval'], environment: envName, needs: needs }); return; }
        var matrix = j.strategy && j.strategy.matrix, combos = [{}];
        if (matrix) Object.keys(matrix).forEach(function (k) { var next = []; combos.forEach(function (c) { [].concat(matrix[k]).forEach(function (v) { var x = copy(c); x[k] = v; next.push(x); }); }); combos = next; });
        var result = 'success';
        combos.forEach(function (combo) {
          var job = { id: id, name: id + (matrix ? ' (' + Object.keys(combo).map(function (k) { return combo[k]; }).join(', ') + ')' : ''), result: 'success', log: [], environment: envName, needs: needs };
          run.jobs.push(job);
          execJob(sim, root, d, j, job, run, combo, ref);
          if (job.result !== 'success') result = 'failure';
        });
        done[id] = result;
      });
    }
    if (Object.keys(done).length < names.length) { run.result = 'failure'; run.error = 'Invalid workflow file: jobs depend on each other in a circle'; }
    else if (run.jobs.some(function (j) { return j.result === 'failure'; })) run.result = 'failure';
    else if (run.jobs.some(function (j) { return j.result === 'waiting'; })) run.result = 'waiting';
    sim.ci.runs.push(run);
    return run;
  }

  function execJob(sim, root, doc, j, job, run, matrix, ref, inputs) {
    var perms = j.permissions || doc.permissions;
    var allowed = function (k) { return perms === 'write-all' || (!!perms && perms[k] === 'write'); };
    var secrets = sim.ci.secrets;
    var ctx = { matrix: matrix, secrets: secrets, github: { ref_name: ref, ref: /^v\d/.test(ref) ? 'refs/tags/' + ref : 'refs/heads/' + ref, sha: 'a1b2c3d', actor: 'learner', token: 'ghs_token', repository: 'kite/shop' }, inputs: inputs || {} };
    var fail = function (m) { job.log.push('Error: ' + m, 'Process completed with exit code 1.'); job.result = 'failure'; };
    if (j.uses) {
      var called = String(j.uses).replace('./' + DIR, '');
      var w = load(sim, root, called);
      if (w.error) return fail(w.error);
      if (!own(events(w.doc), 'workflow_call')) return fail(called + ' is not a reusable workflow: it has no "workflow_call" trigger');
      job.called = called;
      Object.keys(w.doc.jobs).forEach(function (id) { if (job.result === 'success') { job.log.push('Calling ' + called + ' / ' + id); execJob(sim, root, w.doc, w.doc.jobs[id], job, run, matrix, ref, j['with']); } });
      return;
    }
    var checkedOut = false, built = {};
    for (var i = 0; i < j.steps.length && job.result === 'success'; i++) {
      var s = j.steps[i], w2 = s['with'] || {};
      var env = {};
      [doc.env, j.env, s.env].forEach(function (e) { Object.keys(e || {}).forEach(function (k) { env[k] = { value: expand(e[k], ctx), secret: /secrets\.|github\.token/.test(String(e[k])) }; }); });
      if (s.uses) {
        var name = String(s.uses).split('@')[0], version = String(s.uses).split('@')[1];
        job.log.push('Run ' + s.uses);
        if (!version) { fail('Unable to resolve action `' + s.uses + '`, expected format {owner}/{repo}@{ref}'); continue; }
        if (name === 'actions/checkout') checkedOut = true;
        else if (/^actions\/setup-(node|python|go|java)$/.test(name)) job.log.push('Set up ' + name.split('-')[1] + ' ' + expand(w2[name.split('-')[1] + '-version'] || '', ctx));
        else if (name === 'actions/cache') {
          if (!w2.key || !w2.path) { fail('Input required and not supplied: ' + (w2.key ? 'path' : 'key')); continue; }
          var key = expand(w2.key, ctx);
          job.log.push(sim.ci.caches[key] ? 'Cache restored from key: ' + key : 'Cache not found for key: ' + key);
          job.cache = sim.ci.caches[key] ? 'hit' : 'miss';
          sim.ci.caches[key] = true;
        } else if (name === 'actions/upload-artifact') {
          if (!built.dist) { fail('No files were found with the provided path: ' + w2.path); continue; }
          run.artifacts.push(w2.name || 'artifact'); job.log.push('Artifact ' + (w2.name || 'artifact') + ' uploaded');
        } else if (name === 'actions/download-artifact') {
          if (run.artifacts.indexOf(w2.name || 'artifact') < 0) { fail('Unable to download artifact(s): Artifact not found for name: ' + (w2.name || 'artifact')); continue; }
          built.dist = true; job.downloaded = true; job.log.push('Artifact downloaded');
        } else if (name === 'docker/login-action') { job.loggedIn = true; job.log.push('Login Succeeded'); }
        else if (name === 'docker/build-push-action') {
          if (!checkedOut) { fail('failed to read dockerfile: no such file or directory'); continue; }
          if (String(w2.push) === 'true') {
            var tags = expand(w2.tags || '', ctx);
            if (!job.loggedIn) { fail('denied: not logged in to the registry'); continue; }
            if (/ghcr\.io/.test(tags) && !allowed('packages')) { fail('denied: permission_denied: write_package (the job needs permissions: packages: write)'); continue; }
            job.pushed = tags; job.log.push('Pushed ' + tags);
          } else job.log.push('Image built');
        } else if (name === 'aws-actions/configure-aws-credentials') {
          if (w2['role-to-assume']) {
            if (!allowed('id-token')) { fail('It looks like you might be trying to authenticate with OIDC. Did you mean to set the `id-token` permission?'); continue; }
            job.log.push('Assumed role ' + w2['role-to-assume'] + ' with OIDC'); job.oidc = true;
          } else {
            if (!expand(w2['aws-access-key-id'] || '', ctx)) { fail('Could not load credentials from any providers'); continue; }
            job.log.push('Using long-lived access keys');
          }
          job.cloud = true;
        } else job.log.push('(action not simulated in detail)');
      } else {
        var cmds = expand(s.run, ctx).split('\n').filter(function (x) { return x.trim(); });
        var masked = function (t) { Object.keys(secrets).forEach(function (k) { if (secrets[k]) t = String(t).split(secrets[k]).join('***'); }); return t; };
        for (var c = 0; c < cmds.length; c++) {
          var cmd = cmds[c].trim();
          job.log.push('Run ' + masked(cmd));
          if (/^(npm|make|pytest|go )/.test(cmd) && !checkedOut) { fail('could not read package.json: no such file or directory (is the code checked out?)'); break; }
          if (/^aws /.test(cmd) && !job.cloud) { fail('Unable to locate credentials'); break; }
          if (/^gh release create/.test(cmd)) {
            if (!env.GH_TOKEN) { fail('gh: To use GitHub CLI in a GitHub Actions workflow, set the GH_TOKEN environment variable.'); break; }
            if (!allowed('contents')) { fail('HTTP 403: Resource not accessible by integration'); break; }
            var tag = (cmd.split(/\s+/)[3] || '').replace(/["']/g, '').replace(/\$\{?GITHUB_REF_NAME\}?/, ref);
            sim.ci.releases.push(tag); job.log.push('Release ' + tag + ' created'); continue;
          }
          var r = command(sim, cmd, env, built);
          job.log = job.log.concat(r.out.map(masked));
          if (!r.ok) { fail('command failed'); break; }
        }
      }
    }
  }

  function summary(run) { return (run.result === 'success' ? '✓' : run.result === 'waiting' ? '•' : 'X') + ' ' + run.file + '  run ' + run.id + '  (' + run.event + ' on ' + run.ref + ')  ' + run.result; }
  Shell.add('gh', function (args, o, io) {
    var a = args[0], b = args[1], root = findRoot(this);
    var opt = function (n) { var i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
    if (a === 'secret') {
      if (b === 'set' && args[2]) { var v = opt('--body') || opt('-b'); if (!v) return io.err('give the value with --body'); this.ci.secrets[args[2]] = v; return io.say('✓ Set Actions secret ' + args[2]); }
      if (b === 'list') return io.say(Object.keys(this.ci.secrets).join('\n'));
      return io.err('usage: gh secret set NAME --body VALUE | gh secret list');
    }
    if (!root) return io.err('no .github/workflows folder here. cd into the repository first.');
    var files = this.list(root + '/' + DIR).filter(function (f) { return /\.ya?ml$/.test(f); });
    if (a === 'workflow' && b === 'list') return io.say(files.join('\n'));
    if (a === 'workflow' && b === 'run') {
      var file = args[2];
      if (!file) return io.err('usage: gh workflow run FILE [--ref BRANCH_OR_TAG]');
      var w = load(this, root, file);
      if (w.error) return io.err(w.error);
      if (!own(events(w.doc), 'workflow_dispatch')) return io.err("could not create workflow dispatch event: HTTP 422: Workflow does not have 'workflow_dispatch' trigger");
      this.ci.approved = false;
      var run = runWorkflow(this, root, file, 'workflow_dispatch', opt('--ref') || this.ci.branch);
      return io.say('✓ Created workflow_dispatch event for ' + file + '\n' + summary(run));
    }
    if (a === 'run') {
      var runs = this.ci.runs;
      if (b === 'list') return io.say(runs.slice().reverse().map(summary).join('\n') || 'no runs found');
      var last = runs[runs.length - 1];
      if (!last) return io.err('no runs found');
      if (b === 'approve') {
        if (last.result !== 'waiting') return io.err('nothing is waiting for review');
        this.ci.approved = true; runs.pop();
        return io.say('Approved. (This stands in for the Review deployments button.)\n' + summary(runWorkflow(this, root, last.file, last.event, last.ref)));
      }
      if (b === 'view') {
        this.seen.runlog = true;
        var full = args.indexOf('--log') >= 0 || args.indexOf('--log-failed') >= 0;
        return io.say(summary(last) + (last.error ? '\n' + last.error : '') + '\n' + last.jobs.map(function (j) { return (j.result === 'success' ? '✓ ' : j.result === 'failure' ? 'X ' : '- ') + j.name + '  ' + j.result + (full ? '\n    ' + j.log.join('\n    ') : ''); }).join('\n') + (full ? '' : '\nFor logs: gh run view --log'));
      }
      return io.err('usage: gh run list | view [--log] | approve');
    }
    io.err('usage: gh workflow run|list, gh run list|view, gh secret set|list');
  }, { raw: true, usage: 'gh workflow|run|secret ...' });

  /* A git push starts any workflow that listens for it. */
  P.onPush = function (ref, io) {
    var self = this, root = findRoot(this);
    if (!root) return;
    var tag = /^v\d/.test(ref);
    this.list(root + '/' + DIR).forEach(function (f) {
      var w = load(self, root, f);
      if (w.error) return;
      var ev = events(w.doc), push = ev.push;
      if (!own(ev, 'push')) return;
      var want = push && (tag ? push.tags : push.branches);
      if (push && !want && (tag ? push.branches : push.tags)) return;
      var hit = !want || [].concat(want).some(function (p) { return new RegExp('^' + String(p).replace(/\./g, '\\.').replace(/\*+/g, '.*') + '$').test(ref); });
      if (hit) { self.ci.approved = false; io.say('Actions: ' + summary(runWorkflow(self, root, f, 'push', ref))); }
    });
  };
  P.lastRun = function (file) { var l = this.ci.runs.filter(function (r) { return !file || r.file === file; }); return l[l.length - 1] || { result: '', jobs: [], artifacts: [] }; };
})(typeof window !== 'undefined' ? window : globalThis);
