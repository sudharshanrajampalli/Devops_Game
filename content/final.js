/* The final project: ship one app end to end, then break it and fix it. */
(function (g) {
  'use strict';
  var has = g.has;
  var dockerfile = 'FROM node:22-alpine\nWORKDIR /app\nCOPY . .\nUSER node\nCMD ["node","server.js"]\n';
  var workflow = 'name: ci\non: [push, workflow_dispatch]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: npm test\n';
  var tf = 'provider "aws" {\n  region = "ap-south-1"\n}\nresource "aws_eks_cluster" "app" {\n  name = "kite-prod"\n}\n';
  var manifest = 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: shop\nspec:\n  replicas: 3\n  selector:\n    matchLabels:\n      app: shop\n  template:\n    metadata:\n      labels:\n        app: shop\n    spec:\n      containers:\n        - name: shop\n          image: kite/shop:v1\n          ports:\n            - containerPort: 80\n---\napiVersion: v1\nkind: Service\nmetadata:\n  name: shop\nspec:\n  selector:\n    app: shop\n  ports:\n    - port: 80\n';
  var URL = 'git@github.com:kite/shop.git';

  g.FINAL = {
    id: 'final-project', title: 'Ship the shop, end to end', from: 'Priya, team lead',
    story: 'This is your own delivery, from code to production. You are in ~/shop, which holds server.js and package.json.\n\n1. Put the code in Git and push it to ' + URL + '.\n2. Write a Dockerfile (non-root) and build the image kite/shop:v1, then push it.\n3. Add .github/workflows/ci.yml that tests on push.\n4. In ~/shop/infra write Terraform for an EKS cluster named kite-prod and apply it.\n5. Write k8s.yaml: a deployment shop (3 replicas, image kite/shop:v1, port 80) and a service, and apply it.\n6. Check it with a PromQL query for up.\n7. Break it: scale shop to 0. See it, then fix it.',
    setup: { cwd: '~/shop', files: { shop: { 'server.js': 'listen(80)\n', 'package.json': '{"name":"shop"}\n', infra: {} } }, mon: { series: [{ name: 'up', labels: { job: 'shop' }, value: 1 }] } },
    goals: [
      { text: 'Code is committed and pushed', done: function (s) { var c = s.pushed(URL, 'main'); return !!c && !!c.files['server.js']; } },
      { text: 'Image kite/shop:v1 is built as non-root and pushed', done: function (s) { var i = s.d.registry['kite/shop:v1']; return !!i && i.user !== 'root'; } },
      { text: 'A workflow ran green', done: function (s) { return s.lastRun().result === 'success'; } },
      { text: 'Terraform created the cluster kite-prod', done: function (s) { return !!s.cloudGet('eks', 'kite-prod'); } },
      { text: 'shop runs 3 pods behind a service', done: function (s) { return s.healthy('shop', 3) && s.endpoints('shop').length === 3; } },
      { text: 'Monitored with a query', done: function (s) { return s.asked(/up/); } },
      { text: 'Broke it and fixed it', done: function (s) { return s.did(/^kubectl scale .*shop.*--replicas[= ]0/) && s.healthy('shop', 3); } }
    ],
    solution: [
      { write: 'Dockerfile', text: dockerfile },
      { write: '.github/workflows/ci.yml', text: workflow },
      'git init', 'git add .', 'git commit -m "first release"', 'git remote add origin ' + URL, 'git push -u origin main',
      'docker build -t kite/shop:v1 .', 'docker push kite/shop:v1',
      'cd infra', { write: 'main.tf', text: tf }, 'terraform init', 'terraform apply -auto-approve', 'cd ..',
      { write: 'k8s.yaml', text: manifest }, 'kubectl apply -f k8s.yaml', 'kubectl get pods',
      "promtool query instant http://localhost:9090 'up'",
      'kubectl scale deploy/shop --replicas=0', 'kubectl get pods', 'kubectl scale deploy/shop --replicas=3'
    ]
  };
  /* The workflow folder has to exist before the editor can save into it. */
  g.FINAL.setup.files.shop['.github'] = { workflows: {} };
})(typeof window !== 'undefined' ? window : globalThis);
