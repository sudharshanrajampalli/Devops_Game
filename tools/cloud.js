/* Terraform and AWS CLI simulators. Both work on the same pretend cloud (sim.cloud). */
(function (g) {
  'use strict';
  var Shell = g.Shell, P = Shell.prototype;
  var own = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  var copy = function (o) { return JSON.parse(JSON.stringify(o)); };
  var TYPES = { aws_instance: ['ec2', 'i-'], aws_s3_bucket: ['s3', ''], aws_vpc: ['vpc', 'vpc-'], aws_subnet: ['subnet', 'subnet-'], aws_security_group: ['sg', 'sg-'], aws_db_instance: ['rds', 'db-'], aws_eks_cluster: ['eks', ''], aws_lb: ['elb', 'alb-'], aws_autoscaling_group: ['asg', ''], aws_iam_role: ['role', ''] };

  Shell.pack(function (sim, setup) {
    sim.cloud = [];
    sim.tf = { init: {}, states: {}, locked: setup.tfLock || null, n: 0 };
    sim.awsN = 0;
    (setup.cloud || []).forEach(function (r) { sim.cloud.push(copy(r)); });
    (setup.tfState || []).forEach(function (s) {
      var key = sim.abs(s.dir) + '|' + (s.workspace || 'default');
      sim.tf.states[key] = copy(s.resources); sim.tf.init[sim.abs(s.dir)] = true;
    });
  });
  function newId(sim, prefix) { sim.awsN++; return prefix + '0' + ((sim.awsN * 2654435761) >>> 0).toString(16) + 'abc'; }
  function cloudBy(sim, id) { return sim.cloud.filter(function (r) { return r.id === id; })[0]; }
  P.cloudOf = function (kind) { return this.cloud.filter(function (r) { return r.kind === kind; }); };
  P.cloudGet = function (kind, name) { return this.cloudOf(kind).filter(function (r) { return r.name === name; })[0] || null; };

  /* ---------- HCL ---------- */
  function hcl(text) {
    var toks = [], re = /\s*(#[^\n]*|\/\/[^\n]*|"(?:[^"\\]|\\.)*"|[{}\[\]=,\n]|[\w.\-*]+|\S)/g, m, line = 1;
    text = text.replace(/\/\*[\s\S]*?\*\//g, '');
    while ((m = re.exec(text))) {
      var t = m[1];
      var nl = (m[0].slice(0, m[0].length - t.length).match(/\n/g) || []).length;
      for (var k = 0; k < nl; k++) { toks.push({ t: '\n', line: line }); line++; }
      if (t[0] === '#' || t.indexOf('//') === 0) continue;
      toks.push({ t: t, line: line }); if (t === '\n') line++;
    }
    var i = 0;
    var err = function (msg, tk) { throw new Error('line ' + (tk ? tk.line : line) + ': ' + msg); };
    var skip = function () { while (toks[i] && (toks[i].t === '\n' || toks[i].t === ',')) i++; };
    function value() {
      skip();
      var tk = toks[i++];
      if (!tk) err('Invalid expression: a value is required');
      if (tk.t === '[') { var list = []; for (;;) { skip(); if (!toks[i]) err('Unterminated list', tk); if (toks[i].t === ']') { i++; return list; } list.push(value()); } }
      if (tk.t === '{') return body(tk);
      if (tk.t[0] === '"') { if (tk.t.length < 2 || tk.t.slice(-1) !== '"') err('Unterminated string', tk); return tk.t.slice(1, -1); }
      if (tk.t === 'true' || tk.t === 'false') return tk.t === 'true';
      if (/^-?\d+(\.\d+)?$/.test(tk.t)) return +tk.t;
      if (/^[A-Za-z_][\w.\-*]*$/.test(tk.t)) return { ref: tk.t };
      err('Invalid expression near "' + tk.t + '"', tk);
    }
    /* A body is attributes and nested blocks. Blocks are collected under _blocks. */
    function body(open) {
      var out = { _blocks: [] };
      for (;;) {
        skip();
        var tk = toks[i++];
        if (!tk) { if (open) err('Unclosed configuration block', open); return out; }
        if (tk.t === '}') { if (!open) err('Argument or block definition required', tk); return out; }
        if (!/^[A-Za-z_"]/.test(tk.t)) err('Argument or block definition required, found "' + tk.t + '"', tk);
        if (toks[i] && toks[i].t === '=') { i++; out[tk.t.replace(/"/g, '')] = value(); continue; }
        var labels = [];
        while (toks[i] && toks[i].t !== '{' && toks[i].t !== '\n') labels.push(toks[i++].t.replace(/"/g, ''));
        if (!toks[i] || toks[i].t !== '{') err('Invalid block definition: expected "{" after ' + tk.t, tk);
        var brace = toks[i++];
        out._blocks.push({ type: tk.t, labels: labels, body: body(brace) });
      }
    }
    return body(null);
  }

  /* Reads *.tf in a folder into { resources, variables, outputs, backend }. */
  function loadConfig(sim, dir, vars, prefix, lenient) {
    var files = sim.list(dir).filter(function (f) { return /\.tf$/.test(f); });
    if (!files.length) return { error: 'Error: No configuration files' };
    var blocks = [];
    for (var i = 0; i < files.length; i++) {
      try { blocks = blocks.concat(hcl(sim.text(dir + '/' + files[i]))._blocks); }
      catch (e) { return { error: 'Error: ' + files[i] + ' ' + e.message }; }
      sim.seen[dir + '/' + files[i]] = sim.seen[dir + '/' + files[i]] || false;
    }
    var cfg = { resources: {}, variables: {}, outputs: {}, backend: null, providers: [] };
    var values = Object.assign({}, vars);
    for (var v = 0; v < blocks.length; v++) if (blocks[v].type === 'variable') {
      var n = blocks[v].labels[0];
      cfg.variables[n] = blocks[v].body;
      if (!own(values, n)) {
        if (!own(blocks[v].body, 'default') && !lenient) return { error: 'Error: No value for required variable "' + n + '" (use -var ' + n + '=VALUE or a .tfvars file)' };
        values[n] = blocks[v].body['default'];
      }
    }
    var missing = null;
    var solve = function (x) {
      if (Array.isArray(x)) return x.map(solve);
      if (x && x.ref) {
        var p = x.ref.split('.');
        if (p[0] === 'var') { if (!own(values, p[1])) missing = 'Error: Reference to undeclared input variable "' + p[1] + '"'; return values[p[1]]; }
        if (x.ref === 'terraform.workspace') return sim.workspace(dir);
        return x.ref;
      }
      if (x && typeof x === 'object') { var o = {}; Object.keys(x).forEach(function (k) { if (k !== '_blocks') o[k] = solve(x[k]); }); (x._blocks || []).forEach(function (b) { (o[b.type] || (o[b.type] = [])).push(solve(b.body)); }); return o; }
      if (typeof x === 'string') return x.replace(/\$\{([\w.]+)\}/g, function (m, r) { return solve({ ref: r }); });
      return x;
    };
    for (var b = 0; b < blocks.length; b++) {
      var blk = blocks[b];
      if (blk.type === 'resource') {
        if (blk.labels.length !== 2) return { error: 'Error: A resource block needs a type and a name' };
        if (!own(TYPES, blk.labels[0])) return { error: 'Error: Invalid resource type "' + blk.labels[0] + '"' };
        var addr = prefix + blk.labels[0] + '.' + blk.labels[1];
        if (own(cfg.resources, addr)) return { error: 'Error: Duplicate resource "' + addr + '" configuration' };
        cfg.resources[addr] = { type: blk.labels[0], attrs: solve(blk.body) };
      } else if (blk.type === 'output') cfg.outputs[blk.labels[0]] = solve(blk.body.value);
      else if (blk.type === 'provider') cfg.providers.push(blk.labels[0]);
      else if (blk.type === 'terraform') blk.body._blocks.forEach(function (x) { if (x.type === 'backend') cfg.backend = Object.assign({ type: x.labels[0] }, solve(x.body)); });
      else if (blk.type === 'module') {
        var args = solve(blk.body), src = args.source;
        if (!src) return { error: 'Error: Missing required argument "source" in module "' + blk.labels[0] + '"' };
        delete args.source;
        var sub = loadConfig(sim, sim.abs(dir + '/' + src), args, prefix + 'module.' + blk.labels[0] + '.', lenient);
        if (sub.error) return sub.error.indexOf('No configuration') >= 0 ? { error: 'Error: Unreadable module directory ' + src } : sub;
        Object.assign(cfg.resources, sub.resources); cfg.modules = true;
      } else if (blk.type !== 'variable' && blk.type !== 'locals' && blk.type !== 'data') return { error: 'Error: Unsupported block type "' + blk.type + '"' };
    }
    if (missing) return { error: missing };
    return cfg;
  }
  P.workspace = function (dir) { return (this.tf.ws && this.tf.ws[dir]) || 'default'; };
  P.tfState = function (dir) { var d = this.abs(dir || '.'); return this.tf.states[d + '|' + this.workspace(d)] || {}; };

  function fmtVal(v) { return JSON.stringify(v); }
  function diff(sim, cfg, state) {
    var plan = [];
    Object.keys(cfg.resources).forEach(function (addr) {
      var want = cfg.resources[addr].attrs, have = state[addr];
      if (!have || !cloudBy(sim, have.id)) return plan.push({ op: 'create', addr: addr, type: cfg.resources[addr].type, attrs: want });
      var real = cloudBy(sim, have.id).attrs, changed = [];
      Object.keys(want).forEach(function (k) { if (JSON.stringify(real[k]) !== JSON.stringify(want[k])) changed.push({ k: k, from: real[k], to: want[k] }); });
      if (!changed.length) return;
      var replace = changed.some(function (c) { return /^(ami|bucket|cidr_block|availability_zone|engine|name)$/.test(c.k); });
      plan.push({ op: replace ? 'replace' : 'update', addr: addr, type: cfg.resources[addr].type, attrs: want, changed: changed });
    });
    Object.keys(state).forEach(function (addr) { if (!own(cfg.resources, addr)) plan.push({ op: 'destroy', addr: addr, type: state[addr].type }); });
    return plan;
  }
  function planText(plan) {
    if (!plan.length) return 'No changes. Your infrastructure matches the configuration.';
    var mark = { create: '+', update: '~', destroy: '-', replace: '-/+' }, word = { create: 'will be created', update: 'will be updated in-place', destroy: 'will be destroyed', replace: 'must be replaced' };
    var count = { create: 0, update: 0, destroy: 0 };
    plan.forEach(function (c) { if (c.op === 'replace') { count.create++; count.destroy++; } else count[c.op]++; });
    return plan.map(function (c) {
      var lines = c.op === 'create' ? Object.keys(c.attrs).map(function (k) { return '      + ' + k + ' = ' + fmtVal(c.attrs[k]); }) : (c.changed || []).map(function (x) { return '      ~ ' + x.k + ' = ' + fmtVal(x.from) + ' -> ' + fmtVal(x.to); });
      return '  # ' + c.addr + ' ' + word[c.op] + '\n  ' + mark[c.op] + ' resource "' + c.type + '"\n' + lines.join('\n');
    }).join('\n') + '\nPlan: ' + count.create + ' to add, ' + count.update + ' to change, ' + count.destroy + ' to destroy.';
  }
  function applyPlan(sim, key, plan) {
    var state = sim.tf.states[key] || (sim.tf.states[key] = {}), done = [];
    var order = { destroy: 0, update: 1, replace: 2, create: 3 };
    plan.sort(function (a, b) { return order[a.op] - order[b.op]; }).forEach(function (c) {
      if (c.op === 'destroy' || c.op === 'replace') { var old = cloudBy(sim, state[c.addr].id); if (old) sim.cloud.splice(sim.cloud.indexOf(old), 1); delete state[c.addr]; done.push(c.addr + ': Destruction complete'); }
      if (c.op === 'create' || c.op === 'replace') {
        var t = TYPES[c.type], id = t[1] ? newId(sim, t[1]) : (c.attrs.bucket || c.attrs.name || newId(sim, 'x-'));
        var name = c.attrs.bucket || c.attrs.name || c.attrs.identifier || (c.attrs.tags && c.attrs.tags.Name) || c.addr.split('.').pop();
        sim.cloud.push({ kind: t[0], id: id, name: name, attrs: copy(c.attrs), state: 'running' });
        state[c.addr] = { id: id, type: c.type }; done.push(c.addr + ': Creation complete [id=' + id + ']');
      }
      if (c.op === 'update') { var r = cloudBy(sim, state[c.addr].id); c.changed.forEach(function (x) { r.attrs[x.k] = copy(x.to); }); done.push(c.addr + ': Modifications complete'); }
    });
    var n = { create: 0, update: 0, destroy: 0 };
    plan.forEach(function (c) { if (c.op === 'replace') { n.create++; n.destroy++; } else n[c.op]++; });
    done.push('\nApply complete! Resources: ' + n.create + ' added, ' + n.update + ' changed, ' + n.destroy + ' destroyed.');
    return done.join('\n');
  }

  Shell.add('terraform', function (args, o, io, res) {
    var self = this, verb = args[0], dir = this.cwd;
    var flag = function (n) { return args.indexOf(n) >= 0; };
    if (!verb) return io.say('Usage: terraform <subcommand>\n  init validate plan apply destroy output state import fmt workspace force-unlock');
    var ws = this.workspace(dir), key = dir + '|' + ws;
    if (verb === 'workspace') {
      var w = this.tf.ws || (this.tf.ws = {}), known = this.tf.known || (this.tf.known = {}), list = known[dir] || (known[dir] = ['default']);
      if (args[1] === 'list') return io.say(list.map(function (x) { return (x === ws ? '* ' : '  ') + x; }).join('\n'));
      if (args[1] === 'show') return io.say(ws);
      if (args[1] === 'new' && args[2]) { if (list.indexOf(args[2]) >= 0) return io.err('Workspace "' + args[2] + '" already exists'); list.push(args[2]); w[dir] = args[2]; return io.say('Created and switched to workspace "' + args[2] + '"!'); }
      if (args[1] === 'select' && args[2]) { if (list.indexOf(args[2]) < 0) return io.err('Workspace "' + args[2] + '" does not exist.'); w[dir] = args[2]; return io.say('Switched to workspace "' + args[2] + '".'); }
      return io.err('Usage: terraform workspace list|show|new NAME|select NAME');
    }
    if (verb === 'force-unlock') {
      var id = args.filter(function (a) { return a[0] !== '-'; })[1];
      if (!this.tf.locked || id !== this.tf.locked) return io.err('Failed to unlock state: lock ID does not match');
      this.tf.locked = null; return io.say('Terraform state has been successfully unlocked!');
    }
    var vars = {}, auto = this.text(dir + '/terraform.tfvars');
    var readVars = function (text) { try { var b = hcl(text); Object.keys(b).forEach(function (k) { if (k !== '_blocks') vars[k] = b[k]; }); return true; } catch (e) { return false; } };
    if (auto !== null) readVars(auto);
    for (var i = 1; i < args.length; i++) {
      var a = args[i];
      var vf = a.indexOf('-var-file=') === 0 ? a.slice(10) : a === '-var-file' ? args[++i] : null;
      if (vf !== null) { var t = this.read(vf); if (t.error || !readVars(t.text)) return io.err('Error: Failed to read variables file ' + vf); continue; }
      var kv = a === '-var' ? args[++i] : a.indexOf('-var=') === 0 ? a.slice(5) : null;
      if (kv) { var at = kv.indexOf('='); vars[kv.slice(0, at)] = /^\d+$/.test(kv.slice(at + 1)) ? +kv.slice(at + 1) : kv.slice(at + 1); }
    }
    if (verb === 'fmt') return io.say('');
    var cfg = loadConfig(this, dir, vars, '', /^(init|validate|output|state|import|force-unlock)$/.test(verb));
    if (cfg.error) return io.err(cfg.error);
    if (verb === 'init') {
      this.tf.init[dir] = cfg.backend ? cfg.backend.type : true;
      return io.say('Initializing the backend...' + (cfg.backend ? '\nSuccessfully configured the backend "' + cfg.backend.type + '"!' : '') + (cfg.modules ? '\nInitializing modules...' : '') + '\nInitializing provider plugins...\n\nTerraform has been successfully initialized!');
    }
    if (!this.tf.init[dir]) return io.err('Error: Inconsistent dependency lock file or missing providers. Run "terraform init" first.');
    if (cfg.backend && this.tf.init[dir] === true && verb !== 'validate') return io.err('Error: Backend initialization required, please run "terraform init"');
    if (verb === 'validate') return io.say('Success! The configuration is valid.');
    var state = this.tf.states[key] || {};
    if (verb === 'output') {
      var names = Object.keys(cfg.outputs);
      if (!names.length || !Object.keys(state).length) return io.say('Warning: No outputs found');
      var val = function (v) { var p = String(v).split('.'); var addr = p.slice(0, 2).join('.'); if (state[addr]) { var r = cloudBy(self, state[addr].id); return p[2] === 'id' ? r.id : r.attrs[p[2]]; } return v; };
      var want = args[1];
      if (want) return cfg.outputs[want] === undefined ? io.err('Error: Output "' + want + '" not found') : io.say(fmtVal(val(cfg.outputs[want])));
      return io.say(names.map(function (n) { return n + ' = ' + fmtVal(val(cfg.outputs[n])); }).join('\n'));
    }
    if (verb === 'state') {
      if (args[1] === 'list') return io.say(Object.keys(state).join('\n'));
      if (args[1] === 'show') { var e = state[args[2]]; if (!e) return io.err('No instance found for the given address!'); var r2 = cloudBy(this, e.id); return io.say('# ' + args[2] + ':\n  id = ' + fmtVal(e.id) + (r2 ? Object.keys(r2.attrs).map(function (k) { return '\n  ' + k + ' = ' + fmtVal(r2.attrs[k]); }).join('') : '')); }
      if (args[1] === 'rm') { if (!state[args[2]]) return io.err('Error: Invalid target address'); delete state[args[2]]; return io.say('Removed ' + args[2] + '\nSuccessfully removed 1 resource instance(s).'); }
      return io.err('Usage: terraform state list|show ADDRESS|rm ADDRESS');
    }
    if (this.tf.locked) return io.err('Error: Error acquiring the state lock\nLock Info:\n  ID:        ' + this.tf.locked + '\n  Operation: OperationTypeApply\n  Who:       ci@runner\n\nTerraform acquires a state lock to protect the state from being written by multiple users at the same time.');
    if (verb === 'import') {
      var addr = args[1], rid = args[2];
      if (!addr || !rid) return io.err('Usage: terraform import ADDRESS ID');
      if (!cfg.resources[addr]) return io.err('Error: resource address "' + addr + '" does not exist in the configuration.');
      if (state[addr]) return io.err('Error: Resource already managed by Terraform');
      var obj = cloudBy(this, rid);
      if (!obj || TYPES[cfg.resources[addr].type][0] !== obj.kind) return io.err('Error: Cannot import non-existent remote object');
      (this.tf.states[key] || (this.tf.states[key] = {}))[addr] = { id: rid, type: cfg.resources[addr].type };
      return io.say('Import successful!');
    }
    var plan = verb === 'destroy' ? Object.keys(state).map(function (a2) { return { op: 'destroy', addr: a2, type: state[a2].type }; }) : diff(this, cfg, state);
    if (verb === 'plan') { this.seen['tfplan'] = planText(plan); return io.say(planText(plan)); }
    if (verb === 'apply' || verb === 'destroy') {
      if (verb === 'apply' && plan.length === 0) return io.say(planText(plan) + '\n\nApply complete! Resources: 0 added, 0 changed, 0 destroyed.');
      io.say(planText(plan));
      if (flag('-auto-approve')) return io.say(applyPlan(this, key, plan));
      io.say('\nDo you want to perform these actions?\n  Only \'yes\' will be accepted to approve.');
      this.pending = { prompt: 'Enter a value:', fn: function (answer, out) {
        if (answer !== 'yes') { out.out.push({ s: (verb === 'destroy' ? 'Destroy' : 'Apply') + ' cancelled.', err: false }); return; }
        out.out.push({ s: applyPlan(this, key, plan) });
        this.ran.push({ name: 'terraform', args: args, opts: {}, cwd: this.cwd, line: 'terraform ' + args.join(' ') + ' yes' });
      } };
      return;
    }
    io.err('Terraform has no command named "' + verb + '".');
  }, { raw: true, usage: 'terraform <init|validate|plan|apply|destroy|output|state|import|workspace>' });

  /* ---------- AWS CLI ---------- */
  function opts(args) {
    var f = { _: [] };
    for (var i = 0; i < args.length; i++) {
      if (args[i].indexOf('--') !== 0) { f._.push(args[i]); continue; }
      var k = args[i].slice(2), vals = [];
      if (k.indexOf('=') > 0) { f[k.split('=')[0]] = k.slice(k.indexOf('=') + 1); continue; }
      while (i + 1 < args.length && args[i + 1].indexOf('--') !== 0) vals.push(args[++i]);
      f[k] = vals.length ? vals.join(' ') : true;
    }
    return f;
  }
  Shell.add('aws', function (args, o, io) {
    var self = this, svc = args[0], op = args[1], f = opts(args.slice(2));
    if (!svc) return io.say('usage: aws <service> <operation> [options]\nServices here: sts ec2 s3 s3api iam elbv2 autoscaling rds eks budgets');
    var json = function (x) { io.say(JSON.stringify(x, null, 2)); };
    var error = function (code, msg) { io.err('An error occurred (' + code + ') when calling the operation: ' + msg); };
    var need = function () { for (var i = 0; i < arguments.length; i++) if (f[arguments[i]] === undefined || f[arguments[i]] === true) { io.err('aws: error: the following arguments are required: --' + arguments[i]); return false; } return true; };
    var make = function (kind, prefix, name, attrs) { var r = { kind: kind, id: prefix ? newId(self, prefix) : name, name: name, attrs: attrs, state: 'running' }; self.cloud.push(r); return r; };
    var by = function (kind, key) { return self.cloudOf(kind).filter(function (r) { return r.id === key || r.name === key; })[0]; };
    var listing = function (kind, label) { var rows = self.cloudOf(kind).map(function (r) { return Object.assign({ Id: r.id, Name: r.name, State: r.state }, r.attrs); }); var out = {}; out[label] = rows; self.seen['aws:' + kind] = true; json(out); };
    var region = f.region || (this.awsRegion || 'ap-south-1');

    if (svc === 'configure') {
      if (op === 'get' && args[2] === 'region') return io.say(region);
      if (op === 'set' && args[2] === 'region' && args[3]) { this.awsRegion = args[3]; return; }
      return io.say('region = ' + region);
    }
    if (svc === 'sts' && op === 'get-caller-identity') { this.seen['aws:whoami'] = true; return json({ UserId: 'AIDAEXAMPLE', Account: '111122223333', Arn: 'arn:aws:iam::111122223333:user/learner' }); }
    if (svc === 'ec2') {
      if (op === 'describe-regions') { this.seen['aws:regions'] = true; return json({ Regions: ['ap-south-1', 'eu-west-1', 'us-east-1'] }); }
      if (op === 'describe-availability-zones') { this.seen['aws:azs'] = true; return json({ AvailabilityZones: [region + 'a', region + 'b', region + 'c'] }); }
      if (op === 'run-instances') {
        if (!need('image-id', 'instance-type')) return;
        if (!/^ami-/.test(f['image-id'])) return error('InvalidAMIID.Malformed', 'Invalid id: "' + f['image-id'] + '"');
        var tag = /Key=Name,Value=([\w-]+)/.exec(f['tag-specifications'] || '');
        var r = make('ec2', 'i-', tag ? tag[1] : 'instance', { InstanceType: f['instance-type'], ImageId: f['image-id'], SubnetId: f['subnet-id'] || 'subnet-default', SecurityGroups: f['security-group-ids'] || 'default', IamRole: f['iam-instance-profile'] ? String(f['iam-instance-profile']).replace(/^Name=/, '') : null });
        return json({ Instances: [{ InstanceId: r.id }] });
      }
      if (op === 'describe-instances') return listing('ec2', 'Instances');
      if (op === 'terminate-instances' || op === 'stop-instances' || op === 'start-instances') {
        if (!need('instance-ids')) return;
        var x = by('ec2', f['instance-ids']);
        if (!x) return error('InvalidInstanceID.NotFound', "The instance ID '" + f['instance-ids'] + "' does not exist");
        x.state = op === 'terminate-instances' ? 'terminated' : op === 'stop-instances' ? 'stopped' : 'running';
        return json({ InstanceId: x.id, CurrentState: x.state });
      }
      if (op === 'create-vpc') { if (!need('cidr-block')) return; var v = make('vpc', 'vpc-', 'vpc', { CidrBlock: f['cidr-block'] }); return json({ Vpc: { VpcId: v.id, CidrBlock: f['cidr-block'] } }); }
      if (op === 'describe-vpcs') return listing('vpc', 'Vpcs');
      if (op === 'create-subnet') {
        if (!need('vpc-id', 'cidr-block')) return;
        if (!by('vpc', f['vpc-id'])) return error('InvalidVpcID.NotFound', "The vpc ID '" + f['vpc-id'] + "' does not exist");
        var sn = make('subnet', 'subnet-', 'subnet', { VpcId: f['vpc-id'], CidrBlock: f['cidr-block'], AvailabilityZone: f['availability-zone'] || region + 'a' });
        return json({ Subnet: { SubnetId: sn.id } });
      }
      if (op === 'describe-subnets') return listing('subnet', 'Subnets');
      if (op === 'create-security-group') {
        if (!need('group-name', 'description')) return;
        if (by('sg', f['group-name'])) return error('InvalidGroup.Duplicate', 'The security group already exists');
        var sg = make('sg', 'sg-', f['group-name'], { VpcId: f['vpc-id'] || 'default', Ingress: [] });
        return json({ GroupId: sg.id });
      }
      if (op === 'describe-security-groups') return listing('sg', 'SecurityGroups');
      if (op === 'authorize-security-group-ingress' || op === 'revoke-security-group-ingress') {
        var group = by('sg', f['group-id'] || f['group-name']);
        if (!group) return error('InvalidGroup.NotFound', 'The security group does not exist');
        if (!need('protocol', 'port')) return;
        var rule = { protocol: f.protocol, port: +f.port, cidr: f.cidr, sourceGroup: f['source-group'] };
        if (!rule.cidr && !rule.sourceGroup) return error('MissingParameter', 'give --cidr or --source-group');
        var same = function (q) { return q.port === rule.port && q.protocol === rule.protocol && q.cidr === rule.cidr && q.sourceGroup === rule.sourceGroup; };
        if (op[0] === 'a') { if (group.attrs.Ingress.some(same)) return error('InvalidPermission.Duplicate', 'the specified rule already exists'); group.attrs.Ingress.push(rule); }
        else { if (!group.attrs.Ingress.some(same)) return error('InvalidPermission.NotFound', 'The specified rule does not exist in this security group.'); group.attrs.Ingress = group.attrs.Ingress.filter(function (q) { return !same(q); }); }
        return json({ Return: true });
      }
    }
    if (svc === 's3') {
      var url = f._[0] || '', bucket = url.replace('s3://', '').split('/')[0];
      if (op === 'mb') { if (by('s3', bucket)) return error('BucketAlreadyExists', 'The requested bucket name is not available.'); make('s3', '', bucket, { objects: [], publicBlocked: true, versioning: false, encrypted: true }); return io.say('make_bucket: ' + bucket); }
      if (op === 'ls') {
        this.seen['aws:s3'] = true;
        if (!url) return io.say(this.cloudOf('s3').map(function (b) { return '2026-12-28 09:00:00 ' + b.name; }).join('\n'));
        var b = by('s3', bucket); if (!b) return error('NoSuchBucket', 'The specified bucket does not exist');
        return io.say((b.attrs.objects || []).join('\n'));
      }
      if (op === 'cp') {
        var from = f._[0], to = f._[1];
        if (!to) return io.err('aws: error: the following arguments are required: paths');
        if (to.indexOf('s3://') === 0) {
          var src = this.read(from); if (src.error) return io.err('The user-provided path ' + from + ' does not exist.');
          var dest = by('s3', to.slice(5).split('/')[0]); if (!dest) return error('NoSuchBucket', 'The specified bucket does not exist');
          var name = to.slice(5).split('/').slice(1).join('/') || from.split('/').pop();
          (dest.attrs.objects || (dest.attrs.objects = [])).push(name); return io.say('upload: ' + from + ' to s3://' + dest.name + '/' + name);
        }
        return io.err('this simulator only uploads to s3://');
      }
    }
    if (svc === 's3api') {
      var bk = by('s3', f.bucket);
      if (!need('bucket')) return;
      if (!bk) return error('NoSuchBucket', 'The specified bucket does not exist');
      if (op === 'put-public-access-block') { bk.attrs.publicBlocked = /BlockPublicAcls=true.*IgnorePublicAcls=true.*BlockPublicPolicy=true.*RestrictPublicBuckets=true/.test(f['public-access-block-configuration'] || ''); return; }
      if (op === 'get-public-access-block') return json({ PublicAccessBlockConfiguration: { AllBlocked: !!bk.attrs.publicBlocked } });
      if (op === 'put-bucket-versioning') { bk.attrs.versioning = /Status=Enabled/.test(f['versioning-configuration'] || ''); return; }
      if (op === 'get-bucket-versioning') return json({ Status: bk.attrs.versioning ? 'Enabled' : 'Suspended' });
    }
    if (svc === 'iam') {
      if (op === 'create-user') { if (!need('user-name')) return; if (by('user', f['user-name'])) return error('EntityAlreadyExists', 'User already exists'); make('user', '', f['user-name'], { policies: [], keys: 0 }); return json({ User: { UserName: f['user-name'] } }); }
      if (op === 'list-users') return listing('user', 'Users');
      if (op === 'list-roles') return listing('role', 'Roles');
      if (op === 'create-role') { if (!need('role-name', 'assume-role-policy-document')) return; var doc = readDoc(f['assume-role-policy-document']); if (!doc) return error('MalformedPolicyDocument', 'This policy contains invalid Json'); make('role', '', f['role-name'], { trust: doc, policies: [] }); return json({ Role: { RoleName: f['role-name'] } }); }
      if (op === 'create-policy') {
        if (!need('policy-name', 'policy-document')) return;
        var pd = readDoc(f['policy-document']); if (!pd || !pd.Statement) return error('MalformedPolicyDocument', 'Syntax errors in policy.');
        make('policy', '', f['policy-name'], { document: pd });
        return json({ Policy: { Arn: 'arn:aws:iam::111122223333:policy/' + f['policy-name'] } });
      }
      var attach = /^(attach|detach)-(user|role)-policy$/.exec(op || '');
      if (attach) {
        if (!need(attach[2] + '-name', 'policy-arn')) return;
        var who = by(attach[2], f[attach[2] + '-name']);
        if (!who) return error('NoSuchEntity', 'The ' + attach[2] + ' with name ' + f[attach[2] + '-name'] + ' cannot be found.');
        var list = who.attrs.policies || (who.attrs.policies = []), arn = f['policy-arn'];
        if (attach[1] === 'attach') { if (list.indexOf(arn) < 0) list.push(arn); } else who.attrs.policies = list.filter(function (p) { return p !== arn; });
        return;
      }
      if (op === 'list-attached-user-policies' || op === 'list-attached-role-policies') { var u = by(op.indexOf('user') > 0 ? 'user' : 'role', f['user-name'] || f['role-name']); if (!u) return error('NoSuchEntity', 'not found'); return json({ AttachedPolicies: u.attrs.policies || [] }); }
    }
    if (svc === 'elbv2') {
      if (op === 'create-load-balancer') { if (!need('name', 'subnets')) return; if (String(f.subnets).split(/\s+/).length < 2) return error('ValidationError', 'At least two subnets in two different Availability Zones must be specified'); make('elb', 'alb-', f.name, { Subnets: f.subnets, SecurityGroups: f['security-groups'], targets: [] }); return json({ LoadBalancers: [{ LoadBalancerName: f.name }] }); }
      if (op === 'describe-load-balancers') return listing('elb', 'LoadBalancers');
      if (op === 'create-target-group') { if (!need('name', 'port', 'protocol')) return; make('tg', 'tg-', f.name, { Port: +f.port, targets: [] }); return json({ TargetGroups: [{ TargetGroupName: f.name }] }); }
      if (op === 'register-targets') { var tg = by('tg', f['target-group-arn']); if (!tg) return error('TargetGroupNotFound', 'target group not found'); if (!need('targets')) return; tg.attrs.targets = tg.attrs.targets.concat(String(f.targets).split(/\s+/).map(function (s) { return s.replace('Id=', ''); })); return; }
      if (op === 'describe-target-health') { var t2 = by('tg', f['target-group-arn']); if (!t2) return error('TargetGroupNotFound', 'target group not found'); self.seen['aws:health'] = true; return json({ TargetHealthDescriptions: t2.attrs.targets.map(function (id) { var i = by('ec2', id); var sgs = i && by('sg', i.attrs.SecurityGroups); var ok = !!i && i.state === 'running' && (!sgs || sgs.attrs.Ingress.some(function (q) { return q.port === t2.attrs.Port; })); return { Target: id, State: ok ? 'healthy' : 'unhealthy' }; }) }); }
    }
    if (svc === 'autoscaling') {
      if (op === 'create-auto-scaling-group' || op === 'update-auto-scaling-group') {
        if (!need('auto-scaling-group-name')) return;
        var g2 = by('asg', f['auto-scaling-group-name']);
        if (op[0] === 'c') { if (!need('min-size', 'max-size', 'vpc-zone-identifier')) return; if (g2) return error('AlreadyExists', 'AutoScalingGroup by this name already exists'); g2 = make('asg', '', f['auto-scaling-group-name'], {}); }
        else if (!g2) return error('ValidationError', 'AutoScalingGroup name not found');
        if (f['min-size'] !== undefined) g2.attrs.min = +f['min-size'];
        if (f['max-size'] !== undefined) g2.attrs.max = +f['max-size'];
        if (f['desired-capacity'] !== undefined) g2.attrs.desired = +f['desired-capacity'];
        if (f['vpc-zone-identifier'] !== undefined) g2.attrs.subnets = String(f['vpc-zone-identifier']).split(',');
        if (g2.attrs.desired === undefined) g2.attrs.desired = g2.attrs.min;
        if (g2.attrs.min > g2.attrs.max) return error('ValidationError', 'Max bound must be greater than or equal to min bound');
        return;
      }
      if (op === 'describe-auto-scaling-groups') return listing('asg', 'AutoScalingGroups');
    }
    if (svc === 'rds') {
      if (op === 'create-db-instance') { if (!need('db-instance-identifier', 'db-instance-class', 'engine')) return; make('rds', 'db-', f['db-instance-identifier'], { engine: f.engine, MultiAZ: !!f['multi-az'], PubliclyAccessible: !!f['publicly-accessible'], StorageEncrypted: !!f['storage-encrypted'] }); return json({ DBInstance: { DBInstanceIdentifier: f['db-instance-identifier'] } }); }
      if (op === 'describe-db-instances') return listing('rds', 'DBInstances');
      if (op === 'modify-db-instance') { var db = by('rds', f['db-instance-identifier']); if (!db) return error('DBInstanceNotFound', 'DBInstance not found'); if (f['multi-az']) db.attrs.MultiAZ = true; if (f['no-multi-az']) db.attrs.MultiAZ = false; if (f['no-publicly-accessible']) db.attrs.PubliclyAccessible = false; return json({ DBInstance: db.attrs }); }
    }
    if (svc === 'eks') {
      if (op === 'create-cluster') { if (!need('name', 'role-arn', 'resources-vpc-config')) return; make('eks', '', f.name, { version: f['kubernetes-version'] || '1.33' }); return json({ cluster: { name: f.name, status: 'CREATING' } }); }
      if (op === 'list-clusters') return json({ clusters: this.cloudOf('eks').map(function (c) { return c.name; }) });
      if (op === 'update-kubeconfig') { if (!by('eks', f.name)) return error('ResourceNotFoundException', 'No cluster found for name: ' + f.name); this.seen.kubeconfig = f.name; return io.say('Updated context for cluster ' + f.name + ' in ~/.kube/config'); }
    }
    if (svc === 'budgets' && op === 'create-budget') { if (!need('account-id', 'budget')) return; var bd = readDoc(f.budget); if (!bd || !bd.BudgetLimit) return error('InvalidParameterException', 'the budget needs a BudgetLimit'); make('budget', '', bd.BudgetName || 'budget', bd); return io.say('{}'); }
    io.err("aws: error: argument operation: Invalid choice. '" + svc + ' ' + (op || '') + "' is not simulated here.");
    function readDoc(v) {
      var t = String(v);
      if (t.indexOf('file://') === 0) { var r = self.read(t.slice(7)); if (r.error) return null; t = r.text; }
      try { return JSON.parse(t); } catch (e) { return null; }
    }
  }, { raw: true, usage: 'aws <service> <operation> [--options]' });
})(typeof window !== 'undefined' ? window : globalThis);
