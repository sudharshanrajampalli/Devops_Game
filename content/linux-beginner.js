/* Linux, Beginner level. In every "options" list the first entry is the right one. */
(function (g) {
  'use strict';
  function ran(s, name, test) { return s.ran.some(function (c) { return c.name === name && (!test || test(c)); }); }

  g.LINUX_BEGINNER = {
    id: 'beginner',
    name: 'Beginner',
    can: 'Explain the key words and run the basic commands',
    built: true,
    practice: 'Install Ubuntu in WSL (in PowerShell as administrator: wsl --install), or use any Linux virtual machine.\nThen make a folder called practice, create three files in it, copy one, rename one, delete one, and read man ls.',

    missions: [
      {
        id: 'lb1',
        title: 'Day one: where am I?',
        story: 'You start as an intern at Kite & Co. Your new machine shows only a prompt. Find out where you are, see what is around you, and read the welcome note.',
        setup: { files: { 'welcome.txt': 'Welcome to Kite & Co!\nYour servers speak Linux. Start slow and read the error messages.\n', projects: {}, downloads: {} } },
        goals: [
          { text: 'Print the folder you are in', done: function (s) { return ran(s, 'pwd'); } },
          { text: 'List what is in it', done: function (s) { return ran(s, 'ls'); } },
          { text: 'Read welcome.txt', done: function (s) { return s.wasRead('~/welcome.txt'); } }
        ],
        hints: ['pwd means "print working directory".', 'ls lists files. cat prints a file.'],
        solution: ['pwd', 'ls', 'cat welcome.txt'],
        after: '~ is short for your home folder, /home/learner.'
      },
      {
        id: 'lb2',
        title: 'The hidden note',
        story: 'A teammate left you a note inside the onboarding folder, but it does not show up in a normal listing. Files whose names start with a dot are hidden.',
        setup: { files: { onboarding: { 'checklist.txt': '1. Say hello\n2. Find the hidden note\n', '.secret-tip': 'Tip: press Tab to finish file names for you.\n' } } },
        goals: [
          { text: 'Move into the onboarding folder', done: function (s) { return s.ran.some(function (c) { return c.cwd === '/home/learner/onboarding'; }); } },
          { text: 'List the hidden files', done: function (s) { return ran(s, 'ls', function (c) { return c.opts.a; }); } },
          { text: 'Read the hidden note', done: function (s) { return s.wasRead('~/onboarding/.secret-tip'); } }
        ],
        hints: ['cd changes folder.', 'ls -a shows "all" files, including hidden ones.'],
        solution: ['cd onboarding', 'ls -a', 'cat .secret-tip']
      },
      {
        id: 'lb3',
        title: 'Set up a project',
        story: 'The team is starting a small website. Make its folders and a first empty file.',
        setup: { files: { projects: {} } },
        goals: [
          { text: 'Create the folder projects/website', done: function (s) { return s.isDir('~/projects/website'); } },
          { text: 'Create the folder projects/website/images', done: function (s) { return s.isDir('~/projects/website/images'); } },
          { text: 'Create an empty file projects/website/index.html', done: function (s) { return s.isFile('~/projects/website/index.html'); } }
        ],
        hints: ['mkdir makes a folder. touch makes an empty file.', 'mkdir -p makes the missing parent folders too.'],
        solution: ['mkdir -p projects/website/images', 'touch projects/website/index.html']
      },
      {
        id: 'lb4',
        title: 'Back up before you edit',
        story: 'You are about to change a config file. Good engineers copy it first, so they can go back.',
        setup: { cwd: '~/app', files: { app: { 'app.conf': 'port=8080\nmode=live\n', images: { 'logo.png': '(picture)', 'banner.png': '(picture)' } } } },
        goals: [
          { text: 'Copy app.conf to app.conf.bak', done: function (s) { return s.text('~/app/app.conf.bak') === 'port=8080\nmode=live\n' && s.isFile('~/app/app.conf'); } },
          { text: 'Copy the whole images folder to images-backup', done: function (s) { return s.isFile('~/app/images-backup/logo.png') && s.isFile('~/app/images-backup/banner.png') && s.isFile('~/app/images/logo.png'); } }
        ],
        hints: ['cp source destination.', 'A folder needs cp -r (recursive).'],
        solution: ['cp app.conf app.conf.bak', 'cp -r images images-backup']
      },
      {
        id: 'lb5',
        title: 'Tidy the downloads',
        story: 'The downloads folder is a mess. Put each file where it belongs. In Linux, moving and renaming are the same command.',
        setup: { cwd: '~/downloads', files: { downloads: { 'report-final-FINAL.txt': 'Sales went up.\n', 'photo1.jpg': '(picture)', 'photo2.jpg': '(picture)' }, pictures: {}, documents: {} } },
        goals: [
          { text: 'Move both .jpg files to ~/pictures', done: function (s) { return s.isFile('~/pictures/photo1.jpg') && s.isFile('~/pictures/photo2.jpg') && !s.exists('~/downloads/photo1.jpg') && !s.exists('~/downloads/photo2.jpg'); } },
          { text: 'Move the report to ~/documents and rename it report.txt', done: function (s) { return s.text('~/documents/report.txt') === 'Sales went up.\n' && !s.exists('~/downloads/report-final-FINAL.txt'); } }
        ],
        hints: ['mv source destination. ~ means your home folder.', '*.jpg matches every file ending in .jpg.'],
        solution: ['mv *.jpg ~/pictures/', 'mv report-final-FINAL.txt ~/documents/report.txt']
      },
      {
        id: 'lb6',
        title: 'Clean up safely',
        story: 'Old temporary files are piling up. Linux has no recycle bin on the command line, so rm is permanent. Look before you delete, and keep notes.txt.',
        setup: { cwd: '~/work', files: { work: { 'notes.txt': 'Keep me.\n', 'draft.tmp': 'x', 'cache.tmp': 'x', 'old-build': { 'out.log': 'x' } } } },
        goals: [
          { text: 'Delete both .tmp files', done: function (s) { return !s.exists('~/work/draft.tmp') && !s.exists('~/work/cache.tmp'); } },
          { text: 'Delete the old-build folder', done: function (s) { return !s.exists('~/work/old-build'); } },
          { text: 'Keep notes.txt', done: function (s) { return s.text('~/work/notes.txt') === 'Keep me.\n'; } }
        ],
        hints: ['rm removes files. Folders need rm -r.', 'Run ls *.tmp first to see what the pattern matches.'],
        solution: ['ls *.tmp', 'rm *.tmp', 'rm -r old-build']
      },
      {
        id: 'lb7',
        title: 'Read the manual',
        story: 'You will not remember every option, and you do not have to. Every Linux machine carries its own help pages.',
        setup: { files: { 'todo.txt': 'water plants\nfix printer\n' } },
        goals: [
          { text: 'Open the manual page for ls', done: function (s) { return !!s.seen['man:ls']; } },
          { text: 'Show todo.txt with line numbers', done: function (s) { return ran(s, 'cat', function (c) { return c.opts.n && c.args.indexOf('todo.txt') >= 0; }); } }
        ],
        hints: ['man followed by a command name opens its manual.', 'Run man cat and look for the option that numbers lines.'],
        solution: ['man ls', 'man cat', 'cat -n todo.txt']
      },
      {
        id: 'lb8',
        title: 'Write a handover note',
        story: 'Before you go home, leave a two-line note for the night shift. You can use echo with > and >>, or open the editor with nano.',
        setup: { files: { handover: {} } },
        goals: [
          { text: 'Create handover/note.txt with the line: server ok', done: function (s) { return (s.text('~/handover/note.txt') || '').split('\n')[0].trim() === 'server ok'; } },
          { text: 'Add a second line: backup done', done: function (s) { return ((s.text('~/handover/note.txt') || '').split('\n')[1] || '').trim() === 'backup done'; } }
        ],
        hints: ['echo "some text" > file writes the file.', '>> adds to the end. A single > would replace everything.'],
        solution: ['echo "server ok" > handover/note.txt', 'echo "backup done" >> handover/note.txt']
      }
    ],

    boss: {
      id: 'lb-boss',
      title: 'Move the old shop',
      story: 'The shop website is moving to a new layout this afternoon. There are no hints. Read the instructions in the shop folder and follow all of them.',
      setup: {
        files: {
          shop: {
            'README.txt': 'Moving day:\n1. Make ~/shop/site with a folder "assets" inside it.\n2. Move index.html into site.\n3. Move the .css files into site/assets.\n4. Keep a copy of settings.conf called settings.conf.bak.\n5. Delete the junk folder.\n6. Write the word done into site/status.txt\n',
            'index.html': '<h1>Shop</h1>\n', 'main.css': 'body{}\n', 'print.css': 'body{}\n', 'settings.conf': 'currency=INR\n', junk: { 'a.tmp': 'x', '.cache': 'x' }
          }
        }
      },
      goals: [
        { text: 'Read the instructions', done: function (s) { return s.wasRead('~/shop/README.txt'); } },
        { text: 'site and site/assets exist', done: function (s) { return s.isDir('~/shop/site/assets'); } },
        { text: 'index.html is in site', done: function (s) { return s.isFile('~/shop/site/index.html') && !s.exists('~/shop/index.html'); } },
        { text: 'Both .css files are in site/assets', done: function (s) { return s.isFile('~/shop/site/assets/main.css') && s.isFile('~/shop/site/assets/print.css') && !s.exists('~/shop/main.css') && !s.exists('~/shop/print.css'); } },
        { text: 'settings.conf has a backup copy', done: function (s) { return s.text('~/shop/settings.conf') === 'currency=INR\n' && s.text('~/shop/settings.conf.bak') === 'currency=INR\n'; } },
        { text: 'junk is gone', done: function (s) { return s.isDir('~/shop') && !s.exists('~/shop/junk'); } },
        { text: 'site/status.txt says done', done: function (s) { return (s.text('~/shop/site/status.txt') || '').trim() === 'done'; } }
      ],
      solution: ['cd shop', 'cat README.txt', 'mkdir -p site/assets', 'mv index.html site/', 'mv *.css site/assets/', 'cp settings.conf settings.conf.bak', 'rm -r junk', 'echo done > site/status.txt'],
      after: 'You handled a small migration from a written runbook. That is real DevOps work.'
    },

    speed: [
      { id: 'lbs1', q: 'Show which folder you are in', options: ['pwd', 'cd', 'ls', 'whoami'] },
      { id: 'lbs2', q: 'List files, including hidden ones', options: ['ls -a', 'ls -h', 'cat -a', 'pwd -a'] },
      { id: 'lbs3', q: 'List files with sizes and permissions', options: ['ls -l', 'ls -a', 'ls -1', 'cat -l'] },
      { id: 'lbs4', q: 'Go up one folder', options: ['cd ..', 'cd .', 'cd -', 'cd /'] },
      { id: 'lbs5', q: 'Go to your home folder', options: ['cd', 'cd /', 'cd ..', 'cd .'] },
      { id: 'lbs6', q: 'Go back to the folder you were just in', options: ['cd -', 'cd ..', 'cd ~', 'cd .'] },
      { id: 'lbs7', q: 'Print a file on screen', options: ['cat notes.txt', 'cd notes.txt', 'ls notes.txt', 'echo notes.txt'] },
      { id: 'lbs8', q: 'Copy a folder and everything in it', options: ['cp -r src backup', 'cp src backup', 'mv -r src backup', 'mkdir -r src backup'] },
      { id: 'lbs9', q: 'Rename old.txt to new.txt', options: ['mv old.txt new.txt', 'cp old.txt new.txt', 'rm old.txt new.txt', 'rename old.txt'] },
      { id: 'lbs10', q: 'Delete a folder and its contents', options: ['rm -r logs', 'rm logs', 'rmdir logs/*', 'del logs'] },
      { id: 'lbs11', q: 'Create an empty file', options: ['touch app.log', 'mkdir app.log', 'cat app.log', 'cd app.log'] },
      { id: 'lbs12', q: 'Create a/b/c when none of them exist', options: ['mkdir -p a/b/c', 'mkdir a/b/c', 'touch a/b/c', 'mkdir -r a/b/c'] },
      { id: 'lbs13', q: 'Read the manual for cp', options: ['man cp', 'cp man', 'help me cp', 'cat cp'] },
      { id: 'lbs14', q: 'Add a line to the end of log.txt', options: ['echo ok >> log.txt', 'echo ok > log.txt', 'cat ok log.txt', 'touch ok log.txt'] },
      { id: 'lbs15', q: 'Remove an empty folder', options: ['rmdir old', 'mkdir -d old', 'cd -r old', 'touch -d old'] }
    ],

    match: [
      { id: 'lbm1', term: 'shell', meaning: 'The program that reads your commands and runs them' },
      { id: 'lbm2', term: 'directory', meaning: 'A folder that holds files and other folders' },
      { id: 'lbm3', term: 'path', meaning: 'The address of a file or folder' },
      { id: 'lbm4', term: '/', meaning: 'The root: the top of the whole file system' },
      { id: 'lbm5', term: '~', meaning: 'Your home folder' },
      { id: 'lbm6', term: '..', meaning: 'The parent of the current folder' },
      { id: 'lbm7', term: 'absolute path', meaning: 'A path that starts from the root' },
      { id: 'lbm8', term: 'relative path', meaning: 'A path that starts from where you are now' },
      { id: 'lbm9', term: 'option', meaning: 'A switch such as -l that changes how a command behaves' },
      { id: 'lbm10', term: 'argument', meaning: 'The thing a command works on, such as a file name' },
      { id: 'lbm11', term: 'hidden file', meaning: 'A file whose name starts with a dot' },
      { id: 'lbm12', term: 'terminal', meaning: 'The window where you type commands and see output' }
    ],

    order: [
      { id: 'lbo1', title: 'Back up a config file, then change it', items: ['cd /home/learner/app', 'cp app.conf app.conf.bak', 'nano app.conf', 'cat app.conf'], why: 'Go there, back up, edit, then check what you saved.' },
      { id: 'lbo2', title: 'Build a new project from nothing', items: ['mkdir shop', 'cd shop', 'mkdir css', 'touch css/main.css'], why: 'A folder has to exist before you can enter it or put things in it.' },
      { id: 'lbo3', title: 'Delete old files safely', items: ['pwd', 'ls *.tmp', 'rm *.tmp', 'ls'], why: 'Check where you are and what matches before rm, then confirm the result.' },
      { id: 'lbo4', title: 'Read an absolute path from the top down', items: ['/', 'home', 'learner', 'notes.txt'], why: 'This is /home/learner/notes.txt: root, then each folder, then the file.' }
    ],

    bug: [
      { id: 'lbb1', title: 'This should back up the images folder', lines: ['cd ~/site', 'mkdir backup', 'cp images backup/', 'ls backup'], bad: 2, why: 'Copying a folder needs -r: cp -r images backup/' },
      { id: 'lbb2', title: 'This should add a second line to the log', lines: ['echo "started" > run.log', 'echo "finished" > run.log', 'cat run.log'], bad: 1, why: 'A single > replaces the file. Use >> to add to the end.' },
      { id: 'lbb3', title: 'This should create a report inside data/2026', lines: ['cd ~', 'mkdir data/2026', 'touch data/2026/report.txt'], bad: 1, why: 'data does not exist yet, so mkdir needs -p: mkdir -p data/2026' },
      { id: 'lbb4', title: 'This should rename draft.txt and keep only the new name', lines: ['ls', 'cp draft.txt final.txt', 'cat final.txt'], bad: 1, why: 'cp leaves the old file behind. Renaming is mv draft.txt final.txt' },
      { id: 'lbb5', title: 'This should remove only the files inside build', lines: ['cd ~/app', 'ls build', 'rm -r build /*', 'ls build'], bad: 2, why: 'The space makes /* a separate argument that means everything in the root folder. It should be rm -r build/*' },
      { id: 'lbb6', title: 'This should show the hidden .env file', lines: ['cd ~/app', 'ls', 'cat env'], bad: 2, why: 'The dot is part of the name: cat .env' }
    ],

    quiz: [
      { id: 'lbq1', q: 'What is the difference between an absolute and a relative path?', options: ['An absolute path starts at /, a relative one starts from the current folder', 'An absolute path is for files, a relative one is for folders', 'Relative paths only work for root', 'Absolute paths cannot contain spaces'], why: '/var/log means the same from anywhere. log/app.txt depends on where you are.' },
      { id: 'lbq2', q: 'What happens to a file you delete with rm?', options: ['It is removed without going to a recycle bin', 'It goes to the trash for 30 days', 'It is renamed with a dot', 'Linux asks you twice first'], why: 'Treat rm as permanent. Check with ls first.' },
      { id: 'lbq3', q: 'How do you move and how do you rename a file in Linux?', options: ['Both with mv', 'Move with mv, rename with rn', 'Move with cp, rename with mv', 'Rename with touch'], why: 'Renaming is moving a file to a new name.' },
      { id: 'lbq4', q: 'What does ls -la show that ls does not?', options: ['Hidden files and details such as permissions, owner and size', 'Only large files', 'The contents of every file', 'Files in every subfolder'], why: '-l is the long format and -a includes names that start with a dot.' },
      { id: 'lbq5', q: 'You are in /home/learner/app/logs. Where does cd ../.. take you?', options: ['/home/learner', '/home/learner/app', '/home', '/'], why: 'Each .. goes up one level: logs to app, then app to learner.' },
      { id: 'lbq6', q: 'What is the difference between > and >>?', options: ['> replaces the file, >> adds to the end', '> adds to the end, >> replaces the file', '>> writes to two files', 'There is no difference'], why: 'Mixing these up is a common way to lose a log file.' },
      { id: 'lbq7', q: 'You do not remember an option for a command. What is the best first step on a server?', options: ['Read man command or command --help', 'Guess and run it with sudo', 'Restart the shell', 'Delete the command and reinstall'], why: 'The help on the machine matches the version installed on it.' },
      { id: 'lbq8', q: 'What does the root directory / contain?', options: ['Every other folder and file on the system', 'Only the root user\'s files', 'Only system logs', 'Your downloads'], why: '/root is the root user\'s home. / is the top of the tree.' },
      { id: 'lbq9', q: 'Why does Linux treat Notes.txt and notes.txt as two files?', options: ['File names are case-sensitive', 'One is hidden', 'They are on different disks', 'It does not; they are the same'], why: 'This catches many people coming from Windows.' },
      { id: 'lbq10', q: 'What is the shell prompt ending in $ telling you, compared with #?', options: ['$ is a normal user, # is usually root', '$ means money is being charged', '# means a comment only', '$ means the last command failed'], why: 'Be extra careful at a # prompt: root can change anything.' }
    ]
  };
})(typeof window !== 'undefined' ? window : globalThis);
