(function (g) {
  'use strict';
  var G = g.G;
  var URL = 'git@github.com:kite/shop.git';
  var app = { 'app.py': 'print("shop v1")\n', 'config.yml': 'port: 8080\n' };
  var base = ['git init', 'git add .', 'git commit -m "first version"'];
  var remote = base.concat(['git remote add origin ' + URL, 'git push -u origin main']);
  var shop = function (run, files) { return { cwd: '~/shop', files: { shop: files || app }, run: run || [] }; };
  var w = function (name, text) { return { write: name, text: text }; };
  var committed = function (text, file, re, branch) { return [text, function (s) { var c = s.committed('~/shop', file, branch); return c !== undefined && re.test(c); }]; };
  var head = function (s, branch) { return s.commits('~/shop', branch)[0] || { msg: '', files: {} }; };
  var msg = function (text, re) { return [text, function (s) { return re.test(head(s).msg); }]; };
  var count = function (text, n) { return [text, function (s) { return s.commits('~/shop').length === n; }]; };
  var clean = ['Nothing is left uncommitted', function (s) { return s.isClean('~/shop') && s.did(/^git (add|commit|restore|stash|reset|merge|revert|rm)/); }];
  var branch = function (text, name) { return [text, function (s) { return !!s.repo('~/shop').branches[name]; }]; };
  var on = function (text, name) { return [text, function (s) { return s.repo('~/shop').head === name; }]; };
  var onServer = function (text, file, re, ref) { return [text, function (s) { var c = s.pushed(URL, ref || 'main'); return !!c && re.test(c.files[file] || ''); }]; };
  var two = base.concat([w('config.yml', 'port: 9090\n'), 'git commit -am "change port"']);
  var feature = base.concat(['git switch -c feature', w('feature.py', 'x = 1\n'), 'git add .', 'git commit -m "add feature"', 'git switch main']);

  g.more('git', 0, [
    ['What changed?', 'You edited something yesterday and forgot what. Ask Git for the status.', shop(base.concat([w('app.py', 'print("edit")\n')])),
      [G.did('Checked the status', /^git status/), G.did('Looked at the change', /^git diff/)], ['git status', 'git diff'], 'git status, then git diff.'],
    ['Read the history', 'Show the history of the project in one line per commit.', shop(two),
      [G.did('Showed a short log', /^git log .*--oneline|^git log --oneline/)], ['git log --oneline'], 'git log has a short format.'],
    ['Add one file only', 'Commit only notes.txt. Leave scratch.txt out.', shop(base.concat(['touch notes.txt scratch.txt'])),
      [G.is('notes.txt is committed', function (s) { return s.committed('~/shop', 'notes.txt') !== undefined; }), G.is('scratch.txt is not', function (s) { return s.committed('~/shop', 'scratch.txt') === undefined && s.committed('~/shop', 'notes.txt') !== undefined; })], ['git add notes.txt', 'git commit -m "add notes"'], 'git add takes a file name.'],
    ['Ignore the log file', 'debug.log must never be committed. Tell Git to ignore it and commit that rule.', shop(base.concat(['touch debug.log'])),
      [committed('.gitignore lists debug.log and is committed', '.gitignore', /debug\.log/), G.is('The log is not committed', function (s) { return s.committed('~/shop', 'debug.log') === undefined && s.committed('~/shop', '.gitignore') !== undefined; })], ['echo debug.log > .gitignore', 'git add .', 'git commit -m "ignore log"'], 'The file is called .gitignore.'],
    ['A second commit', 'Change the port in config.yml to 9000 and commit it with a clear message.', shop(base),
      [committed('Port 9000 is committed', 'config.yml', /9000/), count('There are two commits', 2)], [w('config.yml', 'port: 9000\n'), 'git add config.yml', 'git commit -m "use port 9000"'], 'Edit, add, commit.'],
    ['Look at the last commit', 'See exactly what the latest commit changed.', shop(two),
      [G.did('Showed the last commit', /^git show/)], ['git show'], 'git show'],
    ['Compare before committing', 'Stage your change, then review what you are about to commit, then commit it.', shop(base.concat([w('app.py', 'print("shop v2")\n')])),
      [G.did('Reviewed the staged change', /^git diff --(staged|cached)/), committed('v2 is committed', 'app.py', /v2/)], ['git add app.py', 'git diff --staged', 'git commit -m "v2"'], 'git diff --staged'],
    ['Delete a file properly', 'config.yml is no longer needed. Remove it with Git and commit.', shop(base),
      [G.is('config.yml is gone from the latest commit', function (s) { return s.committed('~/shop', 'config.yml') === undefined; }), G.gone('and from disk', '~/shop/config.yml')], ['git rm config.yml', 'git commit -m "remove config"'], 'git rm'],
    ['Publish your first push', 'Connect this repository to ' + URL + ' and push main.', shop(base),
      [G.is('origin is set', function (s) { return !!s.repo('~/shop').remotes.origin; }), onServer('main is on the server', 'app.py', /v1/)], ['git remote add origin ' + URL, 'git push -u origin main'], 'git remote add, then git push -u.'],
    ['Share your commit', 'You have a commit that the team cannot see yet. Push it.', shop(remote.concat([w('app.py', 'print("shop v2")\n'), 'git commit -am "v2"'])),
      [onServer('The server has v2', 'app.py', /v2/)], ['git status', 'git push'], 'git push'],
    ['Stage everything at once', 'You created a new file and changed another. Commit both in one commit.', shop(base.concat([w('app.py', 'print("shop v2")\n'), 'touch new.py'])),
      [committed('The change is committed', 'app.py', /v2/), G.is('The new file is committed', function (s) { return s.committed('~/shop', 'new.py') !== undefined; }), count('As one commit', 2)], ['git add .', 'git commit -m "v2 and new module"'], 'git add .'],
    ['Where does this copy come from?', 'Check which remote this repository pushes to.', shop(remote),
      [G.did('Listed the remotes with URLs', /^git remote -v/)], ['git remote -v'], 'git remote -v']
  ]);

  g.more('git', 1, [
    ['Start a feature branch', 'Create a branch called payments and switch to it.', shop(base), [branch('payments exists', 'payments'), on('You are on it', 'payments')], ['git switch -c payments'], 'git switch -c'],
    ['Back to main', 'Your work on feature is committed. Return to main.', shop(base.concat(['git switch -c feature'])), [on('You are on main', 'main')], ['git switch main'], 'git switch'],
    ['Which branches exist?', 'List the branches, then delete the merged branch old.', shop(base.concat(['git branch old'])),
      [G.did('Listed the branches', /^git branch$/), G.is('old is deleted', function (s) { return !s.repo('~/shop').branches.old; })], ['git branch', 'git branch -d old'], 'git branch and git branch -d'],
    ['Fix on a branch', 'On a new branch fix-port, set the port to 80 and commit. main must stay unchanged.', shop(base),
      [committed('fix-port has port 80', 'config.yml', /port: 80\n/, 'fix-port'), committed('main still says 8080', 'config.yml', /8080/, 'main')], ['git switch -c fix-port', w('config.yml', 'port: 80\n'), 'git commit -am "port 80"'], 'Branch first, then edit.'],
    ['Bring the feature in', 'Merge the branch feature into main.', shop(feature), [G.is('main has feature.py', function (s) { return s.committed('~/shop', 'feature.py', 'main') !== undefined; })], ['git merge feature'], 'Be on main, then git merge.'],
    ['Unstage a file', 'You staged secrets.txt by mistake. Unstage it but keep the file.', shop(base.concat(['touch secrets.txt', 'git add secrets.txt'])),
      [G.is('secrets.txt is not staged', function (s) { return !('secrets.txt' in s.repo('~/shop').index); }), G.exists('The file is still there', '~/shop/secrets.txt')], ['git restore --staged secrets.txt'], 'git restore has a --staged option.'],
    ['Throw away an experiment', 'Your edit to app.py broke it and is not committed. Restore the committed version.', shop(base.concat([w('app.py', 'broken\n')])),
      [G.has('app.py is back', '~/shop/app.py', /shop v1/)], ['git restore app.py'], 'git restore FILE'],
    ['Fix the commit message', 'The last commit says "asdf". Change it to "add login page". It is not pushed yet.', shop(base.concat(['touch login.html', 'git add .', 'git commit -m asdf'])),
      [msg('The message is fixed', /^add login page$/), count('Still two commits', 2)], ['git commit --amend -m "add login page"'], '--amend'],
    ['Forgotten file', 'You committed without help.md. Add it to that same commit.', shop(base.concat(['touch help.md', w('app.py', 'print("help")\n'), 'git commit -am "add help"'])),
      [G.is('help.md is in the last commit', function (s) { return 'help.md' in head(s).files; }), count('No extra commit', 2)], ['git add help.md', 'git commit --amend -m "add help"'], 'Stage it, then amend.'],
    ['Get the latest work', 'A teammate pushed changes. Bring them into your copy.', shop(remote.concat(['_teammate ' + URL + ' main CHANGELOG.md "v2 notes" "changelog"'])),
      [G.exists('CHANGELOG.md is here', '~/shop/CHANGELOG.md')], ['git pull'], 'git pull'],
    ['Push a branch for review', 'Commit search.py on a branch called search and push that branch.', shop(remote),
      [onServer('search is on the server', 'search.py', /q/, 'search')], ['git switch -c search', w('search.py', 'q = 1\n'), 'git add .', 'git commit -m "add search"', 'git push -u origin search'], 'git push -u origin NAME']
  ]);

  g.more('git', 2, [
    ['Park unfinished work', 'You are half way through a change and must switch tasks. Stash it, leaving a clean folder.', shop(base.concat([w('app.py', 'half done\n')])),
      [G.is('The change is stashed', function (s) { return s.repo('~/shop').stash.length === 1; }), G.has('The folder is clean', '~/shop/app.py', /shop v1/)], ['git stash'], 'git stash'],
    ['Pick it up again', 'Restore the work you stashed earlier and commit it.', shop(base.concat([w('app.py', 'print("v2")\n'), 'git stash'])),
      [committed('The stashed work is committed', 'app.py', /v2/)], ['git stash list', 'git stash pop', 'git commit -am "finish v2"'], 'git stash pop'],
    ['Mark the version', 'Tag the current commit v2.0.0 and push the tag.', shop(remote), [G.is('The server has tag v2.0.0', function (s) { return !!s.git.remotes[URL].tags['v2.0.0']; })], ['git tag v2.0.0', 'git push origin v2.0.0'], 'git tag, then push the tag name.'],
    ['Undo the last local commit', 'Your last commit is not pushed and should be redone. Remove the commit but keep the file changes.', shop(two),
      [count('One commit remains', 1), G.has('The change is still in the file', '~/shop/config.yml', /9090/)], ['git reset --soft HEAD~1'], 'git reset --soft keeps your work.'],
    ['Drop a bad local commit', 'The last commit is junk, not pushed. Remove it and its changes completely.', shop(two),
      [count('One commit remains', 1), G.has('config.yml is back to 8080', '~/shop/config.yml', /8080/)], ['git log --oneline', 'git reset --hard HEAD~1'], '--hard discards changes, so be sure.'],
    ['Undo a shared commit', 'The port change is already pushed and was wrong. Undo it safely and push.', shop(two.concat(['git remote add origin ' + URL, 'git push -u origin main'])),
      [onServer('The server says 8080 again', 'config.yml', /8080/), msg('With a revert commit', /^Revert/)], ['git revert HEAD', 'git push'], 'revert, never rewrite shared history.'],
    ['Abandon the merge', 'A merge produced conflicts you cannot resolve today. Cancel it cleanly.', shop(base.concat(['git switch -c b', w('config.yml', 'port: 1\n'), 'git commit -am one', 'git switch main', w('config.yml', 'port: 2\n'), 'git commit -am two'])),
      [G.did('Tried the merge', /^git status/), G.did('Aborted it', /^git merge --abort/), G.has('config.yml is as before', '~/shop/config.yml', /^port: 2/)], ['git merge b || git status', 'git merge --abort'], 'git merge --abort'],
    ['Resolve two settings', 'Merge branch tune. Both changed the port; keep 7000.', shop(base.concat(['git switch -c tune', w('config.yml', 'port: 7000\n'), 'git commit -am tune', 'git switch main', w('config.yml', 'port: 6000\n'), 'git commit -am other'])),
      [committed('main has port 7000 and no markers', 'config.yml', /^port: 7000\n?$/), G.is('It is a merge commit', function (s) { return head(s).parents.length === 2; })], ['git merge tune || git status', w('config.yml', 'port: 7000\n'), 'git add config.yml', 'git commit -m "merge tune"'], 'Edit, add, commit.'],
    ['Restore from history', 'A file was deleted two commits ago. Bring back config.yml from the previous commit.', shop(base.concat(['git rm config.yml', 'git commit -m "remove config"'])),
      [committed('config.yml is committed again', 'config.yml', /8080/)], ['git restore --source=HEAD~1 config.yml', 'git add config.yml', 'git commit -m "bring back config"'], 'git restore --source=COMMIT FILE'],
    ['Keep secrets out from the start', 'Before the first commit, make sure .env is ignored, then commit the project.', shop([], { 'app.py': 'x\n', '.env': 'KEY=1\n' }),
      [G.is('.env is not committed', function (s) { var r = s.repo('~/shop'); return !!r && s.committed('~/shop', 'app.py') !== undefined && s.committed('~/shop', '.env') === undefined; })], ['git init', 'echo .env > .gitignore', 'git add .', 'git commit -m "first"'], '.gitignore before git add.'],
    ['Clone and contribute', 'Clone ' + URL + ', add CONTRIBUTORS with your name and push.', { files: { seed: app }, run: ['cd seed'].concat(remote, ['cd ..', 'rm -r seed']) },
      [G.is('CONTRIBUTORS is on the server', function (s) { var c = s.pushed(URL, 'main'); return !!c && 'CONTRIBUTORS' in c.files; })], ['git clone ' + URL, 'cd shop', 'echo learner > CONTRIBUTORS', 'git add .', 'git commit -m "add contributor"', 'git push'], 'clone, edit, commit, push.']
  ]);

  var pushedMain = function (more) { return shop(remote.concat(more)); };
  var reverts = function (title, story, file, bad, good) {
    var files = {}; files[file] = good;
    return [title, story, { cwd: '~/shop', files: { shop: files }, run: remote.concat([w(file, bad), 'git commit -am "risky change"', 'git push']) },
      [onServer('The server has the good ' + file + ' again', file, new RegExp('^' + good.replace(/[.()"]/g, '\\$&'))), msg('Undone with a revert', /^Revert/)], ['git log --oneline', 'git revert HEAD', 'git push'], 'Revert the bad commit and push.'];
  };
  var raced = function (title, story, mine, theirs) {
    return [title, story, pushedMain(['_teammate ' + URL + ' main ' + theirs + ' "theirs" "teammate change"', w(mine, 'mine = 2\n'), 'git add .', 'git commit -m "my change"']),
      [onServer('Your change is on the server', mine, /mine/), G.is('Their change is still there', function (s) { var c = s.pushed(URL, 'main'); return theirs in c.files && mine in c.files; })], ['git push || git pull', 'git push'], 'Pull, then push. Do not force.'];
  };
  g.more('git', 3, [
    reverts('Broken config in production', 'The last push broke the port setting. Restore service.', 'config.yml', 'port: oops\n', 'port: 8080\n'),
    reverts('App crashes after deploy', 'The last commit crashes on start. Undo it without rewriting history.', 'app.py', 'raise Exception()\n', 'print("shop v1")\n'),
    raced('Urgent fix will not push', 'Your hotfix is rejected because someone pushed first.', 'hotfix.py', 'NOTES.md'),
    raced('Release script rejected', 'The release script cannot be pushed. Get it up safely.', 'release.sh', 'VERSION'),
    ['Token in the last commit', 'token.txt with a live token is in your last, unpushed commit. Remove it from Git, keep it locally.', shop(base.concat(['touch token.txt', 'git add .', 'git commit -m "wip"'])),
      [G.is('The latest commit has no token.txt', function (s) { return !('token.txt' in head(s).files); }), G.exists('token.txt is still on disk', '~/shop/token.txt')], ['git rm --cached token.txt', 'git commit --amend -m "wip"'], 'git rm --cached, then amend.'],
    ['Hotfix while busy', 'Production needs the port changed to 443 now, but you have unfinished work. Stash it, fix, push, then restore your work.', pushedMain([w('app.py', 'unfinished\n')]),
      [onServer('443 is on the server', 'config.yml', /443/), onServer('The unfinished work was not pushed', 'app.py', /shop v1/), G.has('Your work is back', '~/shop/app.py', /unfinished/)], ['git stash', w('config.yml', 'port: 443\n'), 'git commit -am "port 443"', 'git push', 'git stash pop'], 'stash, commit, push, stash pop.'],
    ['Release the hotfix', 'main has the fix. Tag it v1.0.1 and publish the tag.', pushedMain([w('app.py', 'print("fixed")\n'), 'git commit -am "fix"', 'git push']),
      [G.is('Tag v1.0.1 is on the server', function (s) { return !!s.git.remotes[URL].tags['v1.0.1']; })], ['git log --oneline', 'git tag v1.0.1', 'git push origin v1.0.1'], 'Tag, then push the tag.'],
    ['Lost on a detached commit', 'You checked out an old commit and are detached. Return to main.', shop(two.concat(['git checkout HEAD~1'])),
      [G.is('Back on main', function (s) { var r = s.repo('~/shop'); return !r.detached && r.head === 'main'; })], ['git status', 'git switch main'], 'git switch main'],
    ['Rollback two releases', 'The last two pushed commits are both bad. Revert both, newest first, and push.', pushedMain([w('app.py', 'bad1\n'), 'git commit -am bad1', w('config.yml', 'bad2\n'), 'git commit -am bad2', 'git push']),
      [onServer('app.py is good', 'app.py', /shop v1/), onServer('config.yml is good', 'config.yml', /8080/)], ['git revert HEAD', 'git revert HEAD~2', 'git push'], 'After the first revert, the older bad commit is at HEAD~2.'],
    ['Conflict while pulling', 'You and a teammate changed config.yml. Pull, keep port 8443, and push.', pushedMain(['_teammate ' + URL + ' main config.yml "port: 8000" "their port"', w('config.yml', 'port: 8443\n'), 'git commit -am "my port"']),
      [onServer('The server says 8443', 'config.yml', /^port: 8443/), G.did('Pulled first', /^git (status|add)/)], ['git pull || git status', w('config.yml', 'port: 8443\n'), 'git add config.yml', 'git commit -m "resolve"', 'git push'], 'Resolve the markers, add, commit, push.'],
    ['Merge and ship', 'The fix is on branch fix. Merge it into main and push.', shop(remote.concat(['git switch -c fix', w('app.py', 'print("fix")\n'), 'git commit -am "fix crash"', 'git switch main'])),
      [onServer('The fix is on the server', 'app.py', /fix/)], ['git merge fix', 'git push'], 'merge, then push.']
  ]);
})(typeof window !== 'undefined' ? window : globalThis);
