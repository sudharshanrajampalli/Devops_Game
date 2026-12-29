/* AWS sub game. */
(function (g) {
  'use strict';
  var has = g.has;
  var R = function (kind, id, name, attrs, state) { return { kind: kind, id: id, name: name, attrs: attrs || {}, state: state || 'running' }; };
  var sg = function (name, rules) { return R('sg', 'sg-' + name, name, { Ingress: rules || [] }); };
  var rule = function (port, cidr, source) { return { protocol: 'tcp', port: port, cidr: cidr, sourceGroup: source }; };
  var net = [R('vpc', 'vpc-main', 'vpc', { CidrBlock: '10.0.0.0/16' }), R('subnet', 'subnet-a', 'subnet', { VpcId: 'vpc-main', AvailabilityZone: 'ap-south-1a' }), R('subnet', 'subnet-b', 'subnet', { VpcId: 'vpc-main', AvailabilityZone: 'ap-south-1b' })];
  var ingress = function (s, name) { var x = s.cloudGet('sg', name); return x ? x.attrs.Ingress : []; };
  var openTo = function (s, name, port) { return ingress(s, name).some(function (q) { return q.port === port && q.cidr === '0.0.0.0/0'; }); };
  var run = 'aws ec2 run-instances --image-id ami-0abc123 --instance-type t3.micro';
  var named = function (n) { return ' --tag-specifications ResourceType=instance,Tags=[{Key=Name,Value=' + n + '}]'; };
  var ec2 = function (s, n) { return s.cloudGet('ec2', n); };
  var auth = function (grp, port, rest) { return 'aws ec2 authorize-security-group-ingress --group-name ' + grp + ' --protocol tcp --port ' + port + ' ' + rest; };
  var revoke = function (grp, port, rest) { return 'aws ec2 revoke-security-group-ingress --group-name ' + grp + ' --protocol tcp --port ' + port + ' ' + rest; };
  var block = 'aws s3api put-public-access-block --bucket ';
  var blockAll = ' --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true';
  var readPolicy = '{\n  "Version": "2012-10-17",\n  "Statement": [\n    { "Effect": "Allow", "Action": "s3:GetObject", "Resource": "arn:aws:s3:::kite-reports/*" }\n  ]\n}\n';
  var trust = '{\n  "Version": "2012-10-17",\n  "Statement": [\n    { "Effect": "Allow", "Principal": { "Service": "ec2.amazonaws.com" }, "Action": "sts:AssumeRole" }\n  ]\n}\n';

  var sshOpen = {
    t: 'SSH is open to the world', from: 'Security team (P1)', story: 'The security group web-sg allows port 22 from anywhere. Keep the website (443) public, and allow SSH only from the office, 203.0.113.0/24.',
    setup: { cloud: [sg('web-sg', [rule(22, '0.0.0.0/0'), rule(443, '0.0.0.0/0')])] },
    goals: [['SSH is not open to everyone', function (s) { return !openTo(s, 'web-sg', 22); }], ['The office can still use SSH', function (s) { return ingress(s, 'web-sg').some(function (q) { return q.port === 22 && q.cidr === '203.0.113.0/24'; }); }], ['443 is still public', function (s) { return openTo(s, 'web-sg', 443) && !openTo(s, 'web-sg', 22); }]],
    hints: ['describe-security-groups shows the rules.', 'revoke-security-group-ingress, then authorize with the office CIDR.'],
    sol: ['aws ec2 describe-security-groups', revoke('web-sg', 22, '--cidr 0.0.0.0/0'), auth('web-sg', 22, '--cidr 203.0.113.0/24')], mins: 6
  };
  var publicBucket = {
    t: 'Customer files may be public', from: 'Security team (P1)', story: 'The bucket kite-customers does not block public access. Block all of it and turn on versioning.',
    setup: { cloud: [R('s3', 'kite-customers', 'kite-customers', { publicBlocked: false, versioning: false, objects: ['ids.csv'] })] },
    goals: [['Public access is blocked', function (s) { return s.cloudGet('s3', 'kite-customers').attrs.publicBlocked; }], ['Versioning is on', function (s) { return s.cloudGet('s3', 'kite-customers').attrs.versioning; }]],
    hints: ['s3api put-public-access-block has four settings; set them all to true.', 'put-bucket-versioning --versioning-configuration Status=Enabled'],
    sol: [block + 'kite-customers' + blockAll, 'aws s3api put-bucket-versioning --bucket kite-customers --versioning-configuration Status=Enabled'], mins: 6
  };
  var unhealthy = {
    t: 'Load balancer says unhealthy', from: 'On-call pager (P1)', story: 'The target group web-tg shows its server as unhealthy. It should receive traffic on port 8080 from the load balancer group alb-sg only.',
    setup: { cloud: [sg('alb-sg', [rule(443, '0.0.0.0/0')]), sg('app-sg', []), R('ec2', 'i-0app', 'app', { SecurityGroups: 'app-sg' }), R('tg', 'tg-web', 'web-tg', { Port: 8080, targets: ['i-0app'] })] },
    goals: [['The target is healthy', function (s) { return s.cloudGet('ec2', 'app').state === 'running' && ingress(s, 'app-sg').some(function (q) { return q.port === 8080; }); }], ['Only the load balancer may connect', function (s) { var r = ingress(s, 'app-sg'); return r.length > 0 && r.every(function (q) { return q.sourceGroup === 'alb-sg' || q.sourceGroup === 'sg-alb-sg'; }); }]],
    hints: ['describe-target-health --target-group-arn web-tg', 'authorize ingress on app-sg with --source-group alb-sg'],
    sol: ['aws elbv2 describe-target-health --target-group-arn web-tg', auth('app-sg', 8080, '--source-group alb-sg'), 'aws elbv2 describe-target-health --target-group-arn web-tg'], mins: 8
  };
  var tooBroad = {
    t: 'An intern account is an administrator', from: 'Security team (P2)', story: 'The user intern has AdministratorAccess but only needs to read reports in kite-reports. Remove the admin policy, create a policy report-read from a file, and attach it.',
    setup: { cloud: [R('user', 'intern', 'intern', { policies: ['arn:aws:iam::aws:policy/AdministratorAccess'] })] },
    goals: [['Admin access is removed', function (s) { return s.cloudGet('user', 'intern').attrs.policies.every(function (p) { return !/AdministratorAccess/.test(p); }); }], ['report-read allows only reading objects', function (s) { var p = s.cloudGet('policy', 'report-read'); return !!p && !/"\*"|s3:\*/.test(JSON.stringify(p.attrs.document)) && /s3:GetObject/.test(JSON.stringify(p.attrs.document)); }], ['It is attached to intern', function (s) { return s.cloudGet('user', 'intern').attrs.policies.some(function (p) { return /report-read$/.test(p); }); }]],
    hints: ['detach-user-policy, create-policy --policy-document file://read.json, attach-user-policy.'],
    sol: ['aws iam list-attached-user-policies --user-name intern', 'aws iam detach-user-policy --user-name intern --policy-arn arn:aws:iam::aws:policy/AdministratorAccess', { write: 'read.json', text: readPolicy }, 'aws iam create-policy --policy-name report-read --policy-document file://read.json', 'aws iam attach-user-policy --user-name intern --policy-arn arn:aws:iam::111122223333:policy/report-read'], mins: 8
  };

  g.tool({
    id: 'aws', name: 'AWS', tagline: 'The most widely used cloud: servers, storage and networks',
    levels: [
      {
        practice: 'Create an AWS account, turn on MFA, set a billing budget first, then launch and terminate one small instance.',
        tasks: [
          { t: 'Who am I, and where?', from: 'Priya, team lead', story: 'Before you touch anything, confirm which account and user you are using and which region is set.',
            setup: {}, goals: [['Checked your identity', function (s) { return s.seen['aws:whoami']; }], ['Checked the region', function (s) { return s.did(/^aws configure (get region|list)/); }]],
            hints: ['aws sts get-caller-identity', 'aws configure get region'], sol: ['aws sts get-caller-identity', 'aws configure get region'] },
          { t: 'Launch a test server', from: 'Ravi, developer', story: 'Launch one t3.micro from ami-0abc123 with the Name tag test-box, then list instances.',
            setup: {}, goals: [['test-box is running', function (s) { var i = ec2(s, 'test-box'); return !!i && i.state === 'running' && i.attrs.InstanceType === 't3.micro'; }], ['Instances were listed', function (s) { return s.did(/^aws ec2 describe-instances/); }]],
            hints: ['run-instances needs --image-id and --instance-type.', "The name goes in --tag-specifications 'ResourceType=instance,Tags=[{Key=Name,Value=test-box}]'"],
            sol: [run + named('test-box'), 'aws ec2 describe-instances'] },
          { t: 'Store a file', from: 'Meera, finance', story: 'Create the bucket kite-finance-2026 and upload report.csv to it.',
            setup: { files: { 'report.csv': 'q4,100\n' } }, goals: [['The bucket exists', function (s) { return !!s.cloudGet('s3', 'kite-finance-2026'); }], ['report.csv is in it', function (s) { var b = s.cloudGet('s3', 'kite-finance-2026'); return !!b && b.attrs.objects.indexOf('report.csv') >= 0; }]],
            hints: ['aws s3 mb s3://name', 'aws s3 cp file s3://name/'], sol: ['aws s3 mb s3://kite-finance-2026', 'aws s3 cp report.csv s3://kite-finance-2026/', 'aws s3 ls s3://kite-finance-2026'] },
          { t: 'Add a teammate', from: 'Priya, team lead', story: 'Create an IAM user named asha.', setup: {}, goals: [['The user asha exists', function (s) { return !!s.cloudGet('user', 'asha'); }], ['Users were listed', function (s) { return s.seen['aws:user']; }]],
            hints: ['aws iam create-user --user-name NAME'], sol: ['aws iam create-user --user-name asha', 'aws iam list-users'] }
        ],
        boss: { t: 'Save money tonight', from: 'Priya, team lead', story: 'Stop the instance i-0dev (keep it), terminate i-0old, and leave i-0prod running.',
          setup: { cloud: [R('ec2', 'i-0dev', 'dev'), R('ec2', 'i-0old', 'old'), R('ec2', 'i-0prod', 'prod')] },
          goals: [['dev is stopped', function (s) { return ec2(s, 'dev').state === 'stopped'; }], ['old is terminated', function (s) { return ec2(s, 'old').state === 'terminated'; }], ['prod still runs', function (s) { return ec2(s, 'prod').state === 'running' && ec2(s, 'old').state === 'terminated'; }]],
          sol: ['aws ec2 describe-instances', 'aws ec2 stop-instances --instance-ids i-0dev', 'aws ec2 terminate-instances --instance-ids i-0old'] },
        speed: ['Show which identity you are using|aws sts get-caller-identity|aws iam whoami|aws configure user|aws account me', 'List servers|aws ec2 describe-instances|aws ec2 list-servers|aws instances ls|aws ec2 ls', 'Make a bucket|aws s3 mb s3://x|aws s3 create x|aws s3 new x|aws bucket add x', 'Upload a file|aws s3 cp f s3://x/|aws s3 put f x|aws s3 upload f|aws ec2 cp f', 'Create a user|aws iam create-user|aws iam add-user|aws users new|aws iam new-user'],
        quiz: [['What is a region?', 'A geographic area with several Availability Zones', 'A single data centre', 'A billing plan', 'A user group', 'Choose one near your users.'],
          ['What is EC2?', 'Virtual servers', 'Object storage', 'A database', 'DNS', 'You choose size, image and network.'],
          ['What is S3 for?', 'Storing objects such as files and backups', 'Running code on a server', 'Managing users', 'Load balancing', 'Data is kept in buckets.'],
          ['Stopped versus terminated instance?', 'Stopped can be started again; terminated is gone', 'They are the same', 'Terminated costs more', 'Stopped is deleted', 'Stopped instances still incur storage charges.'],
          ['Why not use the root account daily?', 'It can do anything and cannot be limited by IAM policies', 'It is slower', 'It costs extra', 'It has no console', 'Protect it with MFA and use other identities.']],
        match: ['region|A geographic area', 'Availability Zone|One or more data centres within a region', 'IAM|Users, roles and permissions', 'EC2|Virtual servers', 'S3|Object storage', 'AMI|The image a server starts from', 'bucket|A container for objects', 'instance type|The size of a server'],
        order: [['First day in a new account', 'Secure, budget, then build.', 'Enable MFA on root', 'Create a budget alert', 'Create a non-root identity', 'Launch resources']],
        bug: [['This launch fails', 0, 'run-instances needs an instance type.', 'aws ec2 run-instances --image-id ami-0abc123', 'aws ec2 describe-instances'], ['This upload goes nowhere', 1, 'S3 addresses start with s3://', 'aws s3 mb s3://kite-x', 'aws s3 cp a.txt kite-x/']]
      },
      {
        practice: 'Build a VPC with two public subnets, a security group and an application load balancer, then delete everything.',
        tasks: [
          { t: 'Build a network', from: 'Priya, team lead', story: 'Create a VPC 10.0.0.0/16, then two subnets in it: 10.0.1.0/24 in ap-south-1a and 10.0.2.0/24 in ap-south-1b.',
            setup: {}, goals: [['The VPC exists', function (s) { return s.cloudOf('vpc').some(function (v) { return v.attrs.CidrBlock === '10.0.0.0/16'; }); }], ['Two subnets in different zones', function (s) { var z = s.cloudOf('subnet').map(function (x) { return x.attrs.AvailabilityZone; }); return z.indexOf('ap-south-1a') >= 0 && z.indexOf('ap-south-1b') >= 0; }]],
            hints: ['create-vpc prints the VpcId; use it in create-subnet --vpc-id.'],
            sol: ['aws ec2 create-vpc --cidr-block 10.0.0.0/16', 'aws ec2 create-subnet --vpc-id vpc-09e3779b1abc --cidr-block 10.0.1.0/24 --availability-zone ap-south-1a', 'aws ec2 create-subnet --vpc-id vpc-09e3779b1abc --cidr-block 10.0.2.0/24 --availability-zone ap-south-1b'] },
          { t: 'Open the website port', from: 'Ravi, developer', story: 'Create a security group web-sg and allow HTTPS (443) from anywhere. Nothing else.',
            setup: {}, goals: [['web-sg allows 443 from anywhere', function (s) { return openTo(s, 'web-sg', 443) && ingress(s, 'web-sg').length === 1; }]],
            hints: ['create-security-group needs --group-name and --description.'], sol: ['aws ec2 create-security-group --group-name web-sg --description web', auth('web-sg', 443, '--cidr 0.0.0.0/0')] },
          { t: 'Spread the traffic', from: 'Priya, team lead', story: 'Create an application load balancer named shop-alb across subnet-a and subnet-b, and a target group shop-tg (HTTP, port 80) with the instances i-0web1 and i-0web2.',
            setup: { cloud: net.concat([R('ec2', 'i-0web1', 'web1'), R('ec2', 'i-0web2', 'web2')]) },
            goals: [['shop-alb spans two subnets', function (s) { return !!s.cloudGet('elb', 'shop-alb'); }], ['Both servers are targets', function (s) { var t = s.cloudGet('tg', 'shop-tg'); return !!t && t.attrs.targets.length === 2; }]],
            hints: ['elbv2 create-load-balancer --subnets a b', 'register-targets --target-group-arn shop-tg --targets Id=... Id=...'],
            sol: ['aws elbv2 create-load-balancer --name shop-alb --subnets subnet-a subnet-b', 'aws elbv2 create-target-group --name shop-tg --protocol HTTP --port 80', 'aws elbv2 register-targets --target-group-arn shop-tg --targets Id=i-0web1 Id=i-0web2'] },
          sshOpen
        ],
        boss: { t: 'Web server behind a firewall', from: 'Priya, team lead', story: 'Create security group site-sg allowing only 80 and 443 from anywhere, and launch a t3.micro named site in subnet-a using that group.',
          setup: { cloud: net }, goals: [['site-sg allows exactly 80 and 443', function (s) { return openTo(s, 'site-sg', 80) && openTo(s, 'site-sg', 443) && ingress(s, 'site-sg').length === 2; }], ['site runs in subnet-a with that group', function (s) { var i = ec2(s, 'site'); return !!i && i.attrs.SubnetId === 'subnet-a' && /site-sg/.test(i.attrs.SecurityGroups); }]],
          sol: ['aws ec2 create-security-group --group-name site-sg --description site', auth('site-sg', 80, '--cidr 0.0.0.0/0'), auth('site-sg', 443, '--cidr 0.0.0.0/0'), run + ' --subnet-id subnet-a --security-group-ids site-sg' + named('site')] },
        speed: ['Create a private network|aws ec2 create-vpc|aws vpc new|aws ec2 create-network|aws net create', 'Allow inbound traffic|authorize-security-group-ingress|allow-port|add-firewall-rule|open-security-group', 'Balance HTTP across servers|Application Load Balancer|NAT gateway|Internet gateway|Elastic IP', 'Let private servers reach the internet|NAT gateway|Internet gateway on the server|Security group|S3 bucket', 'CIDR for any IPv4 address|0.0.0.0/0|255.255.255.255/32|127.0.0.0/8|10.0.0.0/8'],
        quiz: [['What makes a subnet public?', 'A route to an internet gateway', 'Its name', 'A large CIDR', 'A security group', 'Private subnets have no direct route in.'],
          ['Are security groups stateful?', 'Yes, replies are allowed automatically', 'No, you must allow replies', 'Only for UDP', 'Only outbound', 'Network ACLs are the stateless layer.'],
          ['Why two Availability Zones?', 'The app survives if one zone fails', 'It halves the cost', 'It is faster to launch', 'S3 requires it', 'A load balancer needs at least two.'],
          ['Where should a database go?', 'In private subnets', 'In a public subnet with 3306 open', 'On the load balancer', 'In S3', 'Only the app tier should reach it.'],
          ['What does a load balancer health check do?', 'Stops sending traffic to failing targets', 'Restarts your laptop', 'Encrypts data', 'Adds subnets', 'Check the port, path and security group.']],
        match: ['VPC|Your private network', 'subnet|A slice of the VPC in one zone', 'security group|A firewall around resources', 'internet gateway|Door between the VPC and the internet', 'NAT gateway|Outbound access for private subnets', 'route table|Says where traffic goes', 'target group|Servers behind a load balancer', 'CIDR|A way to write an address range'],
        order: [['Build a web network', 'Network first, then what sits in it.', 'Create the VPC', 'Create subnets', 'Attach an internet gateway and routes', 'Create security groups', 'Launch servers and load balancer']],
        bug: [['This exposes SSH to everyone', 2, 'Limit port 22 to your own address range.', 'aws ec2 authorize-security-group-ingress', '  --group-name web --protocol tcp', '  --port 22 --cidr 0.0.0.0/0'], ['This load balancer cannot be created', 0, 'It needs subnets in two zones.', 'aws elbv2 create-load-balancer --name a --subnets subnet-a', 'aws elbv2 describe-load-balancers']]
      },
      {
        practice: 'Give an EC2 instance a role to read one bucket, create an Auto Scaling group, and (mind the cost) an RDS instance you delete the same day.',
        tasks: [
          { t: 'A role instead of keys', from: 'Security team', story: 'A server must read reports without stored keys. Create role app-role that EC2 can assume (trust.json) and attach the AWS managed policy arn:aws:iam::aws:policy/AmazonS3ReadOnlyAccess.',
            setup: {}, goals: [['app-role trusts EC2', function (s) { var r = s.cloudGet('role', 'app-role'); return !!r && /ec2\.amazonaws\.com/.test(JSON.stringify(r.attrs.trust)); }], ['It can read S3', function (s) { var r = s.cloudGet('role', 'app-role'); return !!r && r.attrs.policies.some(function (p) { return /S3ReadOnly/.test(p); }); }]],
            hints: ['The trust policy Principal is Service: ec2.amazonaws.com with Action sts:AssumeRole.'],
            sol: [{ write: 'trust.json', text: trust }, 'aws iam create-role --role-name app-role --assume-role-policy-document file://trust.json', 'aws iam attach-role-policy --role-name app-role --policy-arn arn:aws:iam::aws:policy/AmazonS3ReadOnlyAccess'] },
          { t: 'Scale with demand', from: 'Priya, team lead', story: 'Create an Auto Scaling group shop-asg with 2 to 6 instances across subnet-a,subnet-b.',
            setup: { cloud: net }, goals: [['shop-asg spans both subnets, 2 to 6', function (s) { var a = s.cloudGet('asg', 'shop-asg'); return !!a && a.attrs.min === 2 && a.attrs.max === 6 && a.attrs.subnets.length === 2; }]],
            hints: ['--min-size, --max-size, --vpc-zone-identifier "subnet-a,subnet-b"'],
            sol: ['aws autoscaling create-auto-scaling-group --auto-scaling-group-name shop-asg --min-size 2 --max-size 6 --vpc-zone-identifier "subnet-a,subnet-b" --launch-template LaunchTemplateName=shop'] },
          { t: 'A database that survives', from: 'Ravi, developer', story: 'Create a PostgreSQL database shop-db (db.t3.micro) with a standby in another zone, encrypted, and not publicly accessible.',
            setup: {}, goals: [['shop-db is Multi-AZ and encrypted', function (s) { var d = s.cloudGet('rds', 'shop-db'); return !!d && d.attrs.MultiAZ && d.attrs.StorageEncrypted; }], ['It is private', function (s) { var d = s.cloudGet('rds', 'shop-db'); return !!d && !d.attrs.PubliclyAccessible; }]],
            hints: ['--multi-az and --storage-encrypted are switches.'], sol: ['aws rds create-db-instance --db-instance-identifier shop-db --db-instance-class db.t3.micro --engine postgres --multi-az --storage-encrypted --no-publicly-accessible'] },
          { t: 'Connect to the cluster', from: 'Platform team', story: 'The EKS cluster kite-eks exists. Set up kubectl access to it and list the nodes.',
            setup: { cloud: [R('eks', 'kite-eks', 'kite-eks')] }, goals: [['kubeconfig updated', function (s) { return s.seen.kubeconfig === 'kite-eks'; }], ['Nodes listed', function (s) { return s.did(/^kubectl get (no|nodes)/); }]],
            hints: ['aws eks update-kubeconfig --name CLUSTER'], sol: ['aws eks list-clusters', 'aws eks update-kubeconfig --name kite-eks', 'kubectl get nodes'] },
          tooBroad
        ],
        boss: { t: 'Secure app tier', from: 'Security team', story: 'Create security group db-sg that allows 5432 only from app-sg. Then block all public access on the bucket kite-data and turn on versioning.',
          setup: { cloud: [sg('app-sg'), R('s3', 'kite-data', 'kite-data', { publicBlocked: false })] },
          goals: [['Only app-sg reaches the database port', function (s) { var r = ingress(s, 'db-sg'); return r.length === 1 && r[0].port === 5432 && /app-sg/.test(r[0].sourceGroup || ''); }], ['kite-data is private and versioned', function (s) { var b = s.cloudGet('s3', 'kite-data').attrs; return b.publicBlocked && b.versioning; }]],
          sol: ['aws ec2 create-security-group --group-name db-sg --description db', auth('db-sg', 5432, '--source-group app-sg'), block + 'kite-data' + blockAll, 'aws s3api put-bucket-versioning --bucket kite-data --versioning-configuration Status=Enabled'] },
        speed: ['Let a server call AWS without keys|IAM role|Access key in a file|Root password|Security group', 'Keep a number of servers running|Auto Scaling group|Elastic IP|NAT gateway|Route 53', 'Managed relational database|RDS|S3|DynamoDB only|EBS', 'Standby database in another zone|--multi-az|--replica-zone|--ha-on|--backup', 'Point kubectl at an EKS cluster|aws eks update-kubeconfig|kubectl login eks|aws eks connect|eksctl use'],
        quiz: [['Role versus user?', 'A role is assumed and gives temporary credentials', 'A role has a password', 'A user is temporary', 'No difference', 'Prefer roles for services and pipelines.'],
          ['In IAM, which wins: Allow or explicit Deny?', 'Explicit Deny', 'Allow', 'The newest', 'The shortest', 'By default everything is denied.'],
          ['What does Multi-AZ give a database?', 'A standby and automatic failover', 'Faster reads by default', 'Free backups forever', 'Encryption', 'Read replicas are for read scaling.'],
          ['What does EKS manage for you?', 'The Kubernetes control plane', 'Your application code', 'Your container images', 'Your DNS names', 'You still run and secure workloads.'],
          ['Is block public access enough alone?', 'It stops public access, but IAM permissions still need care', 'Yes, nothing else matters', 'No, it does nothing', 'Only for small buckets', 'Use least privilege too.']],
        match: ['policy|A document of permissions', 'role|An identity you assume', 'trust policy|Who may assume a role', 'Auto Scaling|Adjusts the number of servers', 'RDS|Managed relational database', 'EKS|Managed Kubernetes', 'ARN|The unique name of a resource', 'Multi-AZ|A standby in another zone'],
        order: [['Give a server safe access', 'Trust, permissions, attach.', 'Create the trust policy', 'Create the role', 'Attach a minimal policy', 'Launch the server with the role']],
        bug: [['This policy is far too broad', 2, '"*" on "*" is administrator access.', '"Effect": "Allow",', '"Principal": "me",', '"Action": "*", "Resource": "*"'], ['This database is exposed', 2, 'Never open the database port to the world.', 'aws ec2 authorize-security-group-ingress', '  --group-name db-sg --protocol tcp', '  --port 5432 --cidr 0.0.0.0/0']]
      },
      {
        practice: 'Draw a highly available design for a shop, price it with the AWS Pricing Calculator, and set a budget alarm.',
        tasks: [
          { t: 'Design for failure', from: 'Architecture review', story: 'Make the shop survive a zone failure. Create: a load balancer shop-alb in subnet-a and subnet-b, an Auto Scaling group shop-asg (min 2) across both, and a Multi-AZ PostgreSQL database shop-db (db.t3.small) that is private.',
            setup: { cloud: net }, goals: [['Load balancer in two zones', function (s) { return !!s.cloudGet('elb', 'shop-alb'); }], ['At least two servers across two subnets', function (s) { var a = s.cloudGet('asg', 'shop-asg'); return !!a && a.attrs.min >= 2 && a.attrs.subnets.length >= 2; }], ['Database has a standby and is private', function (s) { var d = s.cloudGet('rds', 'shop-db'); return !!d && d.attrs.MultiAZ && !d.attrs.PubliclyAccessible; }]],
            hints: ['You have built each of these before.'],
            sol: ['aws elbv2 create-load-balancer --name shop-alb --subnets subnet-a subnet-b', 'aws autoscaling create-auto-scaling-group --auto-scaling-group-name shop-asg --min-size 2 --max-size 4 --vpc-zone-identifier "subnet-a,subnet-b"', 'aws rds create-db-instance --db-instance-identifier shop-db --db-instance-class db.t3.small --engine postgres --multi-az --no-publicly-accessible'] },
          { t: 'Cut the waste', from: 'Finance', story: 'Costs are up. Terminate the instances that are not used (i-0tmp1, i-0tmp2), and create a budget of 50 USD a month from budget.json.',
            setup: { cloud: [R('ec2', 'i-0tmp1', 'tmp1'), R('ec2', 'i-0tmp2', 'tmp2'), R('ec2', 'i-0live', 'live')] },
            goals: [['Both unused servers are gone', function (s) { return ec2(s, 'tmp1').state === 'terminated' && ec2(s, 'tmp2').state === 'terminated'; }], ['live still runs', function (s) { return ec2(s, 'live').state === 'running' && ec2(s, 'tmp1').state === 'terminated'; }], ['A 50 USD budget exists', function (s) { return s.cloudOf('budget').some(function (b) { return String(b.attrs.BudgetLimit.Amount) === '50'; }); }]],
            hints: ['budget.json needs BudgetName, BudgetType "COST", TimeUnit "MONTHLY" and BudgetLimit {Amount, Unit}.'],
            sol: ['aws ec2 terminate-instances --instance-ids i-0tmp1', 'aws ec2 terminate-instances --instance-ids i-0tmp2', { write: 'budget.json', text: '{"BudgetName":"monthly","BudgetType":"COST","TimeUnit":"MONTHLY","BudgetLimit":{"Amount":"50","Unit":"USD"}}\n' }, 'aws budgets create-budget --account-id 111122223333 --budget file://budget.json'] },
          tooBroad, publicBucket
        ],
        incidents: [sshOpen, publicBucket, unhealthy, tooBroad],
        boss: { t: 'Security and cost review', from: 'Architecture review', mins: 15, story: 'Fix all of: SSH open to the world on web-sg (remove it), public bucket kite-media (block everything), database shop-db is public and has no standby, and i-0forgotten is running for nothing (terminate).',
          setup: { cloud: [sg('web-sg', [rule(22, '0.0.0.0/0'), rule(443, '0.0.0.0/0')]), R('s3', 'kite-media', 'kite-media', { publicBlocked: false }), R('rds', 'db-shop', 'shop-db', { MultiAZ: false, PubliclyAccessible: true }), R('ec2', 'i-0forgotten', 'forgotten')] },
          goals: [['SSH closed, 443 still open', function (s) { return !openTo(s, 'web-sg', 22) && openTo(s, 'web-sg', 443); }], ['Bucket blocked', function (s) { return s.cloudGet('s3', 'kite-media').attrs.publicBlocked; }], ['Database private and Multi-AZ', function (s) { var d = s.cloudGet('rds', 'shop-db').attrs; return d.MultiAZ && !d.PubliclyAccessible; }], ['Unused server terminated', function (s) { return ec2(s, 'forgotten').state === 'terminated'; }]],
          sol: [revoke('web-sg', 22, '--cidr 0.0.0.0/0'), block + 'kite-media' + blockAll, 'aws rds modify-db-instance --db-instance-identifier shop-db --multi-az --no-publicly-accessible', 'aws ec2 terminate-instances --instance-ids i-0forgotten'] },
        speed: ['Get alerted about spend|AWS Budgets|IAM|CloudTrail|Route 53', 'See who did what|CloudTrail|CloudWatch Logs only|Budgets|Trusted Advisor only', 'Metrics and alarms|CloudWatch|CloudTrail|Config|IAM', 'Remove an inbound rule|revoke-security-group-ingress|delete-rule|deny-security-group|remove-port', 'Cheapest choice for interruptible work|Spot Instances|On-Demand|Dedicated Hosts|Reserved for a day'],
        quiz: [['How do you make an app highly available?', 'Run it in several zones with health checks and automatic replacement', 'Use one very large server', 'Back up weekly', 'Restart nightly', 'Remove single points of failure.'],
          ['RPO means?', 'How much data loss is acceptable', 'How long recovery takes', 'Requests per operation', 'Regions per organisation', 'RTO is the recovery time.'],
          ['First thing to check in a cost review?', 'Idle and oversized resources', 'The console theme', 'Number of IAM users', 'Bucket names', 'Then commitments and storage classes.'],
          ['Access key leaked in a public repository. What now?', 'Deactivate it, rotate, and check CloudTrail for misuse', 'Delete the repository only', 'Wait for an email', 'Change your username', 'Assume it was used.'],
          ['Why split accounts per environment?', 'Limits blast radius and separates permissions and cost', 'It is free storage', 'Regions require it', 'To avoid VPCs', 'AWS Organizations manages them.']],
        match: ['high availability|Keeps working when a part fails', 'RTO|Time allowed to recover', 'RPO|Data loss allowed', 'CloudWatch|Metrics, logs and alarms', 'CloudTrail|A record of API calls', 'least privilege|Only the access needed', 'right-sizing|Matching size to real use', 'single point of failure|One part that stops everything'],
        order: [['Respond to a leaked key', 'Contain, replace, investigate, prevent.', 'Deactivate the key', 'Create a replacement safely', 'Check CloudTrail', 'Remove resources you did not create', 'Move to roles']],
        bug: [['This design has a single point of failure', 1, 'One instance in one zone takes the app down with it.', 'load balancer in two zones', 'auto scaling group: min 1, one subnet', 'database Multi-AZ'], ['This will surprise you on the bill', 2, 'A forgotten large instance keeps charging.', 'aws ec2 run-instances --instance-type m5.8xlarge ...', '# quick test', '# (never terminated)']]
      }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);
