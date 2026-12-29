(function (g) {
  'use strict';
  var G = g.G;
  var P = 'provider "aws" {\n  region = "ap-south-1"\n}\n';
  var bucket = function (name, id) { return 'resource "aws_s3_bucket" "' + (id || 'b') + '" {\n  bucket = "' + name + '"\n}\n'; };
  var server = function (type, id, ami) { return 'resource "aws_instance" "' + (id || 'web') + '" {\n  ami           = "' + (ami || 'ami-0abc123') + '"\n  instance_type = ' + (type || '"t3.micro"') + '\n}\n'; };
  var res = function (type, id, lines) { return 'resource "' + type + '" "' + id + '" {\n' + lines.map(function (l) { return '  ' + l + '\n'; }).join('') + '}\n'; };
  var proj = function (files, extra) { return Object.assign({ cwd: '~/infra', files: { infra: files } }, extra || {}); };
  var inited = function (tf) { return proj({ 'main.tf': tf }, { run: ['terraform init'] }); };
  var up = function (tf, more) { return proj(Object.assign({ 'main.tf': tf }, more || {}), { run: ['terraform init', 'terraform apply -auto-approve'] }); };
  var save = function (text, name) { return { write: name || 'main.tf', text: text }; };
  var APPLY = 'terraform apply -auto-approve';
  var has = function (kind, name) { return [kind + ' ' + name + ' exists', function (s) { return !!s.cloudGet(kind, name); }]; };
  var gone = function (kind, name) { return [name + ' is destroyed', function (s) { return !s.cloudGet(kind, name); }]; };
  var type = function (name, t) { return [name + ' is ' + t, function (s) { var r = s.cloudGet('ec2', name); return !!r && r.attrs.instance_type === t; }]; };
  var code = function (text, re) { return G.has(text, '~/infra/main.tf', re); };
  var state = function (text, n) { return [text, function (s) { return Object.keys(s.tfState('~/infra')).length === n; }]; };
  var make = function (title, story, before, after, goals, hint) { return [title, story, inited(before), goals, [save(after), APPLY], hint]; };

  g.more('terraform', 0, [
    ['Prepare the folder', 'Initialise this project so Terraform can work in it.', proj({ 'main.tf': P + bucket('kite-a') }), [['The folder is initialised', function (s) { return s.did(/^terraform init/); }]], ['terraform init'], 'terraform init'],
    ['Check the syntax', 'Confirm the configuration is valid before anything else.', inited(P + bucket('kite-a')), [G.did('Validated', /^terraform validate/)], ['terraform validate'], 'terraform validate'],
    ['Only look', 'See what would be created, but do not create it.', inited(P + server()), [G.did('Planned', /^terraform plan/), G.is('Nothing was created', function (s) { return s.cloud.length === 0 && s.did(/^terraform plan/); })], ['terraform plan'], 'plan never changes anything.'],
    ['Apply without the question', 'A script must apply without typing yes.', inited(P + bucket('kite-ci')), [has('s3', 'kite-ci')], [APPLY], '-auto-approve'],
    make('A bucket for photos', 'Add a bucket named kite-photos.', P, P + bucket('kite-photos'), [has('s3', 'kite-photos')], 'resource "aws_s3_bucket"'),
    make('A network', 'Add a VPC (aws_vpc) with cidr_block "10.0.0.0/16".', P, P + res('aws_vpc', 'main', ['cidr_block = "10.0.0.0/16"']), [['The VPC exists', function (s) { return s.cloudOf('vpc').some(function (v) { return v.attrs.cidr_block === '10.0.0.0/16'; }); }]], 'aws_vpc'),
    make('Two buckets', 'Create kite-raw and kite-clean.', P, P + bucket('kite-raw', 'raw') + bucket('kite-clean', 'clean'), [has('s3', 'kite-raw'), has('s3', 'kite-clean')], 'Each resource needs its own name.'),
    ['Fix the typo', 'validate fails on this file. Fix it and apply.', inited(P.replace('provider', 'provider') + bucket('kite-fix')) && proj({ 'main.tf': P + 'resource "aws_s3_bucket" "b" {\n  bucket = "kite-fix"\n' }), [has('s3', 'kite-fix')], ['terraform validate || ls', save(P + bucket('kite-fix')), 'terraform init', APPLY], 'Count the braces.'],
    ['What do we manage?', 'List the resources Terraform is managing here.', up(P + bucket('kite-a') + server()), [G.did('Listed the state', /^terraform state list/)], ['terraform state list'], 'terraform state list'],
    ['Resize the server', 'Change the server to t3.small and apply.', up(P + server()), [type('web', 't3.small')], [save(P + server('"t3.small"')), 'terraform plan', APPLY], 'Edit, plan, apply.'],
    ['Delete by editing', 'The logs bucket is not needed. Remove it from the code and apply. Keep the server.', up(P + bucket('kite-old', 'old') + server()), [gone('s3', 'kite-old'), state('The server is still managed', 1)], [save(P + server()), APPLY], 'What is not in the code gets destroyed.'],
    ['Name your server', 'Add tags = { Name = "api" } to the server and apply.', inited(P + server()), [has('ec2', 'api')], [save(P + res('aws_instance', 'web', ['ami           = "ami-0abc123"', 'instance_type = "t3.micro"', 'tags = { Name = "api" }'])), APPLY], 'tags block']
  ]);

  var varb = function (name, def) { return 'variable "' + name + '" {' + (def === undefined ? '' : '\n  default = ' + def + '\n') + '}\n'; };
  var out = function (name, value) { return 'output "' + name + '" {\n  value = ' + value + '\n}\n'; };
  var outTask = function (name, value, body) {
    return ['Output ' + name, 'Add an output called ' + name + ' with value ' + value + ', apply and print it.', up(P + body),
      [code(name + ' is defined', new RegExp('output\\s+"' + name + '"')), G.did('Printed outputs', /^terraform output/)], [save(P + body + out(name, value)), APPLY, 'terraform output ' + name], 'output "NAME" { value = ... }'];
  };
  g.more('terraform', 1, [
    ['A name variable', 'Declare variable name with default "kite-data" and use it for the bucket.', inited(P + bucket('x')),
      [code('The bucket uses var.name', /bucket\s*=\s*var\.name/), has('s3', 'kite-data')], [save(P + varb('name', '"kite-data"') + 'resource "aws_s3_bucket" "b" {\n  bucket = var.name\n}\n'), APPLY], 'var.name'],
    ['Required value', 'name has no default. Apply with -var for the name kite-required.', inited(P + varb('name') + 'resource "aws_s3_bucket" "b" {\n  bucket = var.name\n}\n'), [has('s3', 'kite-required')], [APPLY + ' -var name=kite-required'], '-var name=value'],
    ['Values in a file', 'Put env = "qa" in terraform.tfvars and apply.', inited(P + varb('env') + bucket('kite-${var.env}')), [G.has('terraform.tfvars sets env', '~/infra/terraform.tfvars', /env\s*=\s*"qa"/), has('s3', 'kite-qa')], [save('env = "qa"\n', 'terraform.tfvars'), APPLY], 'terraform.tfvars loads automatically.'],
    ['A chosen values file', 'Apply using dev.tfvars.', proj({ 'main.tf': P + varb('size') + server('var.size'), 'dev.tfvars': 'size = "t3.nano"\n' }, { run: ['terraform init'] }), [type('web', 't3.nano')], [APPLY + ' -var-file=dev.tfvars'], '-var-file'],
    outTask('bucket_id', 'aws_s3_bucket.b.id', bucket('kite-out')),
    outTask('vpc_id', 'aws_vpc.main.id', res('aws_vpc', 'main', ['cidr_block = "10.1.0.0/16"'])),
    ['Inspect the server', 'Show everything Terraform knows about the web server.', up(P + server()), [G.did('Showed the instance', /^terraform state show aws_instance\.web/)], ['terraform state show aws_instance.web'], 'state show ADDRESS'],
    ['Stop managing, keep it', 'Hand the bucket kite-legacy to another team: remove it from state without deleting it.', up(P + bucket('kite-legacy')), [has('s3', 'kite-legacy'), state('Nothing is in the state', 0)], ['terraform state rm aws_s3_bucket.b'], 'terraform state rm'],
    ['Change that forces replacement', 'Move the server to ami-0new999. Read the plan first: it replaces the server.', up(P + server()), [G.did('Planned first', /^terraform plan/), ['The server uses the new image', function (s) { return s.cloudOf('ec2')[0].attrs.ami === 'ami-0new999'; }]], [save(P + server(null, 'web', 'ami-0new999')), 'terraform plan', APPLY], '-/+ means replace.'],
    ['Destroy one project', 'This demo is over: destroy it without being asked.', up(P + bucket('kite-demo') + server()), [['Nothing is left', function (s) { return s.cloud.length === 0; }]], ['terraform destroy -auto-approve'], 'destroy -auto-approve'],
    ['Sized by variable', 'Replace the fixed size with variable size (default "t3.micro") and apply with size t3.large.', inited(P + server()), [code('var.size is used', /instance_type\s*=\s*var\.size/), type('web', 't3.large')], [save(P + varb('size', '"t3.micro"') + server('var.size')), APPLY + ' -var size=t3.large'], 'Declare, use, pass.'],
    ['Catch the undeclared variable', 'The plan fails: a variable is used but never declared. Fix it.', proj({ 'main.tf': P + server() }, { run: ['terraform init', save(P + server('var.kind'))] }), [type('web', 't3.micro')], ['terraform plan || ls', save(P + varb('kind', '"t3.micro"') + server('var.kind')), APPLY], 'Read the error.']
  ]);

  var modTask = function (title, story, kind, body, calls, names) {
    var files = { 'main.tf': P, modules: {} }; files.modules[kind] = {};
    return [title, story, proj(files), names.map(function (n) { return has('s3', n); }), [save(body, 'modules/' + kind + '/main.tf'), save(P + calls), 'terraform init', APPLY], 'module "x" { source = "./modules/' + kind + '" }'];
  };
  var call = function (label, kind, arg) { return 'module "' + label + '" {\n  source = "./modules/' + kind + '"\n  ' + arg + '\n}\n'; };
  var mod = 'variable "name" {}\n' + bucket('${var.name}', 'this');
  var ws = function (name) {
    return ['Workspace ' + name, 'Create workspace ' + name + ' and apply there, giving bucket kite-' + name + '.', inited(P + bucket('kite-${terraform.workspace}')), [has('s3', 'kite-' + name)], ['terraform workspace new ' + name, APPLY], 'workspace new'];
  };
  var backend = function (key) { return 'terraform {\n  backend "s3" {\n    bucket       = "kite-state"\n    key          = "' + key + '"\n    region       = "ap-south-1"\n    use_lockfile = true\n  }\n}\n'; };
  var back = function (key) {
    return ['Remote state for ' + key.split('/')[0], 'Add an S3 backend with locking and key ' + key + ', then initialise again.', up(P + bucket('kite-' + key.split('/')[0])),
      [code('The key and lock are set', new RegExp(key.replace('/', '\\/') + '[\\s\\S]*use_lockfile\\s*=\\s*true')), ['Initialised with S3', function (s) { return s.tf.init[s.abs('~/infra')] === 's3'; }]],
      [save(backend(key) + P + bucket('kite-' + key.split('/')[0])), 'terraform init'], 'terraform { backend "s3" {} }'];
  };
  g.more('terraform', 2, [
    modTask('A module for uploads', 'Write modules/store with variable name and a bucket; call it once for kite-uploads.', 'store', mod, call('up', 'store', 'name = "kite-uploads"'), ['kite-uploads']),
    modTask('One module, three teams', 'Write modules/team and call it for kite-a-team, kite-b-team and kite-c-team.', 'team', mod, ['a', 'b', 'c'].map(function (x) { return call(x, 'team', 'name = "kite-' + x + '-team"'); }).join(''), ['kite-a-team', 'kite-b-team', 'kite-c-team']),
    modTask('Module with a default', 'modules/audit has variable name with default "kite-audit". Call it without arguments.', 'audit', 'variable "name" {\n  default = "kite-audit"\n}\n' + bucket('${var.name}', 'this'), 'module "audit" {\n  source = "./modules/audit"\n}\n', ['kite-audit']),
    ws('dev'), ws('qa'),
    back('web/terraform.tfstate'), back('api/terraform.tfstate'),
    make('A private network layout', 'Create a VPC 10.0.0.0/16 and one subnet 10.0.1.0/24 that refers to the VPC id.', P, P + res('aws_vpc', 'main', ['cidr_block = "10.0.0.0/16"']) + res('aws_subnet', 'app', ['vpc_id     = aws_vpc.main.id', 'cidr_block = "10.0.1.0/24"']), [code('The subnet refers to the VPC', /vpc_id\s*=\s*aws_vpc\.main\.id/), ['Both exist', function (s) { return s.cloudOf('vpc').length === 1 && s.cloudOf('subnet').length === 1; }]], 'aws_vpc.main.id'),
    make('A safe database', 'Add aws_db_instance db: identifier "shop-db", engine "postgres", storage_encrypted true, publicly_accessible false.', P, P + res('aws_db_instance', 'db', ['identifier          = "shop-db"', 'engine              = "postgres"', 'storage_encrypted   = true', 'publicly_accessible = false']), [['Encrypted and private', function (s) { var d = s.cloudGet('rds', 'shop-db'); return !!d && d.attrs.storage_encrypted === true && d.attrs.publicly_accessible === false; }]], 'true and false are not quoted.'),
    ['Close the exposed database', 'The database is publicly accessible. Change it in code.', up(P + res('aws_db_instance', 'db', ['identifier          = "crm-db"', 'engine              = "postgres"', 'publicly_accessible = true'])),
      [['crm-db is private', function (s) { var d = s.cloudGet('rds', 'crm-db'); return !!d && d.attrs.publicly_accessible === false; }]], [save(P + res('aws_db_instance', 'db', ['identifier          = "crm-db"', 'engine              = "postgres"', 'publicly_accessible = false'])), 'terraform plan', APPLY], 'Edit, plan, apply.'],
    make('A cluster', 'Add aws_eks_cluster app named kite-eks.', P, P + res('aws_eks_cluster', 'app', ['name = "kite-eks"']), [has('eks', 'kite-eks')], 'aws_eks_cluster'),
    make('A role for the app', 'Add aws_iam_role app named "app-role".', P, P + res('aws_iam_role', 'app', ['name = "app-role"']), [has('role', 'app-role')], 'aws_iam_role')
  ]);

  var managed = function (resources) { return [{ dir: '~/infra', resources: resources }]; };
  var srv = function (id, t) { return { kind: 'ec2', id: id, name: 'web', state: 'running', attrs: { ami: 'ami-0abc123', instance_type: t } }; };
  var driftOn = function (title, t) {
    return [title, 'Someone changed the server to ' + t + ' by hand. The code is right: put it back.', proj({ 'main.tf': P + server() }, { cloud: [srv('i-0web', t)], tfState: managed({ 'aws_instance.web': { id: 'i-0web', type: 'aws_instance' } }) }),
      [G.did('Planned first', /^terraform plan/), type('web', 't3.micro')], ['terraform plan', APPLY], 'plan shows the drift.'];
  };
  var deleted = function (title, name) {
    return [title, 'The bucket ' + name + ' was deleted by hand. Restore it from the code.', proj({ 'main.tf': P + bucket(name) }, { tfState: managed({ 'aws_s3_bucket.b': { id: name, type: 'aws_s3_bucket' } }), run: [] }),
      [has('s3', name)], ['terraform plan', APPLY], 'Terraform recreates what is missing.'];
  };
  var adopt = function (title, name) {
    return [title, 'The bucket ' + name + ' exists but is not in Terraform. Import it as aws_s3_bucket.b without recreating it.', proj({ 'main.tf': P }, { cloud: [{ kind: 's3', id: name, name: name, state: 'running', attrs: { bucket: name } }] }),
      [['It is managed with the same ID', function (s) { var e = s.tfState('~/infra')['aws_s3_bucket.b']; return !!e && e.id === name; }], ['Plan shows no changes', function (s) { return /^No changes/.test(s.seen.tfplan || ''); }]],
      [save(P + bucket(name)), 'terraform init', 'terraform import aws_s3_bucket.b ' + name, 'terraform plan'], 'Write the resource, init, import, plan.'];
  };
  var lock = function (title, id, name) {
    return [title, 'A crashed pipeline left a state lock. You checked: nobody is applying. Get the change out.', proj({ 'main.tf': P + bucket(name) }, { tfLock: id, run: ['terraform init'] }),
      [has('s3', name)], [APPLY + ' || ls', 'terraform force-unlock ' + id, APPLY], 'The error shows the lock ID.'];
  };
  g.more('terraform', 3, [
    driftOn('Bill spike: huge server', 'm5.4xlarge'), driftOn('Server shrunk and slow', 't3.nano'),
    deleted('Missing assets bucket', 'kite-assets'), deleted('Backups bucket vanished', 'kite-backups'),
    adopt('Adopt the exports bucket', 'kite-exports'), adopt('Adopt the media bucket', 'kite-video'),
    lock('Hotfix blocked by a lock', 'b7c1-01aa', 'kite-hotfix'), lock('Release blocked by a lock', 'c9d2-44fe', 'kite-release'),
    ['Do not lose the data', 'A rename in the code would destroy the bucket kite-orders and create another. Restore the right name.', up(P + bucket('kite-orders'), {}) && proj({ 'main.tf': P + bucket('kite-order') }, { cloud: [{ kind: 's3', id: 'kite-orders', name: 'kite-orders', state: 'running', attrs: { bucket: 'kite-orders' } }], tfState: managed({ 'aws_s3_bucket.b': { id: 'kite-orders', type: 'aws_s3_bucket' } }), run: ['terraform init'] }),
      [has('s3', 'kite-orders'), ['Plan shows no changes', function (s) { return /^No changes/.test(s.seen.tfplan || ''); }]], ['terraform plan', save(P + bucket('kite-orders')), 'terraform plan'], 'Read the -/+ lines before applying.'],
    ['Broken after a merge', 'main.tf has a resource declared twice. Fix it and apply.', proj({ 'main.tf': P + bucket('kite-m') + bucket('kite-m') }), [has('s3', 'kite-m')], ['terraform init || ls', save(P + bucket('kite-m')), 'terraform init', APPLY], 'The error names the duplicate.'],
    ['Public database found', 'Audit: the running database pay-db is public. Fix it through Terraform.', up(P + res('aws_db_instance', 'db', ['identifier          = "pay-db"', 'publicly_accessible = true'])),
      [['pay-db is private', function (s) { var d = s.cloudGet('rds', 'pay-db'); return !!d && d.attrs.publicly_accessible === false; }]], [save(P + res('aws_db_instance', 'db', ['identifier          = "pay-db"', 'publicly_accessible = false'])), APPLY], 'Change the code, not the console.']
  ]);
})(typeof window !== 'undefined' ? window : globalThis);
