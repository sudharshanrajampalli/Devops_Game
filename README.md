# DevOps quest

"https://devopsgame.vercel.app/" 

Game-style DevOps learning in one page. Plain HTML, CSS and JavaScript.

- Play: open `index.html` (it loads js-yaml and fonts from the internet).
- Test: serve the folder (`python -m http.server 8765`) and open `tests/test.html`.
  `node tests/tests.js` also works, but skips YAML tasks unless js-yaml is installed
  (one push-triggered task then fails instead of being skipped).
- `engine/` is shared, `tools/` holds the simulators, `content/` the tasks and questions.

Sub games: Linux, Git, Kubernetes, Docker, Jenkins, GitHub Actions, Terraform, AWS,
Monitoring, then the final project. Each has Beginner to Pro, with at least 15 tasks per level
(extra tasks are in `content/more-*.js`).

Not done: not tried on a real phone; quiz answers and simulator output have not all
been checked against official documentation.

## Pod Patrol

The live-cluster game (`#patrol`): ten campaign levels and an endless shift. Rules and levels in `content/patrol.js`, screen in `engine/engine.js`.

## 3D architecture

`engine/scene3d.js` draws the cluster or Docker host in 3D on a canvas (no library): in Pod Patrol, and behind the **3D architecture** button in Kubernetes and Docker tasks.

`engine/scene-tools.js` holds the Git, Jenkins, GitHub Actions, Terraform, AWS and Monitoring pictures. Running a command lights its path. `engine/scene-extra.js` adds more parts, shapes and the guided tour.

## Server Rescue

The live Linux game (`#rescue`): rules in `content/rescue.js`.

## Vercel

The site is plain static files: deploy the project folder with no build step. `.vercelignore` keeps the apps and tests out.

## Apps

`powershell -ExecutionPolicy Bypass -File app\build.ps1` builds `dist\DevOpsQuest.apk` (Android) and
`dist\DevOpsQuest.exe` (Windows) from the same files, using Android Studio's SDK and the Windows C# compiler.

- The APK is signed with the Android debug key: fine for your own phone, not for the Play Store.
- The exe opens its own window using Microsoft's WebView2 (package files go in `app\lib\webview2`).
- The exe is unsigned. Windows Smart App Control can block it; opening `index.html` also works.
- Each app keeps its own progress. Use Progress, then Export and Import, to move it.

## Run it in Docker

Inside Ubuntu (WSL), from this folder: `docker compose up -d --build`, then open http://localhost:8080.
Stop it with `docker compose down`. There is no sign-in yet, so it listens on this PC only.
WSL stops Ubuntu when idle; `wsl -d Ubuntu --exec sleep infinity` keeps it running.
`k8s/devops-quest.yaml` runs the same image on Kubernetes (not tried yet).



