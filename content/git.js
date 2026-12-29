/* Git sub game. */
(function (g) {
  'use strict';
  var has = g.has;
  var URL = 'git@github.com:kite/shop.git';
  var app = { 'app.py': 'print("shop v1")\n', 'config.yml': 'port: 8080\n' };
  var base = ['git init', 'git add .', 'git commit -m "first version"'];
  var remote = base.concat(['git remote add origin ' + URL, 'git push -u origin main']);
  function shop(extra, files) { return { cwd: '~/shop', files: { shop: files || app }, run: (extra || []) }; }
  var msgs = function (s, branch) { return s.commits('~/shop', branch).map(function (c) { return c.msg; }); };

  var conflictSetup = shop(base.concat(['git switch -c feature', { write: 'config.yml', text: 'port: 9000\n' }, 'git commit -am "use port 9000"', 'git switch main', { write: 'config.yml', text: 'port: 8081\n' }, 'git commit -am "use port 8081"']));
  var conflictTask = {
    t: 'Merge conflict before release', from: 'Priya, team lead (P2)', story: 'Merge the branch feature into main. Both changed the port. The team agreed the port is 9000.',
    setup: conflictSetup,
    goals: [['config.yml says port 9000, without markers', function (s) { return (s.text('~/shop/config.yml') || '').trim() === 'port: 9000'; }], ['The merge is committed', function (s) { return s.commits('~/shop')[0].parents.length === 2 && s.isClean('~/shop'); }]],
    hints: ['git merge feature, then open the file.', 'Delete the <<<<<<<, ======= and >>>>>>> lines, then git add and git commit.'],
    sol: ['git merge feature || git status', { write: 'config.yml', text: 'port: 9000\n' }, 'git add config.yml', 'git commit -m "merge feature"'], mins: 6
  };
  var rollback = {
    t: 'Roll back a bad release', from: 'On-call pager (P1)', story: 'The last commit on main broke checkout and it is already pushed. Undo it without rewriting shared history, and push the fix.',
    setup: shop(remote.concat([{ write: 'app.py', text: 'raise SystemExit("broken")\n' }, 'git commit -am "new checkout flow"', 'git push'])),
    goals: [['app.py works again', function (s) { return has(s, '~/shop/app.py', /shop v1/); }], ['A revert commit is pushed', function (s) { var c = s.pushed(URL, 'main'); return !!c && /^Revert/.test(c.msg); }]],
    hints: ['git log --oneline shows the bad commit.', 'git revert adds a new commit that undoes an old one. Then git push.'],
    sol: ['git log --oneline', 'git revert HEAD', 'git push'], mins: 5
  };
  var rejected = {
    t: 'Push rejected', from: 'Ravi, developer (P2)', story: 'You have a commit ready but the push is rejected, because a teammate pushed first. Get both changes onto the server. Do not force push.',
    setup: shop(remote.concat(['_teammate ' + URL + ' main README.md "shop docs" "add readme"', { write: 'app.py', text: 'print("shop v2")\n' }, 'git commit -am "v2"'])),
    goals: [['Your change is on the server', function (s) { var c = s.pushed(URL, 'main'); return !!c && /v2/.test(c.files['app.py']); }], ['The teammate\'s README is there too', function (s) { var c = s.pushed(URL, 'main'); return !!c && !!c.files['README.md'] && /v2/.test(c.files['app.py']); }]],
    hints: ['Pull before you push.', 'git pull merges their work into yours.'],
    sol: ['git push || git pull', 'git push'], mins: 5
  };
  var secret = {
    t: 'A password got committed', from: 'Security team (P1)', story: 'secrets.env was committed by mistake in the last commit, not yet pushed. Remove it from Git but keep the file on disk, and stop it being added again.',
    setup: shop(base.concat([{ write: 'secrets.env', text: 'DB_PASSWORD=hunter2\n' }, 'git add .', 'git commit -m "add settings"'])),
    goals: [['The latest commit no longer has secrets.env', function (s) { return s.committed('~/shop', 'secrets.env') === undefined; }], ['The file is still on disk', function (s) { return s.exists('~/shop/secrets.env'); }], ['.gitignore lists it', function (s) { return /secrets\.env/.test(s.committed('~/shop', '.gitignore') || ''); }]],
    hints: ['git rm --cached removes from Git only.', 'Add the name to .gitignore, then commit --amend. Also change the password in real life.'],
    sol: ['git rm --cached secrets.env', 'echo secrets.env > .gitignore', 'git add .gitignore', 'git commit --amend -m "add settings"'], mins: 6
  };

  g.tool({
    id: 'git', name: 'Git', tagline: 'Keep the history of your code and work with a team',
    levels: [
      {
        practice: 'Install Git, make a repository for your notes, and make three commits. Read git log after each.',
        tasks: [
          { t: 'Put the project under Git', from: 'Priya, team lead', story: 'The shop folder has code but no history. Start a repository and make the first commit with everything in it.',
            setup: shop([]),
            goals: [['A repository exists', function (s) { return !!s.repo('~/shop'); }], ['Both files are committed', function (s) { return s.committed('~/shop', 'app.py') !== undefined && s.committed('~/shop', 'config.yml') !== undefined; }]],
            hints: ['git init starts a repository.', 'git add . stages, git commit -m "message" records.'],
            sol: ['git init', 'git add .', 'git commit -m "first version"'] },
          { t: 'Save your change', from: 'Ravi, developer', story: 'Change the port in config.yml to 9090 and commit it. Look at what changed before you commit.',
            setup: shop(base),
            goals: [['Review the change', function (s) { return s.did(/^git diff/); }], ['Port 9090 is committed', function (s) { return /9090/.test(s.committed('~/shop', 'config.yml') || ''); }]],
            hints: ['Edit with nano config.yml.', 'git diff shows unstaged changes.'],
            sol: [{ write: 'config.yml', text: 'port: 9090\n' }, 'git diff', 'git commit -am "move to port 9090"'] },
          { t: 'Get the team repository', from: 'Priya, team lead', story: 'You are on a new laptop. Clone ' + URL + ' into your home folder and look at its history.',
            setup: { files: { seed: app }, run: ['cd seed'].concat(remote, ['cd ..', 'rm -r seed']) },
            goals: [['The repository is cloned', function (s) { return !!s.repo('~/shop'); }], ['The history was read', function (s) { return s.did(/^git log/); }]],
            hints: ['git clone URL', 'cd shop, then git log.'],
            sol: ['git clone ' + URL, 'cd shop', 'git log --oneline'] }
        ],
        boss: { t: 'First ticket, start to finish', from: 'Priya, team lead', story: 'In ~/shop: create a repository, commit what is there, then add a file README.md and commit it as a second commit. Leave nothing uncommitted.',
          setup: shop([]),
          goals: [['There are two commits', function (s) { return s.commits('~/shop').length === 2; }], ['README.md is in the latest', function (s) { return s.committed('~/shop', 'README.md') !== undefined; }], ['The working tree is clean', function (s) { return s.isClean('~/shop'); }]],
          sol: ['git init', 'git add .', 'git commit -m "first"', 'echo "# Shop" > README.md', 'git add README.md', 'git commit -m "add readme"'] },
        speed: ['Start a repository|git init|git start|git new|git create', 'Stage every change|git add .|git commit .|git stage-all|git push .', 'Record staged changes|git commit -m "msg"|git save -m "msg"|git add -m "msg"|git push -m "msg"',
          'See what is changed or staged|git status|git state|git show-all|git check', 'See unstaged line changes|git diff|git log|git blame-all|git changes', 'See history, one line each|git log --oneline|git history|git diff --oneline|git status --log', 'Copy a remote repository|git clone URL|git pull URL|git copy URL|git init URL'],
        quiz: [['What is a commit?', 'A saved snapshot of the project with a message', 'A copy on another computer', 'A list of ignored files', 'A running program', 'Each commit points to its parent, which forms the history.'],
          ['What is the staging area?', 'Where you choose what goes into the next commit', 'A test server', 'A backup of the repository', 'The remote repository', 'git add stages; git commit records what is staged.'],
          ['Git versus GitHub?', 'Git is the tool; GitHub is a service that hosts Git repositories', 'They are the same', 'GitHub is the command line version', 'Git only works on GitHub', 'Git works fully offline.'],
          ['Does git commit upload your work?', 'No, it records locally until you push', 'Yes, always', 'Only on main', 'Only with -m', 'Push sends commits to a remote.'],
          ['What does git clone give you?', 'A full copy including history', 'Only the latest files', 'Only the history', 'A link to the server', 'Every clone is a complete repository.'],
          ['What makes a good commit message?', 'It says what changed and why', 'It is always "update"', 'It lists your name', 'It is left empty', 'Your future self reads it at 2am.']],
        match: ['repository|A project and its history', 'commit|A recorded snapshot', 'staging area|Changes chosen for the next commit', 'working tree|The files as you see and edit them', 'remote|A copy of the repository elsewhere', 'clone|To copy a repository with its history', 'push|Send your commits to a remote', 'pull|Fetch and merge others\' commits'],
        order: [['Your first commit', 'Init, stage, commit, check.', 'git init', 'git add .', 'git commit -m "first"', 'git log'], ['Share a change', 'Edit, check, stage, commit, push.', 'edit the file', 'git diff', 'git add app.py', 'git commit -m "fix"', 'git push']],
        bug: [['This should commit the new file', 1, 'A new file must be added first. commit -a only covers tracked files.', 'echo hi > new.txt', 'git commit -am "add new.txt"', 'git log'], ['This should publish the commit', 2, 'commit again does not upload. Use git push.', 'git add .', 'git commit -m "fix"', 'git commit -m "upload"']]
      },
      {
        practice: 'On GitHub, create a repository, push to it, make a branch, open a pull request and merge it.',
        tasks: [
          { t: 'Work on a branch', from: 'Priya, team lead', story: 'Never work straight on main. Create a branch called login, add a file login.py there and commit it.',
            setup: shop(base),
            goals: [['login.py is committed on branch login', function (s) { return s.committed('~/shop', 'login.py', 'login') !== undefined; }], ['main does not have it', function (s) { return s.committed('~/shop', 'login.py', 'main') === undefined && !!s.repo('~/shop').branches.login; }]],
            hints: ['git switch -c login creates and moves to a branch.'],
            sol: ['git switch -c login', 'touch login.py', 'git add login.py', 'git commit -m "add login"'] },
          { t: 'Merge the finished feature', from: 'Ravi, developer', story: 'The branch search is reviewed. Merge it into main, then delete the branch.',
            setup: shop(base.concat(['git switch -c search', 'touch search.py', 'git add .', 'git commit -m "search"', 'git switch main'])),
            goals: [['main has search.py', function (s) { return s.committed('~/shop', 'search.py', 'main') !== undefined; }], ['The branch is deleted', function (s) { return !s.repo('~/shop').branches.search; }]],
            hints: ['Be on main, then git merge search.', 'git branch -d search'],
            sol: ['git merge search', 'git branch -d search'] },
          { t: 'Undo a change you did not mean', from: 'You', story: 'While testing you broke app.py and staged a junk change to config.yml. Put both files back as they were committed.',
            setup: shop(base.concat([{ write: 'app.py', text: 'oops\n' }, { write: 'config.yml', text: 'junk\n' }, 'git add config.yml'])),
            goals: [['Both files match the last commit', function (s) { return s.isClean('~/shop') && has(s, '~/shop/app.py', /v1/); }]],
            hints: ['git restore FILE discards changes. --staged unstages.'],
            sol: ['git restore --staged config.yml', 'git restore app.py config.yml'] },
          { t: 'Get your branch reviewed', from: 'Priya, team lead', story: 'Create a branch fix-typo, change anything in app.py, commit, and push the branch so it can be reviewed.',
            setup: shop(remote),
            goals: [['The branch is on the server', function (s) { return !!s.pushed(URL, 'fix-typo'); }], ['It holds your change', function (s) { var c = s.pushed(URL, 'fix-typo'); return !!c && c.files['app.py'] !== app['app.py']; }]],
            hints: ['git push -u origin fix-typo'],
            sol: ['git switch -c fix-typo', 'echo "print(1)" >> app.py', 'git commit -am "fix typo"', 'git push -u origin fix-typo'] }
        ],
        boss: { t: 'Sprint task', from: 'Priya, team lead', story: 'Create branch cart, add cart.py, commit it. Merge it into main, delete the branch, and push main.',
          setup: shop(remote),
          goals: [['The server\'s main has cart.py', function (s) { var c = s.pushed(URL, 'main'); return !!c && c.files['cart.py'] !== undefined; }], ['The cart branch is gone', function (s) { return !s.repo('~/shop').branches.cart && s.did(/^git (switch -c|checkout -b|branch) cart/); }]],
          sol: ['git switch -c cart', 'touch cart.py', 'git add cart.py', 'git commit -m "cart"', 'git switch main', 'git merge cart', 'git branch -d cart', 'git push'] },
        speed: ['Create a branch and switch to it|git switch -c feat|git branch feat|git switch feat|git new feat', 'Merge feat into the current branch|git merge feat|git pull feat|git join feat|git push feat', 'Discard changes in a file|git restore app.py|git delete app.py|git revert app.py|git clean app.py',
          'Unstage a file|git restore --staged f|git rm f|git unadd f|git reset --hard f', 'Delete a merged branch|git branch -d feat|git switch -d feat|git rm feat|git delete feat', 'Set the upstream on first push|git push -u origin feat|git push feat|git pull -u feat|git remote push feat', 'Get and merge remote changes|git pull|git fetch|git clone|git push'],
        quiz: [['fetch versus pull?', 'fetch downloads; pull downloads and then merges', 'They are identical', 'pull downloads; fetch merges', 'fetch uploads', 'fetch is safe to run at any time.'],
          ['What is a fast-forward merge?', 'The branch pointer just moves ahead, with no merge commit', 'A merge that skips tests', 'A merge with conflicts', 'A forced push', 'Possible when the target has no new commits of its own.'],
          ['What is a pull request?', 'A request to review and merge a branch', 'Another name for git pull', 'A request for access', 'A bug report', 'It is a feature of hosting services, not of Git itself.'],
          ['Why branch for each feature?', 'So unfinished work does not affect main', 'Git requires it', 'To save disk space', 'To hide code', 'main stays releasable.'],
          ['What does .gitignore do?', 'Keeps untracked files matching it out of commits', 'Deletes files', 'Removes files already committed', 'Encrypts files', 'A tracked file stays tracked until you git rm --cached it.']],
        match: ['branch|A movable name for a line of commits', 'HEAD|Where you are now', 'merge|Join two lines of work', 'upstream|The remote branch yours follows', 'fast-forward|Moving a branch ahead without a merge commit', 'pull request|A review before merging', 'origin|The usual name of the main remote', 'tag|A fixed name for one commit'],
        order: [['Feature branch flow', 'Branch, work, push, review, merge.', 'git switch -c feature', 'git commit -am "work"', 'git push -u origin feature', 'Open a pull request', 'Merge after review']],
        bug: [['This should merge feature into main', 1, 'You must switch to main first; this merges main into feature.', 'git switch feature', 'git merge main', 'git push'], ['This should undo only the staging', 1, '--hard throws away the work too. Use git restore --staged app.py', 'git add app.py', 'git reset --hard', 'git status']]
      },
      {
        practice: 'Practise git stash, git tag and git revert on a scratch repository.',
        tasks: [
          { t: 'Hotfix in the middle of other work', from: 'Ravi, developer', story: 'You have unfinished edits in app.py. Set them aside, change config.yml to port 80 and commit that, then bring your edits back.',
            setup: shop(base.concat([{ write: 'app.py', text: 'half done\n' }])),
            goals: [['Port 80 is committed, without the unfinished work', function (s) { return /port: 80\n/.test(s.committed('~/shop', 'config.yml') || '') && /v1/.test(s.committed('~/shop', 'app.py')); }], ['Your edits are back', function (s) { return has(s, '~/shop/app.py', /half done/) && /port: 80\n/.test(s.committed('~/shop', 'config.yml')); }]],
            hints: ['git stash saves changes aside.', 'git stash pop brings them back.'],
            sol: ['git stash', { write: 'config.yml', text: 'port: 80\n' }, 'git commit -am "use port 80"', 'git stash pop'] },
          { t: 'Tag the release', from: 'Priya, team lead', story: 'Tag the current commit v1.0.0 and push the tag to the server.',
            setup: shop(remote),
            goals: [['The server has tag v1.0.0', function (s) { return !!s.git.remotes[URL].tags['v1.0.0']; }]],
            hints: ['git tag v1.0.0, then git push origin v1.0.0'],
            sol: ['git tag v1.0.0', 'git push origin v1.0.0'] },
          conflictTask,
          secret
        ],
        boss: { t: 'Release day', from: 'Priya, team lead', story: 'Merge branch feature into main and fix the conflict (the port is 9000). Tag the result v2.0.0, then push main and the tag.',
          setup: shop(remote.concat(conflictSetup.run.slice(base.length))),
          goals: [['The server\'s main uses port 9000', function (s) { var c = s.pushed(URL, 'main'); return !!c && c.files['config.yml'].trim() === 'port: 9000'; }], ['Tag v2.0.0 is on the server', function (s) { return !!s.git.remotes[URL].tags['v2.0.0']; }]],
          sol: ['git merge feature || git status', { write: 'config.yml', text: 'port: 9000\n' }, 'git add config.yml', 'git commit -m "merge feature"', 'git tag v2.0.0', 'git push', 'git push origin v2.0.0'] },
        speed: ['Set work aside for later|git stash|git save|git shelve|git pause', 'Bring stashed work back|git stash pop|git unstash|git restore stash|git pop', 'Name a release|git tag v1.0.0|git release v1.0.0|git label v1.0.0|git branch --release', 'Abort a conflicted merge|git merge --abort|git merge --stop|git abort|git reset merge-only', 'Stop tracking but keep the file|git rm --cached f|git rm f|rm f|git ignore f', 'Change the last commit|git commit --amend|git commit --redo|git edit HEAD|git rebase --last'],
        quiz: [['What do conflict markers show?', 'Your version and the incoming version of the same lines', 'Deleted files', 'Syntax errors', 'Old tags', 'Above ======= is HEAD, below is the other branch.'],
          ['A password was pushed to a shared repository. What must you do?', 'Rotate the password; removing the file is not enough', 'Just delete the file in a new commit', 'Add it to .gitignore only', 'Nothing if the repo is private', 'It stays in history and in clones.'],
          ['When is amending a commit safe?', 'When it has not been shared yet', 'Always', 'Only on main', 'Never', 'Amend replaces the commit with a new one.'],
          ['What does git stash do?', 'Saves uncommitted changes and cleans the working tree', 'Deletes changes for good', 'Commits to a hidden branch on the server', 'Stages everything', 'Bring them back with stash pop.'],
          ['Why are tags useful for releases?', 'They mark exactly which commit was shipped', 'They make builds faster', 'They encrypt code', 'They replace branches', 'You can rebuild that exact version later.']],
        match: ['stash|A shelf for uncommitted changes', 'conflict|Both sides changed the same lines', 'amend|Replace the latest commit', 'semantic version|MAJOR.MINOR.PATCH', 'hook|A script Git runs at certain moments', 'revert|A new commit that undoes another', 'reset|Move the branch to another commit', 'detached HEAD|Checked out a commit instead of a branch'],
        order: [['Resolve a conflict', 'Look, edit, stage, commit.', 'git merge feature', 'git status', 'Edit and remove the markers', 'git add config.yml', 'git commit']],
        bug: [['This should finish the merge', 2, 'The file still has to be staged before committing.', 'git merge feature', 'nano config.yml', 'git commit', 'git log'], ['This should ignore the secrets file', 0, 'The file is secrets.env, so the pattern secret.env does not match.', 'echo "secret.env" >> .gitignore', 'git add .gitignore', 'git commit -m "ignore secrets"']]
      },
      {
        practice: 'On a scratch repository, break main on purpose, revert it, and recover a "lost" commit using git reflog.',
        tasks: [conflictTask, rollback, rejected, secret],
        incidents: [conflictTask, rollback, rejected, secret],
        boss: { t: 'Production is broken and the push fails', from: 'On-call pager (P1)', mins: 10, story: 'The latest commit on main broke the app. A teammate has also pushed a README since. Revert the bad commit and get the fix onto the server without losing their work.',
          setup: shop(rollback.setup.run.concat(['_teammate ' + URL + ' main README.md "notes" "add readme"'])),
          goals: [['The server\'s app works again', function (s) { var c = s.pushed(URL, 'main'); return !!c && /shop v1/.test(c.files['app.py']); }], ['The README survived', function (s) { var c = s.pushed(URL, 'main'); return !!c && !!c.files['README.md'] && /shop v1/.test(c.files['app.py']); }]],
          sol: ['git pull', 'git log --oneline', 'git revert HEAD~1 || git log --oneline', 'git push'] },
        speed: ['Undo a pushed commit safely|git revert <id>|git reset --hard <id>|git delete <id>|git push --undo', 'Move branch back, keep changes unstaged|git reset HEAD~1|git reset --hard HEAD~1|git revert HEAD|git restore HEAD', 'See what one commit changed|git show <id>|git diff --only <id>|git status <id>|git cat <id>', 'See the history of where HEAD has been|git reflog|git log --head|git history HEAD|git status -a', 'Update from the server without merging|git fetch|git pull|git sync|git update'],
        quiz: [['Why prefer revert to reset on a shared branch?', 'It keeps history, so others are not broken', 'It is faster', 'reset cannot move branches', 'revert deletes the commit entirely', 'Rewriting shared history forces everyone to repair their copies.'],
          ['A push is rejected as non fast-forward. What do you do?', 'Fetch or pull, integrate, then push', 'git push --force immediately', 'Delete the remote branch', 'Re-clone and lose your work', 'Force pushing can erase your teammate\'s commits.'],
          ['After reset --hard you lost a commit. What can help?', 'git reflog shows where HEAD was', 'git status', 'git clean', 'Nothing ever', 'Commits usually remain until Git cleans them up.'],
          ['What does git bisect do?', 'Finds the commit that introduced a bug by halving', 'Splits a repository in two', 'Merges two branches', 'Deletes old commits', 'You mark commits good or bad.'],
          ['What should protect main on a team?', 'Required reviews and passing checks', 'A long password', 'No branches', 'Force push for everyone', 'Branch protection rules enforce this on hosting services.']],
        match: ['reflog|A local record of where HEAD has pointed', 'force push|Overwrite the remote branch', 'hotfix|An urgent fix to production', 'rollback|Return to the last good version', 'branch protection|Rules that guard important branches', 'bisect|Binary search for a bad commit', 'cherry-pick|Copy one commit onto another branch', 'rebase|Replay commits on a new base'],
        order: [['Roll back a bad release', 'Find it, revert, push, verify.', 'git log --oneline', 'git revert <bad id>', 'git push', 'Check the app is healthy', 'Write down what happened']],
        bug: [['This rollback breaks your teammates\' clones', 1, 'On a shared branch use git revert, not reset and force push.', 'git log --oneline', 'git reset --hard HEAD~1', 'git push --force'], ['This should keep a teammate\'s work', 1, '--force overwrites their commit. Pull first.', 'git commit -am "my fix"', 'git push --force', 'git log']]
      }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);
