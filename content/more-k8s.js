(function (g) {
  'use strict';
  var G = g.G, D = g.k8s.deploy, S = g.k8s.svc;
  var port = { ports: [{ containerPort: 80 }] };
  var k = function (objects, extra) { return { k8s: Object.assign({ objects: objects || [] }, extra || {}) }; };
  var web = function (n) { return D('web', 'nginx:1.27', n || 2, port); };
  var healthy = function (name, n) { return [name + ' has ' + n + ' healthy pod(s)', function (s) { return s.healthy(name, n) && s.kget('Deployment', name).spec.replicas === n; }]; };
  var image = function (name, img) { return [name + ' runs ' + img, function (s) { return s.image(name) === img && s.healthy(name, 1); }]; };
  var obj = function (text, kind, name, test, ns) { return [text, function (s) { var o = s.kget(kind, name, ns); return !!o && (!test || test(o)); }]; };
  var eps = function (name, n) { return ['Service ' + name + ' reaches ' + n + ' pod(s)', function (s) { return s.endpoints(name).length === n; }]; };
  var res = function (name, kind, key, val) { return [name + ' ' + kind + ' ' + key + ' is ' + val, function (s) { var c = s.kget('Deployment', name).spec.template.spec.containers[0]; return ((c.resources || {})[kind] || {})[key] === val; }]; };
  var y = function (name, text) { return { write: name, text: text }; };
  var depYaml = function (name, img, n) { return 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: ' + name + '\nspec:\n  replicas: ' + n + '\n  selector:\n    matchLabels:\n      app: ' + name + '\n  template:\n    metadata:\n      labels:\n        app: ' + name + '\n    spec:\n      containers:\n        - name: ' + name + '\n          image: ' + img + '\n          ports:\n            - containerPort: 80\n'; };

  g.more('k8s', 0, [
    ['Which machines?', 'List the nodes in the cluster.', k(), [G.did('Listed the nodes', /^kubectl get (no|node|nodes)$/)], ['kubectl get nodes'], 'kubectl get nodes'],
    ['What is running?', 'List the pods, then the deployments.', k([web()]), [G.did('Listed pods', /^kubectl get (po|pod|pods)$/), G.did('Listed deployments', /^kubectl get (deploy|deployment|deployments)$/)], ['kubectl get pods', 'kubectl get deploy'], 'kubectl get TYPE'],
    ['More detail', 'Find out which node each pod runs on.', k([web()]), [G.did('Used the wide output', /^kubectl get pods? .*-o wide/)], ['kubectl get pods -o wide'], '-o wide'],
    ['Run a single pod', 'Start one pod called test with the image busybox.', k(), [obj('The pod test exists', 'Pod', 'test')], ['kubectl run test --image=busybox'], 'kubectl run NAME --image=IMAGE'],
    ['Delete the test pod', 'The pod test was only for a check. Delete it.', { k8s: { objects: [] }, run: ['kubectl run test --image=busybox'] }, [G.is('test is gone', function (s) { return !s.kget('Pod', 'test'); })], ['kubectl delete pod test'], 'kubectl delete pod NAME'],
    ['Your first deployment', 'Create a deployment called web with the image nginx:1.27 from the command line.', k(), [image('web', 'nginx:1.27')], ['kubectl create deployment web --image=nginx:1.27', 'kubectl get pods'], 'kubectl create deployment'],
    ['Describe a pod', 'Read the details and events of the web pod.', k([web(1)]), [G.seen('Described a pod', 'describe:pod')], ['kubectl describe pod web'], 'kubectl describe pod NAME'],
    ['Make a namespace', 'The QA team needs its own space. Create the namespace qa.', k(), [obj('Namespace qa exists', 'Namespace', 'qa')], ['kubectl create namespace qa', 'kubectl get ns'], 'kubectl create namespace'],
    ['Look in another namespace', 'A deployment runs in the namespace qa. List the pods there.', { run: ['kubectl create namespace qa', 'kubectl create deployment api --image=nginx -n qa'] }, [G.did('Listed pods in qa', /^kubectl get pods? .*(-n qa|--namespace=qa)/)], ['kubectl get pods -n qa'], '-n NAMESPACE'],
    ['See everything', 'List pods in all namespaces at once.', k([web()]), [G.did('Listed all namespaces', /^kubectl get pods? (-A|--all-namespaces)/)], ['kubectl get pods -A'], '-A'],
    ['Show the YAML', 'Print the web deployment as YAML to see how it is defined.', k([web()]), [G.did('Printed YAML', /^kubectl get (deploy|deployment) web -o ?=?yaml/)], ['kubectl get deployment web -o yaml'], '-o yaml'],
    ['Apply a file', 'web.yaml describes a deployment. Apply it and check the pods.', Object.assign(k(), { files: { 'web.yaml': depYaml('web', 'nginx:1.27', 2) } }), [healthy('web', 2)], ['cat web.yaml', 'kubectl apply -f web.yaml', 'kubectl get pods'], 'kubectl apply -f FILE']
  ]);

  g.more('k8s', 1, [
    ['Scale up', 'Traffic is high. Run 4 copies of web.', k([web()]), [healthy('web', 4)], ['kubectl scale deployment web --replicas=4'], 'kubectl scale'],
    ['Scale down', 'The sale is over. Go back to 1 copy of web.', k([web(5)]), [healthy('web', 1)], ['kubectl scale deploy/web --replicas=1'], 'kubectl scale'],
    ['Internal address for the API', 'Create a service for the deployment api on port 80.', k([D('api', 'nginx:1.27', 2, port)]), [eps('api', 2)], ['kubectl expose deployment api --port=80', 'kubectl get endpoints'], 'kubectl expose'],
    ['Outside access', 'Make web reachable from outside with a NodePort service called web-public on port 80.', k([web()]), [obj('web-public is a NodePort service', 'Service', 'web-public', function (o) { return o.spec.type === 'NodePort'; })], ['kubectl expose deploy web --port=80 --type=NodePort --name=web-public'], '--type and --name'],
    ['New release', 'Update web to the image nginx:alpine and wait for the rollout.', k([web()]), [image('web', 'nginx:alpine'), G.did('Waited for the rollout', /^kubectl rollout status/)], ['kubectl set image deployment/web nginx=nginx:alpine', 'kubectl rollout status deployment/web'], 'set image, then rollout status. The container is called nginx.'],
    ['Release history', 'Before changing anything, see the history of web.', { run: ['kubectl create deployment web --image=nginx:1.27', 'kubectl set image deploy/web nginx=nginx:alpine'] }, [G.did('Viewed the history', /^kubectl rollout history/)], ['kubectl rollout history deployment/web'], 'rollout history'],
    ['Back to the first version', 'The last two releases were bad. Return web to revision 1.', { run: ['kubectl create deployment web --image=nginx:1.27', 'kubectl set image deploy/web nginx=nginx:alpine', 'kubectl set image deploy/web nginx=httpd'] }, [image('web', 'nginx:1.27')], ['kubectl rollout history deploy/web', 'kubectl rollout undo deploy/web --to-revision=1'], '--to-revision'],
    ['A settings map', 'Create a ConfigMap app-settings with LOG_LEVEL=info.', k(), [obj('app-settings holds LOG_LEVEL', 'ConfigMap', 'app-settings', function (o) { return o.data.LOG_LEVEL === 'info'; })], ['kubectl create configmap app-settings --from-literal=LOG_LEVEL=info'], '--from-literal'],
    ['Store a password', 'Create a secret db-secret with PASSWORD=s3cret.', k(), [obj('db-secret holds PASSWORD', 'Secret', 'db-secret', function (o) { return o.data.PASSWORD === 's3cret'; })], ['kubectl create secret generic db-secret --from-literal=PASSWORD=s3cret'], 'create secret generic'],
    ['Set a variable', 'Add the environment variable MODE=prod to web.', k([web()]), [G.is('web has MODE=prod', function (s) { return (s.kget('Deployment', 'web').spec.template.spec.containers[0].env || []).some(function (e) { return e.name === 'MODE' && e.value === 'prod'; }); })], ['kubectl set env deployment/web MODE=prod'], 'set env'],
    ['Labels filter', 'Show only the pods labelled app=api.', k([web(), D('api', 'nginx', 1)]), [G.did('Filtered by label', /^kubectl get pods? .*-l app=api/)], ['kubectl get pods -l app=api'], '-l key=value']
  ]);

  g.more('k8s', 2, [
    ['Guaranteed CPU', 'Give web a CPU request of 100m.', k([web()]), [res('web', 'requests', 'cpu', '100m'), healthy('web', 2)], ['kubectl set resources deployment/web --requests=cpu=100m'], 'set resources --requests'],
    ['Memory ceiling', 'Stop web from using more than 256Mi of memory.', k([web()]), [res('web', 'limits', 'memory', '256Mi')], ['kubectl set resources deployment/web --limits=memory=256Mi'], '--limits'],
    ['Autoscale the API', 'Let api scale between 2 and 8 copies.', k([D('api', 'nginx', 2)]), [obj('The autoscaler allows 2 to 8', 'HorizontalPodAutoscaler', 'api', function (o) { return o.spec.minReplicas === 2 && o.spec.maxReplicas === 8; })], ['kubectl autoscale deployment api --min=2 --max=8 --cpu-percent=70', 'kubectl get hpa'], 'kubectl autoscale'],
    ['A service account for CI', 'Create the service account deployer.', k(), [obj('deployer exists', 'ServiceAccount', 'deployer')], ['kubectl create serviceaccount deployer'], 'create serviceaccount'],
    ['Role to manage deployments', 'Create a role deploy-role that may get, list and update deployments.', k(), [obj('deploy-role has those verbs', 'Role', 'deploy-role', function (o) { var v = o.rules[0].verbs.sort().join(); return v === 'get,list,update' && o.rules[0].resources.indexOf('deployments') >= 0; })], ['kubectl create role deploy-role --verb=get,list,update --resource=deployments'], 'create role --verb --resource'],
    ['Bind and verify', 'Bind the role deploy-role to the service account default:deployer and check it may update deployments.', { run: ['kubectl create serviceaccount deployer', 'kubectl create role deploy-role --verb=update --resource=deployments'] }, [obj('The binding exists', 'RoleBinding', 'deployer-binding'), G.did('Checked with can-i', /^kubectl auth can-i update deployments/)], ['kubectl create rolebinding deployer-binding --role=deploy-role --serviceaccount=default:deployer', 'kubectl auth can-i update deployments --as=system:serviceaccount:default:deployer'], 'create rolebinding, then auth can-i --as'],
    ['Isolate production', 'Create namespace prod and deploy web (nginx:1.27) inside it.', k(), [obj('web exists in prod', 'Deployment', 'web', null, 'prod'), G.is('Its pods are healthy', function (s) { return s.healthy('web', 1, 'prod'); })], ['kubectl create namespace prod', 'kubectl create deployment web --image=nginx:1.27 -n prod'], '-n prod'],
    ['Default namespace', 'You will work in qa all day. Make it your default namespace.', { run: ['kubectl create namespace qa'] }, [G.is('qa is the default', function (s) { return s.k.ns === 'qa'; })], ['kubectl config set-context --current --namespace=qa'], 'config set-context'],
    ['Upgrade with Helm', 'Release shop is installed from ./chart with 1 copy. Upgrade it to 4.', { files: { chart: { 'Chart.yaml': 'name: chart\n', 'values.yaml': 'image: nginx:1.27\nreplicaCount: 1\n' } }, run: [] }, [G.did('Installed the chart', /^helm install shop/), healthy('shop', 4)], ['helm install shop ./chart', 'helm upgrade shop ./chart --set replicaCount=4'], 'helm install, then helm upgrade --set'],
    ['Roll back a chart', 'Upgrade shop to the image nginx:broken-tag, see it fail, then roll the release back.', { files: { chart: { 'Chart.yaml': 'name: chart\n', 'values.yaml': 'image: nginx:1.27\nreplicaCount: 2\n' } } }, [G.did('Rolled back', /^helm rollback shop/), healthy('shop', 2)], ['helm install shop ./chart', 'helm upgrade shop ./chart --set image=nginx:broken-tag', 'helm history shop', 'helm rollback shop 1'], 'helm rollback NAME REVISION']
  ]);

  var badImage = function (name, bad, good) {
    return [name + ' cannot start', 'The ' + name + ' pods are stuck. The image should be ' + good + '.', k([D(name, bad, 2, { name: name })]),
      [G.seen('Looked at why', 'describe:pod'), image(name, good)], ['kubectl get pods', 'kubectl describe pod ' + name, 'kubectl set image deploy/' + name + ' ' + name + '=' + good], 'describe shows the event; set image fixes it.'];
  };
  var hungry = function (name, ask) {
    return [name + ' is Pending', name + ' never gets scheduled. 200m of CPU is enough.', k([D(name, 'nginx:1.27', 1, { resources: { requests: { cpu: ask } } })]),
      [G.seen('Read the event', 'describe:pod'), healthy(name, 1)], ['kubectl describe pod ' + name, 'kubectl set resources deploy/' + name + ' --requests=cpu=200m'], 'Lower the request.'];
  };
  var selector = function (name, wrong) {
    return [name + ' service is silent', 'Nothing answers through the service ' + name + ', yet its pods run.', k([D(name, 'nginx:1.27', 2, port), S(name, wrong, 80)]),
      [eps(name, 2)], ['kubectl get endpoints', 'kubectl delete svc ' + name, 'kubectl expose deploy ' + name + ' --port=80'], 'Compare the selector with the pod labels.'];
  };
  g.more('k8s', 3, [
    badImage('cart', 'ngnix:1.27', 'nginx:1.27'),
    badImage('search', 'redis:99', 'redis:7'),
    hungry('reports', '4'),
    hungry('indexer', '2500m'),
    selector('checkout', 'chekout'),
    selector('profile', 'profiles'),
    ['Missing settings', 'mail pods show CreateContainerConfigError: they need the ConfigMap mail-config with HOST=smtp.local.', k([D('mail', 'nginx:1.27', 1, { envFrom: [{ configMapRef: { name: 'mail-config' } }] })]),
      [healthy('mail', 1)], ['kubectl describe pod mail', 'kubectl create configmap mail-config --from-literal=HOST=smtp.local'], 'describe names the missing object.'],
    ['Bad release on a busy day', 'The newest release of web is crashing. Roll it back.', { run: ['kubectl create deployment web --image=nginx:1.27 --replicas=3', 'kubectl set image deploy/web nginx=nginx:oops'] },
      [image('web', 'nginx:1.27'), G.did('Used rollout undo', /^kubectl rollout undo/)], ['kubectl get pods', 'kubectl rollout undo deploy/web'], 'rollout undo'],
    ['API has no database address', 'orders (image kite/api:v2) keeps restarting. It needs DB_URL=postgres://db:5432/orders.', k([D('orders', 'kite/api:v2', 2)]),
      [G.seen('Read the logs', 'logs:orders'), healthy('orders', 2)], ['kubectl logs deploy/orders', 'kubectl set env deploy/orders DB_URL=postgres://db:5432/orders'], 'The log says what is missing.'],
    ['Scaled to nothing', 'The whole shop is down. Someone scaled web to zero. Bring back 3 copies and confirm the service.', k([web(0), S('web', 'web', 80)]),
      [healthy('web', 3), eps('web', 3)], ['kubectl get deploy', 'kubectl scale deploy/web --replicas=3', 'kubectl get endpoints'], 'scale'],
    ['Node left cordoned', 'New pods pile onto one node: node-2 was left cordoned after maintenance.', { k8s: { objects: [web()] }, run: ['kubectl cordon node-2'] },
      [G.is('node-2 accepts pods again', function (s) { return !s.kget('Node', 'node-2').spec.unschedulable; })], ['kubectl get nodes', 'kubectl uncordon node-2'], 'uncordon']
  ]);
})(typeof window !== 'undefined' ? window : globalThis);
