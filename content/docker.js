/* Docker sub game. */
(function (g) {
  'use strict';
  var has = g.has;
  var nodeApp = function (df) { return { api: { 'Dockerfile': df, 'package.json': '{"name":"api"}\n', 'server.js': 'listen(3000)\n' } }; };
  var bloated = 'FROM node:22\nWORKDIR /app\nCOPY . .\nRUN npm install\nCMD ["node","server.js"]\n';
  var slim = 'FROM node:22-alpine\nWORKDIR /app\nCOPY package.json .\nRUN npm install --omit=dev\nCOPY . .\nCMD ["node","server.js"]\n';
  var api = function (files) { return { cwd: '~/api', files: files }; };
  var running = function (cmds) { return { run: cmds }; };

  var shrink = {
    t: 'The image is huge', from: 'Platform team (P3)', story: 'The api image is over 1 GB and slows every deploy. Get it under 250 MB. Build it as api:slim.',
    setup: api(nodeApp(bloated)),
    goals: [['api:slim is built', function (s) { return !!s.dimage('api:slim'); }], ['It is under 250 MB', function (s) { return !!s.dimage('api:slim') && s.dimage('api:slim').size < 250; }]],
    hints: ['Start from an alpine or slim base image.', 'Also install only production packages: npm install --omit=dev'],
    sol: [{ write: 'Dockerfile', text: slim }, 'docker build -t api:slim .', 'docker images'], mins: 7
  };
  var nonroot = {
    t: 'Container runs as root', from: 'Security team (P2)', story: 'The scan says api runs as root. Change the Dockerfile so it runs as the node user, and build api:safe.',
    setup: api(nodeApp(slim)),
    goals: [['api:safe runs as node', function (s) { var i = s.dimage('api:safe'); return !!i && i.user === 'node'; }]],
    hints: ['Add a USER line before CMD.'],
    sol: [{ write: 'Dockerfile', text: slim.replace('CMD', 'USER node\nCMD') }, 'docker build -t api:safe .', 'docker inspect api:safe'], mins: 5
  };
  var crashloop = {
    t: 'Database keeps exiting', from: 'On-call pager (P1)', story: 'The container db will not stay up. Find out why and run a working one with the same name.',
    setup: running(['docker run -d --name db postgres:16']),
    goals: [['Read its logs', function (s) { return s.seen['logs:db']; }], ['db is running', function (s) { var c = s.dc('db'); return !!c && c.up; }]],
    hints: ['docker ps -a shows stopped containers. docker logs db says why.', 'Remove it, then run again with -e POSTGRES_PASSWORD=...'],
    sol: ['docker ps -a', 'docker logs db', 'docker rm db', 'docker run -d --name db -e POSTGRES_PASSWORD=devonly postgres:16'], mins: 6
  };
  var vulns = {
    t: 'Vulnerability report', from: 'Security team (P1)', story: 'web:1 has critical vulnerabilities. Scan it, fix the base image in the Dockerfile and build web:2 with none critical or high.',
    setup: { cwd: '~/web', files: { web: { 'Dockerfile': 'FROM nginx:latest\nCOPY index.html /usr/share/nginx/html/\n', 'index.html': '<h1>hi</h1>\n' } }, run: ['docker build -t web:1 .'] },
    goals: [['Scan the old image', function (s) { return s.seen['scout:web:1']; }], ['web:2 has no critical or high findings', function (s) { var i = s.dimage('web:2'); return !!i && i.crit + i.high === 0; }]],
    hints: ['docker scout cves web:1', 'nginx:alpine is much smaller.'],
    sol: ['docker scout cves web:1', { write: 'Dockerfile', text: 'FROM nginx:alpine\nCOPY index.html /usr/share/nginx/html/\n' }, 'docker build -t web:2 .', 'docker scout cves web:2'], mins: 7
  };

  g.tool({
    id: 'docker', name: 'Docker', tagline: 'Package an app so it runs the same everywhere',
    levels: [
      {
        practice: 'Install Docker Desktop. Run docker run -d -p 8080:80 nginx, open localhost:8080, read the logs, then stop and remove it.',
        tasks: [
          { t: 'Run a web server', from: 'Priya, team lead', story: 'Run nginx in the background, named web, reachable on your machine at port 8080. Check the page.',
            setup: {}, goals: [['web is running', function (s) { var c = s.dc('web'); return !!c && c.up; }], ['Port 8080 answers', function (s) { return s.seen['curl:8080']; }]],
            hints: ['docker run -d --name web -p HOST:CONTAINER image'], sol: ['docker run -d --name web -p 8080:80 nginx', 'curl localhost:8080'] },
          { t: 'What is running here?', from: 'Ravi, developer', story: 'This test box has containers on it. List all of them, read the logs of cache, and stop it.',
            setup: running(['docker run -d --name cache redis:7', 'docker run -d --name site -p 80:80 nginx']),
            goals: [['List the containers', function (s) { return s.did(/^docker (ps|container ls)/); }], ['Read the logs of cache', function (s) { return s.seen['logs:cache']; }], ['cache is stopped, site still runs', function (s) { return !!s.dc('cache') && !s.dc('cache').up && s.dc('site').up; }]],
            hints: ['docker ps, docker logs NAME, docker stop NAME'], sol: ['docker ps', 'docker logs cache', 'docker stop cache'] },
          { t: 'Clean up old containers', from: 'Ravi, developer', story: 'Remove the containers old1 and old2. One of them is still running.',
            setup: running(['docker run -d --name old1 nginx', 'docker run -d --name old2 nginx', 'docker stop old2', 'docker run -d --name keep nginx']),
            goals: [['old1 and old2 are gone', function (s) { return !s.dc('old1') && !s.dc('old2'); }], ['keep still runs', function (s) { return !!s.dc('keep') && s.dc('keep').up; }]],
            hints: ['Stop before rm, or use rm -f.'], sol: ['docker ps -a', 'docker stop old1', 'docker rm old1 old2'] }
        ],
        boss: { t: 'Demo in ten minutes', from: 'Meera, product', story: 'Port 8080 is taken by an old container. Remove that one and run nginx:alpine as demo on port 8080.',
          setup: running(['docker run -d --name stale -p 8080:80 httpd']),
          goals: [['stale is removed', function (s) { return !s.dc('stale'); }], ['demo serves port 8080', function (s) { var c = s.upOn(8080); return !!c && c.name === 'demo' && c.image === 'nginx:alpine'; }]],
          sol: ['docker ps', 'docker rm -f stale', 'docker run -d --name demo -p 8080:80 nginx:alpine'] },
        speed: ['List running containers|docker ps|docker ls|docker list|docker containers', 'Include stopped containers|docker ps -a|docker ps --stopped|docker images -a|docker ls -all', 'Run in the background|docker run -d nginx|docker run -b nginx|docker start nginx|docker run --bg nginx', 'Map host 8080 to container 80|-p 8080:80|-p 80:8080|-e 8080:80|-v 8080:80', 'Read a container\'s output|docker logs web|docker output web|docker cat web|docker tail web', 'Stop a container|docker stop web|docker end web|docker rm web|docker kill-all web', 'List images|docker images|docker ps -i|docker show images|docker repo'],
        quiz: [['Image versus container?', 'An image is a template; a container is a running instance of it', 'They are the same', 'A container builds images', 'An image is a running process', 'One image can start many containers.'],
          ['In -p 8080:80, which is the host port?', '8080', '80', 'Both', 'Neither', 'The order is host:container.'],
          ['Are containers virtual machines?', 'No, they share the host kernel', 'Yes, each has its own kernel', 'Only on Linux', 'Only large ones', 'That is why they start quickly.'],
          ['What does docker rm remove?', 'A container', 'An image', 'A volume', 'Docker itself', 'docker rmi removes images.'],
          ['What happens to files written inside a container when it is removed?', 'They are lost unless stored in a volume', 'They are saved in the image', 'They move to the host home folder', 'They are kept for 30 days', 'Containers are meant to be replaceable.'],
          ['What is Docker Hub?', 'A registry of images', 'A container monitor', 'A Docker command', 'A kind of network', 'docker pull downloads from a registry.']],
        match: ['image|A packaged app and its files', 'container|A running instance of an image', 'registry|A store for images', 'tag|A label for an image version', 'port mapping|Connects a host port to a container port', 'daemon|The background Docker service', 'Dockerfile|Instructions to build an image', 'volume|Storage that outlives containers'],
        order: [['Run and remove a container', 'Run, check, stop, remove.', 'docker run -d --name web nginx', 'docker logs web', 'docker stop web', 'docker rm web']],
        bug: [['This should serve port 8080', 0, 'The host port comes first: -p 8080:80', 'docker run -d -p 80:8080 nginx', 'curl localhost:8080'], ['This should remove the container', 1, 'It is running; stop it first or use rm -f.', 'docker run -d --name web nginx', 'docker rm web']]
      },
      {
        practice: 'Write a Dockerfile for a small app of your own, build it twice and watch which steps are CACHED. Add a volume to a database.',
        tasks: [
          { t: 'Write your first Dockerfile', from: 'Priya, team lead', story: 'site holds an index.html. Write a Dockerfile that copies it into nginx (/usr/share/nginx/html/), then build it as site:1.',
            setup: { cwd: '~/site', files: { site: { 'index.html': '<h1>Kite</h1>\n' } } },
            goals: [['site:1 is built from nginx with your page', function (s) { var i = s.dimage('site:1'); return !!i && /^nginx/.test(i.base) && has(s, '~/site/Dockerfile', /COPY\s+index\.html/); }]],
            hints: ['Two lines are enough: FROM and COPY.', 'docker build -t site:1 .'],
            sol: [{ write: 'Dockerfile', text: 'FROM nginx:alpine\nCOPY index.html /usr/share/nginx/html/\n' }, 'docker build -t site:1 .'] },
          { t: 'Make builds faster', from: 'Ravi, developer', story: 'Every code change reinstalls all packages. Reorder the Dockerfile so npm install is cached when only server.js changes. Build api:2.',
            setup: api(nodeApp(bloated)),
            goals: [['package.json is copied before npm install', function (s) { return has(s, '~/api/Dockerfile', /COPY package\*?\.json[\s\S]*RUN npm (install|ci)[\s\S]*COPY \. /); }], ['api:2 is built', function (s) { return !!s.dimage('api:2'); }]],
            hints: ['Docker reuses a layer until something it depends on changes.', 'COPY package.json, RUN npm install, then COPY . .'],
            sol: [{ write: 'Dockerfile', text: 'FROM node:22\nWORKDIR /app\nCOPY package.json .\nRUN npm install\nCOPY . .\nCMD ["node","server.js"]\n' }, 'docker build -t api:2 .'] },
          { t: 'Keep the database data', from: 'Priya, team lead', story: 'Run postgres:16 as db with a password, storing data in a volume pgdata mounted at /var/lib/postgresql/data.',
            setup: {}, goals: [['db is running', function (s) { var c = s.dc('db'); return !!c && c.up; }], ['pgdata is mounted', function (s) { var c = s.dc('db'); return !!c && c.volumes.some(function (v) { return v.src === 'pgdata' && v.dst === '/var/lib/postgresql/data'; }); }]],
            hints: ['-v name:/path and -e NAME=value'], sol: ['docker run -d --name db -e POSTGRES_PASSWORD=devonly -v pgdata:/var/lib/postgresql/data postgres:16'] },
          { t: 'Let two containers talk', from: 'Ravi, developer', story: 'web must reach cache by name. Create a network appnet and run both on it: redis:7 as cache and nginx as web. Prove it with ping.',
            setup: {}, goals: [['Both are on appnet', function (s) { var a = s.dc('web'), b = s.dc('cache'); return !!a && !!b && a.network === 'appnet' && b.network === 'appnet' && a.up && b.up; }], ['web pinged cache', function (s) { return s.did(/^docker exec web ping .*cache/); }]],
            hints: ['docker network create appnet, then --network appnet', 'docker exec web ping cache'],
            sol: ['docker network create appnet', 'docker run -d --name cache --network appnet redis:7', 'docker run -d --name web --network appnet nginx', 'docker exec web ping cache'] }
        ],
        boss: { t: 'Containerise the service', from: 'Priya, team lead', story: 'In ~/api write a Dockerfile (base node:22-alpine, copy the files, run node server.js), build api:1, and run it as api with port 3000 and the variable DB_URL=postgres://db/shop.',
          setup: api({ api: { 'package.json': '{}\n', 'server.js': 'listen(3000)\n' } }),
          goals: [['api:1 is built on node:22-alpine', function (s) { var i = s.dimage('api:1'); return !!i && i.base === 'node:22-alpine' && /server\.js/.test(i.cmd); }], ['api runs on port 3000 with DB_URL', function (s) { var c = s.upOn(3000); return !!c && c.name === 'api' && c.env.DB_URL === 'postgres://db/shop'; }]],
          sol: [{ write: 'Dockerfile', text: 'FROM node:22-alpine\nWORKDIR /app\nCOPY . .\nCMD ["node","server.js"]\n' }, 'docker build -t api:1 .', 'docker run -d --name api -p 3000:3000 -e DB_URL=postgres://db/shop api:1'] },
        speed: ['Build an image tagged app:1|docker build -t app:1 .|docker make app:1|docker create -t app:1|docker image new app:1', 'Pass an environment variable|-e KEY=value|-p KEY=value|-v KEY=value|--var KEY', 'Mount a named volume|-v data:/var/lib/x|-p data:/var/lib/x|-m data|--disk data', 'Create a network|docker network create appnet|docker net add appnet|docker create network appnet|docker network new appnet', 'Run a command in a running container|docker exec web whoami|docker run web whoami|docker ssh web whoami|docker cmd web whoami'],
        quiz: [['Why copy package.json before the source code?', 'So the install layer stays cached when only code changes', 'npm needs it first alphabetically', 'To shrink the image', 'Docker requires it', 'A changed layer rebuilds every layer after it.'],
          ['CMD versus RUN?', 'RUN executes at build time; CMD sets what runs at start', 'They are the same', 'CMD runs at build time', 'RUN starts the container', 'RUN creates layers.'],
          ['What does a .dockerignore file do?', 'Leaves files out of the build context', 'Ignores containers', 'Skips build steps', 'Deletes images', 'It keeps secrets and junk out of images.'],
          ['How do containers find each other by name?', 'On a user-defined network', 'On the default bridge automatically', 'By using the same image', 'Through a volume', 'User-defined networks provide DNS.'],
          ['Is an -e variable a safe place for a production password?', 'Not really: inspect can show it', 'Yes, it is encrypted', 'Yes, if the name is SECRET', 'Only in Compose', 'Use a secrets mechanism for real systems.']],
        match: ['FROM|The base image', 'COPY|Add files from the build context', 'RUN|Execute during the build', 'CMD|Default command at start', 'EXPOSE|Documents the port the app uses', 'WORKDIR|Sets the current folder', 'layer|A cached step of an image', 'build context|The files sent to the builder'],
        order: [['A cache-friendly Dockerfile', 'Least changing first.', 'FROM node:22-alpine', 'WORKDIR /app', 'COPY package.json .', 'RUN npm install', 'COPY . .', 'CMD ["node","server.js"]']],
        bug: [['This Dockerfile fails to build', 0, 'FROM must come first.', 'WORKDIR /app', 'FROM nginx', 'COPY . .'], ['This loses data on removal', 0, 'Without -v the data lives only in the container.', 'docker run -d --name db -e POSTGRES_PASSWORD=x postgres:16', 'docker rm -f db']]
      },
      {
        practice: 'Turn an app and its database into a compose.yaml with a multi-stage build and a health check. Push the image to a registry.',
        tasks: [
          { t: 'Two-stage build', from: 'Platform team', story: 'Rewrite the Dockerfile with a build stage named build (golang:1.23) and a small final stage (alpine:3.21) that copies the binary from build. Build app:small.',
            setup: { cwd: '~/app', files: { app: { 'main.go': 'package main\n', 'Dockerfile': 'FROM golang:1.23\nWORKDIR /src\nCOPY . .\nRUN go build -o app\nCMD ["./app"]\n' } } },
            goals: [['app:small is under 50 MB', function (s) { var i = s.dimage('app:small'); return !!i && i.size < 50; }], ['It copies from the build stage', function (s) { return has(s, '~/app/Dockerfile', /COPY --from=build/); }]],
            hints: ['FROM golang:1.23 AS build', 'COPY --from=build /src/app /app'],
            sol: [{ write: 'Dockerfile', text: 'FROM golang:1.23 AS build\nWORKDIR /src\nCOPY . .\nRUN go build -o app\n\nFROM alpine:3.21\nCOPY --from=build /src/app /app\nCMD ["/app"]\n' }, 'docker build -t app:small .'] },
          { t: 'Compose the stack', from: 'Priya, team lead', story: 'Finish compose.yaml: a web service (nginx, port 8080 to 80) and a db service (postgres:16 with POSTGRES_PASSWORD). Start it.',
            setup: { cwd: '~/stack', files: { stack: { 'compose.yaml': 'services:\n  web:\n    image: nginx\n' } } },
            goals: [['web answers on 8080', function (s) { var c = s.upOn(8080); return !!c && c.service === 'web'; }], ['db is running', function (s) { return s.d.containers.some(function (c) { return c.service === 'db' && c.up; }); }]],
            hints: ['ports: ["8080:80"] and environment: under each service.', 'docker compose up -d'],
            sol: [{ write: 'compose.yaml', text: 'services:\n  web:\n    image: nginx\n    ports:\n      - "8080:80"\n  db:\n    image: postgres:16\n    environment:\n      POSTGRES_PASSWORD: devonly\n' }, 'docker compose up -d', 'docker compose ps'] },
          { t: 'Publish a release', from: 'Ravi, developer', story: 'Push the image api:latest to the registry as registry.kite.io/api:1.0.0.',
            setup: { cwd: '~/api', files: nodeApp(slim), run: ['docker build -t api .'] },
            goals: [['The registry has api:1.0.0', function (s) { return !!s.d.registry['registry.kite.io/api:1.0.0']; }]],
            hints: ['Tag it with the registry name first.'], sol: ['docker tag api registry.kite.io/api:1.0.0', 'docker push registry.kite.io/api:1.0.0'] },
          { t: 'Add a health check', from: 'Platform team', story: 'Docker should know if the site stops answering. Add a HEALTHCHECK to the Dockerfile and build site:hc.',
            setup: { cwd: '~/site', files: { site: { 'Dockerfile': 'FROM nginx:alpine\n' } } },
            goals: [['site:hc has a health check', function (s) { var i = s.dimage('site:hc'); return !!i && i.health; }]],
            hints: ['HEALTHCHECK CMD wget -q --spider http://localhost/ || exit 1'],
            sol: [{ write: 'Dockerfile', text: 'FROM nginx:alpine\nHEALTHCHECK CMD wget -q --spider http://localhost/\n' }, 'docker build -t site:hc .'] }
        ],
        boss: { t: 'Production-ready image', from: 'Platform team', story: 'For ~/api: build api:prod that is under 250 MB, runs as node, has a HEALTHCHECK, then push it as registry.kite.io/api:prod.',
          setup: api(nodeApp(bloated)),
          goals: [['Small, non-root, health-checked', function (s) { var i = s.dimage('api:prod'); return !!i && i.size < 250 && i.user === 'node' && i.health; }], ['Pushed to the registry', function (s) { var i = s.d.registry['registry.kite.io/api:prod']; return !!i && i.user === 'node' && i.health && i.size < 250; }]],
          sol: [{ write: 'Dockerfile', text: slim.replace('CMD', 'USER node\nHEALTHCHECK CMD wget -q --spider http://localhost:3000/\nCMD') }, 'docker build -t api:prod .', 'docker tag api:prod registry.kite.io/api:prod', 'docker push registry.kite.io/api:prod'] },
        speed: ['Start every Compose service in the background|docker compose up -d|docker compose start -all|docker up compose|docker compose run', 'Stop and remove the Compose stack|docker compose down|docker compose stop --delete|docker compose rm-all|docker compose off', 'Give an image a registry name|docker tag app reg.io/app:1|docker rename app reg.io/app:1|docker name app reg.io|docker label app 1', 'Upload an image|docker push reg.io/app:1|docker upload app|docker commit app|docker send app', 'Copy from an earlier stage|COPY --from=build /a /a|COPY build:/a /a|ADD --stage build /a|IMPORT build /a'],
        quiz: [['Why use multi-stage builds?', 'The final image leaves out build tools', 'To run two containers', 'To build faster on two machines', 'To avoid a Dockerfile', 'Smaller images also have less to attack.'],
          ['Why avoid the latest tag in production?', 'You cannot tell which version is running', 'It is slower', 'It is not allowed', 'It costs more', 'Use a version or commit tag.'],
          ['What does Compose do?', 'Runs a multi-container app from one file', 'Builds a cluster of servers', 'Compresses images', 'Scans images', 'It suits local development and single hosts.'],
          ['What does a health check change?', 'Docker reports whether the app inside is working', 'The container gets more memory', 'Images become smaller', 'Ports open automatically', 'Running is not the same as healthy.'],
          ['depends_on by itself guarantees what?', 'Start order, not that the dependency is ready', 'The database is accepting connections', 'Shared volumes', 'The same network only', 'Add a health check condition or retry in the app.']],
        match: ['multi-stage build|Several FROMs, keeping only what is needed', 'compose.yaml|Describes services that run together', 'health check|A command that tests the app', 'registry|Where images are pushed', 'semantic tag|A version such as 1.4.2', 'distroless|An image with no shell or package manager', 'digest|A content hash that never changes', 'service|One container role in a Compose file'],
        order: [['Release an image', 'Build, scan, tag, push.', 'docker build -t api .', 'docker scout cves api', 'docker tag api reg.io/api:1.2.0', 'docker push reg.io/api:1.2.0']],
        bug: [['This final image is still huge', 2, 'The final stage should use a small base.', 'FROM golang:1.23 AS build', 'RUN go build -o app', 'FROM golang:1.23', 'COPY --from=build /app /app'], ['This compose file has a wrong mapping', 3, 'Host comes first: "8080:80".', 'services:', '  web:', '    image: nginx', '    ports: ["80:8080"]   # site should be on 8080']]
      },
      {
        practice: 'Take a large image of your own, shrink it, run it as a non-root user and scan it with Docker Scout.',
        tasks: [shrink, nonroot, crashloop, vulns],
        incidents: [shrink, nonroot, crashloop, vulns],
        boss: { t: 'Site down after deploy', from: 'On-call pager (P1)', mins: 10, story: 'Port 80 serves nothing: the api container exits and the web container never started because a forgotten container holds port 80. Get api (image api:1, needs DB_URL=postgres://db/shop) running, and web (nginx) on port 80.',
          setup: { files: { b: { 'Dockerfile': 'FROM node:22-alpine\nCMD ["node","server.js"]\n' } }, run: ['docker build -t shop-api:1 b', 'docker tag shop-api:1 api:1', 'docker run -d --name old -p 80:80 httpd', 'docker run -d --name api shop-api:1'] },
          goals: [['api is running', function (s) { var c = s.dc('api'); return !!c && c.up; }], ['web (nginx) serves port 80', function (s) { var c = s.upOn(80); return !!c && c.name === 'web'; }]],
          sol: ['docker ps -a', 'docker logs api', 'docker rm -f old api', 'docker run -d --name api -e DB_URL=postgres://db/shop shop-api:1', 'docker run -d --name web -p 80:80 nginx'] },
        speed: ['Scan an image for CVEs|docker scout cves app|docker scan-all app|docker inspect --cve app|docker audit app', 'See why a container exited|docker logs app|docker ps app|docker images app|docker why app', 'See exit code and config|docker inspect app|docker describe app|docker info app|docker cat app', 'Watch live resource use|docker stats|docker top-all|docker monitor|docker usage', 'Free space from unused data|docker system prune|docker clean|docker rm --all|docker wipe'],
        quiz: [['Why run as a non-root user?', 'It limits the damage if the app is compromised', 'It makes the image smaller', 'Root cannot open ports at all', 'It is faster', 'Add USER in the Dockerfile.'],
          ['A container shows Restarting. What do you check?', 'Its logs and exit code', 'The image tag only', 'The host clock', 'DNS records', 'The app is exiting and the restart policy starts it again.'],
          ['Exit code 137 usually means?', 'It was killed with SIGKILL, often for running out of memory', 'Success', 'Command not found', 'Port in use', '137 is 128 plus signal 9.'],
          ['How should build secrets be passed?', 'With build secret mounts, not ENV or ARG', 'With ENV in the Dockerfile', 'COPY the key file in', 'In the image label', 'Anything written into a layer can be extracted.'],
          ['Best way to shrink an image?', 'A small base, multi-stage builds and only needed files', 'Compress it with zip', 'Delete the logs after running', 'Use more RUN lines', 'Removing files in a later layer does not shrink earlier ones.']],
        match: ['CVE|A published vulnerability ID', 'prune|Remove unused Docker data', 'restart policy|When Docker restarts a container', 'exit code 0|Finished normally', 'OOM kill|Stopped for using too much memory', 'least privilege|Only the rights that are needed', 'base image|What your image is built on', 'SBOM|A list of what is inside an image'],
        order: [['Debug a crash loop', 'State, logs, fix, recreate.', 'docker ps -a', 'docker logs app', 'docker inspect app', 'Fix the image or settings', 'Recreate the container']],
        bug: [['This leaks a secret into the image', 1, 'ENV stays in the image for anyone to read.', 'FROM node:22-alpine', 'ENV API_KEY=sk-live-123', 'COPY . .'], ['This still runs as root', 2, 'The last USER wins; switching back to root undoes it.', 'FROM node:22-alpine', 'USER node', 'USER root', 'CMD ["node","server.js"]']]
      }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);
