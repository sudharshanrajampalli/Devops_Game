(function (g) {
  'use strict';
  var G = g.G, f = g.Shell.f;
  var files = function (o) { return { files: o }; };
  var log = '10:00 INFO boot\n10:01 ERROR payment timeout\n10:02 WARN retry\n10:03 ERROR payment timeout\n10:04 INFO ok\n10:05 ERROR login failed\n';

  g.more('linux', 0, [
    ['Who am I?', 'Check which user you are, which groups you belong to and the name of this machine.', null,
      [G.did('Print your user name', /^whoami/), G.did('Print your groups or ID', /^(id|groups)/), G.did('Print the machine name', /^hostname/)], ['whoami', 'id', 'hostname'], 'whoami, id and hostname.'],
    ['Make the folders', 'Create the folder path reports/2026/december in one command.', null,
      [G.exists('reports/2026/december exists', '~/reports/2026/december')], ['mkdir -p reports/2026/december'], 'mkdir has an option that creates parents.'],
    ['Create empty files', 'The new service needs three empty files: app.log, app.pid and app.lock.', null,
      [G.exists('app.log', '~/app.log'), G.exists('app.pid', '~/app.pid'), G.exists('app.lock', '~/app.lock')], ['touch app.log app.pid app.lock'], 'touch accepts several names.'],
    ['Rename a file', 'draft.txt is finished. Rename it to final.txt.', files({ 'draft.txt': 'done\n' }),
      [G.exists('final.txt exists', '~/final.txt'), G.gone('draft.txt is gone', '~/draft.txt')], ['mv draft.txt final.txt'], 'Renaming is moving.'],
    ['Copy a whole folder', 'Make a copy of the config folder called config.backup.', files({ config: { 'app.conf': 'a=1\n', 'db.conf': 'b=2\n' } }),
      [G.exists('The copy has both files', '~/config.backup/db.conf'), G.exists('The original is still there', '~/config.backup/app.conf')], ['cp -r config config.backup'], 'Folders need cp -r.'],
    ['First and last lines', 'Show only the first 2 lines and then only the last 2 lines of server.log.', files({ 'server.log': log }),
      [G.did('Show the first 2 lines', /^head (-n ?2|-2) server\.log/), G.did('Show the last 2 lines', /^tail (-n ?2|-2) server\.log/)], ['head -n 2 server.log', 'tail -n 2 server.log'], 'head and tail take -n.'],
    ['Write and add to a note', 'Create todo.txt with the line "patch server", then add a second line "check backup" without losing the first.', null,
      [G.has('Both lines are in todo.txt, in order', '~/todo.txt', /^patch server\ncheck backup/)], ['echo "patch server" > todo.txt', 'echo "check backup" >> todo.txt'], '> overwrites, >> appends.']
  ]);

  g.more('linux', 1, [
    ['Count the lines', 'Write the number of lines in users.csv into count.txt.', files({ 'users.csv': 'asha\nben\nchen\ndev\nela\n' }),
      [G.has('count.txt says 5', '~/count.txt', /^\s*5\b/)], ['wc -l users.csv > count.txt'], 'wc -l counts lines.'],
    ['Case does not matter', 'Save every line mentioning "timeout", in any letter case, from app.log to timeouts.txt.', files({ 'app.log': 'Timeout on db\nok\nTIMEOUT on api\nslow\ntimeout on cache\n' }),
      [G.is('timeouts.txt has the three lines', function (s) { return (s.text('~/timeouts.txt') || '').trim().split('\n').length === 3 && /TIMEOUT/.test(s.text('~/timeouts.txt')); })], ['grep -i timeout app.log > timeouts.txt'], 'grep -i ignores case.'],
    ['Remove the noise', 'Save app.log without its DEBUG lines into clean.log.', files({ 'app.log': 'DEBUG a\nINFO start\nDEBUG b\nERROR bad\n' }),
      [G.has('clean.log keeps the INFO and ERROR lines', '~/clean.log', /^INFO start\nERROR bad\n?$/)], ['grep -v DEBUG app.log > clean.log'], 'grep -v inverts the match.'],
    ['Find the big file', 'Something under data/ is larger than 1 GB. Find it and delete only that file.', files({ data: { 'a.csv': 'x', old: { 'dump.sql': f('x', { size: 2e9 }) } } }),
      [G.gone('The big dump is gone', '~/data/old/dump.sql'), G.is('a.csv is kept', function (s) { return s.exists('~/data/a.csv') && !s.exists('~/data/old/dump.sql'); })], ['find data -size +1G', 'rm data/old/dump.sql'], 'find has a -size test.'],
    ['Search the whole project', 'An old host name db-old is still used somewhere under app/. List the files that mention it, then fix app/conf/db.ini to say db-new.', files({ app: { 'main.py': 'import db\n', conf: { 'db.ini': 'host=db-old\n' } } }),
      [G.did('Search all files', /^grep -\S*r\S* db-old/), G.has('db.ini points to db-new', '~/app/conf/db.ini', /host=db-new/)], ['grep -r db-old app', { write: 'app/conf/db.ini', text: 'host=db-new\n' }], 'grep -r searches folders; nano edits.'],
    ['Unique visitors', 'ips.txt has one IP per request. Save each address once into unique.txt.', files({ 'ips.txt': '10.0.0.2\n10.0.0.1\n10.0.0.2\n10.0.0.3\n10.0.0.1\n' }),
      [G.has('unique.txt has three addresses, no repeats', '~/unique.txt', /^10\.0\.0\.1\n10\.0\.0\.2\n10\.0\.0\.3\n?$/)], ['sort ips.txt | uniq > unique.txt'], 'sort first, then uniq.'],
    ['Give it an alias of a number', 'notes.txt must be readable and writable by you, readable by your group, and closed to everyone else.', files({ 'notes.txt': f('x\n', { mode: 511 }) }),
      [G.mode('Mode is 640', '~/notes.txt', '640')], ['chmod 640 notes.txt'], 'Read 4, write 2, execute 1.'],
    ['Folder for the team only', 'Create the folder secrets so that only you can open it.', null,
      [G.mode('secrets is mode 700', '~/secrets', '700')], ['mkdir secrets', 'chmod 700 secrets'], 'A folder needs x to be entered.'],
    ['Read a root file', 'You need to see /etc/app/token, which only root may read. Read it the right way.', { system: { 'etc/app/token': f('abc123\n', { owner: 'root', mode: 384 }) } },
      [G.read('The token was read', '/etc/app/token')], ['sudo cat /etc/app/token'], 'sudo runs one command as root.'],
    ['Stop the busy worker', 'A test worker called crunch is using the CPU. Find its ID and stop it.', { procs: [{ pid: 3021, cmd: 'crunch --test', user: 'learner', cpu: 88 }, { pid: 700, cmd: 'sshd' }] },
      [G.is('crunch is stopped', function (s) { return !s.running(/crunch/); }), G.is('sshd still runs', function (s) { return s.running(/sshd/) && !s.running(/crunch/); })], ['ps aux | grep crunch', 'kill 3021'], 'ps aux, then kill.']
  ]);

  var svc = function (name, extra) { var o = {}; o[name] = Object.assign({ active: false, enabled: false, log: [] }, extra || {}); return o; };
  g.more('linux', 2, [
    ['Start the queue', 'The redis service is stopped. Start it and check its status.', { services: svc('redis', { port: 6379 }) },
      [G.is('redis is running', function (s) { return s.active('redis'); }), G.seen('Status was checked', 'status:redis')], ['sudo systemctl start redis', 'systemctl status redis'], 'systemctl needs sudo to start things.'],
    ['Survive a reboot', 'api runs now but would not come back after a reboot. Enable it.', { services: svc('api', { active: true }) },
      [G.is('api is enabled and running', function (s) { return s.services.api.enabled && s.active('api'); })], ['sudo systemctl enable api', 'systemctl status api'], 'Start and enable are different.'],
    ['Switch off the old service', 'The old ftp service must not run, now or after a reboot.', { services: svc('vsftpd', { active: true, enabled: true, port: 21 }) },
      [G.is('vsftpd is stopped', function (s) { return !s.active('vsftpd'); }), G.is('vsftpd is disabled', function (s) { return !s.services.vsftpd.enabled; })], ['sudo systemctl disable --now vsftpd'], 'disable --now does both.'],
    ['Read the journal', 'The billing service failed last night. Read its log and write the missing file name into cause.txt.', { services: svc('billing', { failed: true, log: ['Dec 29 01:00 billing: cannot open /etc/billing/rates.json: No such file'] }) },
      [G.seen('Read the billing journal', 'journal:billing'), G.has('cause.txt names rates.json', '~/cause.txt', /rates\.json/)], ['journalctl -u billing', 'echo rates.json > cause.txt'], 'journalctl -u NAME'],
    ['How much room is left?', 'Check the disk and memory of this server and save the disk report to disk.txt.', null,
      [G.has('disk.txt holds the df report', '~/disk.txt', /Filesystem/), G.did('Check memory', /^free/)], ['df -h > disk.txt', 'free -h'], 'df and free.'],
    ['Load check', 'Before a release, record the uptime and load into health.txt and list processes by CPU.', { procs: [{ pid: 1, cmd: 'systemd' }, { pid: 90, cmd: 'java -jar app.jar', cpu: 35 }] },
      [G.has('health.txt has the load average', '~/health.txt', /load average/), G.did('Looked at the processes', /^(top|ps)\b/)], ['uptime > health.txt', 'top'], 'uptime and top.'],
    ['Who owns port 8080?', 'The new app cannot start because port 8080 is taken. Find the process and stop it.', { procs: [{ pid: 4410, cmd: 'oldapp', user: 'learner', port: 8080 }, { pid: 90, cmd: 'sshd', port: 22 }] },
      [G.did('Listed the listening ports', /^ss\b/), G.is('Port 8080 is free', function (s) { return !s.running(/oldapp/) && s.running(/sshd/); })], ['ss -tlnp', 'kill 4410'], 'ss -tlnp shows ports and process IDs.'],
    ['Where is this server?', 'Write this server\'s IP address into ip.txt and check that web1 is reachable.', { hosts: { web1: { ports: [80] } } },
      [G.has('ip.txt has the address', '~/ip.txt', /10\.0\.1\.15/), G.did('Pinged web1', /^ping .*web1/)], ['ip addr > ip.txt', 'ping -c 3 web1'], 'ip addr and ping.'],
    ['Check web1 from here', 'Confirm that the site on web1 answers over HTTP.', { hosts: { web1: { ports: [80] } } },
      [G.did('Requested the page from web1', /^curl .*web1/)], ['curl http://web1'], 'curl prints the page.'],
    ['Script a health report', 'Write check.sh that runs uptime and df -h, make it executable, and run it into report.txt.', null,
      [G.mode('check.sh is mode 755', '~/check.sh', '755'), G.has('report.txt holds both outputs', '~/report.txt', /load average[\s\S]*Filesystem/)], [{ write: 'check.sh', text: '#!/bin/bash\nuptime\ndf -h\n' }, 'chmod 755 check.sh', './check.sh > report.txt'], 'A script is just commands in a file.']
  ]);

  var confSetup = function (name, bad, good) {
    var sys = {}; sys['etc/' + name + '/' + name + '.conf'] = f(bad, { owner: 'root' });
    return { services: svc(name, { failed: true, port: 7000, conf: '/etc/' + name + '/' + name + '.conf', bad: good }), system: sys };
  };
  var fixService = function (title, story, name, badWord, goodWord) {
    var path = '/etc/' + name + '/' + name + '.conf';
    return [title, story, confSetup(name, 'port 7000\n' + badWord + ' on\n', badWord),
      [G.is('The config no longer has the typo', function (s) { return (s.text(path) || '').indexOf(badWord) < 0 && (s.text(path) || '').indexOf(goodWord) >= 0; }), G.is(name + ' is running', function (s) { return s.active(name); })],
      ['systemctl status ' + name + ' || journalctl -u ' + name, { write: path, text: 'port 7000\n' + goodWord + ' on\n', sudo: true }, 'sudo systemctl restart ' + name], 'Read why it failed, fix the file with sudo, restart.'];
  };
  var full = function (title, story, path) {
    var sys = {}; sys[path] = f('...', { size: 30e9, owner: 'root' });
    return [title, story, { system: sys }, [G.is('Disk is below 50% full', function (s) { return s.diskPercent() < 50; }), G.is('The file still exists', function (s) { return s.exists('/' + path) && s.diskPercent() < 50; })],
      ['df -h', 'sudo truncate -s 0 /' + path], 'Empty a live log, do not delete it.'];
  };
  g.more('linux', 3, [
    fixService('Cache will not start', 'The cache service is down and checkout is slow. Bring it back.', 'cache', 'daemonise', 'daemonize'),
    fixService('Mail service is down', 'Password reset emails are not going out. Fix the mail service.', 'mailer', 'recieve', 'receive'),
    fixService('Proxy failed after a change', 'Someone edited the proxy config and it no longer starts.', 'proxy', 'timout', 'timeout'),
    full('Disk full again', 'The database host is out of space. A log is huge.', 'var/log/db/query.log'),
    full('Uploads are failing', 'Users cannot upload: no space left on device.', 'var/log/nginx/access.log'),
    ['A forbidden page', 'nginx returns 403 for the status page: the file is not readable by it. Make the page readable by everyone, but writable only by its owner (root).', { system: { 'var/www/status.html': f('ok\n', { owner: 'root', mode: 384 }) } },
      [G.mode('status.html is mode 644', '/var/www/status.html', '644')], ['ls -l /var/www', 'sudo chmod 644 /var/www/status.html'], 'It is owned by root, so you need sudo.'],
    ['Wrong owner', 'The app runs as appuser but cannot write its data file, which root owns. Give the file to appuser.', { system: { 'var/lib/app/data.db': f('d\n', { owner: 'root', mode: 420 }) } },
      [G.is('data.db belongs to appuser', function (s) { return s.node('/var/lib/app/data.db').owner === 'appuser'; })], ['ls -l /var/lib/app', 'sudo chown appuser:appuser /var/lib/app/data.db'], 'chown user:group'],
    ['Two miners', 'The server is slow. Two unknown processes named xmr are eating the CPU. Stop both, keep the rest.', { procs: [{ pid: 3001, cmd: 'xmr', cpu: 95, stubborn: true }, { pid: 3002, cmd: 'xmr', cpu: 93, stubborn: true }, { pid: 800, cmd: 'postgres', cpu: 4 }] },
      [G.is('No xmr process is left', function (s) { return !s.running(/xmr/); }), G.is('postgres still runs', function (s) { return s.running(/postgres/) && !s.running(/xmr/); })], ['top', 'sudo kill -9 3001 3002'], 'They run as root and ignore a polite kill.'],
    ['Key left open', 'An audit found a private key readable by everyone. Close it.', files({ keys: { 'deploy.pem': f('KEY\n', { mode: 420 }), 'deploy.pub': f('PUB\n', { mode: 420 }) } }),
      [G.mode('deploy.pem is readable by you only', '~/keys/deploy.pem', '600')], ['ls -l keys', 'chmod 600 keys/deploy.pem'], 'Private keys are 600 or stricter.'],
    ['The port is busy', 'The shop service fails with "Address already in use". Free the port and start it.', { services: svc('shop', { failed: true, port: 3000 }), procs: [{ pid: 555, cmd: 'leftover-dev-server', user: 'learner', port: 3000 }] },
      [G.is('shop is running', function (s) { return s.active('shop'); }), G.is('The leftover process is gone', function (s) { return !s.running(/leftover/); })], ['ss -tlnp', 'kill 555', 'sudo systemctl start shop'], 'ss shows who holds the port.'],
    ['Evidence before restart', 'payments is misbehaving. Save its journal to evidence.log, then restart it.', { services: svc('payments', { active: true, enabled: true, log: ['ERROR pool exhausted'] }) },
      [G.has('evidence.log holds the error', '~/evidence.log', /pool exhausted/), G.did('Restarted payments', /^systemctl restart payments/)], ['journalctl -u payments > evidence.log', 'sudo systemctl restart payments'], 'Collect first, restart second.']
  ]);
})(typeof window !== 'undefined' ? window : globalThis);
