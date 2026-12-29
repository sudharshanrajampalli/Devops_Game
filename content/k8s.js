/* Kubernetes sub game. */
(function (g) {
  'use strict';
  var has = g.has, D = g.k8s.deploy, S = g.k8s.svc;
  var port = { ports: [{ containerPort: 80 }] };
  var yaml = function (image) {
    return 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: web\nspec:\n  replicas: 2\n  selector:\n    matchLabels:\n      app: web\n  template:\n    metadata:\n      labels:\n        app: web\n    spec:\n      containers:\n        - name: web\n          image: ' + image + '\n';
  };
  var k = function (objects, extra) { return Object.assign({ objects: objects }, extra || {}); };
  var seenDescribe = function (s) { return s.seen['describe:pod']; };

  var pull = {
    t: 'Pods stuck pulling the image', from: 'Ravi, developer (P2)', story: 'I released the web app and the new pods never start. It should run nginx version 1.27.',
    setup: { k8s: k([D('web', 'nginx:1.72x', 2)]) },
    goals: [['Read why the pod fails', seenDescribe], ['web runs nginx:1.27 and is healthy', function (s) { return s.image('web') === 'nginx:1.27' && s.healthy('web', 2); }]],
    hints: ['kubectl get pods, then kubectl describe pod NAME and read Events.', 'kubectl set image deployment/web nginx=nginx:1.27'],
    sol: ['kubectl get pods', 'kubectl describe pod web', 'kubectl set image deployment/web nginx=nginx:1.27', 'kubectl rollout status deployment/web'], mins: 6
  };
  var crash = {
    t: 'API restarting again and again', from: 'On-call pager (P1)', story: 'The api pods keep restarting. The database address is postgres://db:5432/shop. Put it in a ConfigMap called api-config with the key DB_URL and give it to the deployment.',
    setup: { k8s: k([D('api', 'kite/api:v1', 2)]) },
    goals: [['Read the logs', function (s) { return s.seen['logs:api']; }], ['api-config holds DB_URL', function (s) { var c = s.kget('ConfigMap', 'api-config'); return !!c && c.data.DB_URL === 'postgres://db:5432/shop'; }], ['api is healthy', function (s) { return s.healthy('api', 2); }]],
    hints: ['kubectl logs deploy/api shows what the app said before it died.', 'kubectl create configmap ... --from-literal, then kubectl set env deployment/api --from=configmap/api-config'],
    sol: ['kubectl get pods', 'kubectl logs deploy/api', 'kubectl create configmap api-config --from-literal=DB_URL=postgres://db:5432/shop', 'kubectl set env deployment/api --from=configmap/api-config', 'kubectl get pods'], mins: 8
  };
  var pending = {
    t: 'Pod stays Pending', from: 'Ravi, developer (P2)', story: 'The worker pod has been Pending for an hour. Each node has 2 CPUs. 250m of CPU is enough for the worker.',
    setup: { k8s: k([D('worker', 'kite/worker:v1', 1, { resources: { requests: { cpu: '8' } } })]) },
    goals: [['Read the scheduling event', seenDescribe], ['worker is running', function (s) { return s.healthy('worker', 1); }]],
    hints: ['describe the pod and read Events.', 'kubectl set resources deployment/worker --requests=cpu=250m'],
    sol: ['kubectl get pods', 'kubectl describe pod worker', 'kubectl set resources deployment/worker --requests=cpu=250m'], mins: 6
  };
  var noEndpoints = {
    t: 'Service gives no answer', from: 'Support desk (P1)', story: 'The web pods are running, but nothing answers through the service web. Fix the service.',
    setup: { k8s: k([D('web', 'nginx:1.27', 2, port), S('web', 'webapp', 80)]) },
    goals: [['The service has endpoints', function (s) { return s.endpoints('web').length === 2; }]],
    hints: ['kubectl get endpoints, then compare the service selector with the pod labels.', 'Delete the service and expose the deployment again.'],
    sol: ['kubectl get endpoints', 'kubectl describe service web', 'kubectl delete service web', 'kubectl expose deployment web --port=80'], mins: 8
  };
  var maintain = {
    t: 'Patch node-1', from: 'Platform team (P3)', story: 'node-1 needs a kernel patch and reboot. Move its pods away safely, then (after the reboot) let it take pods again.',
    setup: { k8s: k([D('web', 'nginx:1.27', 3)]) },
    goals: [['node-1 was drained', function (s) { return s.did(/^kubectl drain node-1/); }], ['node-1 is schedulable again', function (s) { return !s.kget('Node', 'node-1').spec.unschedulable && s.did(/^kubectl drain node-1/); }], ['web stayed healthy', function (s) { return s.healthy('web', 3); }]],
    hints: ['kubectl drain evicts pods and cordons the node.', 'kubectl drain node-1 --ignore-daemonsets, then kubectl uncordon node-1'],
    sol: ['kubectl get nodes', 'kubectl drain node-1 --ignore-daemonsets', 'kubectl uncordon node-1'], mins: 6
  };

  g.tool({
    id: 'k8s', name: 'Kubernetes', tagline: 'Run containers across many machines and keep them running',
    levels: [
      {
        practice: 'Install kind or minikube, then repeat these tasks with kubectl on your own cluster.',
        tasks: [
          { t: 'Look around the cluster', from: 'Priya, team lead', story: 'First day on the platform team. List the nodes and the pods, and describe one pod.',
            setup: { k8s: k([D('web', 'nginx:1.27', 2)]) },
            goals: [['List the nodes', function (s) { return s.did(/^kubectl get (no|node|nodes)\b/); }], ['List the pods', function (s) { return s.did(/^kubectl get (po|pod|pods|all)\b/); }], ['Describe a pod', seenDescribe]],
            hints: ['kubectl get nodes', 'kubectl describe pod NAME, where NAME comes from get pods.'],
            sol: ['kubectl get nodes', 'kubectl get pods', 'kubectl describe pod web'] },
          { t: 'Read the app logs', from: 'Ravi, developer', story: 'Is the web app logging anything? Check its logs.',
            setup: { k8s: k([D('web', 'nginx:1.27', 1)]) },
            goals: [['Read the logs of web', function (s) { return s.seen['logs:web']; }]],
            hints: ['kubectl logs POD, or kubectl logs deploy/web'], sol: ['kubectl get pods', 'kubectl logs deploy/web'] },
          { t: 'Your first YAML file', from: 'Priya, team lead', story: 'web.yaml describes a deployment but has no image. Add the image nginx:1.27 on the empty line, then apply the file.',
            setup: { files: { 'web.yaml': yaml('') } },
            goals: [['web is applied and healthy with 2 pods', function (s) { return s.healthy('web', 2) && s.image('web') === 'nginx:1.27'; }]],
            hints: ['nano web.yaml, keep the indentation with spaces.', 'kubectl apply -f web.yaml'],
            sol: [{ write: 'web.yaml', text: yaml('nginx:1.27') }, 'kubectl apply -f web.yaml', 'kubectl get pods'] }
        ],
        boss: { t: 'Run the cache', from: 'Priya, team lead', story: 'Run a deployment called cache with the image redis:7 and check that its pod is running. Then read its logs.',
          setup: {}, goals: [['cache runs redis:7', function (s) { return s.healthy('cache', 1) && s.image('cache') === 'redis:7'; }], ['Pods were checked', function (s) { return s.did(/^kubectl get (po|pods|deploy|deployments)/); }], ['Logs were read', function (s) { return s.seen['logs:cache']; }]],
          sol: ['kubectl create deployment cache --image=redis:7', 'kubectl get pods', 'kubectl logs deploy/cache'] },
        speed: ['List pods|kubectl get pods|kubectl list pods|kubectl pods|kubectl show pods', 'Details and events of a pod|kubectl describe pod x|kubectl get pod x|kubectl events x|kubectl info pod x', 'Output of a container|kubectl logs x|kubectl output x|kubectl describe logs x|kubectl cat x', 'Create or update from a file|kubectl apply -f app.yaml|kubectl run app.yaml|kubectl load app.yaml|kubectl upload -f app.yaml', 'List nodes|kubectl get nodes|kubectl nodes|kubectl get machines|kubectl describe cluster', 'Pods in every namespace|kubectl get pods -A|kubectl get pods --every|kubectl get all pods|kubectl get pods -n'],
        quiz: [['What is a pod?', 'The smallest unit Kubernetes runs: one or more containers', 'A physical server', 'A Docker image', 'A cluster', 'Containers in a pod share a network address.'],
          ['What is a node?', 'A machine that runs pods', 'A single container', 'A YAML file', 'A namespace', 'A cluster is made of nodes.'],
          ['What does kubectl apply -f do?', 'Makes the cluster match what the file declares', 'Runs the file as a script', 'Only checks syntax', 'Deletes and recreates everything', 'You declare the desired state and Kubernetes works towards it.'],
          ['What is in the Events part of describe?', 'What happened to the object, such as scheduling and image pulls', 'The application logs', 'Your command history', 'The node\'s disk', 'It is the first place to look when a pod will not start.'],
          ['Why use a container?', 'The app carries its dependencies and runs the same everywhere', 'It is a full virtual machine', 'It removes the need for servers', 'It makes code faster to write', 'Containers share the host kernel.'],
          ['Which four top fields does a manifest usually have?', 'apiVersion, kind, metadata, spec', 'name, image, port, env', 'kind, pods, nodes, svc', 'version, type, body, end', 'ConfigMaps and Secrets use data instead of spec.']],
        match: ['cluster|A set of machines run by Kubernetes', 'node|One machine in the cluster', 'pod|Smallest thing that can be deployed', 'container|A running packaged application', 'kubectl|The command line tool', 'manifest|A YAML file describing what you want', 'control plane|The parts that make decisions', 'kubelet|The agent on each node'],
        order: [['From file to running app', 'Write, apply, check, read.', 'Write web.yaml', 'kubectl apply -f web.yaml', 'kubectl get pods', 'kubectl logs POD']],
        bug: [['This manifest will not apply', 0, 'Deployments use apps/v1.', 'apiVersion: v1', 'kind: Deployment', 'metadata:', '  name: web'], ['This should read logs', 1, 'The command is kubectl logs, not log.', 'kubectl get pods', 'kubectl log web-1']]
      },
      {
        practice: 'On kind: create a deployment, expose it, do a rolling update, then roll it back.',
        tasks: [
          { t: 'Sale day traffic', from: 'Meera, product', story: 'The sale starts soon. Run 4 copies of the web app.',
            setup: { k8s: k([D('web', 'nginx:1.27', 1)]) }, goals: [['4 web pods are ready', function (s) { return s.healthy('web', 4); }]],
            hints: ['kubectl scale'], sol: ['kubectl scale deployment/web --replicas=4', 'kubectl get pods'] },
          { t: 'Give the app an address', from: 'Ravi, developer', story: 'Other apps in the cluster must reach web on port 80. Create a service for it.',
            setup: { k8s: k([D('web', 'nginx:1.27', 2, port)]) }, goals: [['A service web reaches both pods', function (s) { return s.endpoints('web').length === 2; }]],
            hints: ['kubectl expose deployment ... --port'], sol: ['kubectl expose deployment web --port=80', 'kubectl get endpoints'] },
          { t: 'Ship version 2, then take it back', from: 'Ravi, developer', story: 'Update api to image kite/web:v2. Support then reports bugs, so roll back to v1.',
            setup: { k8s: k([D('api', 'kite/web:v1', 2)]) },
            goals: [['v2 was rolled out', function (s) { return s.kget('Deployment', 'api').history.some(function (h) { return h.spec.containers[0].image === 'kite/web:v2'; }); }], ['api is back on v1', function (s) { return s.image('api') === 'kite/web:v1' && s.kget('Deployment', 'api').history.length >= 3; }]],
            hints: ['kubectl set image deployment/api web=kite/web:v2', 'kubectl rollout undo'],
            sol: ['kubectl set image deployment/api web=kite/web:v2', 'kubectl rollout status deployment/api', 'kubectl rollout undo deployment/api'] },
          { t: 'Settings and a password', from: 'Priya, team lead', story: 'In a new namespace called staging, create a ConfigMap app-settings with MODE=test, and a Secret db-pass with PASSWORD=s3cret.',
            setup: {}, goals: [['Namespace staging exists', function (s) { return !!s.kget('Namespace', 'staging'); }], ['The ConfigMap is in staging', function (s) { var c = s.kget('ConfigMap', 'app-settings', 'staging'); return !!c && c.data.MODE === 'test'; }], ['The Secret is in staging', function (s) { return !!s.kget('Secret', 'db-pass', 'staging'); }]],
            hints: ['kubectl create namespace, then add -n staging to each command.', 'kubectl create secret generic db-pass --from-literal=...'],
            sol: ['kubectl create namespace staging', 'kubectl create configmap app-settings --from-literal=MODE=test -n staging', 'kubectl create secret generic db-pass --from-literal=PASSWORD=s3cret -n staging'] }
        ],
        boss: { t: 'Launch the shop', from: 'Priya, team lead', story: 'In namespace shop: run a deployment shop with image kite/shop:v1 and 3 replicas, and a service shop on port 80.',
          setup: {}, goals: [['3 shop pods are ready in namespace shop', function (s) { return !!s.kget('Namespace', 'shop') && s.healthy('shop', 3, 'shop'); }], ['The service reaches them', function (s) { return !!s.kget('Namespace', 'shop') && s.endpoints('shop', 'shop').length === 3; }]],
          sol: ['kubectl create ns shop', 'kubectl create deployment shop --image=kite/shop:v1 --replicas=3 -n shop', 'kubectl expose deployment shop --port=80 -n shop'] },
        speed: ['Run 5 copies|kubectl scale deploy/web --replicas=5|kubectl replicas web 5|kubectl set scale web=5|kubectl grow web 5', 'Change the image|kubectl set image deploy/web web=img:v2|kubectl update image web|kubectl image web v2|kubectl set deploy v2', 'Go back to the last version|kubectl rollout undo deploy/web|kubectl rollback web|kubectl revert deploy/web|kubectl undo web', 'Create a service for a deployment|kubectl expose deploy web --port=80|kubectl service web 80|kubectl open web:80|kubectl publish web', 'Watch a rollout finish|kubectl rollout status deploy/web|kubectl wait web|kubectl get rollout|kubectl status web', 'Work in another namespace|kubectl get pods -n staging|kubectl get pods @staging|kubectl staging get pods|kubectl get pods --env=staging'],
        quiz: [['What does a Deployment do?', 'Keeps the chosen number of pods running and updates them gradually', 'Stores passwords', 'Gives a stable address', 'Adds nodes', 'Delete a pod and it is replaced.'],
          ['Why use a Service?', 'Pods change address; a service gives a stable one', 'To build images', 'To limit CPU', 'To store data', 'It selects pods by label.'],
          ['Are Secret values encrypted by default?', 'No, they are only base64 encoded unless encryption at rest is set up', 'Yes, always with AES', 'Yes, with your password', 'Secrets cannot be read at all', 'Restrict who can read them with RBAC.'],
          ['What happens in a rolling update?', 'New pods start and old ones stop a few at a time', 'All pods stop, then new ones start', 'Nodes reboot in turn', 'Only the service changes', 'This avoids downtime when pods have readiness checks.'],
          ['ConfigMap or Secret for a database password?', 'Secret', 'ConfigMap', 'The image', 'A label', 'Never bake passwords into images.']],
        match: ['Deployment|Manages copies of a pod', 'ReplicaSet|Keeps a set number of pods', 'Service|A stable address for pods', 'selector|Picks objects by their labels', 'ConfigMap|Non-secret settings', 'Secret|Sensitive values', 'namespace|A named area inside a cluster', 'rollback|Return to an earlier revision'],
        order: [['Safe update', 'Change, watch, verify, undo if needed.', 'kubectl set image deploy/web web=v2', 'kubectl rollout status deploy/web', 'Test the app', 'kubectl rollout undo deploy/web if it is broken']],
        bug: [['This service finds no pods', 3, 'The pods are labelled app: web, so the selector must match.', 'kind: Service', 'spec:', '  selector:', '    app: webapp'], ['This should scale in staging', 0, 'Without -n staging it acts on the default namespace.', 'kubectl scale deploy/web --replicas=3', 'kubectl get pods -n staging']]
      },
      {
        practice: 'On your cluster add a readiness probe and resource limits, create a Role for read-only access, and install a chart with Helm.',
        tasks: [
          { t: 'Limit the noisy app', from: 'Platform team', story: 'worker sometimes uses the whole node. Give it requests of cpu=100m,memory=128Mi and limits of cpu=500m,memory=256Mi.',
            setup: { k8s: k([D('worker', 'kite/worker:v1', 1)]) },
            goals: [['Requests and limits are set', function (s) { var r = s.kget('Deployment', 'worker').spec.template.spec.containers[0].resources; return !!r && !!r.requests && !!r.limits && r.requests.cpu === '100m' && r.limits.memory === '256Mi' && r.limits.cpu === '500m'; }]],
            hints: ['kubectl set resources has --requests and --limits.'], sol: ['kubectl set resources deployment/worker --requests=cpu=100m,memory=128Mi --limits=cpu=500m,memory=256Mi'] },
          { t: 'Fix the readiness probe', from: 'Ravi, developer', story: 'web pods run but never become ready. The app listens on port 80. Fix web.yaml and apply it.',
            setup: { files: { 'web.yaml': yaml('nginx:1.27') + '          ports:\n            - containerPort: 80\n          readinessProbe:\n            httpGet:\n              path: /\n              port: 8080\n' }, run: ['kubectl apply -f web.yaml'] },
            goals: [['web is ready', function (s) { return s.healthy('web', 2); }], ['The probe is still there', function (s) { return !!s.kget('Deployment', 'web').spec.template.spec.containers[0].readinessProbe; }]],
            hints: ['describe a pod and read the Unhealthy event.'],
            sol: ['kubectl describe pod web', { write: 'web.yaml', text: yaml('nginx:1.27') + '          ports:\n            - containerPort: 80\n          readinessProbe:\n            httpGet:\n              path: /\n              port: 80\n' }, 'kubectl apply -f web.yaml'] },
          { t: 'Read-only access for CI', from: 'Security team', story: 'The CI account ci (in default) may list and get pods, nothing more. Create a role pod-reader and bind it.',
            setup: { run: ['kubectl create serviceaccount ci'] },
            goals: [['ci can list pods', function (s) { return /^yes/.test(probe(s, 'list')) && /^yes/.test(probe(s, 'get')); }], ['ci cannot delete pods', function (s) { return probe(s, 'delete') === 'no' && !!s.kget('Role', 'pod-reader'); }]],
            hints: ['kubectl create role NAME --verb=... --resource=pods', 'create rolebinding with --role and --serviceaccount=default:ci, then check with kubectl auth can-i ... --as=system:serviceaccount:default:ci'],
            sol: ['kubectl create role pod-reader --verb=get,list --resource=pods', 'kubectl create rolebinding ci-reads --role=pod-reader --serviceaccount=default:ci', 'kubectl auth can-i list pods --as=system:serviceaccount:default:ci'] },
          { t: 'Scale by itself', from: 'Priya, team lead', story: 'Let web scale between 2 and 6 pods when CPU passes 70 percent.',
            setup: { k8s: k([D('web', 'nginx:1.27', 2)]) },
            goals: [['An autoscaler for web exists, 2 to 6', function (s) { var h = s.kget('HorizontalPodAutoscaler', 'web'); return !!h && h.spec.minReplicas === 2 && h.spec.maxReplicas === 6; }]],
            hints: ['kubectl autoscale deployment web --min= --max='], sol: ['kubectl autoscale deployment web --min=2 --max=6 --cpu-percent=70', 'kubectl get hpa'] },
          { t: 'Release with Helm', from: 'Ravi, developer', story: 'Install the chart ./shopchart as release shop. Then upgrade it to 3 replicas.',
            setup: { files: { shopchart: { 'Chart.yaml': 'name: shopchart\nversion: 0.1.0\n', 'values.yaml': 'image: kite/shop:v1\nreplicaCount: 1\n' } } },
            goals: [['shop is installed', function (s) { return !!s.k.releases.shop; }], ['It runs 3 pods', function (s) { return !!s.k.releases.shop && s.healthy('shop', 3); }]],
            hints: ['helm install NAME CHART', 'helm upgrade shop ./shopchart --set replicaCount=3'], sol: ['helm install shop ./shopchart', 'helm upgrade shop ./shopchart --set replicaCount=3', 'helm list'] }
        ],
        boss: { t: 'Production checklist', from: 'Platform team', story: 'Before launch, the deployment shop needs: 3 replicas, limits cpu=500m, an autoscaler up to 8, and a service on port 80.',
          setup: { k8s: k([D('shop', 'kite/shop:v1', 1, port)]) },
          goals: [['3 ready pods', function (s) { return s.healthy('shop', 3); }], ['CPU limit set', function (s) { var r = s.kget('Deployment', 'shop').spec.template.spec.containers[0].resources; return !!r && !!r.limits && r.limits.cpu === '500m'; }], ['Autoscaler up to 8', function (s) { var h = s.kget('HorizontalPodAutoscaler', 'shop'); return !!h && h.spec.maxReplicas === 8; }], ['Service reaches the pods', function (s) { return s.endpoints('shop').length >= 3; }]],
          sol: ['kubectl scale deploy/shop --replicas=3', 'kubectl set resources deploy/shop --limits=cpu=500m', 'kubectl autoscale deploy shop --min=3 --max=8', 'kubectl expose deploy shop --port=80'] },
        speed: ['Set CPU and memory limits|kubectl set resources|kubectl limit|kubectl set cpu|kubectl quota pod', 'Check what an account may do|kubectl auth can-i|kubectl whoami --can|kubectl rbac check|kubectl get permissions', 'Autoscale a deployment|kubectl autoscale|kubectl scale --auto|kubectl hpa new|kubectl set auto', 'Upgrade a Helm release|helm upgrade|helm update|helm apply|helm redeploy', 'Undo a Helm upgrade|helm rollback|helm undo|helm revert|helm downgrade'],
        quiz: [['Readiness versus liveness probe?', 'Readiness controls traffic; liveness restarts a stuck container', 'They are the same', 'Liveness controls traffic', 'Readiness restarts the node', 'A failing readiness probe removes the pod from the service.'],
          ['Requests versus limits?', 'Requests are used for scheduling; limits are the maximum', 'Limits are used for scheduling', 'Both are suggestions', 'Requests are per node', 'Exceeding a memory limit gets the container killed.'],
          ['What does an Ingress do?', 'Routes outside HTTP traffic to services', 'Stores files', 'Builds images', 'Encrypts etcd', 'It needs an ingress controller to work.'],
          ['What is a PersistentVolumeClaim?', 'A request for storage that outlives the pod', 'A backup of a pod', 'A type of secret', 'A node disk label', 'Data in a container\'s own filesystem is lost when it is replaced.'],
          ['What does RBAC control?', 'Who may do what with which resources', 'Network speed', 'Pod placement', 'Image size', 'Grant the least that is needed.'],
          ['What is a Helm chart?', 'A package of templated Kubernetes manifests', 'A monitoring graph', 'A node list', 'A container registry', 'Values change the output per environment.']],
        match: ['readiness probe|Is the pod ready for traffic?', 'liveness probe|Should the container be restarted?', 'Ingress|HTTP routing into the cluster', 'PVC|A request for storage', 'HPA|Adds or removes pods by load', 'Role|A list of allowed actions', 'RoleBinding|Gives a role to someone', 'release|An installed Helm chart'],
        order: [['Give an account limited access', 'Account, role, binding, check.', 'Create the service account', 'Create the role', 'Create the role binding', 'kubectl auth can-i']],
        bug: [['This probe never succeeds', 3, 'The container listens on 80, so the probe must too.', 'ports:', '  - containerPort: 80', 'readinessProbe:', '  httpGet: {path: /, port: 8080}'], ['This role is too powerful', 2, 'A read-only role should not include delete or a wildcard.', 'kubectl create role reader', '--resource=pods', '--verb=get,list,delete']]
      },
      {
        practice: 'On your cluster, break things on purpose: a wrong image tag, a crashing command, a huge CPU request, a wrong selector. Diagnose each with get, describe and logs.',
        tasks: [pull, crash, pending, noEndpoints, maintain],
        incidents: [pull, crash, pending, noEndpoints],
        boss: { t: 'Everything is red', from: 'On-call pager (P1)', mins: 15, story: 'Three things broke after a change: web cannot pull its image (use nginx:1.27), worker asks for too much CPU (250m is enough) and the web service finds no pods. Fix all three.',
          setup: { k8s: k([D('web', 'ngnix:1.27', 2, Object.assign({ name: 'nginx' }, port)), D('worker', 'kite/worker:v1', 1, { resources: { requests: { cpu: '6' } } }), S('web', 'wbe', 80)]) },
          goals: [['web is healthy', function (s) { return s.healthy('web', 2); }], ['worker is healthy', function (s) { return s.healthy('worker', 1); }], ['The service reaches web', function (s) { return s.endpoints('web').length === 2; }]],
          sol: ['kubectl get pods', 'kubectl set image deploy/web nginx=nginx:1.27', 'kubectl set resources deploy/worker --requests=cpu=250m', 'kubectl delete svc web', 'kubectl expose deploy web --port=80'] },
        speed: ['Logs of the crashed container|kubectl logs x --previous|kubectl logs x --old|kubectl describe x --logs|kubectl get x -w', 'Why is a pod Pending?|kubectl describe pod x|kubectl logs x|kubectl exec x|kubectl top x', 'Stop new pods landing on a node|kubectl cordon node-1|kubectl stop node-1|kubectl lock node-1|kubectl delete node-1', 'Evict pods before maintenance|kubectl drain node-1|kubectl empty node-1|kubectl evict node-1|kubectl scale node-1 --replicas=0', 'See what a service points at|kubectl get endpoints|kubectl get targets|kubectl get routes|kubectl get links', 'Recent events in order|kubectl get events --sort-by=.lastTimestamp|kubectl logs events|kubectl history|kubectl describe events --new'],
        quiz: [['CrashLoopBackOff means?', 'The container starts, exits and is retried with growing delays', 'The image is missing', 'No node has room', 'The service is wrong', 'Read logs, including --previous.'],
          ['First check for ImagePullBackOff?', 'The image name, tag and registry access', 'The CPU limit', 'The service selector', 'The node disk', 'describe shows the pull error.'],
          ['A service has no endpoints. Likely cause?', 'The selector matches no ready pods', 'The cluster has no DNS', 'The image is large', 'The namespace is empty of nodes', 'Compare labels, readiness and targetPort.'],
          ['drain versus cordon?', 'cordon stops new pods; drain also evicts the current ones', 'They are identical', 'drain deletes the node', 'cordon evicts pods', 'Uncordon when maintenance is done.'],
          ['A pod was OOMKilled. What happened?', 'It used more memory than its limit', 'The node ran out of disk', 'The image was corrupt', 'A probe was missing', 'Raise the limit or fix the leak.']],
        match: ['ImagePullBackOff|The image cannot be downloaded', 'CrashLoopBackOff|The container keeps exiting', 'Pending|Not yet scheduled onto a node', 'OOMKilled|Stopped for using too much memory', 'cordon|No new pods on this node', 'drain|Evict pods for maintenance', 'endpoints|The pod addresses behind a service', 'PodDisruptionBudget|Limits how many pods may be down at once'],
        order: [['Debug a failing pod', 'Status, events, logs, fix, verify.', 'kubectl get pods', 'kubectl describe pod NAME', 'kubectl logs NAME --previous', 'Fix the manifest and apply', 'kubectl rollout status']],
        bug: [['This maintenance causes trouble', 1, 'Drain before rebooting so pods move safely.', 'kubectl get nodes', 'sudo reboot   # run on node-1', 'kubectl uncordon node-1'], ['This fix is lost on the next deploy', 1, 'Change the manifest in Git, not only the live object.', 'kubectl describe pod web', 'kubectl edit deploy web', 'git commit -m "no change to commit"']]
      }
    ]
  });

  function probe(s, verb) {
    var r = s.run('kubectl auth can-i ' + verb + ' pods --as=system:serviceaccount:default:ci');
    s.ran.pop();
    return r.out.length ? r.out[0].s : '';
  }
})(typeof window !== 'undefined' ? window : globalThis);
