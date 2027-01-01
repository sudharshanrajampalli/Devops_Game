/* Ansible sub game: inventory, ad-hoc commands, playbooks, variables, handlers, roles and vault. */
(function (g) {
  'use strict';
  var G = g.G, is = G.is, did = G.did, seen = G.seen;
  var INV = '[web]\nweb1\nweb2\n\n[db]\ndb1\n';
  var PASS = 'kite-pass\n';
  /* setup(files, hosts): an ops folder with an inventory. */
  var S = function (files, hosts) { return { cwd: '~/ops', files: { ops: Object.assign({ 'inventory.ini': INV }, files || {}) }, ansible: { hosts: hosts || {} } }; };
  var w = function (file, text) { return { write: file, text: text }; };
  var PB = 'ansible-playbook -i inventory.ini site.yml';
  var A = function (rest) { return 'ansible ' + rest; };
  var indent = function (text, n) { return text.replace(/^(?=.)/gm, new Array(n + 1).join(' ')); };
  var task = function (name, mod, args, more) { return '- name: ' + name + '\n  ' + mod + ':\n' + indent(args, 4) + (more ? indent(more, 2) : ''); };
  var play = function (hosts, tasks, more) { return '- name: Configure ' + hosts + '\n  hosts: ' + hosts + '\n  become: true\n' + (more ? indent(more, 2) : '') + '  tasks:\n' + indent(tasks.join(''), 4); };
  var handler = function (name, svc) { return '  handlers:\n' + indent(task(name, 'service', 'name: ' + svc + '\nstate: restarted\n'), 4); };

  var NGINX = task('Install nginx', 'apt', 'name: nginx\nstate: present\n');
  var START = task('Start nginx', 'service', 'name: nginx\nstate: started\nenabled: true\n');
  var SITE = play('web', [NGINX, START]);
  var ALL = function (hosts, fn) { return function (s) { return hosts.every(function (h) { return fn(s.ahost(h)); }); }; };
  var WEB = ['web1', 'web2'], EVERY = ['web1', 'web2', 'db1'];
  var pkg = function (p) { return function (h) { return !!h.packages[p]; }; };
  var up = function (n) { return function (h) { return !!h.services[n] && h.services[n].running; }; };
  var boots = function (n) { return function (h) { return !!h.services[n] && h.services[n].enabled; }; };
  var file = function (path, re) { return function (h) { return re.test(h.files[path] === undefined ? '\u0000' : h.files[path]); }; };
  var user = function (u) { return function (h) { return !!h.users[u]; }; };
  var on = function (text, hosts, fn) { return is(text, ALL(hosts, fn)); };
  var clean = is('The last playbook run had no failures', function (s) { return !!s.ans.last && !s.ans.last.failed && !s.ans.last.check; });
  var ran = is('The playbook has run without failures', function (s) { return s.ans.runs.some(function (r) { return !r.failed && !r.check; }); });
  var installed = function (hosts) { return { packages: ['nginx'] }; };
  var both = function (conf) { return { web1: conf, web2: conf }; };
  var broken = both({ packages: ['nginx'], files: { '/etc/nginx/nginx.conf': 'servr {\n}\n' }, services: { nginx: { conf: '/etc/nginx/nginx.conf', bad: 'servr' } } });

  g.tool({
    id: 'ansible', name: 'Ansible', tagline: 'Set up many servers the same way, with one command',
    levels: [
      {
        practice: 'Install Ansible on a Linux machine, write an inventory holding localhost ansible_connection=local, and run: ansible all -i inventory.ini -m ping',
        tasks: [],
        boss: { t: 'Your first web fleet', from: 'Priya, team lead', story: 'Write site.yml so that both web servers have nginx installed, running and enabled at boot. Then run it.',
          setup: S({ 'site.yml': '' }), goals: [['nginx is installed on both web servers', ALL(WEB, pkg('nginx'))], ['nginx is running and starts at boot', ALL(WEB, function (h) { return up('nginx')(h) && boots('nginx')(h); })], ['The database server was left alone', function (s) { return !s.ahost('db1').packages.nginx; }]],
          sol: [w('site.yml', SITE), PB] },
        speed: ['The file that lists your servers|inventory|playbook|role|vault', 'The module that checks a host answers|ping|setup|debug|command', 'Playbooks are written in|YAML|JSON only|Bash|XML', 'Ansible reaches Linux servers over|SSH|FTP|HTTP|SMTP', 'The flag to become root|-b|-r|-s|-u'],
        quiz: [['What does "agentless" mean for Ansible?', 'Servers need no Ansible software running: it connects over SSH', 'It has no commands', 'It cannot use many servers', 'It needs a database', 'Only Python and SSH are needed on the server.'],
          ['What is idempotence?', 'Running it again changes nothing if the server is already right', 'It runs only once ever', 'It runs in parallel', 'It deletes and recreates', 'That is why a second run shows ok, not changed.'],
          ['What is a playbook?', 'A YAML file of plays and tasks', 'A list of IP addresses', 'A log file', 'A container image', 'Plays map groups of hosts to tasks.'],
          ['What is the control node?', 'The machine you run Ansible from', 'Every managed server', 'The database', 'The load balancer', 'Managed nodes are the ones it changes.'],
          ['What does "changed" mean in the output?', 'Ansible had to modify something on that host', 'The task failed', 'The host is down', 'The task was skipped', 'ok means already correct.']],
        match: ['inventory|The list of hosts and groups', 'module|A unit of work such as apt or copy', 'task|One call of a module', 'play|Tasks aimed at a group of hosts', 'facts|Information gathered from a host'],
        order: [['From nothing to a configured server', 'Know the hosts, check them, then describe and apply.', 'Write the inventory', 'Ping the hosts', 'Write the playbook', 'Run it with --check', 'Run it for real']],
        bug: [['This play does not run', 1, 'hosts is needed to say where to run.', '- name: Web', '  host: web', '  become: true', '  tasks:', '    - ping:']]
      },
      {
        practice: 'Write a playbook for localhost with become: true that installs htop, run it twice and compare the changed counts.',
        tasks: [],
        boss: { t: 'A configured web server', from: 'Priya, team lead', story: 'Both web servers need nginx, the page from index.html.j2 at /var/www/html/index.html, and nginx running. The page must name the server it is on.',
          setup: S({ 'index.html.j2': 'Hello from {{ inventory_hostname }}\n', 'site.yml': '' }),
          goals: [['Each page names its own server', function (s) { return WEB.every(function (h) { return s.ahost(h).files['/var/www/html/index.html'] === 'Hello from ' + h + '\n'; }); }], ['nginx is running', ALL(WEB, up('nginx'))]],
          sol: [w('site.yml', play('web', [NGINX, task('Page', 'template', 'src: index.html.j2\ndest: /var/www/html/index.html\n'), START])), PB] },
        speed: ['Makes a task run only sometimes|when|if|only|unless', 'Repeats a task over a list|loop|for|each|repeat', 'Fills variables into a file|template|copy|file|debug', 'Shows what would change|--check|--dry|--plan|--test', 'Variables for a whole group live in|group_vars/|host_list/|roles/|inventory.d/'],
        quiz: [['copy or template: which fills in variables?', 'template', 'copy', 'Both', 'Neither', 'Templates use Jinja2.'],
          ['What is the current item in a loop called?', '{{ item }}', '{{ loop }}', '{{ i }}', '{{ each }}', ''],
          ['What does --limit do?', 'Runs on only some of the hosts', 'Limits CPU use', 'Stops after one task', 'Limits output', ''],
          ['Which wins: a group variable or a -e variable?', 'The -e variable', 'The group variable', 'Neither', 'The older one', 'Extra vars have the highest priority.'],
          ['Why use a module instead of a shell command?', 'Modules know the current state and only change what is needed', 'Shell is not allowed', 'Modules are shorter', 'Shell needs no SSH', 'That gives idempotence.']],
        match: ['when|Condition on a task', 'loop|One task, many items', 'register|Keep the result of a task', 'template|A file with variables', '--check|Rehearsal without changes'],
        order: [['Change a config safely', 'Look first, then apply, then verify.', 'Edit the template', 'Run --syntax-check', 'Run --check', 'Apply the playbook', 'Verify the service']],
        bug: [['The loop does nothing useful', 4, 'Inside a loop the value is {{ item }}.', '- name: Tools', '  apt:', '  loop:', '    - git', '    name: "{{ each }}"']]
      },
      {
        practice: 'Turn your playbook into a role with ansible-galaxy init roles/web, and protect one variable file with ansible-vault.',
        tasks: [],
        boss: { t: 'Role with a secret', from: 'Security team', story: 'Create role web that installs nginx and starts it, use it from site.yml, and encrypt secrets.yml with the password in .vault_pass.',
          setup: S({ '.vault_pass': PASS, 'secrets.yml': 'api_key: abc123\n', 'site.yml': '' }),
          goals: [['The role has tasks', G.has('', 'roles/web/tasks/main.yml', /nginx/)[1]], ['site.yml uses the role', G.has('', 'site.yml', /roles:/)[1]], ['secrets.yml is encrypted', function (s) { return s.avaulted('secrets.yml'); }], ['nginx runs on both web servers', ALL(WEB, up('nginx'))]],
          sol: ['ansible-galaxy init roles/web', w('roles/web/tasks/main.yml', NGINX + START), w('site.yml', '- hosts: web\n  become: true\n  roles:\n    - web\n'), 'ansible-vault encrypt secrets.yml --vault-password-file .vault_pass', PB] },
        speed: ['Runs only when a task reports a change|handler|loop|tag|fact', 'Creates the folders of a new role|ansible-galaxy init|ansible-role new|ansible-doc init|ansible-vault init', 'Encrypts a variables file|ansible-vault|ansible-lock|ansible-crypt|ansible-secret', 'Lowest priority variables of a role|defaults/|vars/|group_vars/|-e', 'A task triggers a handler with|notify|call|trigger|after'],
        quiz: [['When does a handler run?', 'At the end of the play, only if a task that notified it changed something', 'Every time, first', 'Only when a task fails', 'Before the facts', 'So a service restarts only when needed.'],
          ['Why use roles?', 'To reuse and organise tasks, templates and defaults', 'To run faster', 'To avoid SSH', 'To encrypt files', ''],
          ['What should never be in Git as plain text?', 'Passwords and keys', 'Task names', 'Inventory group names', 'README files', 'Vault them.'],
          ['Ten tasks notify one handler. How often does it run?', 'Once', 'Ten times', 'Never', 'Twice', ''],
          ['What do tags let you do?', 'Run only chosen tasks', 'Name hosts', 'Encrypt tasks', 'Order plays', 'ansible-playbook --tags name']],
        match: ['handler|Runs after a change', 'role|Reusable bundle of tasks and files', 'vault|Encrypted secrets', 'tags|Labels to run some tasks', 'defaults|Easy to override values'],
        order: [['Build a role', 'Create the skeleton, fill it, then call it.', 'ansible-galaxy init', 'Write tasks/main.yml', 'Add defaults and templates', 'List the role in a playbook', 'Run the playbook']],
        bug: [['The restart never happens', 5, 'notify must match the handler name exactly.', '- hosts: web', '  tasks:', '    - copy:', '        src: nginx.conf', '        dest: /etc/nginx/nginx.conf', '      notify: Restart Nginx server', '  handlers:', '    - name: Restart nginx']]
      },
      {
        practice: 'Break a playbook on purpose (wrong indentation, missing become) and practise reading the error before you fix it.',
        tasks: [],
        boss: { t: 'Fleet down', from: 'On-call pager (P1)', story: 'The website is down on both web servers after a config change. Restore a working config from nginx.conf and get nginx running, with one playbook.',
          setup: S({ 'nginx.conf': 'server {\n  listen 80;\n}\n', 'site.yml': '' }, broken),
          goals: [['The config is repaired', ALL(WEB, file('/etc/nginx/nginx.conf', /^server \{/))], ['nginx runs on both web servers', ALL(WEB, up('nginx'))], clean],
          sol: [A('web -i inventory.ini -m command -a "systemctl is-active nginx" || true'), w('site.yml', play('web', [task('Good config', 'copy', 'src: nginx.conf\ndest: /etc/nginx/nginx.conf\n'), START])), PB], mins: 8 },
        speed: ['UNREACHABLE usually means a problem with|the connection|the YAML|the module name|the handler', 'FAILED with Permission denied often means a missing|become|loop|tag|notify', 'Checks YAML without running|--syntax-check|--check-yaml|--lint-only|--parse', 'Runs again on just one broken host|--limit|--only|--host-only|--one', 'Keeps going even if a task fails|ignore_errors|continue|force|skip_fail'],
        quiz: [['A play fails on one host. What happens to the others?', 'They carry on with the remaining tasks', 'Everything stops at once', 'They are rebooted', 'The playbook is deleted', ''],
          ['Best first step for UNREACHABLE?', 'Check the address in the inventory and that SSH works', 'Rewrite the playbook', 'Add become', 'Encrypt the inventory', ''],
          ['A run shows changed every time. What is likely?', 'A command or shell task that is not idempotent', 'The host is down', 'Vault is wrong', 'The inventory is empty', 'Use a proper module or changed_when.'],
          ['How do you roll back a bad config?', 'Apply the last good version from Git', 'Edit each server by hand', 'Delete the server', 'Wait', 'The playbook is the source of truth.'],
          ['What shows the planned changes safely?', '--check', '--force', '--apply', '-b', '']],
        match: ['UNREACHABLE|Cannot connect', 'FAILED|Connected, but the task broke', 'skipping|The condition was false', 'ok|Already correct', 'changed|Something was modified'],
        order: [['Handle a bad release', 'Stop the damage, then fix the cause.', 'Read the error', 'Limit to one host', 'Apply the last good config', 'Verify the service', 'Roll out to the rest']],
        bug: [['The task fails with Permission denied', 1, 'Installing packages needs root.', '- hosts: web', '  become: false', '  tasks:', '    - apt:', '        name: nginx']]
      }
    ]
  });

  var ping = [seen('You ran the ping module', 'adhoc:ping')];
  /* Beginner: inventory and ad-hoc commands, then small playbooks. */
  g.more('ansible', 0, [
    ['Meet your servers', 'Read inventory.ini to see which servers you look after.', S(), [G.read('Read the inventory', '~/ops/inventory.ini')], ['cat inventory.ini'], 'cat FILE'],
    ['Draw the groups', 'Show the inventory as a tree of groups and hosts.', S(), [seen('Ansible listed the inventory', 'inventory')], ['ansible-inventory -i inventory.ini --graph'], 'ansible-inventory ... --graph'],
    ['Is everyone there?', 'Ping every server.', S(), ping, [A('all -i inventory.ini -m ping')], 'ansible all -i inventory.ini -m ping'],
    ['Only the web servers', 'Ping just the web group.', S(), ping.concat([did('You aimed at the web group only', /^ansible web\b/)]), [A('web -i inventory.ini -m ping')], 'Use the group name instead of all.'],
    ['How long up?', 'Run the uptime command on all servers.', S(), [did('Ran uptime everywhere', /ansible all .*uptime/)], [A('all -i inventory.ini -m command -a uptime')], '-m command -a uptime'],
    ['Disk check', 'See how full the disk is on the database server.', S(), [did('Ran df -h on db1', /ansible (db|db1) .*df -h/)], [A('db -i inventory.ini -m command -a "df -h"')], 'Quote a command that has spaces.'],
    ['Install one package', 'Install htop on the web servers with one command. It needs root.', S(), [on('htop is on both web servers', WEB, pkg('htop'))], [A('web -i inventory.ini -b -m apt -a "name=htop state=present"')], '-b -m apt -a "name=htop state=present"'],
    ['Start it up', 'nginx is installed but stopped. Start it on both web servers.', S({}, both({ packages: ['nginx'], services: { nginx: { running: false } } })), [on('nginx is running', WEB, up('nginx'))], [A('web -i inventory.ini -b -m service -a "name=nginx state=started"')], '-m service -a "name=nginx state=started"'],
    ['Add a colleague', 'Create the user asha on every server.', S(), [on('asha exists everywhere', EVERY, user('asha'))], [A('all -i inventory.ini -b -m user -a "name=asha state=present"')], '-m user'],
    ['Read the manual', 'Look up what the apt module does.', S(), [seen('You read the apt documentation', 'doc:apt')], ['ansible-doc apt'], 'ansible-doc MODULE'],
    ['First playbook', 'Run the ready-made playbook site.yml.', S({ 'site.yml': SITE }), [ran, on('nginx is running', WEB, up('nginx'))], [PB], 'ansible-playbook -i inventory.ini site.yml'],
    ['Check before you change', 'Rehearse site.yml without changing anything.', S({ 'site.yml': SITE }), [seen('You did a check run', 'check'), is('Nothing was installed', function (s) { return !s.ahost('web1').packages.nginx; })], [PB + ' --check'], '--check'],
    ['Run it twice', 'Apply site.yml, then apply it again and see that nothing changes.', S({ 'site.yml': SITE }), [is('A second run changed nothing', function (s) { return s.ans.runs.length > 1 && !s.ans.last.changed && !s.ans.last.failed; })], [PB, PB], 'Run the same command twice.'],
    ['Write a task', 'Write site.yml to install git on the web servers, and run it.', S({ 'site.yml': '' }), [on('git is on both web servers', WEB, pkg('git')), ran], [w('site.yml', play('web', [task('Install git', 'apt', 'name: git\n')])), PB], 'A play needs hosts, become and tasks.'],
    ['Add the missing server', 'A new server web3 has arrived. Add it to the web group, then ping the group.', S(), [is('web3 is in the web group', function (s) { var i = s.ainventory(); return !i.error && (i.groups.web || []).indexOf('web3') >= 0; }), ping[0]], [w('inventory.ini', '[web]\nweb1\nweb2\nweb3\n\n[db]\ndb1\n'), A('web -i inventory.ini -m ping')], 'Edit inventory.ini with nano.']
  ]);

  var conf = task('Page', 'copy', 'src: index.html\ndest: /var/www/html/index.html\n');
  g.more('ansible', 1, [
    ['Copy a page', 'Put index.html on both web servers at /var/www/html/index.html.', S({ 'index.html': '<h1>Kite</h1>\n' }), [on('The page is there', WEB, file('/var/www/html/index.html', /Kite/))], [A('web -i inventory.ini -b -m copy -a "src=index.html dest=/var/www/html/index.html"')], '-m copy'],
    ['A folder for the app', 'Make the folder /opt/shop on the web servers with mode 0755.', S(), [on('/opt/shop exists', WEB, file('/opt/shop', /<dir>/))], [A('web -i inventory.ini -b -m file -a "path=/opt/shop state=directory mode=0755"')], '-m file with state=directory'],
    ['One task, many packages', 'Write a play that installs git, curl and htop on web using loop.', S({ 'site.yml': '' }), [on('All three are installed', WEB, function (h) { return h.packages.git && h.packages.curl && h.packages.htop; }), G.has('The playbook uses a loop', 'site.yml', /loop:/)], [w('site.yml', play('web', [task('Tools', 'apt', 'name: "{{ item }}"\n', 'loop:\n  - git\n  - curl\n  - htop\n')])), PB], 'name: "{{ item }}" with loop:'],
    ['A variable for the port', 'Write the template listen.j2 result to /etc/nginx/port.conf with http_port 8081. The template is ready; set the variable in the play.', S({ 'listen.j2': 'listen {{ http_port }};\n', 'site.yml': '' }), [on('port.conf says 8081', WEB, file('/etc/nginx/port.conf', /listen 8081;/))], [w('site.yml', play('web', [task('Port', 'template', 'src: listen.j2\ndest: /etc/nginx/port.conf\n')], 'vars:\n  http_port: 8081\n')), PB], 'Add vars: to the play.'],
    ['Group variables', 'Put env_name: prod in group_vars/web.yml and run site.yml.', S({ 'group_vars': { 'web.yml': '' }, 'env.j2': 'ENV={{ env_name }}\n', 'site.yml': play('web', [task('Env', 'template', 'src: env.j2\ndest: /etc/app.env\n')]) }), [on('/etc/app.env says prod', WEB, file('/etc/app.env', /ENV=prod/))], [w('group_vars/web.yml', 'env_name: prod\n'), PB], 'group_vars/<group>.yml'],
    ['Override from the command line', 'Run site.yml with version=2.5 given on the command line.', S({ 'site.yml': play('web', [task('Version', 'copy', 'content: "v={{ version }}"\ndest: /etc/version\n')], 'vars:\n  version: "1.0"\n') }), [on('/etc/version says 2.5', WEB, file('/etc/version', /v=2\.5/))], [PB + ' -e "version=2.5"'], '-e "name=value"'],
    ['Only when it is a database', 'Make a play on all hosts that installs postgresql only on db1.', S({ 'site.yml': '' }), [on('db1 has postgresql', ['db1'], pkg('postgresql')), is('The web servers do not', function (s) { return WEB.every(function (h) { return !s.ahost(h).packages.postgresql; }); }), G.has('It uses when', 'site.yml', /when:/)], [w('site.yml', play('all', [task('Database', 'apt', 'name: postgresql\n', "when: inventory_hostname in groups['db']\n")])), PB], "when: inventory_hostname in groups['db']"],
    ['One host at a time', 'Apply site.yml to web1 only.', S({ 'site.yml': SITE }), [on('web1 is done', ['web1'], up('nginx')), is('web2 is untouched', function (s) { return !s.ahost('web2').packages.nginx; })], [PB + ' --limit web1'], '--limit'],
    ['Check the syntax', 'site.yml has a broken indent. Check it, fix it, and check again.', S({ 'site.yml': '- hosts: web\n  tasks:\n  - ping:\n   name: x\n' }), [seen('The syntax check passed', 'syntax')], [PB + ' --syntax-check || true', w('site.yml', '- hosts: web\n  tasks:\n    - name: x\n      ping:\n'), PB + ' --syntax-check'], '--syntax-check names the line.'],
    ['One line in a file', 'Make sure "PermitRootLogin no" is in /etc/ssh/sshd_config on every server.', S({}, { web1: { files: { '/etc/ssh/sshd_config': 'PermitRootLogin yes\n' } } }), [on('Root login is off everywhere', EVERY, function (h) { var t = h.files['/etc/ssh/sshd_config'] || ''; return /PermitRootLogin no/.test(t) && !/PermitRootLogin yes/.test(t); })], [A('all -i inventory.ini -b -m lineinfile -a "path=/etc/ssh/sshd_config line=\'PermitRootLogin no\' regexp=^PermitRootLogin"')], 'lineinfile with regexp= replaces the old line.'],
    ['Show a variable', 'Write a play that prints the Linux distribution of each web server.', S({ 'site.yml': '' }), [G.has('It uses debug', 'site.yml', /debug:/), ran], [w('site.yml', '- hosts: web\n  tasks:\n    - debug:\n        var: ansible_distribution\n'), PB], 'debug: var: ansible_distribution'],
    ['Remove what is not needed', 'apache2 clashes with nginx. Remove it from the web servers.', S({}, both({ packages: ['apache2'] })), [on('apache2 is gone', WEB, function (h) { return !h.packages.apache2; })], [A('web -i inventory.ini -b -m apt -a "name=apache2 state=absent"')], 'state=absent'],
    ['A group of groups', 'Create a group called prod that holds web and db, then ping it.', S(), [is('prod holds all three', function (s) { var i = s.ainventory(); return !i.error && (i.groups.prod || []).length === 3; }), ping[0]], [w('inventory.ini', INV + '\n[prod:children]\nweb\ndb\n'), A('prod -i inventory.ini -m ping')], '[prod:children]'],
    ['List before you run', 'See which hosts site.yml would touch, without running it.', S({ 'site.yml': SITE }), [seen('You listed the hosts', 'listHosts'), is('Nothing was changed', function (s) { return !s.ahost('web1').packages.nginx; })], [PB + ' --list-hosts'], '--list-hosts'],
    ['Page and service together', 'Write site.yml: install nginx, copy index.html, start nginx.', S({ 'index.html': '<h1>Kite</h1>\n', 'site.yml': '' }), [on('nginx runs', WEB, up('nginx')), on('The page is there', WEB, file('/var/www/html/index.html', /Kite/))], [w('site.yml', play('web', [NGINX, conf, START])), PB], 'Three tasks, in order.']
  ]);

  var withHandler = play('web', [task('Config', 'copy', 'src: nginx.conf\ndest: /etc/nginx/nginx.conf\n', 'notify: Restart nginx\n'), START]) + handler('Restart nginx', 'nginx');
  var vaulted = function (files) { return S(Object.assign({ '.vault_pass': PASS }, files)); };
  g.more('ansible', 2, [
    ['Restart only on change', 'Add a handler named Restart nginx and notify it from the config task, then run.', S({ 'nginx.conf': 'server {\n}\n', 'site.yml': play('web', [NGINX, task('Config', 'copy', 'src: nginx.conf\ndest: /etc/nginx/nginx.conf\n'), START]) }), [G.has('The playbook has a handler', 'site.yml', /handlers:/), G.has('The config task notifies it', 'site.yml', /notify:/), ran], [w('site.yml', play('web', [NGINX, task('Config', 'copy', 'src: nginx.conf\ndest: /etc/nginx/nginx.conf\n', 'notify: Restart nginx\n'), START]) + handler('Restart nginx', 'nginx')), PB], 'notify: must match the handler name.'],
    ['Watch the handler', 'Change nginx.conf to listen on 8080 and apply it. The handler should restart nginx.', S({ 'nginx.conf': 'server {\n  listen 80;\n}\n', 'site.yml': withHandler }, both({ packages: ['nginx'], files: { '/etc/nginx/nginx.conf': 'server {\n  listen 80;\n}\n' } })), [on('The new config is in place', WEB, file('/etc/nginx/nginx.conf', /8080/)), ran], [w('nginx.conf', 'server {\n  listen 8080;\n}\n'), PB], 'Edit the file, then run the playbook.'],
    ['Tag your tasks', 'Run only the tasks tagged config.', S({ 'site.yml': play('web', [task('Install nginx', 'apt', 'name: nginx\n', 'tags: install\n'), task('Motd', 'copy', 'content: "managed"\ndest: /etc/motd\n', 'tags: config\n')]) }), [on('motd is written', WEB, file('/etc/motd', /managed/)), is('nginx was not installed', function (s) { return !s.ahost('web1').packages.nginx; })], [PB + ' --tags config'], '--tags config'],
    ['List the tasks', 'See the tasks and tags in site.yml without running it.', S({ 'site.yml': SITE }), [seen('You listed the tasks', 'listTasks')], [PB + ' --list-tasks'], '--list-tasks'],
    ['Create a role', 'Make the skeleton of a role called web.', S(), [G.exists('roles/web/tasks/main.yml exists', 'roles/web/tasks/main.yml')], ['ansible-galaxy init roles/web'], 'ansible-galaxy init roles/NAME'],
    ['Fill the role', 'Put an nginx install task in the web role and use the role from site.yml.', S({ 'site.yml': '', roles: { web: { tasks: { 'main.yml': '' } } } }), [on('nginx is installed', WEB, pkg('nginx'))], [w('roles/web/tasks/main.yml', NGINX), w('site.yml', '- hosts: web\n  become: true\n  roles:\n    - web\n'), PB], 'Role tasks are a plain list.'],
    ['Role defaults', 'The web role writes a greeting. Give it the default greeting: Hello in defaults/main.yml.', S({ 'site.yml': '- hosts: web\n  become: true\n  roles:\n    - web\n', roles: { web: { tasks: { 'main.yml': task('Greet', 'copy', 'content: "{{ greeting }}"\ndest: /etc/greeting\n') }, defaults: { 'main.yml': '' } } } }), [on('/etc/greeting says Hello', WEB, file('/etc/greeting', /Hello/))], [w('roles/web/defaults/main.yml', 'greeting: Hello\n'), PB], 'defaults/main.yml holds key: value.'],
    ['Encrypt a secret', 'Encrypt secrets.yml with the password in .vault_pass.', vaulted({ 'secrets.yml': 'db_password: s3cret\n' }), [is('secrets.yml is encrypted', function (s) { return s.avaulted('secrets.yml'); })], ['ansible-vault encrypt secrets.yml --vault-password-file .vault_pass'], 'ansible-vault encrypt FILE --vault-password-file .vault_pass'],
    ['Peek at a secret', 'Encrypt secrets.yml, then view it without decrypting the file.', vaulted({ 'secrets.yml': 'db_password: s3cret\n' }), [is('Still encrypted', function (s) { return s.avaulted('secrets.yml'); }), did('You viewed it', /^ansible-vault view/)], ['ansible-vault encrypt secrets.yml --vault-password-file .vault_pass', 'ansible-vault view secrets.yml --vault-password-file .vault_pass'], 'ansible-vault view'],
    ['Run with a secret', 'The password lives in group_vars/db.yml. Encrypt it, then run site.yml with the vault password file.', vaulted({ group_vars: { 'db.yml': 'db_password: s3cret\n' }, 'site.yml': play('db', [task('Secret', 'copy', 'content: "{{ db_password }}"\ndest: /etc/dbpass\nmode: "0600"\n')]) }), [is('group_vars/db.yml is encrypted', function (s) { return s.avaulted('group_vars/db.yml'); }), on('db1 has the password file', ['db1'], file('/etc/dbpass', /s3cret/))], ['ansible-vault encrypt group_vars/db.yml --vault-password-file .vault_pass', PB + ' --vault-password-file .vault_pass'], 'Add --vault-password-file to the run.'],
    ['Deploy user', 'Write a play that creates user deploy and the folder /opt/app on every server.', S({ 'site.yml': '' }), [on('deploy exists', EVERY, user('deploy')), on('/opt/app exists', EVERY, file('/opt/app', /<dir>/))], [w('site.yml', play('all', [task('User', 'user', 'name: deploy\n'), task('Folder', 'file', 'path: /opt/app\nstate: directory\n')])), PB], 'Use hosts: all.'],
    ['Two plays, one file', 'One playbook: nginx on web, postgresql on db.', S({ 'site.yml': '' }), [on('web has nginx', WEB, pkg('nginx')), on('db has postgresql', ['db1'], pkg('postgresql'))], [w('site.yml', play('web', [NGINX]) + play('db', [task('Database', 'apt', 'name: postgresql\n')])), PB], 'A playbook is a list of plays.'],
    ['Harden SSH', 'Write a play that turns off root login on all hosts and installs fail2ban.', S({ 'site.yml': '' }), [on('Root login is off', EVERY, file('/etc/ssh/sshd_config', /PermitRootLogin no/)), on('fail2ban is installed', EVERY, pkg('fail2ban'))], [w('site.yml', play('all', [task('SSH', 'lineinfile', 'path: /etc/ssh/sshd_config\nline: PermitRootLogin no\n'), task('Ban', 'apt', 'name: fail2ban\n')])), PB], 'lineinfile and apt.'],
    ['Start at boot', 'Make sure nginx starts again after a reboot on the web servers.', S({}, both({ packages: ['nginx'], services: { nginx: { running: true, enabled: false } } })), [on('nginx is enabled', WEB, boots('nginx'))], [A('web -i inventory.ini -b -m service -a "name=nginx enabled=yes"')], 'enabled=yes'],
    ['Gather facts', 'Collect facts from web1.', S(), [seen('Facts collected', 'adhoc:setup')], [A('web1 -i inventory.ini -m setup')], '-m setup']
  ]);

  var okSite = SITE;
  g.more('ansible', 3, [
    ['Permission denied', 'Last night’s playbook fails on both servers. Fix it and run it.', S({ 'site.yml': SITE.replace('  become: true\n', '') }), [on('nginx is installed and running', WEB, up('nginx')), clean], [PB + ' || true', w('site.yml', okSite), PB], 'Installing needs root.'],
    ['Package not found', 'The deploy fails with "No package matching". Fix the playbook.', S({ 'site.yml': SITE.replace('name: nginx\n', 'name: ngnix\n') }), [on('nginx runs', WEB, up('nginx')), clean], [PB + ' || true', w('site.yml', okSite), PB], 'Read the package name carefully.'],
    ['One server unreachable', 'web2 cannot be reached: its address in the inventory is wrong. The correct address is 10.0.0.12.', S({ 'inventory.ini': '[web]\nweb1 ansible_host=10.0.0.11\nweb2 ansible_host=10.0.0.21\n', 'site.yml': SITE }, { web2: { ip: '10.0.0.12' } }), [on('nginx runs on both', WEB, up('nginx')), clean], [PB + ' || true', w('inventory.ini', '[web]\nweb1 ansible_host=10.0.0.11\nweb2 ansible_host=10.0.0.12\n'), PB], 'Compare ansible_host.'],
    ['Broken YAML before a release', 'The release playbook will not load. Fix it and run it.', S({ 'site.yml': SITE.replace('  tasks:\n', '  tasks\n') }), [ran, on('nginx runs', WEB, up('nginx'))], [PB + ' || true', w('site.yml', okSite), PB], 'The error gives a line number.'],
    ['Misspelled module', 'The playbook says it cannot resolve a module. Fix it.', S({ 'site.yml': SITE.replace('service:', 'servise:') }), [on('nginx runs', WEB, up('nginx')), clean], [PB + ' || true', w('site.yml', okSite), PB], 'Check module names with ansible-doc -l.'],
    ['Undefined variable', 'The template fails: a variable was never set. The port should be 8080.', S({ 'listen.j2': 'listen {{ http_port }};\n', 'site.yml': play('web', [task('Port', 'template', 'src: listen.j2\ndest: /etc/nginx/port.conf\n')]) }), [on('port.conf says 8080', WEB, file('/etc/nginx/port.conf', /8080/)), clean], [PB + ' || true', PB + ' -e "http_port=8080"'], 'Give it with -e or in group_vars.'],
    ['Config that stops nginx', 'A bad config was pushed. Put back the good nginx.conf and start nginx.', S({ 'nginx.conf': 'server {\n}\n', 'site.yml': '' }, broken), [on('nginx runs', WEB, up('nginx')), clean], [w('site.yml', play('web', [task('Good config', 'copy', 'src: nginx.conf\ndest: /etc/nginx/nginx.conf\n'), START])), PB], 'Copy the good file, then start.'],
    ['Site stopped', 'Alerts: the website is down on both web servers. Find out, then fix.', S({}, both({ packages: ['nginx'], services: { nginx: { running: false, enabled: true } } })), [seen('You checked the service', 'adhoc:command'), on('nginx runs again', WEB, up('nginx'))], [A('web -i inventory.ini -m command -a "systemctl is-active nginx" || true'), A('web -i inventory.ini -b -m service -a "name=nginx state=started"')], 'Check with systemctl is-active.'],
    ['Only the broken host', 'web2 lost its page. Reapply the playbook to web2 only.', S({ 'index.html': '<h1>Kite</h1>\n', 'site.yml': play('web', [conf]) }, { web1: { files: { '/var/www/html/index.html': '<h1>Kite</h1>\n' } } }), [on('web2 has the page', ['web2'], file('/var/www/html/index.html', /Kite/)), did('You limited the run', /--limit web2/)], [PB + ' --limit web2'], '--limit web2'],
    ['Wrong group', 'The playbook installed nothing because it aims at a group that does not exist. Fix it.', S({ 'site.yml': play('webservers', [NGINX, START]) }), [on('nginx runs', WEB, up('nginx'))], [PB, w('site.yml', okSite), PB], 'Compare with the inventory.'],
    ['Lost vault password flag', 'The nightly run fails on an encrypted file. The password is in .vault_pass.', vaulted({ group_vars: { 'db.yml': '' }, 'make.sh': '', 'plain.yml': 'token: t0ken\n', 'site.yml': play('db', [task('Token', 'copy', 'content: "{{ token }}"\ndest: /etc/token\n')], 'vars: {}\n') }), [on('db1 has the token', ['db1'], file('/etc/token', /t0ken/))], ['cp plain.yml group_vars/db.yml', 'ansible-vault encrypt group_vars/db.yml --vault-password-file .vault_pass', PB + ' || true', PB + ' --vault-password-file .vault_pass'], 'Copy plain.yml to group_vars/db.yml, encrypt it, then run with the password file.'],
    ['Handler never fires', 'nginx still uses the old config after each run: the notify name is wrong. Fix it, then change the config to port 8080.', S({ 'nginx.conf': 'server {\n  listen 80;\n}\n', 'site.yml': withHandler.replace('notify: Restart nginx', 'notify: restart web') }, both({ packages: ['nginx'] })), [G.has('notify matches the handler', 'site.yml', /notify: Restart nginx/), on('New config is live', WEB, file('/etc/nginx/nginx.conf', /8080/)), clean], [w('site.yml', withHandler), w('nginx.conf', 'server {\n  listen 8080;\n}\n'), PB], 'Names must be identical.'],
    ['Emergency rollback', 'Version 2 is broken. Redeploy version 1.9 with the playbook.', S({ 'site.yml': play('web', [task('Version', 'copy', 'content: "v={{ version }}"\ndest: /etc/version\n')], 'vars:\n  version: "2.0"\n') }, both({ files: { '/etc/version': 'v=2.0' } })), [on('Version 1.9 is back', WEB, file('/etc/version', /v=1\.9/))], [PB + ' -e "version=1.9"'], 'Override the version.'],
    ['Rogue package', 'Security found apache2 running on the web servers. Stop it and remove it.', S({}, both({ packages: ['apache2'] })), [on('apache2 is removed', WEB, function (h) { return !h.packages.apache2; })], [A('web -i inventory.ini -b -m service -a "name=apache2 state=stopped"'), A('web -i inventory.ini -b -m apt -a "name=apache2 state=absent"')], 'service, then apt.'],
    ['New server at 2am', 'web3 must join the fleet now: add it to the inventory and apply site.yml to it alone.', S({ 'site.yml': SITE }), [on('web3 serves traffic', ['web3'], up('nginx')), is('The others were not touched', function (s) { return !s.ahost('web1').packages.nginx; })], [w('inventory.ini', '[web]\nweb1\nweb2\nweb3\n\n[db]\ndb1\n'), PB + ' --limit web3'], 'Add the name, then --limit.']
  ]);
})(typeof window !== 'undefined' ? window : globalThis);
