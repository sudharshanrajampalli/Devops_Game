/* Linux sub game. Beginner lives in linux-beginner.js. */
(function (g) {
  'use strict';
  var f = g.Shell.f, has = g.has;
  var appLog = '09:01 INFO start\n09:02 ERROR db timeout\n09:03 WARN slow query\n09:04 ERROR db timeout\n09:05 INFO retry ok\n09:06 ERROR disk quota\n';
  var nginxBad = 'server {\n  lisen 80;\n  root /var/www;\n}\n';
  var nginxGood = 'server {\n  listen 80;\n  root /var/www;\n}\n';
  function web(bad, active) { return { nginx: { active: active, enabled: true, port: 80, conf: '/etc/nginx/nginx.conf', bad: bad, page: '<h1>Kite shop</h1>', log: [] } }; }
  var confWrite = { write: '/etc/nginx/nginx.conf', text: nginxGood, sudo: true };

  var diskFull = {
    t: 'Disk full', from: 'Monitoring alert (P1)', story: 'devbox disk is at 95% and the app cannot write. Find what is eating the space and free it. Keep /var/log/app/audit.log.',
    setup: { system: { 'var/log/app/debug.log': f('debug...', { size: 30e9, owner: 'root' }), 'var/log/app/audit.log': f('audit\n', { owner: 'root' }) } },
    goals: [['Check disk usage', function (s) { return s.did(/^df\b/); }], ['Disk is below 50% full', function (s) { return s.diskPercent() < 50; }], ['audit.log is still there', function (s) { return s.exists('/var/log/app/audit.log'); }]],
    hints: ['df -h shows how full. du -sh /var/log/app/* shows what is big.', 'sudo truncate -s 0 empties a log without deleting it.'],
    sol: ['df -h', 'du -ah /var/log', 'sudo truncate -s 0 /var/log/app/debug.log'], mins: 6
  };
  var deadWeb = {
    t: 'The shop website is down', from: 'Support desk (P1)', story: 'Customers cannot open the shop. nginx on this server should be serving it on port 80.',
    setup: { services: web('lisen', false), system: { 'etc/nginx/nginx.conf': f(nginxBad, { owner: 'root' }) } },
    goals: [['Check the service status', function (s) { return s.seen['status:nginx']; }], ['The config passes its test', function (s) { return !has(s, '/etc/nginx/nginx.conf', /lisen/) && has(s, '/etc/nginx/nginx.conf', /listen 80/); }], ['The website answers again', function (s) { return s.active('nginx') && s.did(/^curl /); }]],
    hints: ['systemctl status nginx, then sudo nginx -t.', 'Edit with sudo nano, then sudo systemctl restart nginx.'],
    sol: ['systemctl status nginx', confWrite, 'sudo nginx -t', 'sudo systemctl restart nginx', 'curl localhost'], mins: 8
  };
  var runaway = {
    t: 'Server crawling', from: 'Priya, team lead (P2)', story: 'Everything on devbox is slow. Something is eating the CPU. Stop only that process.',
    setup: { procs: [{ pid: 811, cmd: 'postgres', cpu: 3 }, { pid: 2290, cmd: 'thumbnailer --loop', user: 'learner', cpu: 98.5, stubborn: true }, { pid: 930, cmd: 'sshd', cpu: 0 }] },
    goals: [['Look at the processes', function (s) { return s.did(/^(top|ps)\b/); }], ['The runaway process is gone', function (s) { return !s.running(/thumbnailer/); }], ['postgres and sshd still run', function (s) { return s.running(/postgres/) && s.running(/sshd/); }]],
    hints: ['top sorts by CPU.', 'If kill does nothing, kill -9 cannot be ignored.'],
    sol: ['top', 'kill 2290', 'ps aux', 'kill -9 2290'], mins: 5
  };
  var perms = {
    t: 'Deploy says Permission denied', from: 'Ravi, developer (P2)', story: 'The nightly deploy script in ~/ops stopped working after someone "tidied" permissions. Make it run. Keep the API key readable by you only.',
    setup: { cwd: '~/ops', files: { ops: { 'deploy.sh': f('#!/bin/bash\necho deployed > status.txt\n', { mode: 420 }), 'api.key': f('k-123\n', { mode: 438 }) } } },
    goals: [['deploy.sh runs', function (s) { return has(s, '~/ops/status.txt', /deployed/); }], ['api.key is mode 600', function (s) { return s.mode('~/ops/api.key') === 384; }]],
    hints: ['ls -l shows the permissions.', 'chmod u+x deploy.sh, chmod 600 api.key'],
    sol: ['ls -l', 'chmod u+x deploy.sh', './deploy.sh', 'chmod 600 api.key'], mins: 5
  };

  g.tool({
    id: 'linux', name: 'Linux', tagline: 'The operating system your servers run on',
    levels: [
      { tasks: [], boss: { t: 'placeholder', goals: [] } },
      {
        practice: 'In your Linux VM: create a script, remove its execute bit, fix it with chmod, then use grep and find on /var/log.',
        tasks: [
          { t: 'Pull the errors from a log', from: 'Ravi, developer', story: 'The app misbehaved this morning. Put every ERROR line from logs/app.log into errors.txt, and find how many there are.',
            setup: { files: { logs: { 'app.log': appLog } } },
            goals: [['errors.txt holds only the ERROR lines', function (s) { var t = s.text('~/errors.txt') || ''; return t.split('ERROR').length === 4 && !/INFO|WARN/.test(t); }], ['Count the errors', function (s) { return s.did(/^(grep -\S*c|wc -l)/); }]],
            hints: ['grep prints matching lines. > saves them.', 'grep -c counts, or pipe into wc -l.'],
            sol: ['grep ERROR logs/app.log > errors.txt', 'grep -c ERROR logs/app.log'] },
          { t: 'Which error happens most?', from: 'Priya, team lead', story: 'access.log lists one status code per request. Show how often each code appears, biggest first, and save it to summary.txt.',
            setup: { files: { 'access.log': '200\n500\n200\n404\n500\n500\n200\n500\n' } },
            goals: [['summary.txt starts with the most common code', function (s) { return has(s, '~/summary.txt', /^\s*4 500/); }]],
            hints: ['uniq -c only counts neighbours, so sort first.', 'sort access.log | uniq -c | sort -rn > summary.txt'],
            sol: ['sort access.log | uniq -c | sort -rn > summary.txt'] },
          { t: 'Make the script run', from: 'Ravi, developer', story: perms.story, setup: perms.setup, goals: perms.goals, hints: perms.hints, sol: perms.sol },
          { t: 'Clear out old backups', from: 'Priya, team lead', story: 'Files ending in .bak are scattered under ~/site. Delete them all and nothing else.',
            setup: { files: { site: { 'a.conf': 'x', 'a.conf.bak': 'x', css: { 'm.css': 'x', 'm.css.bak': 'x' }, js: { old: { 'app.js.bak': 'x' }, 'app.js': 'x' } } } },
            goals: [['No .bak files are left', function (s) { return !s.exists('~/site/a.conf.bak') && !s.exists('~/site/css/m.css.bak') && !s.exists('~/site/js/old/app.js.bak'); }], ['The real files are still there', function (s) { return s.exists('~/site/a.conf') && s.exists('~/site/css/m.css') && s.exists('~/site/js/app.js'); }]],
            hints: ['find searches every subfolder.', "find site -name '*.bak' lists them. Add -delete once the list looks right."],
            sol: ["find site -name '*.bak'", "find site -name '*.bak' -delete"] },
          { t: 'Stop the stuck report job', from: 'Meera, finance', story: 'A report job has been running since yesterday. Stop it, and leave everything else.',
            setup: { procs: [{ pid: 640, cmd: 'nginx' }, { pid: 1377, cmd: 'report-gen --month', user: 'learner', cpu: 45 }] },
            goals: [['report-gen is stopped', function (s) { return !s.running(/report-gen/); }], ['nginx still runs', function (s) { return s.running(/nginx/); }]],
            hints: ['ps aux | grep report shows its process ID.', 'kill PID'],
            sol: ['ps aux | grep report', 'kill 1377'] }
        ],
        boss: { t: 'Monday morning queue', from: 'Priya, team lead', story: '1. Save the FAILED lines of ~/jobs/nightly.log to ~/jobs/failed.txt.\n2. Make ~/jobs/rerun.sh executable and run it.\n3. Stop the process called stuck-sync.\n4. Make ~/jobs/db.pass readable and writable by you only.',
          setup: { files: { jobs: { 'nightly.log': 'job1 OK\njob2 FAILED\njob3 OK\njob4 FAILED\n', 'rerun.sh': 'echo rerun done > rerun.log\n', 'db.pass': f('s3cret\n', { mode: 436 }) } }, procs: [{ pid: 501, cmd: 'stuck-sync', user: 'learner', cpu: 60 }] },
          goals: [['failed.txt has the two FAILED lines', function (s) { return (s.text('~/jobs/failed.txt') || '').trim() === 'job2 FAILED\njob4 FAILED'; }], ['rerun.sh ran', function (s) { return has(s, '~/jobs/rerun.log', /done/); }], ['stuck-sync is stopped', function (s) { return !s.running(/stuck-sync/); }], ['db.pass is mode 600', function (s) { return s.mode('~/jobs/db.pass') === 384; }]],
          sol: ['cd jobs', 'grep FAILED nightly.log > failed.txt', 'chmod +x rerun.sh && ./rerun.sh', 'kill 501', 'chmod 600 db.pass'] },
        speed: ['Show lines containing ERROR|grep ERROR app.log|find ERROR app.log|cat ERROR app.log|ls ERROR app.log', 'Find files named *.conf under /etc|find /etc -name "*.conf"|grep "*.conf" /etc|ls -name /etc|search /etc *.conf',
          'Make a script executable|chmod +x run.sh|chown +x run.sh|chmod +r run.sh|run +x run.sh', ['Which sends one command\'s output into another?', 'a | b', 'a > b', 'a && b', 'a ; b'].join('~~'), 'Count lines in a file|wc -l f|count f|len f|ls -l f',
          'List every running process|ps aux|ls -p|proc -a|jobs --all', 'Force a process to stop|kill -9 123|stop 123|rm 123|kill -0 123', 'Change a file\'s owner|chown ravi f|chmod ravi f|owner ravi f|usermod ravi f', 'Run one command as root|sudo systemctl restart nginx|root systemctl restart nginx|su: systemctl restart nginx|admin systemctl restart nginx'],
        quiz: [['What does chmod 640 give?', 'Owner read and write, group read, others nothing', 'Everyone read and write', 'Owner all, group write', 'Owner read only', 'Read is 4, write is 2, execute is 1, for owner, group and others.'],
          ['What is the difference between > and |?', '> writes to a file, | feeds another command', '| writes to a file, > feeds a command', 'Both append to files', '| runs commands in turn only if they succeed', 'A pipe connects one program\'s output to the next one\'s input.'],
          ['What signal does plain kill send?', 'SIGTERM, which asks the process to exit', 'SIGKILL', 'SIGSTOP', 'SIGHUP', 'Try SIGTERM first so the program can clean up. SIGKILL (-9) cannot be caught.'],
          ['You see -rwxr-x--- . Who can execute the file?', 'The owner and members of the group', 'Everyone', 'Only the owner', 'Nobody', 'x appears in the owner and group triples only.'],
          ['What does execute permission on a directory allow?', 'Entering it and reaching the files inside', 'Running every file in it', 'Deleting the directory', 'Listing hidden files', 'r lists names, x lets you pass through.'],
          ['Why is uniq usually run after sort?', 'uniq only merges identical lines that are next to each other', 'sort removes blank lines uniq cannot read', 'uniq needs numbers', 'It is only a habit', 'sort puts equal lines together.']],
        match: ['process|A running program with its own ID', 'PID|The number that identifies a process', 'root|The administrator account', 'group|A set of users who can share permissions', 'pipe|Sends one command\'s output to another', 'redirect|Sends output into a file', 'daemon|A program that runs in the background', 'sudo|Runs a command with another user\'s rights'],
        order: [['Fix a script that will not run', 'Look, change, then test.', 'ls -l deploy.sh', 'chmod u+x deploy.sh', './deploy.sh', 'echo $?'], ['Stop a stuck process politely', 'Find it, ask, check, and only then force.', 'ps aux | grep job', 'kill PID', 'ps aux | grep job', 'kill -9 PID']],
        bug: [['This should count ERROR lines', 1, 'The pipe is missing: grep ERROR app.log | wc -l', 'cd /var/log/app', 'grep ERROR app.log wc -l'], ['This should lock down a private key', 1, '777 lets everyone read and change it. Use 600.', 'ls -l id_ed25519', 'chmod 777 id_ed25519', 'ls -l id_ed25519'], ['This should run the script', 2, 'The current folder is not on the PATH: use ./backup.sh', 'cd ~/ops', 'chmod +x backup.sh', 'backup.sh']]
      },
      {
        practice: 'In your VM: install nginx, stop and start it with systemctl, read its journal, create an SSH key, and add a cron job that writes the date to a file every minute.',
        tasks: [
          { t: 'Start the web server for good', from: 'Priya, team lead', story: 'The intranet server was rebooted and nginx did not come back. Start it, make sure it starts on every boot, and check the page.',
            setup: { services: { nginx: { active: false, enabled: false, port: 80, page: '<h1>Intranet</h1>' } } },
            goals: [['nginx is running', function (s) { return s.active('nginx'); }], ['nginx is enabled at boot', function (s) { return s.services.nginx.enabled; }], ['The page was checked', function (s) { return s.seen['curl:80']; }]],
            hints: ['systemctl has enable and start.', 'sudo systemctl enable --now nginx'],
            sol: ['systemctl status nginx || echo down', 'sudo systemctl enable --now nginx', 'curl localhost'] },
          { t: 'What is listening?', from: 'Security team', story: 'Security asks which program listens on port 9999 on this server. It should not be there. Find it and stop it.',
            setup: { procs: [{ pid: 700, cmd: 'sshd', port: 22 }, { pid: 3111, cmd: 'miner', port: 9999, user: 'learner', cpu: 80 }] },
            goals: [['List listening ports', function (s) { return s.did(/^ss\b/); }], ['Nothing listens on 9999', function (s) { return !s.procs.some(function (p) { return p.port === 9999; }); }]],
            hints: ['ss -tlnp shows ports and the programs on them.', 'kill the PID it shows.'],
            sol: ['ss -tlnp', 'kill 3111'] },
          { t: 'Set up key login to web1', from: 'Priya, team lead', story: 'Passwords are being turned off on web1. Create an SSH key, install it on deploy@web1, and check the server uptime over SSH.',
            setup: { hosts: { web1: { run: { uptime: ' 09:00 up 40 days, load average: 0.10' } } } },
            goals: [['A key pair exists', function (s) { return s.exists('~/.ssh/id_ed25519.pub'); }], ['The key is installed on web1', function (s) { return s.hosts.web1.key; }], ['uptime was read over SSH', function (s) { return s.did(/^ssh deploy@web1 uptime/); }]],
            hints: ['ssh-keygen -t ed25519 makes a key.', 'ssh-copy-id deploy@web1, then ssh deploy@web1 uptime'],
            sol: ['ssh-keygen -t ed25519', 'ssh-copy-id deploy@web1', 'ssh deploy@web1 uptime'] },
          { t: 'Automate the backup', from: 'Ravi, developer', story: 'Write ~/backup.sh that copies ~/data to ~/data-backup. Make it executable, run it once, and schedule it for 02:00 every day.',
            setup: { files: { data: { 'orders.csv': '1,apple\n' } } },
            goals: [['The backup exists', function (s) { return s.exists('~/data-backup/orders.csv'); }], ['backup.sh is executable', function (s) { return !!(s.mode('~/backup.sh') & 64); }], ['cron runs it at 02:00 daily', function (s) { return s.cron().some(function (l) { return /^0 2 \* \* \* .*backup\.sh/.test(l.trim()); }); }]],
            hints: ['A cron line is: minute hour day month weekday command.', 'crontab -e opens your schedule. 02:00 daily is 0 2 * * *'],
            sol: [{ write: 'backup.sh', text: '#!/bin/bash\ncp -r /home/learner/data /home/learner/data-backup\n' }, 'chmod +x backup.sh', './backup.sh', 'echo "0 2 * * * /home/learner/backup.sh" > cronfile', 'crontab cronfile'] },
          { t: 'Where did the space go?', from: 'Monitoring alert (P3)', story: '/var/log is larger than usual. Find the biggest file in it and write its full path into ~/answer.txt.',
            setup: { system: { 'var/log/syslog': f('x', { size: 4e6 }), 'var/log/app/access.log': f('x', { size: 9e6 }), 'var/log/db/slow.log': f('x', { size: 2.5e9 }) } },
            goals: [['Measure sizes', function (s) { return s.did(/^(du|find|ls)\b/); }], ['answer.txt names the biggest file', function (s) { return has(s, '~/answer.txt', /^\/var\/log\/db\/slow\.log\s*$/); }]],
            hints: ['du -ah /var/log lists sizes.', 'find /var/log -size +1G also works.'],
            sol: ['du -ah /var/log', 'echo /var/log/db/slow.log > answer.txt'] }
        ],
        boss: { t: 'Harden the new server', from: 'Security team', story: 'Before this server goes live:\n1. nginx must run and start at boot.\n2. /etc/app/secret.env must be mode 600.\n3. Stop whatever listens on port 23 (telnet).\n4. Schedule /usr/local/bin/audit.sh every Monday at 06:00 in your crontab.',
          setup: { services: { nginx: { active: false, enabled: false, port: 80 } }, procs: [{ pid: 90, cmd: 'telnetd', port: 23 }], system: { 'etc/app/secret.env': f('KEY=1\n', { owner: 'root' }), 'usr/local/bin/audit.sh': f('echo audit\n', { mode: 493 }) } },
          goals: [['nginx runs and is enabled', function (s) { return s.active('nginx') && s.services.nginx.enabled; }], ['secret.env is mode 600', function (s) { return s.mode('/etc/app/secret.env') === 384; }], ['Port 23 is closed', function (s) { return !s.procs.some(function (p) { return p.port === 23; }); }], ['audit.sh runs Mondays at 06:00', function (s) { return s.cron().some(function (l) { return /^0 6 \* \* (1|mon|MON) \/usr\/local\/bin\/audit\.sh/.test(l.trim()); }); }]],
          sol: ['sudo systemctl enable --now nginx', 'sudo chmod 600 /etc/app/secret.env', 'ss -tlnp', 'sudo kill 90', 'echo "0 6 * * 1 /usr/local/bin/audit.sh" > c', 'crontab c'] },
        speed: ['Show the status of a service|systemctl status nginx|service? nginx|ps nginx.service|journalctl status nginx', 'Read the logs of one service|journalctl -u nginx|systemctl logs nginx|cat nginx.service|dmesg -u nginx',
          'Start a service at every boot|systemctl enable nginx|systemctl start nginx|systemctl boot nginx|chkboot nginx on', 'Show free disk space|df -h|du -h|free -h|ls -h', 'Show the size of a folder|du -sh /var/log|df -sh /var/log|wc -h /var/log|size /var/log',
          'Show free memory|free -h|df -m|du -m|memstat -h', 'Show listening TCP ports|ss -tlnp|ip ports|ping -l|curl -l', 'Edit your scheduled jobs|crontab -e|cron -e|systemctl edit cron|at -e', 'Make a modern SSH key|ssh-keygen -t ed25519|ssh --newkey|ssh-add -t rsa|keygen ssh'],
        quiz: [['systemctl start versus enable?', 'start runs it now, enable makes it start at boot', 'enable runs it now, start at boot', 'They are identical', 'enable installs the package', 'Use enable --now to do both.'],
          ['What does the cron line 30 2 * * 0 mean?', '02:30 every Sunday', '30 minutes past every 2 hours', '2 March at midnight', 'Every 30 seconds', 'The fields are minute, hour, day of month, month, weekday.'],
          ['Which file stays on your own machine when using SSH keys?', 'The private key', 'The public key', 'authorized_keys of the server', 'Neither', 'You copy the public key to servers and never share the private one.'],
          ['df shows a full disk but du finds little. A likely cause?', 'A deleted file is still held open by a process', 'du cannot read text files', 'The disk label is wrong', 'Too much free memory', 'The space returns when the process closes the file or restarts.'],
          ['What does exit status 0 mean?', 'The command succeeded', 'The command failed', 'No output was produced', 'The command is still running', 'Scripts use this to decide what happens next.'],
          ['Why add set -e to a deploy script?', 'So it stops at the first failing command', 'To print each command', 'To run as root', 'To run in the background', 'Carrying on after a failed step can make things worse.']],
        match: ['systemd|Starts and supervises services', 'journal|Where systemd keeps service logs', 'port|A numbered door a program listens on', 'cron|Runs commands on a schedule', 'SSH|Encrypted remote login', 'shebang|First line naming a script\'s interpreter', 'localhost|This same machine', 'mount point|The folder where a disk appears'],
        order: [['Set up key login', 'Make, install, test, then turn passwords off.', 'ssh-keygen -t ed25519', 'ssh-copy-id deploy@web1', 'ssh deploy@web1', 'Disable password login on the server'], ['Investigate a failed service', 'Status, logs, fix, restart, verify.', 'systemctl status nginx', 'journalctl -u nginx', 'Fix the cause', 'sudo systemctl restart nginx', 'curl localhost']],
        bug: [['This cron job should run daily at 03:00', 0, '* 3 runs every minute from 03:00 to 03:59. Use 0 3.', '* 3 * * * /opt/backup.sh', 'MAILTO=ops@example.com'], ['This script should stop if the copy fails', 1, 'set +e turns stopping off. Use set -e.', '#!/bin/bash', 'set +e', 'cp -r data /mnt/backup', 'rm -r data'], ['This should restart the web server', 1, 'Managing system services needs sudo.', 'sudo nginx -t', 'systemctl restart nginx', 'curl localhost']]
      },
      {
        practice: 'In a throwaway VM: fill a disk with fallocate, break an nginx config, start a busy loop with "yes > /dev/null", then diagnose and fix each one against a timer.',
        tasks: [diskFull, deadWeb, runaway, perms],
        incidents: [diskFull, deadWeb, runaway, perms],
        boss: { t: 'Friday 5pm outage', from: 'On-call pager (P1)', mins: 12, story: 'The shop is down, the disk is nearly full and the server is slow, all at once. Restore the site, get the disk under 50% and remove the runaway process. Do not touch postgres.',
          setup: { services: web('lisen', false), procs: [{ pid: 811, cmd: 'postgres', cpu: 2 }, { pid: 4410, cmd: 'logspammer', cpu: 99, stubborn: true }], system: { 'etc/nginx/nginx.conf': f(nginxBad, { owner: 'root' }), 'var/log/nginx/error.log': f('spam', { size: 30e9, owner: 'root' }) } },
          goals: [['The website answers', function (s) { return s.active('nginx') && s.seen['curl:80']; }], ['Disk is below 50%', function (s) { return s.diskPercent() < 50; }], ['logspammer is gone', function (s) { return !s.running(/logspammer/); }], ['postgres still runs', function (s) { return s.running(/postgres/); }]],
          sol: ['top', 'sudo kill -9 4410', 'df -h', 'sudo truncate -s 0 /var/log/nginx/error.log', confWrite, 'sudo nginx -t', 'sudo systemctl restart nginx', 'curl localhost'] },
        speed: ['Watch CPU use by process|top|df|free|du', 'See recent errors of a failed unit|journalctl -xeu app|systemctl errors app|cat /proc/app|ps -e app', 'Empty a huge log but keep the file|truncate -s 0 app.log|rm app.log|mv app.log /dev|touch app.log',
          'Test an nginx config|nginx -t|nginx --start|systemctl test nginx|nginx -x', 'Follow a log as it grows|tail -f app.log|head -f app.log|cat -f app.log|less -x app.log', 'Find files over 1 GB|find / -size +1G|ls -size 1G|du -over 1G|df +1G', 'Check load averages|uptime|loadavg -s|ps load|free -l'],
        quiz: [['First step when you are paged for an outage?', 'Confirm the symptom and its impact', 'Reboot the server', 'Delete the logs', 'Redeploy the last version at once', 'Know what is broken before you change anything.'],
          ['Why not reboot straight away?', 'You may lose evidence and the cause will return', 'Linux cannot be rebooted', 'It always corrupts disks', 'It is against SSH rules', 'Capture logs and state first when you can.'],
          ['Load average is 8 on a 2-core machine. What does it suggest?', 'More work is waiting than the CPUs can handle', 'The disk is 8% full', 'Eight users are logged in', 'All is normal', 'Compare load with the number of cores.'],
          ['A process ignores kill. Next step?', 'kill -9, knowing it cannot clean up', 'Run kill again 100 times', 'Delete its binary', 'Fill the disk', 'SIGKILL cannot be handled or ignored.'],
          ['What belongs in a post-incident note?', 'Timeline, cause, fix and prevention', 'Who to blame', 'Only the final command', 'Nothing if it is fixed', 'Blameless notes stop repeats.'],
          ['How do you stop logs filling the disk again?', 'Set up log rotation and a disk alert', 'Delete logs by hand weekly', 'Turn logging off', 'Buy a new server every month', 'logrotate caps size and age.']],
        match: ['runbook|Written steps for handling a known problem', 'log rotation|Archiving and deleting old logs automatically', 'load average|How much work is waiting to run', 'inode|A file\'s record on disk', 'OOM killer|Kernel action that kills a process when memory runs out', 'SIGTERM|A polite request to exit', 'SIGKILL|A stop that cannot be ignored', 'root cause|The underlying reason a failure happened'],
        order: [['Handle a full disk', 'Measure, find, act safely, verify, prevent.', 'df -h', 'du -sh /var/*', 'truncate -s 0 the runaway log', 'df -h again', 'Add log rotation'], ['Run an incident', 'Acknowledge, assess, mitigate, then learn.', 'Acknowledge the alert', 'Confirm the impact', 'Restore service', 'Find the root cause', 'Write the post-mortem']],
        bug: [['This should free space without breaking the logger', 1, 'rm on a file the app holds open may not free the space. Truncate it.', 'du -sh /var/log/app', 'sudo rm /var/log/app/live.log', 'df -h'], ['This nginx config will not start', 1, 'The directive is spelled listen.', 'server {', '  lisen 80;', '  root /var/www;', '}']]
      }
    ]
  });
  var t = g.TOOLS[g.TOOLS.length - 1];
  var b = g.LINUX_BEGINNER;
  b.incidents = [];
  t.levels[0] = b;
})(typeof window !== 'undefined' ? window : globalThis);
