/* Terraform sub game. */
(function (g) {
  'use strict';
  var has = g.has;
  var provider = 'provider "aws" {\n  region = "ap-south-1"\n}\n';
  var bucket = function (name, n) { return 'resource "aws_s3_bucket" "' + (n || 'logs') + '" {\n  bucket = "' + name + '"\n}\n'; };
  var server = function (type) { return 'resource "aws_instance" "web" {\n  ami           = "ami-0abc123"\n  instance_type = ' + (type || '"t3.micro"') + '\n}\n'; };
  var proj = function (files, extra) { return Object.assign({ cwd: '~/infra', files: { infra: files } }, extra || {}); };
  var up = function (files) { return proj(files, { run: ['terraform init', 'terraform apply -auto-approve'] }); };
  var save = function (name, text) { return { write: name, text: text }; };
  var APPLY = 'terraform apply -auto-approve';
  var ec2 = function (s) { return s.cloudOf('ec2'); };
  var clean = function (s, dir) { var r = s.run('terraform -chdir-ignored'); s.ran.pop(); return r; };
  /* True when a plan run by the learner reported no changes, and nothing has been applied since. */
  var noChanges = function (s) { return /^No changes/.test(s.seen.tfplan || ''); };

  var drift = {
    t: 'Someone changed it by hand', from: 'Platform team (P2)', story: 'The web server was resized in the console to t3.large and the bill jumped. The code says t3.micro. Find the drift and put it back.',
    setup: proj({ 'main.tf': provider + server() }, { cloud: [{ kind: 'ec2', id: 'i-0web', name: 'web', state: 'running', attrs: { ami: 'ami-0abc123', instance_type: 't3.large' } }], tfState: [{ dir: '~/infra', resources: { 'aws_instance.web': { id: 'i-0web', type: 'aws_instance' } } }] }),
    goals: [['Plan showed the difference', function (s) { return s.did(/^terraform plan/); }], ['The server is t3.micro again', function (s) { return ec2(s)[0].attrs.instance_type === 't3.micro'; }]],
    hints: ['terraform plan compares code with reality.', 'terraform apply brings reality back to the code.'],
    sol: ['terraform plan', APPLY], mins: 6
  };
  var importIt = {
    t: 'Adopt an existing bucket', from: 'Priya, team lead (P3)', story: 'The bucket kite-invoices was made by hand. Manage it with Terraform without recreating it: write the resource aws_s3_bucket.invoices, init, and import it.',
    setup: proj({ 'main.tf': provider }, { cloud: [{ kind: 's3', id: 'kite-invoices', name: 'kite-invoices', state: 'running', attrs: { bucket: 'kite-invoices' } }] }),
    goals: [['The bucket is in the state', function (s) { return !!s.tfState('~/infra')['aws_s3_bucket.invoices']; }], ['Plan shows no changes', noChanges], ['It was not recreated', function (s) { return s.cloudOf('s3').length === 1 && !!s.tfState('~/infra')['aws_s3_bucket.invoices']; }]],
    hints: ['terraform import ADDRESS ID. For a bucket the ID is its name.'],
    sol: [save('main.tf', provider + bucket('kite-invoices', 'invoices')), 'terraform init', 'terraform import aws_s3_bucket.invoices kite-invoices', 'terraform plan'], mins: 8
  };
  var risky = {
    t: 'This plan would destroy the database', from: 'Ravi, developer (P1)', story: 'My change should only resize the web server, but the plan wants to replace the database. Do not apply until only the server changes.',
    setup: proj({ 'main.tf': provider + server('"t3.small"') + 'resource "aws_db_instance" "db" {\n  identifier = "shop-db"\n  engine     = "mysql"\n}\n' }, {
      cloud: [{ kind: 'ec2', id: 'i-0web', name: 'web', state: 'running', attrs: { ami: 'ami-0abc123', instance_type: 't3.micro' } }, { kind: 'rds', id: 'db-shop', name: 'shop-db', state: 'running', attrs: { identifier: 'shop-db', engine: 'postgres' } }],
      tfState: [{ dir: '~/infra', resources: { 'aws_instance.web': { id: 'i-0web', type: 'aws_instance' }, 'aws_db_instance.db': { id: 'db-shop', type: 'aws_db_instance' } } }] }),
    goals: [['Review the plan', function (s) { return s.did(/^terraform plan/); }], ['The server is t3.small', function (s) { return ec2(s)[0].attrs.instance_type === 't3.small'; }], ['The same database still exists', function (s) { return !!s.cloudOf('rds').filter(function (d) { return d.id === 'db-shop'; })[0] && ec2(s)[0].attrs.instance_type === 't3.small'; }]],
    hints: ['Read the lines marked -/+. Which argument forces replacement?', 'The real engine is postgres.'],
    sol: ['terraform plan', save('main.tf', provider + server('"t3.small"') + 'resource "aws_db_instance" "db" {\n  identifier = "shop-db"\n  engine     = "postgres"\n}\n'), 'terraform plan', APPLY], mins: 8
  };
  var locked = {
    t: 'State is locked', from: 'On-call pager (P2)', story: 'A CI run crashed and left the state locked. Nobody else is running Terraform (you checked). Unlock it and apply.',
    setup: proj({ 'main.tf': provider + bucket('kite-reports') }, { tfLock: 'a1f9-77c2', run: ['terraform init'] }),
    goals: [['The bucket is created', function (s) { return !!s.cloudGet('s3', 'kite-reports'); }]],
    hints: ['The error shows the lock ID.', 'terraform force-unlock ID, only when you are sure nobody is applying.'],
    sol: [APPLY + ' || echo locked', 'terraform force-unlock a1f9-77c2', APPLY], mins: 6
  };

  g.tool({
    id: 'terraform', name: 'Terraform', tagline: 'Describe cloud infrastructure as code',
    levels: [
      {
        practice: 'Install Terraform and use the "local" provider to create a file: init, plan, apply, then destroy.',
        tasks: [
          { t: 'Create your first bucket', from: 'Priya, team lead', story: 'main.tf describes a storage bucket. Initialise, look at the plan, then apply it.',
            setup: proj({ 'main.tf': provider + bucket('kite-logs') }),
            goals: [['Initialised', function (s) { return s.did(/^terraform init/); }], ['Plan reviewed', function (s) { return s.did(/^terraform plan/); }], ['The bucket exists', function (s) { return !!s.cloudGet('s3', 'kite-logs'); }]],
            hints: ['terraform init, plan, apply. apply asks you to type yes.'],
            sol: ['terraform init', 'terraform plan', 'terraform apply', 'yes'] },
          { t: 'Add a server', from: 'Ravi, developer', story: 'Add a server resource aws_instance.web with ami "ami-0abc123" and instance_type "t3.micro", and apply.',
            setup: up({ 'main.tf': provider + bucket('kite-logs') }),
            goals: [['One t3.micro server is running', function (s) { return ec2(s).length === 1 && ec2(s)[0].attrs.instance_type === 't3.micro'; }], ['The bucket was kept', function (s) { return !!s.cloudGet('s3', 'kite-logs') && ec2(s).length === 1; }]],
            hints: ['resource "aws_instance" "web" { ami = "..." instance_type = "..." } on separate lines.'],
            sol: [save('main.tf', provider + bucket('kite-logs') + server()), APPLY] },
          { t: 'Remove the test setup', from: 'Priya, team lead', story: 'This experiment is over. Destroy everything Terraform made here.',
            setup: up({ 'main.tf': provider + bucket('kite-test') + server() }),
            goals: [['Nothing is left', function (s) { return s.cloud.length === 0; }]],
            hints: ['terraform destroy'], sol: ['terraform destroy', 'yes'] }
        ],
        boss: { t: 'Provision from nothing', from: 'Priya, team lead', story: 'Write main.tf with the aws provider (region ap-south-1) and a bucket named kite-assets. Initialise and apply.',
          setup: proj({}), goals: [['kite-assets exists', function (s) { return !!s.cloudGet('s3', 'kite-assets'); }], ['It is in the state', function (s) { return Object.keys(s.tfState('~/infra')).length === 1; }]],
          sol: [save('main.tf', provider + bucket('kite-assets', 'assets')), 'terraform init', APPLY] },
        speed: ['Download providers and prepare the folder|terraform init|terraform start|terraform get-ready|terraform plan', 'Preview changes|terraform plan|terraform preview|terraform diff|terraform check', 'Make the changes|terraform apply|terraform run|terraform deploy|terraform push', 'Remove what was created|terraform destroy|terraform remove|terraform delete|terraform clean', 'Check the syntax is valid|terraform validate|terraform lint|terraform test-syntax|terraform verify'],
        quiz: [['What is a provider?', 'A plugin that talks to a platform such as AWS', 'A paying customer', 'A server', 'A state file', 'init downloads providers.'],
          ['What is a resource?', 'One thing Terraform manages, such as a server', 'A variable', 'A folder', 'A command', 'Written as resource "type" "name".'],
          ['What does plan do?', 'Shows what would change without changing it', 'Applies changes', 'Deletes state', 'Installs providers', 'Always read it before apply.'],
          ['What is infrastructure as code?', 'Infrastructure described in files that can be reviewed and repeated', 'Code that runs on servers', 'A programming language for apps', 'Manual setup with notes', 'It makes environments reproducible.'],
          ['In +, ~ and -, what does ~ mean?', 'Update in place', 'Create', 'Destroy', 'Nothing', '-/+ means replace.']],
        match: ['provider|Plugin for a platform', 'resource|A managed object', 'init|Prepare the working folder', 'plan|Preview changes', 'apply|Make changes', 'destroy|Remove managed objects', 'HCL|Terraform\'s configuration language', 'registry|Where providers and modules are published'],
        order: [['The core workflow', 'Write, init, plan, apply.', 'Write main.tf', 'terraform init', 'terraform plan', 'terraform apply']],
        bug: [['This resource is wrong', 0, 'A resource needs two labels: type and name.', 'resource "aws_s3_bucket" {', '  bucket = "kite"', '}'], ['This fails on a new folder', 0, 'Run terraform init before plan.', 'terraform plan', 'terraform apply']]
      },
      {
        practice: 'Add a variable and an output to your local project, then inspect it with terraform state list and state show.',
        tasks: [
          { t: 'Use a variable', from: 'Priya, team lead', story: 'Make the instance type configurable: declare variable instance_type with default "t3.micro", use var.instance_type, then apply with -var for t3.small.',
            setup: proj({ 'main.tf': provider + server() }, { run: ['terraform init'] }),
            goals: [['The server uses the variable', function (s) { return has(s, '~/infra/main.tf', /instance_type\s*=\s*var\.instance_type/); }], ['A t3.small server is running', function (s) { return ec2(s).length === 1 && ec2(s)[0].attrs.instance_type === 't3.small'; }]],
            hints: ['variable "instance_type" { default = "t3.micro" }', 'terraform apply -var instance_type=t3.small'],
            sol: [save('main.tf', provider + 'variable "instance_type" {\n  default = "t3.micro"\n}\n' + server('var.instance_type')), APPLY + ' -var instance_type=t3.small'] },
          { t: 'Show the server ID', from: 'Ravi, developer', story: 'Add an output server_id with value aws_instance.web.id, apply, and print it.',
            setup: up({ 'main.tf': provider + server() }),
            goals: [['The output was printed', function (s) { return s.did(/^terraform output/); }], ['It is defined', function (s) { return has(s, '~/infra/main.tf', /output\s+"server_id"/); }]],
            hints: ['output "server_id" { value = aws_instance.web.id }'],
            sol: [save('main.tf', provider + server() + 'output "server_id" {\n  value = aws_instance.web.id\n}\n'), APPLY, 'terraform output'] },
          { t: 'Look inside the state', from: 'Priya, team lead', story: 'List what Terraform manages here and show the details of the bucket.',
            setup: up({ 'main.tf': provider + bucket('kite-logs') + server() }),
            goals: [['State was listed', function (s) { return s.did(/^terraform state list/); }], ['The bucket was shown', function (s) { return s.did(/^terraform state show aws_s3_bucket\.logs/); }]],
            hints: ['terraform state list, then state show ADDRESS'], sol: ['terraform state list', 'terraform state show aws_s3_bucket.logs'] }
        ],
        boss: { t: 'Configurable project', from: 'Priya, team lead', story: 'With a variable env (no default), create a bucket named kite-${var.env} and an output bucket_name with value var.env. Apply for env=staging using a terraform.tfvars file.',
          setup: proj({ 'main.tf': provider }),
          goals: [['kite-staging exists', function (s) { return !!s.cloudGet('s3', 'kite-staging'); }], ['The value is in terraform.tfvars', function (s) { return has(s, '~/infra/terraform.tfvars', /env\s*=\s*"staging"/); }], ['There is an output', function (s) { return has(s, '~/infra/main.tf', /output\s+"bucket_name"/); }]],
          sol: [save('main.tf', provider + 'variable "env" {}\n' + bucket('kite-${var.env}') + 'output "bucket_name" {\n  value = var.env\n}\n'), save('terraform.tfvars', 'env = "staging"\n'), 'terraform init', APPLY] },
        speed: ['Pass a value on the command line|-var name=value|--set name=value|-v name=value|-input name=value', 'Print outputs|terraform output|terraform show-outputs|terraform print|terraform get', 'List managed resources|terraform state list|terraform list|terraform ls|terraform resources', 'Read a variable|var.name|$name|variable.name|${name}!', 'File loaded automatically for values|terraform.tfvars|values.yaml|vars.json.bak|input.conf'],
        quiz: [['What is the state file?', 'Terraform\'s record of what it manages and the real IDs', 'A log of commands', 'The configuration', 'A backup of servers', 'Without it Terraform does not know what exists.'],
          ['Why keep state out of Git?', 'It can contain secrets and conflicts badly', 'Git cannot store JSON', 'It is too small', 'Terraform forbids it', 'Use a remote backend.'],
          ['What does an output do?', 'Exposes a value after apply or to other modules', 'Creates a resource', 'Reads a secret manager', 'Prints logs', 'For example an IP address.'],
          ['A variable has no default. What happens?', 'You must supply a value', 'It is empty', 'It is ignored', 'Terraform picks one', 'Use -var, a tfvars file or an environment variable.'],
          ['Should you edit state by hand?', 'No, use terraform state commands', 'Yes, it is just text', 'Only in production', 'Only on Fridays', 'A bad edit can orphan resources.']],
        match: ['variable|An input to the configuration', 'output|A value exposed after apply', 'state|What Terraform knows it manages', 'tfvars|A file of input values', 'sensitive|Hides a value in output', 'data source|Reads something that already exists', 'local value|A named expression', 'dependency|One resource needs another first'],
        order: [['Parameterise a project', 'Declare, use, supply, apply.', 'Declare the variable', 'Reference it as var.name', 'Set it in terraform.tfvars', 'terraform apply']],
        bug: [['This reference is wrong', 1, 'Use var.env.', 'variable "env" {}', 'bucket = "kite-${env}"'], ['This output is wrong', 1, 'An output uses value.', 'output "id" {', '  result = aws_instance.web.id', '}']]
      },
      {
        practice: 'Move state to an S3 backend with use_lockfile = true, and write one module used by two environments.',
        tasks: [
          { t: 'Make a module', from: 'Platform team', story: 'Every team needs a log bucket. In modules/logbucket/main.tf declare variable name and a bucket using var.name. In main.tf call it twice, for names kite-web-logs and kite-api-logs.',
            setup: proj({ 'main.tf': provider, modules: { logbucket: {} } }),
            goals: [['Both buckets exist', function (s) { return !!s.cloudGet('s3', 'kite-web-logs') && !!s.cloudGet('s3', 'kite-api-logs'); }], ['They come from the module', function (s) { return Object.keys(s.tfState('~/infra')).filter(function (a) { return /^module\./.test(a); }).length === 2; }]],
            hints: ['module "web" { source = "./modules/logbucket" name = "kite-web-logs" } on separate lines.'],
            sol: [save('modules/logbucket/main.tf', 'variable "name" {}\n' + bucket('${var.name}', 'this')), save('main.tf', provider + 'module "web" {\n  source = "./modules/logbucket"\n  name   = "kite-web-logs"\n}\nmodule "api" {\n  source = "./modules/logbucket"\n  name   = "kite-api-logs"\n}\n'), 'terraform init', APPLY] },
          { t: 'Share the state safely', from: 'Priya, team lead', story: 'Two people will run Terraform. Add an S3 backend (bucket kite-tfstate, key app/terraform.tfstate, region ap-south-1) with use_lockfile = true, and initialise again.',
            setup: up({ 'main.tf': provider + bucket('kite-app') }),
            goals: [['An S3 backend with locking is configured', function (s) { return has(s, '~/infra/main.tf', /backend\s+"s3"[\s\S]*use_lockfile\s*=\s*true/); }], ['Initialised with the backend', function (s) { return s.tf.init[s.abs('~/infra')] === 's3'; }]],
            hints: ['terraform { backend "s3" { ... } }'],
            sol: [save('main.tf', 'terraform {\n  backend "s3" {\n    bucket       = "kite-tfstate"\n    key          = "app/terraform.tfstate"\n    region       = "ap-south-1"\n    use_lockfile = true\n  }\n}\n' + provider + bucket('kite-app')), 'terraform init', 'terraform plan'] },
          { t: 'Separate staging and production', from: 'Platform team', story: 'Create workspaces staging and prod. Apply in each, so buckets kite-staging and kite-prod both exist. The bucket name should use terraform.workspace.',
            setup: proj({ 'main.tf': provider + bucket('kite-${terraform.workspace}') }, { run: ['terraform init'] }),
            goals: [['kite-staging exists', function (s) { return !!s.cloudGet('s3', 'kite-staging'); }], ['kite-prod exists', function (s) { return !!s.cloudGet('s3', 'kite-prod'); }]],
            hints: ['terraform workspace new staging, apply, then new prod, apply.'],
            sol: ['terraform workspace new staging', APPLY, 'terraform workspace new prod', APPLY] }
        ],
        boss: { t: 'Two environments', from: 'Platform team', story: 'Write variables env and size, a server using var.size, and a bucket kite-${var.env}-data. Write prod.tfvars (env="prod", size="t3.medium") and apply with -var-file=prod.tfvars.',
          setup: proj({ 'main.tf': provider }),
          goals: [['The prod bucket exists', function (s) { return !!s.cloudGet('s3', 'kite-prod-data'); }], ['A t3.medium server runs', function (s) { return ec2(s).some(function (r) { return r.attrs.instance_type === 't3.medium'; }); }], ['Values are in prod.tfvars', function (s) { return has(s, '~/infra/prod.tfvars', /t3\.medium/); }]],
          sol: [save('main.tf', provider + 'variable "env" {}\nvariable "size" {}\n' + server('var.size') + bucket('kite-${var.env}-data', 'data')), save('prod.tfvars', 'env  = "prod"\nsize = "t3.medium"\n'), 'terraform init', APPLY + ' -var-file=prod.tfvars'] },
        speed: ['Call reusable configuration|module|include|import-file|require', 'Use a values file|-var-file=prod.tfvars|--values prod.tfvars|-f prod.tfvars|-env=prod', 'Create a workspace|terraform workspace new x|terraform env add x|terraform new x|terraform branch x', 'Lock S3 state (current way)|use_lockfile = true|lock = yes|locking "on"|state_lock_file = 1', 'Re-run after changing the backend|terraform init|terraform refresh-backend|terraform apply|terraform reload'],
        quiz: [['Why remote state?', 'The team shares one source of truth, with locking', 'It is faster to plan', 'It removes the need for providers', 'It makes code shorter', 'Local state on one laptop is risky.'],
          ['What does locking prevent?', 'Two runs writing state at the same time', 'Reading the code', 'Drift', 'Cost increases', 'Concurrent writes can corrupt state.'],
          ['What is a module?', 'A reusable group of resources with inputs and outputs', 'A provider plugin', 'A state file', 'A workspace', 'Keep modules small and clear.'],
          ['How should environments be separated?', 'Separate state per environment', 'One state for everything', 'By comments', 'By resource order', 'A mistake in one cannot destroy another.'],
          ['Why pin provider and module versions?', 'So an upgrade happens only when you choose', 'It is required to plan', 'To save disk', 'To hide code', 'Use version constraints and the lock file.']],
        match: ['module|Reusable configuration', 'backend|Where state is kept', 'locking|One writer at a time', 'workspace|A separate state for the same code', 'source|Where a module comes from', 'version constraint|Which versions are allowed', '.terraform.lock.hcl|Records chosen provider versions', 'root module|The folder you run Terraform in'],
        order: [['Move to remote state', 'Create storage, configure, migrate, verify.', 'Create the state bucket', 'Add the backend block', 'terraform init', 'terraform plan shows no changes']],
        bug: [['This module cannot load', 1, 'The argument is source.', 'module "logs" {', '  path = "./modules/logbucket"', '}'], ['This backend has no locking', 3, 'use_lockfile must be true.', 'backend "s3" {', '  bucket = "kite-tfstate"', '  key = "app.tfstate"', '  use_lockfile = false', '}']]
      },
      {
        practice: 'Change a resource in the cloud console, run plan to see the drift, then import a manually created resource.',
        tasks: [drift, importIt, risky, locked],
        incidents: [drift, importIt, risky, locked],
        boss: { t: 'Clean up a messy account', from: 'Platform team', mins: 15, story: 'The server was resized by hand (code says t3.micro) and the bucket kite-media was created by hand. Fix the drift, add aws_s3_bucket.media and import it, until plan shows no changes.',
          setup: proj({ 'main.tf': provider + server() }, { cloud: [{ kind: 'ec2', id: 'i-0web', name: 'web', state: 'running', attrs: { ami: 'ami-0abc123', instance_type: 'm5.xlarge' } }, { kind: 's3', id: 'kite-media', name: 'kite-media', state: 'running', attrs: { bucket: 'kite-media' } }], tfState: [{ dir: '~/infra', resources: { 'aws_instance.web': { id: 'i-0web', type: 'aws_instance' } } }] }),
          goals: [['Server back to t3.micro', function (s) { return ec2(s)[0].attrs.instance_type === 't3.micro'; }], ['kite-media is managed, not recreated', function (s) { var e = s.tfState('~/infra')['aws_s3_bucket.media']; return !!e && e.id === 'kite-media'; }], ['Plan shows no changes', noChanges]],
          sol: [save('main.tf', provider + server() + bucket('kite-media', 'media')), 'terraform import aws_s3_bucket.media kite-media', APPLY, 'terraform plan'] },
        speed: ['Bring an existing object under management|terraform import|terraform adopt|terraform add|terraform state new', 'Stop managing without deleting|terraform state rm|terraform destroy -keep|terraform forget-all|terraform unmanage', 'Clear a stale lock|terraform force-unlock ID|terraform unlock --all|rm terraform.lock|terraform lock off', 'Detect manual changes|terraform plan|terraform validate|terraform fmt|terraform output', 'Symbol for replacement in a plan|-/+|~|+|!'],
        quiz: [['What is drift?', 'Real infrastructure differs from the code and state', 'A slow apply', 'A version upgrade', 'A lock error', 'It usually comes from manual changes.'],
          ['A plan shows -/+ on a database. What do you do?', 'Stop and find which argument forces replacement', 'Apply quickly', 'Delete the state', 'Use -auto-approve', 'Replacement destroys data unless protected.'],
          ['What protects a critical resource from destroy?', 'lifecycle { prevent_destroy = true }', 'A comment', 'A variable', 'count = 1', 'Also take backups.'],
          ['After import, what must you check?', 'That plan shows no unwanted changes', 'That init is deleted', 'That outputs are empty', 'Nothing', 'Make the code match reality.'],
          ['When is force-unlock safe?', 'Only when you know no run is in progress', 'Any time', 'Before every apply', 'Never', 'Otherwise two runs can write state.']],
        match: ['drift|Reality differs from code', 'import|Adopt an existing object', 'replacement|Destroy and create again', 'prevent_destroy|Refuses to delete a resource', 'stale lock|A lock left by a dead run', 'plan file|A saved plan to apply exactly', 'moved block|Rename without recreating', 'blast radius|How much one change can break'],
        order: [['Review a risky change', 'Plan, read, question, then apply.', 'terraform plan', 'Read every destroy and replace', 'Ask why each one happens', 'Back up if data is involved', 'Apply the reviewed plan']],
        bug: [['This removes production state protection', 2, 'Never delete state to fix an error.', 'terraform plan', '# error acquiring the lock', 'rm terraform.tfstate'], ['This applies without review', 0, '-auto-approve skips the check. Plan first in production.', 'terraform apply -auto-approve', 'terraform plan']]
      }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);
