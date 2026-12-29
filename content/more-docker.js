(function (g) {
  'use strict';
  var G = g.G;
  var w = function (name, text) { return { write: name, text: text }; };
  var ran = function (cmds) { return { run: cmds }; };
  var up = function (name, img) { return [name + ' is running' + (img ? ' from ' + img : ''), function (s) { var c = s.dc(name); return !!c && c.up && (!img || c.image === img); }]; };
  var stopped = function (name) { return [name + ' is stopped', function (s) { var c = s.dc(name); return !!c && !c.up; }]; };
  var gone = function (name) { return [name + ' is removed', function (s) { return !s.dc(name); }]; };
  var img = function (text, ref, test) { return [text, function (s) { var i = s.dimage(ref); return !!i && (!test || test(i)); }]; };
  var app = function (df, extra) { return { cwd: '~/app', files: { app: Object.assign({ Dockerfile: df, 'package.json': '{}\n', 'server.js': 'listen(3000)\n' }, extra || {}) } }; };
  var build = function (tag) { return 'docker build -t ' + tag + ' .'; };
  var small = 'FROM node:22-alpine\nWORKDIR /app\nCOPY . .\nCMD ["node","server.js"]\n';
  var compose = function (text) { return { cwd: '~/stack', files: { stack: { 'compose.yaml': text } } }; };

  g.more('docker', 0, [
    ['Download an image', 'Pull the redis:7 image so it is ready.', null, [img('redis:7 is local', 'redis:7')], ['docker pull redis:7', 'docker images'], 'docker pull'],
    ['What do I have?', 'List the images on this machine.', ran(['docker pull alpine', 'docker pull redis:7']), [G.did('Listed images', /^docker (images|image ls)/)], ['docker images'], 'docker images'],
    ['Start a cache', 'Run redis:7 in the background with the name cache.', null, [up('cache', 'redis:7')], ['docker run -d --name cache redis:7', 'docker ps'], '-d and --name'],
    ['Stop it', 'Stop the running container web.', ran(['docker run -d --name web nginx']), [stopped('web')], ['docker stop web'], 'docker stop'],
    ['Start it again', 'web was stopped last night. Start the same container again.', ran(['docker run -d --name web nginx', 'docker stop web']), [up('web')], ['docker ps -a', 'docker start web'], 'docker start, not run.'],
    ['Show all containers', 'Find the stopped containers too.', ran(['docker run -d --name old nginx', 'docker stop old']), [G.did('Listed all containers', /^docker (ps|container ls) (-a|--all)/)], ['docker ps -a'], 'ps -a'],
    ['Read the logs', 'Read the logs of the container site.', ran(['docker run -d --name site nginx']), [G.seen('Read the logs of site', 'logs:site')], ['docker logs site'], 'docker logs'],
    ['Remove one', 'Delete the stopped container old.', ran(['docker run -d --name old nginx', 'docker stop old']), [gone('old')], ['docker rm old'], 'docker rm'],
    ['Force remove', 'The container stuck must go now, in one command.', ran(['docker run -d --name stuck redis:7']), [gone('stuck')], ['docker rm -f stuck'], 'rm -f'],
    ['Another port', 'Run nginx as blog on port 9000 of your machine and request the page.', null, [up('blog'), G.seen('Port 9000 answered', 'curl:9000')], ['docker run -d --name blog -p 9000:80 nginx', 'curl localhost:9000'], 'HOST:CONTAINER'],
    ['Delete an image', 'alpine is no longer needed. Remove the image.', ran(['docker pull alpine']), [G.is('alpine is gone', function (s) { return !s.dimage('alpine'); })], ['docker rmi alpine'], 'docker rmi'],
    ['Look inside', 'Ask the running container api which user it runs as.', ran(['docker run -d --name api nginx']), [G.did('Ran whoami inside', /^docker exec .*api whoami/)], ['docker exec api whoami'], 'docker exec']
  ]);

  g.more('docker', 1, [
    ['Pass configuration', 'Run postgres:16 as db with the password devonly.', null, [up('db', 'postgres:16')], ['docker run -d --name db -e POSTGRES_PASSWORD=devonly postgres:16'], '-e NAME=VALUE'],
    ['Check the environment', 'Confirm the variables inside the container db.', ran(['docker run -d --name db -e POSTGRES_PASSWORD=x postgres:16']), [G.did('Printed the variables', /^docker exec .*db env/)], ['docker exec db env'], 'docker exec NAME env'],
    ['Create a volume', 'Create a volume called uploads.', null, [G.is('uploads exists', function (s) { return s.d.volumes.indexOf('uploads') >= 0; })], ['docker volume create uploads', 'docker volume ls'], 'docker volume create'],
    ['Create a network', 'Create a network called backend.', null, [G.is('backend exists', function (s) { return s.d.networks.indexOf('backend') >= 0; })], ['docker network create backend', 'docker network ls'], 'docker network create'],
    ['Join a network', 'Run redis as cache on the network backend.', ran(['docker network create backend']), [G.is('cache is on backend', function (s) { var c = s.dc('cache'); return !!c && c.up && c.network === 'backend'; })], ['docker run -d --name cache --network backend redis:7'], '--network'],
    ['Restart automatically', 'web should come back by itself after a crash or reboot.', null, [G.is('web has a restart policy', function (s) { var c = s.dc('web'); return !!c && c.up && c.restart === 'unless-stopped'; })], ['docker run -d --name web --restart unless-stopped nginx'], '--restart'],
    ['Build an image', 'Build the app as app:1.', app(small), [img('app:1 is built', 'app:1')], [build('app:1')], 'docker build -t NAME .'],
    ['Document the port', 'Add EXPOSE 3000 to the Dockerfile and build app:2.', app(small), [img('app:2 exposes 3000', 'app:2', function (i) { return i.port === 3000; })], [w('Dockerfile', small.replace('CMD', 'EXPOSE 3000\nCMD')), build('app:2')], 'EXPOSE'],
    ['Smaller build context', 'node_modules is being copied into the image. Ignore it and build app:lean.', app(small, { node_modules: { 'big.js': g.Shell.f('x', { size: 3e8 }) } }), [G.has('.dockerignore lists node_modules', '~/app/.dockerignore', /node_modules/), img('app:lean is under 200 MB', 'app:lean', function (i) { return i.size < 200; })], ['echo node_modules > .dockerignore', build('app:lean')], '.dockerignore'],
    ['Tag it', 'Give app:1 a second tag, app:stable.', { cwd: '~/app', files: { app: { Dockerfile: small, 'server.js': 'x\n' } }, run: [build('app:1')] }, [img('app:stable exists', 'app:stable')], ['docker tag app:1 app:stable'], 'docker tag'],
    ['Run your own image', 'Run your image shop:1 as shop on port 3000.', { cwd: '~/app', files: { app: { Dockerfile: small, 'server.js': 'x\n' } }, run: [build('shop:1')] }, [up('shop', 'shop:1'), G.seen('It answers', 'curl:3000')], ['docker run -d --name shop -p 3000:3000 shop:1', 'curl localhost:3000'], '-p']
  ]);

  g.more('docker', 2, [
    ['Multi-stage for Go', 'Write a two-stage Dockerfile: build with golang:1.23, run on gcr.io/distroless/static. Build go:1 under 20 MB.', app('FROM golang:1.23\nWORKDIR /src\nCOPY . .\nRUN go build -o app\nCMD ["/src/app"]\n'),
      [img('go:1 is under 20 MB', 'go:1', function (i) { return i.size < 20; })], [w('Dockerfile', 'FROM golang:1.23 AS build\nWORKDIR /src\nCOPY . .\nRUN go build -o app\nFROM gcr.io/distroless/static\nCOPY --from=build /src/app /app\nCMD ["/app"]\n'), build('go:1')], 'FROM ... AS build, then COPY --from=build'],
    ['Publish to a registry', 'Tag app:1 as ghcr.io/kite/app:1.0 and push it.', { cwd: '~/app', files: { app: { Dockerfile: small, 'server.js': 'x\n' } }, run: [build('app:1')] },
      [G.is('The image is in the registry', function (s) { return !!s.d.registry['ghcr.io/kite/app:1.0']; })], ['docker tag app:1 ghcr.io/kite/app:1.0', 'docker push ghcr.io/kite/app:1.0'], 'Tag with the registry name, then push.'],
    ['Run as a normal user', 'Add USER node and build app:user.', app(small), [img('app:user runs as node', 'app:user', function (i) { return i.user === 'node'; })], [w('Dockerfile', small.replace('CMD', 'USER node\nCMD')), build('app:user')], 'USER'],
    ['Teach Docker to check health', 'Add a HEALTHCHECK and build app:hc.', app(small), [img('app:hc has a health check', 'app:hc', function (i) { return i.health; })], [w('Dockerfile', small.replace('CMD', 'HEALTHCHECK CMD wget -qO- localhost:3000 || exit 1\nCMD')), build('app:hc')], 'HEALTHCHECK CMD ...'],
    ['Pin the base image', 'The Dockerfile uses node:latest. Pin it to node:22-alpine and build app:pinned.', app('FROM node:latest\nCOPY . .\nCMD ["node","server.js"]\n'), [img('app:pinned is based on node:22-alpine', 'app:pinned', function (i) { return i.base === 'node:22-alpine'; })], [w('Dockerfile', small), build('app:pinned')], 'Change the FROM line.'],
    ['Scan before shipping', 'Scan app:1 for vulnerabilities before it is released.', { cwd: '~/app', files: { app: { Dockerfile: small, 'server.js': 'x\n' } }, run: [build('app:1')] }, [G.seen('Scanned app:1', 'scout:app:1')], ['docker scout cves app:1'], 'docker scout cves'],
    ['Compose a web server', 'Write compose.yaml with one service web (nginx) on port 8080, and start it.', { cwd: '~/stack', files: { stack: {} } }, [G.is('The web service runs', function (s) { var c = s.dc('stack-web-1'); return !!c && c.up; }), G.is('Port 8080 is served', function (s) { return !!s.upOn(8080); })], [w('compose.yaml', 'services:\n  web:\n    image: nginx\n    ports:\n      - "8080:80"\n'), 'docker compose up -d'], 'services, image, ports'],
    ['Add a database to the stack', 'Add a db service (postgres:16 with POSTGRES_PASSWORD) and start the stack.', compose('services:\n  web:\n    image: nginx\n'), [G.is('db is running', function (s) { var c = s.dc('stack-db-1'); return !!c && c.up; }), G.is('web is running', function (s) { var c = s.dc('stack-web-1'); return !!c && c.up; })], [w('compose.yaml', 'services:\n  web:\n    image: nginx\n  db:\n    image: postgres:16\n    environment:\n      POSTGRES_PASSWORD: devonly\n'), 'docker compose up -d'], 'environment'],
    ['Check the stack', 'Look at the state and the logs of the stack.', Object.assign(compose('services:\n  web:\n    image: nginx\n'), { run: ['docker compose up -d'] }), [G.did('Listed the services', /^docker compose ps/), G.seen('Read web logs', 'logs:web')], ['docker compose ps', 'docker compose logs web'], 'compose ps and logs'],
    ['Tear it down', 'Stop and remove the whole stack.', Object.assign(compose('services:\n  web:\n    image: nginx\n'), { run: ['docker compose up -d'] }), [gone('stack-web-1')], ['docker compose down'], 'compose down'],
    ['Containers that talk', 'Put web and api on a network app-net and ping web from api.', null, [G.did('Pinged web from api', /^docker exec .*api ping .*web/)], ['docker network create app-net', 'docker run -d --name web --network app-net nginx', 'docker run -d --name api --network app-net nginx', 'docker exec api ping -c 1 web'], 'Names resolve on a user-defined network.']
  ]);

  var noPass = function (name) {
    return [name + ' database is down', 'The container ' + name + ' exits at once. Get it running under the same name.', ran(['docker run -d --name ' + name + ' postgres:16']),
      [G.seen('Read the logs', 'logs:' + name), up(name)], ['docker logs ' + name, 'docker rm ' + name, 'docker run -d --name ' + name + ' -e POSTGRES_PASSWORD=devonly postgres:16'], 'The log names the missing variable.'];
  };
  var portClash = function (name, port) {
    return [name + ' cannot get port ' + port, 'An old container still holds port ' + port + '. Replace it with ' + name + ' (nginx).', ran(['docker run -d --name legacy -p ' + port + ':80 httpd']),
      [up(name, 'nginx'), G.is(name + ' serves port ' + port, function (s) { var c = s.upOn(+port); return !!c && c.name === name; })], ['docker ps', 'docker stop legacy', 'docker run -d --name ' + name + ' -p ' + port + ':80 nginx'], 'docker ps shows who has the port.'];
  };
  g.more('docker', 3, [
    noPass('orders-db'), noPass('users-db'), noPass('billing-db'), portClash('shop', '80'), portClash('admin', '8081'),
    ['API without its database address', 'api (image shop-api:1) exits with an error. Run it with DB_URL=postgres://db/shop.', { cwd: '~/app', files: { app: { Dockerfile: small, 'server.js': 'x\n' } }, run: [build('shop-api:1'), 'docker run -d --name api shop-api:1'] },
      [G.seen('Read the logs', 'logs:api'), up('api')], ['docker logs api', 'docker rm api', 'docker run -d --name api -e DB_URL=postgres://db/shop shop-api:1'], 'The log says what is missing.'],
    ['Build is broken', 'The build fails: a file named in COPY does not exist. Fix the Dockerfile and build app:fix.', app('FROM node:22-alpine\nCOPY package-lock.json .\nCOPY . .\nCMD ["node","server.js"]\n'),
      [img('app:fix builds', 'app:fix')], [build('app:fix') + ' || ls', w('Dockerfile', small), build('app:fix')], 'Read which file it could not find.'],
    ['Typo in the base image', 'The release build cannot pull its base image. Fix it and build app:rel.', app('FROM node:22-alpin\nCOPY . .\nCMD ["node","server.js"]\n'),
      [img('app:rel builds', 'app:rel')], [build('app:rel') + ' || ls', w('Dockerfile', small), build('app:rel')], 'Check the tag spelling.'],
    ['Critical findings', 'python app image has critical vulnerabilities. Rebuild py:2 on python:3.13-slim.', { cwd: '~/app', files: { app: { Dockerfile: 'FROM python:latest\nCOPY . .\nCMD ["python","app.py"]\n', 'app.py': 'x\n' } }, run: [build('py:1')] },
      [G.seen('Scanned py:1', 'scout:py:1'), img('py:2 has no critical findings', 'py:2', function (i) { return i.crit === 0; })], ['docker scout cves py:1', w('Dockerfile', 'FROM python:3.13-slim\nCOPY . .\nCMD ["python","app.py"]\n'), build('py:2')], 'Use the slim image.'],
    ['Huge static site', 'The docs image ships a whole OS. Rebuild docs:2 on nginx:alpine, under 100 MB.', { cwd: '~/app', files: { app: { Dockerfile: 'FROM ubuntu:24.04\nRUN apt-get install -y nginx\nCOPY . .\n', 'index.html': 'x\n' } }, run: [build('docs:1')] },
      [img('docs:2 is under 100 MB', 'docs:2', function (i) { return i.size < 100; })], [w('Dockerfile', 'FROM nginx:alpine\nCOPY index.html /usr/share/nginx/html/\n'), build('docs:2')], 'Start from the server image.'],
    ['Stack will not start', 'compose up fails: the database service has no password. Fix compose.yaml.', compose('services:\n  db:\n    image: postgres:16\n'),
      [G.is('db is running', function (s) { var c = s.dc('stack-db-1'); return !!c && c.up; })], ['docker compose up -d', 'docker compose logs db', w('compose.yaml', 'services:\n  db:\n    image: postgres:16\n    environment:\n      POSTGRES_PASSWORD: devonly\n'), 'docker compose up -d'], 'Logs, then fix the file.']
  ]);
})(typeof window !== 'undefined' ? window : globalThis);
