(function (g) {
  'use strict';
  var G = g.G;
  var R = function (kind, id, name, attrs, state) { return { kind: kind, id: id, name: name, attrs: attrs || {}, state: state || 'running' }; };
  var cloud = function () { return { cloud: [].slice.call(arguments) }; };
  var sg = function (name, rules) { return R('sg', 'sg-' + name, name, { Ingress: rules || [] }); };
  var rule = function (port, cidr, source) { return { protocol: 'tcp', port: port, cidr: cidr, sourceGroup: source }; };
  var ec2 = function (name) { return R('ec2', 'i-0' + name, name, { SecurityGroups: 'default' }); };
  var s3 = function (name, attrs) { return R('s3', name, name, Object.assign({ objects: [], publicBlocked: true, versioning: false }, attrs || {})); };
  var exists = function (kind, name, text) { return [text || name + ' exists', function (s) { return !!s.cloudGet(kind, name); }]; };
  var state = function (name, st) { return [name + ' is ' + st, function (s) { var r = s.cloudGet('ec2', name); return !!r && r.state === st; }]; };
  var opens = function (s, grp, port) { var x = s.cloudGet('sg', grp); return x ? x.attrs.Ingress.filter(function (q) { return q.port === port; }) : []; };
  var open = function (grp, port, from) { return [grp + ' allows ' + port + ' from ' + from, function (s) { return opens(s, grp, port).some(function (q) { return q.cidr === from || q.sourceGroup === from; }); }]; };
  var shut = function (grp, port) { return [port + ' on ' + grp + ' is not public', function (s) { return !opens(s, grp, port).some(function (q) { return q.cidr === '0.0.0.0/0'; }); }]; };
  var auth = function (grp, port, rest) { return 'aws ec2 authorize-security-group-ingress --group-name ' + grp + ' --protocol tcp --port ' + port + ' ' + rest; };
  var revoke = function (grp, port, rest) { return 'aws ec2 revoke-security-group-ingress --group-name ' + grp + ' --protocol tcp --port ' + port + ' ' + rest; };
  var blockAll = function (b) { return 'aws s3api put-public-access-block --bucket ' + b + ' --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true'; };
  var version = function (b) { return 'aws s3api put-bucket-versioning --bucket ' + b + ' --versioning-configuration Status=Enabled'; };
  var bucketIs = function (b, key, text) { return [text, function (s) { var x = s.cloudGet('s3', b); return !!x && !!x.attrs[key]; }]; };
  var trust = '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"ec2.amazonaws.com"},"Action":"sts:AssumeRole"}]}\n';
  var ADMIN = 'arn:aws:iam::aws:policy/AdministratorAccess';
  var MINE = 'arn:aws:iam::111122223333:policy/';
  var run = function (name, extra) { return 'aws ec2 run-instances --image-id ami-0abc123 --instance-type t3.micro --tag-specifications ResourceType=instance,Tags=[{Key=Name,Value=' + name + '}]' + (extra || ''); };

  g.more('aws', 0, [
    ['Which regions?', 'List the regions available.', null, [G.seen('Listed regions', 'aws:regions')], ['aws ec2 describe-regions'], 'describe-regions'],
    ['Which zones?', 'List the Availability Zones of the current region.', null, [G.seen('Listed zones', 'aws:azs')], ['aws ec2 describe-availability-zones'], 'describe-availability-zones'],
    ['Change region', 'Set your default region to eu-west-1.', null, [G.is('The region is eu-west-1', function (s) { return s.awsRegion === 'eu-west-1'; })], ['aws configure set region eu-west-1', 'aws configure get region'], 'aws configure set'],
    ['What servers exist?', 'List the EC2 instances.', cloud(ec2('web')), [G.seen('Listed instances', 'aws:ec2')], ['aws ec2 describe-instances'], 'describe-instances'],
    ['Stop a server', 'Stop i-0lab for the night.', cloud(ec2('lab')), [state('lab', 'stopped')], ['aws ec2 stop-instances --instance-ids i-0lab'], 'stop-instances'],
    ['Start a server', 'i-0lab is stopped. Start it.', cloud(R('ec2', 'i-0lab', 'lab', {}, 'stopped')), [state('lab', 'running')], ['aws ec2 start-instances --instance-ids i-0lab'], 'start-instances'],
    ['Remove a server', 'i-0tmp is finished with. Terminate it.', cloud(ec2('tmp')), [state('tmp', 'terminated')], ['aws ec2 terminate-instances --instance-ids i-0tmp'], 'terminate-instances'],
    ['See the buckets', 'List the S3 buckets.', cloud(s3('kite-a')), [G.seen('Listed buckets', 'aws:s3')], ['aws s3 ls'], 'aws s3 ls'],
    ['Upload the logo', 'Upload logo.png to the bucket kite-web.', { cloud: [s3('kite-web')], files: { 'logo.png': 'png\n' } }, [G.is('logo.png is in the bucket', function (s) { return s.cloudGet('s3', 'kite-web').attrs.objects.indexOf('logo.png') >= 0; })], ['aws s3 cp logo.png s3://kite-web/'], 'aws s3 cp'],
    ['A new colleague', 'Create the IAM user ben.', null, [exists('user', 'ben')], ['aws iam create-user --user-name ben'], 'create-user'],
    ['Two servers', 'Launch two t3.micro servers named app1 and app2.', null, [exists('ec2', 'app1'), exists('ec2', 'app2')], [run('app1'), run('app2')], 'run-instances']
  ]);

  var group = function (name, ports) {
    var goals = ports.map(function (p) { return open(name, p, '0.0.0.0/0'); });
    goals.push(['Nothing else is open', function (s) { var x = s.cloudGet('sg', name); return !!x && x.attrs.Ingress.length === ports.length; }]);
    return ['Firewall ' + name, 'Create security group ' + name + ' that allows only port ' + ports.join(' and ') + ' from anywhere.', null, goals,
      ['aws ec2 create-security-group --group-name ' + name + ' --description ' + name].concat(ports.map(function (p) { return auth(name, p, '--cidr 0.0.0.0/0'); })), 'create, then authorize.'];
  };
  var vpc = function (cidr) { return ['A VPC ' + cidr, 'Create a VPC with the range ' + cidr + '.', null, [G.is('The VPC exists', function (s) { return s.cloudOf('vpc').some(function (v) { return v.attrs.CidrBlock === cidr; }); })], ['aws ec2 create-vpc --cidr-block ' + cidr, 'aws ec2 describe-vpcs'], 'create-vpc']; };
  var net = [R('vpc', 'vpc-main', 'vpc', { CidrBlock: '10.0.0.0/16' }), R('subnet', 'subnet-a', 'subnet', { VpcId: 'vpc-main' }), R('subnet', 'subnet-b', 'subnet', { VpcId: 'vpc-main' })];
  g.more('aws', 1, [
    group('web-sg', [80]), group('tls-sg', [443]), group('public-sg', [80, 443]),
    vpc('10.20.0.0/16'), vpc('172.16.0.0/16'),
    ['Add a subnet', 'Add subnet 10.0.3.0/24 to vpc-main in ap-south-1c.', { cloud: net }, [G.is('The subnet is there', function (s) { return s.cloudOf('subnet').some(function (x) { return x.attrs.CidrBlock === '10.0.3.0/24' && x.attrs.AvailabilityZone === 'ap-south-1c'; }); })], ['aws ec2 create-subnet --vpc-id vpc-main --cidr-block 10.0.3.0/24 --availability-zone ap-south-1c'], 'create-subnet'],
    ['Server in the right place', 'Launch api in subnet-b.', { cloud: net }, [G.is('api is in subnet-b', function (s) { var x = s.cloudGet('ec2', 'api'); return !!x && x.attrs.SubnetId === 'subnet-b'; })], [run('api', ' --subnet-id subnet-b')], '--subnet-id'],
    ['A balancer for the API', 'Create load balancer api-alb over subnet-a and subnet-b.', { cloud: net }, [exists('elb', 'api-alb')], ['aws elbv2 create-load-balancer --name api-alb --subnets subnet-a subnet-b'], 'Two subnets.'],
    ['Register a third server', 'Add i-0web3 to the target group web-tg.', cloud(ec2('web3'), R('tg', 'tg-1', 'web-tg', { Port: 80, targets: ['i-0web1', 'i-0web2'] })), [G.is('Three targets', function (s) { return s.cloudGet('tg', 'web-tg').attrs.targets.length === 3; })], ['aws elbv2 register-targets --target-group-arn web-tg --targets Id=i-0web3'], 'register-targets'],
    ['Check target health', 'See whether the servers behind web-tg are healthy.', cloud(ec2('web1'), R('tg', 'tg-1', 'web-tg', { Port: 80, targets: ['i-0web1'] })), [G.seen('Checked health', 'aws:health')], ['aws elbv2 describe-target-health --target-group-arn web-tg'], 'describe-target-health'],
    ['Close the old port', 'Port 8080 on app-sg is no longer used. Remove the rule.', cloud(sg('app-sg', [rule(8080, '0.0.0.0/0'), rule(443, '0.0.0.0/0')])), [shut('app-sg', 8080), open('app-sg', 443, '0.0.0.0/0')], [revoke('app-sg', 8080, '--cidr 0.0.0.0/0')], 'revoke']
  ]);

  var role = function (name, policy) {
    return ['Role ' + name, 'Create role ' + name + ' that EC2 may assume (trust.json is ready) and attach ' + policy + '.', { files: { 'trust.json': trust } },
      [['The role has the policy', function (s) { var r = s.cloudGet('role', name); return !!r && r.attrs.policies.some(function (p) { return p.indexOf(policy) >= 0; }); }]],
      ['aws iam create-role --role-name ' + name + ' --assume-role-policy-document file://trust.json', 'aws iam attach-role-policy --role-name ' + name + ' --policy-arn arn:aws:iam::aws:policy/' + policy], 'create-role, attach-role-policy'];
  };
  var asg = function (name, min, max) {
    return ['Group ' + name, 'Create Auto Scaling group ' + name + ' with ' + min + ' to ' + max + ' servers across subnet-a,subnet-b.', { cloud: net },
      [['Sized ' + min + ' to ' + max, function (s) { var a = s.cloudGet('asg', name); return !!a && a.attrs.min === min && a.attrs.max === max && a.attrs.subnets.length === 2; }]],
      ['aws autoscaling create-auto-scaling-group --auto-scaling-group-name ' + name + ' --min-size ' + min + ' --max-size ' + max + ' --vpc-zone-identifier "subnet-a,subnet-b"'], '--vpc-zone-identifier'];
  };
  g.more('aws', 2, [
    role('log-reader', 'CloudWatchReadOnlyAccess'), role('image-puller', 'AmazonEC2ContainerRegistryReadOnly'),
    asg('api-asg', 2, 4), asg('worker-asg', 1, 10),
    ['Scale up for the sale', 'Raise shop-asg to a minimum of 4 and a maximum of 12.', cloud(R('asg', 'shop-asg', 'shop-asg', { min: 2, max: 6, desired: 2, subnets: ['subnet-a', 'subnet-b'] })), [G.is('4 to 12', function (s) { var a = s.cloudGet('asg', 'shop-asg').attrs; return a.min === 4 && a.max === 12; })], ['aws autoscaling update-auto-scaling-group --auto-scaling-group-name shop-asg --min-size 4 --max-size 12 --desired-capacity 4'], 'update-auto-scaling-group'],
    ['Chain the tiers', 'Create api-sg that allows 8080 only from alb-sg.', cloud(sg('alb-sg')), [open('api-sg', 8080, 'alb-sg'), shut('api-sg', 8080)], ['aws ec2 create-security-group --group-name api-sg --description api', auth('api-sg', 8080, '--source-group alb-sg')], '--source-group'],
    ['Standby for the database', 'Turn on Multi-AZ for orders-db.', cloud(R('rds', 'db-1', 'orders-db', { MultiAZ: false })), [G.is('Multi-AZ is on', function (s) { return s.cloudGet('rds', 'orders-db').attrs.MultiAZ; })], ['aws rds modify-db-instance --db-instance-identifier orders-db --multi-az'], 'modify-db-instance'],
    ['A custom read policy', 'Create policy read-logs from policy.json and attach it to the user ben.', { cloud: [R('user', 'ben', 'ben', { policies: [] })], files: { 'policy.json': '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":"s3:GetObject","Resource":"arn:aws:s3:::kite-logs/*"}]}\n' } }, [G.is('ben has read-logs', function (s) { return s.cloudGet('user', 'ben').attrs.policies.indexOf(MINE + 'read-logs') >= 0; })], ['aws iam create-policy --policy-name read-logs --policy-document file://policy.json', 'aws iam attach-user-policy --user-name ben --policy-arn ' + MINE + 'read-logs'], 'create-policy, attach-user-policy'],
    ['Encrypted report database', 'Create a PostgreSQL database reports-db (db.t3.micro) that is encrypted and not publicly accessible.', null, [G.is('Encrypted and private', function (s) { var d = s.cloudGet('rds', 'reports-db'); return !!d && d.attrs.StorageEncrypted && !d.attrs.PubliclyAccessible; })], ['aws rds create-db-instance --db-instance-identifier reports-db --db-instance-class db.t3.micro --engine postgres --storage-encrypted --no-publicly-accessible'], 'create-db-instance'],
    ['Version the releases', 'Turn on versioning for kite-releases.', cloud(s3('kite-releases')), [bucketIs('kite-releases', 'versioning', 'Versioning is on')], [version('kite-releases'), 'aws s3api get-bucket-versioning --bucket kite-releases'], 'put-bucket-versioning']
  ]);

  var admin = function (name) {
    return [name + ' is an administrator', 'The audit found AdministratorAccess on the user ' + name + '. Remove it.', cloud(R('user', name, name, { policies: [ADMIN] })),
      [['Admin access removed', function (s) { return s.cloudGet('user', name).attrs.policies.length === 0; }]], ['aws iam list-attached-user-policies --user-name ' + name, 'aws iam detach-user-policy --user-name ' + name + ' --policy-arn ' + ADMIN], 'detach-user-policy'];
  };
  var exposed = function (bucket) {
    return [bucket + ' may be public', 'Block all public access on ' + bucket + ' now.', cloud(s3(bucket, { publicBlocked: false })), [bucketIs(bucket, 'publicBlocked', 'Public access is blocked')], [blockAll(bucket)], 'put-public-access-block, all four true.'];
  };
  var port = function (grp, p, what) {
    return [what + ' open to the world', 'Port ' + p + ' on ' + grp + ' is open to everyone. Allow only the office 203.0.113.0/24.', cloud(sg(grp, [rule(p, '0.0.0.0/0')])),
      [shut(grp, p), open(grp, p, '203.0.113.0/24')], [revoke(grp, p, '--cidr 0.0.0.0/0'), auth(grp, p, '--cidr 203.0.113.0/24')], 'revoke, then authorize.'];
  };
  g.more('aws', 3, [
    admin('contractor'), admin('ci-bot'),
    exposed('kite-invoices'), exposed('kite-medical'),
    port('db-sg', 5432, 'Database'), port('rdp-sg', 3389, 'Remote desktop'), port('cache-sg', 6379, 'Cache'),
    ['Forgotten GPU server', 'The bill jumped: i-0gpu is running for nothing. Terminate it and keep i-0prod.', cloud(ec2('gpu'), ec2('prod')), [state('gpu', 'terminated'), state('prod', 'running')], ['aws ec2 describe-instances', 'aws ec2 terminate-instances --instance-ids i-0gpu'], 'terminate only the right one.'],
    ['Database is public', 'hr-db is publicly accessible. Make it private.', cloud(R('rds', 'db-h', 'hr-db', { PubliclyAccessible: true })), [G.is('hr-db is private', function (s) { return !s.cloudGet('rds', 'hr-db').attrs.PubliclyAccessible; })], ['aws rds modify-db-instance --db-instance-identifier hr-db --no-publicly-accessible'], 'modify-db-instance'],
    ['Server down', 'Customers see errors: i-0web is stopped. Bring it back.', cloud(R('ec2', 'i-0web', 'web', {}, 'stopped')), [state('web', 'running')], ['aws ec2 describe-instances', 'aws ec2 start-instances --instance-ids i-0web'], 'describe, then start.'],
    ['Capacity is zero', 'shop-asg was set to zero servers. Restore at least 2.', cloud(R('asg', 'shop-asg', 'shop-asg', { min: 0, max: 0, desired: 0, subnets: ['subnet-a', 'subnet-b'] })), [G.is('At least 2 servers', function (s) { var a = s.cloudGet('asg', 'shop-asg').attrs; return a.min >= 2 && a.desired >= 2; })], ['aws autoscaling describe-auto-scaling-groups', 'aws autoscaling update-auto-scaling-group --auto-scaling-group-name shop-asg --min-size 2 --max-size 6 --desired-capacity 2'], 'update-auto-scaling-group']
  ]);
})(typeof window !== 'undefined' ? window : globalThis);
