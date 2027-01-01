/* Shared game engine: the DevOps hub, levels, XP, games and saving.
   Content files call tool() (see pack.js); the simulated machine is Shell (shell.js). */
(function () {
  'use strict';
  var TOOLS = window.TOOLS, FINAL = window.FINAL;
  var KEY = 'devops-games:hub', OLD_KEY = 'devops-games:linux-git';
  var KEYS = ['Tab', '↑', '/', '-', '.', '~', '|', '>', '"', '*'];
  var RANKS = [[0, 'Intern'], [500, 'Junior'], [2000, 'Engineer'], [4500, 'Senior'], [8000, 'Pro']];
  var SPEED_SECONDS = 15;
  var app = document.getElementById('app');
  var cleanup = [];

  /* ---------- saving ---------- */
  function fresh() { return { v: 1, xp: 0, done: {}, badges: {}, missed: {}, streak: 0, day: '' }; }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function valid(s) {
    return isObj(s) && s.v === 1 && typeof s.xp === 'number' && isFinite(s.xp) && s.xp >= 0 &&
      isObj(s.done) && isObj(s.badges) && isObj(s.missed) && typeof s.streak === 'number' && typeof s.day === 'string';
  }
  var saving = true;
  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY) || localStorage.getItem(OLD_KEY));
      if (valid(s)) return s;
    } catch (e) { saving = false; }
    return fresh();
  }
  var state = load();
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); saving = true; } catch (e) { saving = false; }
  }

  function dayString(d) { return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
  function yesterday() { var d = new Date(); d.setDate(d.getDate() - 1); return dayString(d); }
  function liveStreak() { return state.day === dayString(new Date()) || state.day === yesterday() ? state.streak : 0; }

  function rank(xp) {
    var i = 0;
    while (i + 1 < RANKS.length && xp >= RANKS[i + 1][0]) i++;
    return { name: RANKS[i][1], from: RANKS[i][0], next: RANKS[i + 1] || null };
  }

  function addXp(n) {
    var before = rank(state.xp).name;
    var today = dayString(new Date());
    if (state.day !== today) {
      state.streak = state.day === yesterday() ? state.streak + 1 : 1;
      state.day = today;
    }
    state.xp += n;
    if (state.streak >= 3) badge('streak3');
    if (state.streak >= 7) badge('streak7');
    save(); header();
    var after = rank(state.xp).name;
    toast('+' + n + ' XP' + (after !== before ? ' · new rank: ' + after : ''));
  }

  var BADGES = {
    firstMission: ['First mission', 'Finish your first mission'],
    noPeek: ['No peeking', 'Finish 5 missions without showing the answer'],
    boss: ['Boss beaten', 'Beat a boss challenge'],
    quickHands: ['Quick hands', 'Get a perfect speed round'],
    clean: ['Clean slate', 'Clear every missed question'],
    streak3: ['3-day streak', 'Play on 3 days in a row'],
    streak7: ['7-day streak', 'Play on 7 days in a row'],
    examPass: ['Exam passed', 'Score 70% or more in a level exam'],
    incident: ['On call', 'Fix a random incident before time runs out'],
    shipped: ['Shipped', 'Finish the final project']
  };
  function badge(id) { if (!state.badges[id]) { state.badges[id] = 1; save(); } }

  /* A missed item stays until it is answered correctly twice. */
  function record(id, right) {
    if (!right) state.missed[id] = 2;
    else if (state.missed[id]) {
      state.missed[id]--;
      if (state.missed[id] <= 0) { delete state.missed[id]; if (!Object.keys(state.missed).length) badge('clean'); }
    }
    save();
  }

  /* ---------- small helpers ---------- */
  function h(tag, attrs) {
    var el = document.createElement(tag);
    for (var k in attrs || {}) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) continue;
      if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (var i = 2; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }
  function add(el, c) {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) c.forEach(function (x) { add(el, x); });
    else el.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
  }
  function shuffle(a) {
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  /* Missed items come first, then a random mix. */
  function pick(items, n) {
    var m = shuffle(items.filter(function (x) { return state.missed[x.id]; }));
    var r = shuffle(items.filter(function (x) { return !state.missed[x.id]; }));
    return shuffle(m.concat(r).slice(0, n));
  }
  /* Short beeps made in the browser, so there are no sound files. */
  var audio;
  function sound(notes) {
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (state.mute || !Ctx) return;
    try {
      audio = audio || new Ctx();
      if (audio.resume) audio.resume();
      notes.forEach(function (hz, i) {
        var o = audio.createOscillator(), gain = audio.createGain(), at = audio.currentTime + i * 0.09;
        o.type = 'triangle'; o.frequency.value = hz;
        gain.gain.setValueAtTime(0.07, at); gain.gain.exponentialRampToValueAtTime(0.001, at + 0.16);
        o.connect(gain); gain.connect(audio.destination); o.start(at); o.stop(at + 0.17);
      });
    } catch (e) { /* no sound is fine */ }
  }
  function confetti() {
    var box = h('div', { class: 'confetti', 'aria-hidden': 'true' });
    for (var i = 0; i < 70; i++) box.appendChild(h('i', { style: 'left:' + Math.random() * 100 + '%;background:hsl(' + Math.floor(Math.random() * 360) + ',85%,60%);animation-delay:' + Math.random() * 0.5 + 's' }));
    document.body.appendChild(box);
    setTimeout(function () { box.remove(); }, 2600);
  }
  /* The words of the saved answer, shuffled among a few wrong ones, to build commands by tapping. */
  var DECOYS = ['-a', '-f', '-r', '--all', 'status', 'list', 'sudo', 'delete', 'show', '-l'];
  function tiles(solution) {
    var words = [];
    solution.forEach(function (step) {
      if (typeof step !== 'string') words.push('nano', step.write);
      else (step.split(' || ')[0].match(/'[^']*'|"[^"]*"|\S+/g) || []).forEach(function (w) { words.push(w); });
    });
    words = words.filter(function (w, i) { return words.indexOf(w) === i; });
    return shuffle(words.concat(shuffle(DECOYS.filter(function (d) { return words.indexOf(d) < 0; })).slice(0, 4)));
  }
  var toastTimer;
  function toast(msg) {
    var t = document.getElementById('toast');
    t.textContent = msg; t.className = 'show';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = ''; }, 2600);
  }
  function go(hash) { if (location.hash === '#' + hash) route(); else location.hash = hash; }
  function unlocked(tool, i) { return i === 0 || !!state.done[tool.levels[i - 1].boss.id]; }
  function beatenCount(tool) { return tool.levels.filter(function (l) { return state.done[l.boss.id]; }).length; }
  function view() {
    app.textContent = '';
    for (var i = 0; i < arguments.length; i++) add(app, arguments[i]);
  }
  function crumb(back, title) {
    return h('div', { class: 'crumb' },
      h('a', { href: '#' + (back || 'home') }, '← Back'),
      h('h1', {}, title));
  }

  /* ---------- header ---------- */
  function header() {
    var r = rank(state.xp);
    var pct = r.next ? Math.round(100 * (state.xp - r.from) / (r.next[0] - r.from)) : 100;
    var el = document.getElementById('top');
    el.textContent = '';
    add(el, [
      h('a', { class: 'brand', href: '#home' }, 'DevOps quest'),
      h('div', { class: 'stats' },
        h('span', { class: 'rank' }, r.name),
        h('span', { class: 'xp', title: r.next ? (r.next[0] - state.xp) + ' XP to ' + r.next[1] : 'Top rank' }, state.xp + ' XP'),
        h('span', { class: 'streak', title: 'Daily streak' }, liveStreak() + '-day streak'),
        h('a', { href: '#progress' }, 'Progress'),
        h('a', { href: '#signin' }, window.AUTH.user() ? '👤 ' + window.AUTH.user().name.split(' ')[0] : 'Sign in'),
        h('button', { type: 'button', class: 'mute', 'aria-pressed': state.mute ? 'true' : 'false', 'aria-label': 'Mute sounds', onclick: function () { state.mute = !state.mute; save(); header(); } }, state.mute ? '🔇' : '🔊')),
      h('div', { class: 'bar', role: 'progressbar', 'aria-label': 'Progress to next rank', 'aria-valuenow': pct, 'aria-valuemin': 0, 'aria-valuemax': 100 },
        h('i', { style: 'width:' + pct + '%' }))
    ]);
  }

  /* ---------- hub, tool and level pages ---------- */
  function home() {
    var missed = Object.keys(state.missed).length;
    var finished = TOOLS.filter(function (t) { return beatenCount(t) === 4; }).length;
    view(
      h('img', { class: 'logo', src: 'engine/logo.jpg', alt: 'DevOps cycle: plan, code, build, test, release, deploy, operate, monitor', width: 1600, height: 823 }),
      h('h1', {}, 'DevOps quest'),
      h('p', { class: 'lead' }, 'Start as a fresher and work through office tasks, tool by tool, until you can ship an app on your own. Everything is simulated.'),
      !saving && h('p', { class: 'warn' }, 'This browser is not letting the page save. Use Progress to copy a save code before you leave.'),
      missed > 0 && h('a', { class: 'card review', href: '#review' }, h('strong', {}, 'Review ' + missed + ' missed'), h('span', {}, 'Answer each one correctly twice to clear it.')),
      h('h2', {}, 'Tools, in the order to learn them'),
      h('ol', { class: 'grid tools' }, TOOLS.map(function (t, i) {
        var n = beatenCount(t), p = toolProgress(t);
        return h('li', {}, h('a', { class: 'card world' + (n === 4 ? ' beaten' : ''), style: theme(t), href: '#' + t.id },
          h('b', { class: 'icon', 'aria-hidden': 'true' }, look(t)[0]),
          h('strong', {}, (i + 1) + '. ' + t.name), h('span', {}, t.tagline),
          meter(p.done, p.total), h('em', {}, p.done + ' of ' + p.total + ' tasks · ' + n + ' of 4 levels cleared')));
      })),
      h('h2', {}, 'Live game'),
      h('a', { class: 'card patrol-card', href: '#patrol' }, h('strong', {}, '🛡️ Pod Patrol'),
        h('span', {}, 'A live cluster that keeps breaking: ten campaign levels and an endless night shift.'),
        h('em', {}, state.best ? 'Best score ' + state.best : 'Play')),
      h('a', { class: 'card patrol-card', href: '#rescue' }, h('strong', {}, '🐧 Server Rescue'),
        h('span', {}, 'A live Linux server that keeps breaking: fix it with real commands and watch it in 3D.'),
        h('em', {}, state.rescueBest ? 'Best score ' + state.rescueBest : 'Play')),
      h('h2', {}, 'Final project'),
      h('a', { class: 'card boss', href: '#final' }, h('strong', {}, FINAL.title),
        h('span', {}, finished === TOOLS.length ? 'Unlocked. Ship it.' : finished + ' of ' + TOOLS.length + ' tools completed. You can try it early.'),
        h('em', {}, state.done[FINAL.id] ? 'Shipped' : 'Open'))
    );
  }
  /* Where the simulator differs from the real tool. Shown on each tool's page. */
  var SIMPLIFIED = {
    linux: 'A small pretend machine: only the common commands and options work.',
    git: 'Commits, branches and remotes work; the remote server is pretend.',
    k8s: 'Changes take effect at once. A Helm chart here is only a values file.',
    docker: 'Images are not really built; sizes and scan results are made up.',
    jenkins: 'You type jenkins-cli commands. "approve" and "add-credential" do not exist in real Jenkins: use the Proceed button and the Credentials screen.',
    actions: '"gh run approve" does not exist in the real gh: approve with the Review deployments button on GitHub. Actions are imitated, not run.',
    terraform: 'IDs are made up, force-unlock does not ask to confirm, and only a few resource types exist.',
    aws: 'Some commands need fewer options here than on real AWS (for example, a real database also needs a username, password and storage, and target groups use ARNs and a VPC ID). Check the AWS CLI reference before running them for real.',
    monitoring: 'A small part of PromQL, and a simplified log search.',
    ansible: 'Servers are pretend, only common modules work, roles are read from the roles folder, and vault here only hides the text: it is not real encryption.'
  };
  /* ---------- game look ---------- */
  var LOOK = { linux: ['🐧', '#e0a100'], git: ['🌿', '#e2582f'], k8s: ['☸️', '#3a6fe0'], docker: ['🐳', '#1593d6'], jenkins: ['🤵', '#c2463c'],
    actions: ['⚡', '#7d55d9'], terraform: ['🏗️', '#8a4fd0'], aws: ['☁️', '#e07b00'], ansible: ['🅰️', '#d03a3a'], monitoring: ['📈', '#1e9e6a'] };
  var WAVE = [0, 0.7, 1, 0.7, 0, -0.7, -1, -0.7];
  function look(t) { return LOOK[t.id] || ['🎮', '#0b6e8f']; }
  function theme(t) { return '--tool:' + look(t)[1]; }
  function stars(v) { return v === 'peek' ? 1 : v === 2 ? 2 : v ? 3 : 0; }
  function starRow(n) { return h('span', { class: 'stars', 'aria-label': n + ' of 3 stars' }, [1, 2, 3].map(function (i) { return h('i', { class: i <= n ? 'on' : null, 'aria-hidden': 'true' }, '★'); })); }
  function doneIn(lv) { return lv.missions.filter(function (m) { return state.done[m.id]; }).length; }
  function starsIn(lv) { return lv.missions.reduce(function (n, m) { return n + stars(state.done[m.id]); }, 0); }
  function toolProgress(t) {
    return t.levels.reduce(function (p, lv) { p.done += doneIn(lv); p.total += lv.missions.length; p.stars += starsIn(lv); return p; }, { done: 0, total: 0, stars: 0 });
  }
  function meter(n, total) { return h('div', { class: 'meter', 'aria-hidden': 'true' }, h('i', { style: 'width:' + Math.round(100 * n / (total || 1)) + '%' })); }
  /* The first task not finished yet, or -1. */
  function nextTask(lv) { for (var i = 0; i < lv.missions.length; i++) if (!state.done[lv.missions[i].id]) return i; return -1; }
  function hero(t, title, note, p, href, action) {
    return h('div', { class: 'hero' },
      h('b', { class: 'icon', 'aria-hidden': 'true' }, look(t)[0]),
      h('div', {}, h('h1', {}, title), h('p', {}, note), meter(p.done, p.total),
        h('p', { class: 'tally' }, p.done + ' of ' + p.total + ' tasks · ★ ' + p.stars + ' of ' + p.total * 3)),
      href ? h('a', { class: 'btn play-btn', href: href }, action) : null);
  }

  function toolView(t) {
    var current = 0;
    while (current < 3 && state.done[t.levels[current].boss.id]) current++;
    var now = t.levels[current], n = nextTask(now);
    view(h('div', { style: theme(t) },
      h('div', { class: 'crumb' }, h('a', { href: '#home' }, '← All tools')),
      hero(t, t.name, t.tagline, toolProgress(t), '#' + t.id + '-' + now.id + (n < 0 ? '-boss' : '-task-' + n), n < 0 ? '⚔ Fight the boss' : '▶ Play'),
      SIMPLIFIED[t.id] && h('p', { class: 'from' }, 'Simplified here: ' + SIMPLIFIED[t.id]),
      h('h2', {}, 'Choose your level'),
      h('ol', { class: 'worlds' }, t.levels.map(function (lv, i) {
        var open = unlocked(t, i), beaten = state.done[lv.boss.id], got = doneIn(lv);
        return h('li', {}, h(open ? 'a' : 'div', { class: 'stage' + (open ? '' : ' locked') + (beaten ? ' beaten' : '') + (i === current ? ' current' : ''), href: open ? '#' + t.id + '-' + lv.id : null },
          h('b', { class: 'num', 'aria-hidden': 'true' }, !open ? '🔒' : beaten ? '🏆' : i + 1),
          h('div', {}, h('strong', {}, lv.name), h('span', {}, lv.can), meter(got, lv.missions.length),
            h('em', {}, !open ? 'Beat the boss before this to unlock' : (beaten ? 'Boss beaten · ' : '') + got + ' of ' + lv.missions.length + ' tasks · ★ ' + starsIn(lv)))));
      }))
    ));
  }

  /* A winding path of round buttons. nodes: { cls, href, face, title, foot }. */
  function pathMap(nodes) {
    var ROW = 116, count = nodes.length, points = [];
    function x(i) { return 50 + 30 * WAVE[i % WAVE.length]; }
    for (var i = 0; i < count; i++) points.push(x(i) + ',' + (i * ROW + 40));
    var trail = h('div', { class: 'trail', 'aria-hidden': 'true' });
    trail.innerHTML = '<svg viewBox="0 0 100 ' + count * ROW + '" preserveAspectRatio="none" width="100%" height="' + count * ROW + '"><polyline points="' + points.join(' ') + '"/></svg>';
    return h('div', { class: 'map', style: 'height:' + count * ROW + 'px' }, trail, h('ol', {}, nodes.map(function (n, i) {
      var locked = /locked/.test(n.cls);
      return h('li', { style: 'top:' + i * ROW + 'px;left:' + x(i) + '%' },
        h(locked ? 'div' : 'a', { class: 'node ' + n.cls, href: locked ? null : n.href, title: n.title, 'aria-label': n.title + (locked ? ' (locked)' : '') },
          h('b', {}, n.face), h('span', {}, n.title), n.foot));
    })));
  }
  function levelMap(lv, at) {
    var current = nextTask(lv), nodes = lv.missions.map(function (m, i) {
      var v = state.done[m.id], locked = !v && !state.free && current >= 0 && i > current;
      var cls = v ? 'done' : i === current ? 'current' : locked ? 'locked' : 'open';
      return { cls: cls, href: '#' + at + '-task-' + i, face: locked ? '🔒' : i + 1, title: m.title, foot: v ? starRow(stars(v)) : null };
    });
    nodes.push({ cls: 'bossnode' + (state.done[lv.boss.id] ? ' done' : current < 0 ? ' current' : ''), href: '#' + at + '-boss', face: state.done[lv.boss.id] ? '🏆' : '👾', title: 'Boss: ' + lv.boss.title });
    return pathMap(nodes);
  }

  function levelView(t, lv) {
    var at = t.id + '-' + lv.id, n = nextTask(lv);
    function game(kind, icon, name, note) {
      return h('a', { class: 'card tile', href: '#' + at + '-' + kind }, h('b', { 'aria-hidden': 'true' }, icon), h('strong', {}, name), h('span', {}, note));
    }
    var box = h('input', { type: 'checkbox', onchange: function () { state.free = box.checked; save(); route(); } });
    box.checked = !!state.free;
    view(h('div', { style: theme(t) },
      h('div', { class: 'crumb' }, h('a', { href: '#' + t.id }, '← ' + t.name + ' levels')),
      hero(t, t.name + ': ' + lv.name, 'You can: ' + lv.can.charAt(0).toLowerCase() + lv.can.slice(1) + '.', { done: doneIn(lv), total: lv.missions.length, stars: starsIn(lv) },
        '#' + at + (n < 0 ? '-boss' : '-task-' + n), n < 0 ? '⚔ Fight the boss' : '▶ Play task ' + (n + 1)),
      h('div', { class: 'board' },
        h('section', {},
          h('h2', {}, 'Level map'),
          h('label', { class: 'free' }, box, ' Unlock every task'),
          levelMap(lv, at)),
        h('aside', {},
          lv.incidents.length > 0 && [h('h2', {}, 'Incident mode'),
            h('a', { class: 'card review', href: '#' + at + '-incident' }, h('strong', {}, '🚨 Take the pager'), h('span', {}, 'Something breaks at random. Fix it before time runs out.'))],
          h('h2', {}, 'Mini games'),
          h('div', { class: 'tiles' },
            game('speed', '⏱️', 'Speed round', 'Beat the clock'),
            game('match', '🧩', 'Match-up', 'Pair terms'),
            game('order', '🔢', 'Put in order', 'Arrange steps'),
            game('bug', '🐞', 'Bug hunt', 'Find the line'),
            game('quiz', '🎤', 'Interview quiz', 'With reasons'),
            game('exam', state.done[at + '-exam'] ? '✅' : '📝', state.done[at + '-exam'] ? 'Exam passed' : 'Written exam', '70% to pass')),
          lv.practice && [h('h2', {}, 'On a real machine'), h('p', { class: 'practice' }, lv.practice)]))
    ));
    var here = app.querySelector('.node.current');
    if (here && n > 2) here.scrollIntoView({ block: 'center' });
  }

  /* ---------- terminal missions ---------- */
  /* kind: 'task', 'boss', 'incident' or 'final' */
  function mission(t, lv, m, kind) {
    var isBoss = kind === 'boss', noHelp = kind !== 'task', back = lv ? t.id + '-' + lv.id : 'home';
    var mins = m.mins || (kind === 'incident' ? 8 : 0), clock = h('p', { class: 'clock' }), ticking = null, deadline = 0, late = false;
    var sim, shown = false, hinted = false, finished = false, hintCount = 0, history = [], hi = 0;
    var log = h('div', { class: 'log', role: 'log', 'aria-live': 'polite' });
    var input = h('input', { id: 'cmd', type: 'text', autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'send', 'aria-label': 'Command' });
    var label = h('label', { for: 'cmd' });
    var goalList = h('ul', { class: 'goals' });
    var help = h('div', { class: 'help' });
    var result = h('div', { class: 'result', 'aria-live': 'polite' });
    var editor = h('div', { class: 'editor', hidden: true });

    var face = h('b', { class: 'face', 'aria-hidden': 'true' }), bubble = h('p', { class: 'bubble', 'aria-live': 'polite' }), healthBar = h('i', {}), healthText = h('span', {}), comboText = h('span', { class: 'combo' });
    var hud = h('div', { class: 'hud' }, face, h('div', {}, bubble,
      h('div', { class: 'health', 'aria-hidden': 'true' }, healthBar), h('div', { class: 'hudline' }, healthText, comboText)));
    var met = 0, combo = 0;
    function say(who, text, mood) {
      face.textContent = who; bubble.textContent = text;
      hud.className = 'hud';
      void hud.offsetWidth; /* restart the animation */
      hud.className = 'hud ' + (mood || '');
    }
    function health(n) {
      var total = m.goals.length;
      healthBar.style.width = Math.round(100 * n / total) + '%';
      healthText.textContent = 'System health: ' + n + ' of ' + total + ' goals';
      comboText.textContent = combo > 1 ? '🔥 ' + combo + ' in a row' : '';
    }
    function print(text, cls) {
      log.appendChild(h('div', { class: cls || null }, text));
      log.scrollTop = log.scrollHeight;
    }
    function goals() {
      goalList.textContent = '';
      var all = true, count = 0;
      m.goals.forEach(function (g) {
        var ok = finished || !!g.done(sim);
        if (!ok) all = false;
        else count++;
        goalList.appendChild(h('li', { class: ok ? 'ok' : null }, h('span', { 'aria-hidden': 'true' }, ok ? '✓' : '○'), ' ' + g.text, ok ? h('span', { class: 'sr' }, ' (done)') : null));
      });
      var more = count > met;
      met = count; health(count);
      if (all && !finished) win();
      else if (more) { say('🤩', 'Goal reached! ' + (m.goals.length - count) + ' to go.', 'good'); sound([660, 880]); }
    }
    function win() {
      finished = true;
      say('🥳', kind === 'incident' ? 'Incident resolved. Everyone can breathe.' : 'You did it!', 'good'); sound([523, 659, 784, 1047]); confetti();
      var first = !state.done[m.id];
      var n = kind === 'task' ? lv.missions.indexOf(m) : -1;
      var next = n >= 0 && lv.missions[n + 1];
      var got = shown ? 'peek' : hinted ? 2 : 1;
      if (stars(got) > stars(state.done[m.id])) state.done[m.id] = got;
      badge('firstMission');
      if (isBoss) badge('boss');
      if (kind === 'final') badge('shipped');
      if (kind === 'incident' && !late) badge('incident');
      clearInterval(ticking);
      var clean = Object.keys(state.done).filter(function (k) { return state.done[k] === 1 || state.done[k] === 2; }).length;
      if (clean >= 5) badge('noPeek');
      save();
      if (first) addXp(kind === 'final' ? 500 : isBoss ? 100 : shown ? 15 : 30);
      result.textContent = '';
      add(result, [
        h('div', { class: 'cheer' }, starRow(stars(got))),
        h('strong', {}, isBoss ? 'Practical exam passed.' : kind === 'final' ? 'Project shipped.' : 'Task complete.'),
        late && h('p', {}, 'You went over the time target. Try again to beat it.'),
        m.after && h('p', {}, m.after),
        h('div', { class: 'actions' },
          next ? h('a', { class: 'btn primary', href: '#' + back + '-task-' + (n + 1) }, 'Next task') : null,
          h('a', { class: 'btn' + (next ? '' : ' primary'), href: '#' + back }, 'Back'),
          h('button', { class: 'btn', onclick: function () { route(); } }, 'Play again'))
      ]);
      result.scrollIntoView({ block: 'nearest' });
    }
    function reset() {
      finished = false; history = []; hi = 0; met = 0; combo = 0;
      say(kind === 'incident' || (m.from || '').indexOf('P1') >= 0 ? '🚨' : '🧑‍💻', kind === 'incident' ? 'Something is broken. The clock is running!' : 'Ready when you are. Type a command, or build one with taps.');
      log.textContent = ''; result.textContent = ''; editor.hidden = true;
      try { sim = new window.Shell(m.setup); }
      catch (e) {
        print(window.jsyaml ? 'This task failed to load: ' + e.message : 'This task needs the YAML library, which did not load. Check your connection and reload.', 'err');
        return;
      }
      print('Type a command and press Enter. Type help to see what works here.', 'note');
      clearInterval(ticking); late = false; clock.textContent = '';
      if (mins) {
        deadline = Date.now() + mins * 60000;
        var tick = function () {
          var s = Math.round((deadline - Date.now()) / 1000);
          late = s < 0;
          clock.textContent = late ? 'Time target passed. Finish the fix anyway.' : 'Time left ' + Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2);
        };
        tick(); ticking = setInterval(tick, 1000);
      }
      label.textContent = sim.prompt();
      goals();
    }
    function run(line) {
      print(sim.prompt() + ' ' + line, 'typed');
      if (!sim) return;
      if (line.trim()) history.push(line);
      hi = history.length;
      var r;
      try { r = sim.run(line); }
      catch (e) { r = { out: [{ s: 'The simulator hit a bug on that command. Try another way, or press Restart.', err: true }] }; }
      r.out.forEach(function (o) {
        if (o.parts) log.appendChild(h('div', { class: 'cols' }, o.parts.map(function (p) { return h('span', { class: p.cls || null }, p.t); })));
        else print(o.s, o.err ? 'err' : null);
      });
      if (r.clear) log.textContent = '';
      log.scrollTop = log.scrollHeight;
      label.textContent = sim.prompt();
      if (r.edit) openEditor(r.edit);
      var failed = r.out.some(function (o) { return o.err; });
      if (scene && line.trim()) scene.command(line, failed);
      if (line.trim()) {
        combo = failed ? 0 : combo + 1;
        if (failed) { say('😬', 'That one failed. Read the red line, then try again.', 'bad'); sound([220, 160]); }
        else { say('👍', combo > 2 ? 'You are on a roll.' : 'That ran. Check the goals.'); sound([520]); }
      }
      goals();
    }
    function openEditor(f) {
      var area = h('textarea', { id: 'edit', spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off', rows: 14, wrap: 'off' });
      area.value = f.text;
      function close() { editor.hidden = true; input.focus(); }
      editor.textContent = '';
      add(editor, [
        h('label', { for: 'edit' }, 'Editing ' + f.name + ' (a simple stand-in for nano)'),
        area,
        h('div', { class: 'actions' },
          h('button', { class: 'btn primary', onclick: function () {
            var text = area.value && area.value.slice(-1) !== '\n' ? area.value + '\n' : area.value;
            var bad = sim.save(f, text);
            print(bad ? 'nano: ' + f.name + ': ' + bad : 'Saved ' + f.name, bad ? 'err' : 'note');
            close(); goals();
          } }, 'Save'),
          h('button', { class: 'btn', onclick: close }, 'Cancel'))
      ]);
      editor.hidden = false; area.focus();
    }
    function complete() {
      var c = sim.complete(input.value);
      input.value = c.line;
      if (c.hits.length) print(c.hits.join('  '), 'note');
    }
    function recall(step) {
      hi = Math.max(0, Math.min(history.length, hi + step));
      input.value = history[hi] || '';
    }
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowUp') { recall(-1); e.preventDefault(); }
      else if (e.key === 'ArrowDown') { recall(1); e.preventDefault(); }
      else if (e.key === 'Tab' && !e.shiftKey && input.value) { complete(); e.preventDefault(); }
    });
    var form = h('form', { class: 'line', onsubmit: function (e) { e.preventDefault(); var v = input.value; input.value = ''; run(v); } },
      label, h('div', { class: 'entry' }, input, h('button', { class: 'btn primary', type: 'submit' }, 'Run')));
    var keys = h('div', { class: 'keys', 'aria-label': 'Extra keys' }, KEYS.map(function (k) {
      return h('button', { type: 'button', onclick: function () {
        if (k === 'Tab') complete();
        else if (k === '↑') recall(-1);
        else {
          var at = input.selectionStart === null ? input.value.length : input.selectionStart;
          input.value = input.value.slice(0, at) + k + input.value.slice(input.selectionEnd || at);
          input.focus(); input.setSelectionRange(at + k.length, at + k.length);
          return;
        }
        input.focus();
      } }, k);
    }));

    var tray = h('div', { class: 'tray', hidden: true });
    function openTiles() {
      tray.hidden = !tray.hidden;
      if (tray.hidden || tray.firstChild) return;
      hinted = true;
      add(tray, [
        h('p', { class: 'muted' }, 'Tap words to build a command, then press Run.'),
        tiles(m.solution).map(function (w) { return h('button', { type: 'button', class: 'word', onclick: function () { input.value += (input.value && !/ $/.test(input.value) ? ' ' : '') + w; sound([440]); } }, w); }),
        h('button', { type: 'button', class: 'word erase', onclick: function () { input.value = input.value.replace(/\s*\S+\s*$/, ''); } }, '⌫ Undo'),
        h('button', { type: 'button', class: 'word go', onclick: function () { var v = input.value; input.value = ''; run(v); } }, '▶ Run')
      ]);
    }
    var sceneBox = h('div', { class: 'scene', hidden: true }), scene = null;
    var type = t ? (window.SCENE.models[t.id] ? t.id : null) : m.setup && m.setup.k8s ? 'k8s' : 'linux';
    function closeScene() { if (scene) scene.stop(); scene = null; }
    var sceneBtn = type ? h('button', { class: 'btn', 'aria-expanded': 'false', onclick: function () {
      sceneBox.hidden = !sceneBox.hidden;
      sceneBox.closest('.play').classList.toggle('with-scene', !sceneBox.hidden);
      sceneBtn.setAttribute('aria-expanded', String(!sceneBox.hidden));
      if (sceneBox.hidden) return closeScene();
      scene = window.SCENE.view(sceneBox, { type: type, sim: function () { return sim; }, run: function (c) { run(c); } });
    } }, '🧊 3D architecture') : null;
    cleanup.push(closeScene);
    var tapBtn = !noHelp && m.solution ? h('button', { class: 'btn', onclick: openTiles }, '🧩 Build with taps') : null;
    cleanup.push(function () { clearInterval(ticking); });
    if (!noHelp && m.hints) {
      var hintBtn = h('button', { class: 'btn', onclick: function () {
        if (hintCount < m.hints.length) { hinted = true; help.appendChild(h('p', {}, 'Hint: ' + m.hints[hintCount++])); }
        if (hintCount >= m.hints.length) hintBtn.disabled = true;
      } }, 'Hint');
      var ansBtn = h('button', { class: 'btn', onclick: function () {
        shown = true; ansBtn.disabled = true;
        help.appendChild(h('div', {}, h('p', {}, 'One answer. Press Restart first if you have already changed files.'),
          h('pre', {}, m.solution.map(function (s) { return typeof s === 'string' ? s : 'nano ' + s.write + '   # then type:\n' + s.text; }).join('\n'))));
      } }, 'Show answer');
    }

    view(
      crumb(back, (isBoss ? 'Boss: ' : kind === 'incident' ? 'Incident: ' : kind === 'task' ? (lv.missions.indexOf(m) + 1) + '. ' : '') + m.title),
      h('div', { class: 'play' },
        h('section', { class: 'brief' },
          m.from && h('p', { class: 'from' }, 'From ' + m.from),
          h('p', { class: 'story' }, m.story),
          clock,
          h('h2', {}, 'Goals'), goalList,
          h('div', { class: 'actions' }, sceneBtn, tapBtn, hintBtn, ansBtn, h('button', { class: 'btn', onclick: function () { reset(); input.focus(); } }, 'Restart')),
          help),
        h('section', { class: 'term-wrap' },
          sceneBox,
          h('div', { class: 'console' }, hud,
            h('div', { class: 'term', onclick: function () { if (!String(window.getSelection())) input.focus({ preventScroll: true }); } }, log, form),
            keys, tray, editor, result)))
    );
    reset();
    if (window.matchMedia('(pointer: fine)').matches) input.focus({ preventScroll: true });
  }

  /* ---------- Pod Patrol: a live cluster that keeps breaking ---------- */
  function patrolHub() {
    var P = window.PATROL, won = state.patrol || {}, current = 0;
    while (current < P.LEVELS.length && won[current + 1]) current++;
    var total = Object.keys(won).reduce(function (n, k) { return n + won[k]; }, 0);
    var box = h('input', { type: 'checkbox', onchange: function () { state.free = box.checked; save(); route(); } });
    box.checked = !!state.free;
    view(h('div', { style: '--tool:var(--accent)' },
      crumb('home', 'Pod Patrol'),
      h('p', { class: 'lead' }, 'Keep a live Kubernetes cluster alive. Clear the campaign level by level, or see how long you last on the night shift.'),
      h('a', { class: 'card patrol-card', href: '#patrol-shift' }, h('strong', {}, '🌙 Night shift (endless)'),
        h('span', {}, 'The big cluster, every incident, faster and faster.'), h('em', {}, state.best ? 'Best score ' + state.best : 'Play')),
      h('h2', {}, 'Campaign · ★ ' + total + ' of ' + P.LEVELS.length * 3),
      h('label', { class: 'free' }, box, ' Unlock every level'),
      pathMap(P.LEVELS.map(function (l, i) {
        var got = won[i + 1], locked = !got && !state.free && i > current;
        return { cls: got ? 'done' : i === current ? 'current' : locked ? 'locked' : 'open', href: '#patrol-' + (i + 1), face: locked ? '🔒' : i + 1,
          title: l.name, foot: got ? starRow(got) : null };
      }))
    ));
    var here = app.querySelector('.node.current');
    if (here && current > 2) here.scrollIntoView({ block: 'center' });
  }

  function patrol(number) {
    var P = window.PATROL, level = number ? P.LEVELS[number - 1] : null;
    var sim = P.newSim(level ? level.big : true), active = [], health = 100, score = 0, fixed = 0, spawned = 0, combo = 0, clock = 0, next = 3, timer = null, over = false, paused = true;
    var bar = h('i', {}), stats = h('div', { class: 'patrol-stats' }), alerts = h('div', { class: 'alerts', 'aria-live': 'polite' });
    var log = h('div', { class: 'log', role: 'log', 'aria-live': 'polite' });
    var input = h('input', { type: 'text', autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Command', placeholder: 'kubectl get pods' });
    var start = h('button', { class: 'btn primary', onclick: function () { if (over) return route(); paused = !paused; drawAlerts(); draw(); } });

    /* The picture of the cluster. It is updated in place, so that its animations keep running. */
    var flows = {}, cluster = h('div', { class: 'cluster' }), racks = {}, chips = {};
    var traffic = h('div', { class: 'traffic' }, Object.keys(sim.patrolCore).filter(function (n) { return n === 'web' || n === 'shop'; }).map(function (name) {
      var note = h('em', {}), pipe = h('div', { class: 'pipe', 'aria-hidden': 'true' }, [0, 1, 2, 3, 4].map(function (i) { return h('i', { style: 'animation-delay:' + i * 0.36 + 's' }); }));
      var row = h('div', { class: 'flow' }, h('span', {}, '👥 → ' + name), pipe, note);
      flows[name] = { row: row, note: note };
      return row;
    }));
    function rack(id, label) {
      if (racks[id]) return racks[id];
      var title = h('strong', {}), pods = h('div', { class: 'slots-pods' });
      var el = h('div', { class: 'rack' }, h('span', { class: 'leds', 'aria-hidden': 'true' }, h('i', {}), h('i', {}), h('i', {})), title, pods);
      cluster.appendChild(el);
      return (racks[id] = { el: el, title: title, pods: pods });
    }
    function chip(p) {
      var c = chips[p.name];
      if (!c) {
        var name = h('b', {}), status = h('small', {});
        var el = h('button', { type: 'button', onclick: function () { run('kubectl describe pod ' + p.name); } }, name, status);
        c = chips[p.name] = { el: el, name: name, status: status };
      }
      var cls = 'pod ' + (p.ready ? 'up' : p.status === 'Pending' ? 'wait' : 'down') + (p.deploy === 'miner' ? ' intruder' : '');
      if (c.el.className !== cls) c.el.className = cls;
      c.name.textContent = p.deploy || p.name;
      c.status.textContent = p.ready ? 'Running' : p.status;
      c.el.title = p.name + ' ' + p.status;
      c.el.setAttribute('aria-label', p.name + ' ' + p.status);
      return c.el;
    }
    function drawCluster() {
      var pods = sim.kpods('default'), seen = {};
      var nodes = ['node-1', 'node-2', 'node-3', 'node-4'].filter(function (n) { return sim.kget('Node', n); });
      Object.keys(racks).forEach(function (id) { if (id !== 'waiting' && nodes.indexOf(id) < 0) { racks[id].el.remove(); delete racks[id]; } });
      nodes.concat('waiting').forEach(function (id) {
        var waiting = id === 'waiting', here = pods.filter(function (p) { return waiting ? !p.node : p.node === id; });
        var r = rack(id);
        var off = !waiting && sim.kget('Node', id).spec.unschedulable, sick = waiting || active.some(function (a) { return a.about === id; });
        r.el.className = 'rack' + (sick ? ' sick' : '') + (off ? ' off' : '') + (waiting ? ' waiting' : '');
        r.el.hidden = waiting && !here.length;
        r.title.textContent = waiting ? 'Not scheduled' : id + (off ? ' (cordoned)' : sick ? ' ⚠' : '');
        here.forEach(function (p, i) {
          seen[p.name] = 1;
          var el = chip(p);
          if (r.pods.children[i] !== el) r.pods.insertBefore(el, r.pods.children[i] || null);
        });
      });
      Object.keys(chips).forEach(function (n) { if (!seen[n]) { chips[n].el.remove(); delete chips[n]; } });
      Object.keys(flows).forEach(function (name) {
        var ready = pods.filter(function (p) { return p.deploy === name && p.ready; }).length;
        var need = sim.patrolCore[name];
        active.forEach(function (a) { if (a.about === name && a.x.id.indexOf('spike') >= 0) need = a.x.id === 'spike' ? 6 : 5; });
        var routed = sim.endpoints(name).length > 0, pct = routed ? Math.min(100, Math.round(100 * ready / need)) : 0;
        flows[name].row.className = 'flow ' + (pct === 100 ? 'ok' : pct ? 'slow' : 'cut') + (paused ? ' still' : '');
        flows[name].note.textContent = pct + '% served';
      });
    }

    var floor = h('div', { class: 'stagefloor' }, traffic, cluster), sceneBox = h('div', { class: 'scene' }), scene = null;
    function show3d(on) {
      if (scene) scene.stop();
      scene = on ? window.SCENE.view(sceneBox, { type: 'k8s', sim: function () { return sim; }, run: function (c) { run(c); } }) : null;
      sceneBox.hidden = !on; floor.hidden = on;
      sceneBox.closest('.patrol').classList.toggle('with-scene', on);
      mode.textContent = on ? '🗄 Rack view' : '🧊 3D view';
    }
    var mode = h('button', { class: 'btn', onclick: function () { state.flat = !state.flat; save(); show3d(!state.flat); } });
    cleanup.push(function () { if (scene) scene.stop(); });

    function print(text, cls) { log.appendChild(h('div', { class: cls || null }, text)); log.scrollTop = log.scrollHeight; }
    function wave() { return 1 + Math.floor(fixed / 3); }
    function popup(text) {
      var el = h('div', { class: 'popup', 'aria-hidden': 'true' }, text);
      cluster.appendChild(el);
      setTimeout(function () { el.remove(); }, 1200);
    }
    function run(line) {
      if (!line.trim() || over) return;
      print('$ ' + line, 'typed');
      var r;
      try { r = sim.run(line); } catch (e) { r = { out: [{ s: 'The simulator could not run that.', err: true }] }; }
      r.out.forEach(function (o) { if (o.s !== undefined) print(o.s, o.err ? 'err' : null); });
      if (r.clear) log.textContent = '';
      if (scene) scene.command(line, r.out.some(function (o) { return o.err; }));
      check(); draw();
    }
    function check() {
      var changed = false;
      active.slice().forEach(function (a) {
        if (over || !a.x.ok(sim)) return;
        active.splice(active.indexOf(a), 1);
        if (a.x.after) a.x.after(sim);
        fixed++; changed = true;
        combo = clock - a.at <= 30 ? combo + 1 : 1;
        var points = Math.round((a.tapped ? 50 : 100) * Math.min(combo, 5));
        score += points; health = Math.min(100, health + 8);
        print('✔ Fixed: ' + a.x.title + '  +' + points, 'note'); sound([660, 880, 1175]); popup('+' + points);
      });
      if (!changed) return;
      if (level && fixed >= level.goal) return win();
      if (!active.length) next = Math.min(next, 4);
      drawAlerts();
    }
    function spawn() {
      var x = P.pick(sim, active, level, spawned);
      if (!x) return;
      x.hurt(sim);
      spawned++;
      active.push({ x: x, about: x.about, at: clock, choices: shuffle([x.fix].concat(x.wrong)), tapped: false });
      print('🚨 ' + x.title + ': ' + x.story, 'err'); sound([330, 247]);
      drawAlerts();
    }
    function drawAlerts() {
      if (over) return;
      alerts.textContent = '';
      if (!active.length) add(alerts, h('p', { class: 'muted' }, !clock ? 'Press Start when you are ready.' : paused ? 'Paused.' : 'All quiet. For now.'));
      active.forEach(function (a) {
        add(alerts, h('div', { class: 'alert' },
          h('strong', {}, '🚨 ' + a.x.title), h('span', {}, a.x.story),
          h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: function () { run(a.x.look); } }, '🔍 Inspect')),
          h('details', {}, h('summary', {}, 'Tap a fix (half points)'),
            a.choices.map(function (c) { return h('button', { class: 'choice', onclick: function () {
              a.tapped = true;
              if (c !== a.x.fix) { health = Math.max(0, health - 5); combo = 0; }
              run(c);
            } }, h('code', {}, c)); }))));
      });
    }
    function draw() {
      bar.style.width = health + '%';
      bar.className = health < 35 ? 'low' : '';
      stats.textContent = '';
      add(stats, [h('span', {}, '❤ ' + Math.ceil(health)), h('span', {}, 'Score ' + score),
        h('span', {}, level ? 'Fixed ' + fixed + ' of ' + level.goal : 'Wave ' + wave()), combo > 1 ? h('span', {}, '🔥 x' + Math.min(combo, 5)) : null]);
      start.textContent = over ? '↻ Play again' : paused ? (clock ? '▶ Resume' : '▶ Start') : '⏸ Pause';
      drawCluster();
    }
    function finish(title, text, more) {
      over = true; paused = true; clearInterval(timer);
      alerts.textContent = '';
      add(alerts, h('div', { class: 'alert' + (more ? ' won' : '') }, h('strong', {}, title), h('span', {}, text), more || null));
      alerts.scrollIntoView({ block: 'nearest' });
    }
    function win() {
      var got = P.stars(health), first = !(state.patrol && state.patrol[number]);
      state.patrol = state.patrol || {};
      state.patrol[number] = Math.max(got, state.patrol[number] || 0);
      save();
      if (first) addXp(60);
      sound([523, 659, 784, 1047]); confetti();
      finish('Level ' + number + ' cleared!', 'You kept the cluster up with ' + Math.ceil(health) + ' health.', [
        h('div', { class: 'cheer' }, starRow(got)),
        h('div', { class: 'actions' },
          number < P.LEVELS.length ? h('a', { class: 'btn primary', href: '#patrol-' + (number + 1) }, 'Next level') : null,
          h('a', { class: 'btn', href: '#patrol' }, 'Level map'))]);
    }
    function lose() {
      var text = 'You fixed ' + fixed + (level ? ' of ' + level.goal : '') + ' incidents.';
      if (!level) {
        var best = score > (state.best || 0);
        if (best) state.best = score;
        save();
        if (fixed) addXp(fixed * 10);
        text += ' Score ' + score + (best ? '. New best!' : '. Best: ' + state.best + '.');
      }
      finish('The cluster went down.', text);
      sound([392, 311, 262, 196]);
    }
    function tick() {
      if (paused || over || document.hidden) return;
      clock++;
      var max = level ? level.max : 3;
      if (--next <= 0 && active.length < max) { spawn(); next = level ? level.gap : Math.max(9, 24 - wave() * 3); }
      health -= active.length * (level ? level.drain : 0.5 + wave() * 0.1) + P.damage(sim, active).length;
      if (health <= 0) { health = 0; lose(); }
      draw();
    }

    var form = h('form', { class: 'line', onsubmit: function (e) { e.preventDefault(); var v = input.value; input.value = ''; run(v); } },
      h('div', { class: 'entry' }, input, h('button', { class: 'btn primary', type: 'submit' }, 'Run')));
    view(
      crumb('patrol', level ? 'Level ' + number + ': ' + level.name : 'Night shift'),
      h('p', { class: 'lead' }, level ? level.note + ' Fix ' + level.goal + ' incidents before the health runs out.' : 'Incidents never stop. Quick fixes in a row multiply your score.'),
      h('div', { class: 'patrol-top' }, start, mode, h('div', { class: 'health' }, bar), stats),
      h('div', { class: 'patrol' },
        h('section', {}, sceneBox, h('div', { class: 'console' }, floor, h('div', { class: 'term' }, log, form))),
        h('aside', {}, alerts)));
    print('Your cluster: ' + Object.keys(sim.patrolCore).join(', ') + '. Try: kubectl get pods', 'note');
    drawAlerts(); draw(); show3d(!state.flat);
    timer = setInterval(tick, 1000);
    cleanup.push(function () { clearInterval(timer); });
  }

  /* ---------- Server Rescue: a live Linux server that keeps breaking ---------- */
  function rescueHub() {
    var R = window.RESCUE, won = state.rescue || {}, current = 0;
    while (current < R.LEVELS.length && won[current + 1]) current++;
    var total = Object.keys(won).reduce(function (n, k) { return n + won[k]; }, 0);
    var box = h('input', { type: 'checkbox', onchange: function () { state.free = box.checked; save(); route(); } });
    box.checked = !!state.free;
    view(h('div', { style: '--tool:var(--accent)' },
      crumb('home', 'Server Rescue'),
      h('p', { class: 'lead' }, 'You are on call for a Linux server. Clear the campaign, or see how long you last on the endless shift.'),
      h('a', { class: 'card patrol-card', href: '#rescue-shift' }, h('strong', {}, '🌙 Endless shift'),
        h('span', {}, 'Every incident, faster and faster.'), h('em', {}, state.rescueBest ? 'Best score ' + state.rescueBest : 'Play')),
      h('h2', {}, 'Campaign · ★ ' + total + ' of ' + R.LEVELS.length * 3),
      h('label', { class: 'free' }, box, ' Unlock every level'),
      pathMap(R.LEVELS.map(function (l, i) {
        var got = won[i + 1], locked = !got && !state.free && i > current;
        return { cls: got ? 'done' : i === current ? 'current' : locked ? 'locked' : 'open', href: '#rescue-' + (i + 1), face: locked ? '🔒' : i + 1, title: l.name, foot: got ? starRow(got) : null };
      }))
    ));
  }

  function rescue(number) {
    var R = window.RESCUE, level = number ? R.LEVELS[number - 1] : null;
    var sim = R.newSim(), active = [], health = 100, score = 0, fixed = 0, spawned = 0, clock = 0, next = 3, timer = null, over = false, paused = true;
    var bar = h('i', {}), stats = h('div', { class: 'patrol-stats' }), alerts = h('div', { class: 'alerts', 'aria-live': 'polite' });
    var log = h('div', { class: 'log', role: 'log', 'aria-live': 'polite' }), sceneBox = h('div', { class: 'scene' });
    var input = h('input', { type: 'text', autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Command', placeholder: 'systemctl --failed' });
    var start = h('button', { class: 'btn primary', onclick: function () { if (over) return route(); paused = !paused; drawAlerts(); draw(); } });
    function print(text, cls) { log.appendChild(h('div', { class: cls || null }, text)); log.scrollTop = log.scrollHeight; }
    function run(line) {
      if (!line.trim() || over) return;
      print(sim.prompt() + ' ' + line, 'typed');
      var r;
      try { r = sim.run(line); } catch (e) { r = { out: [{ s: 'The simulator could not run that.', err: true }] }; }
      r.out.forEach(function (o) {
        if (o.parts) print(o.parts.map(function (p) { return p.t; }).join('  '));
        else if (o.s !== undefined) print(o.s, o.err ? 'err' : null);
      });
      if (r.clear) log.textContent = '';
      if (r.edit) print('The editor is not available during a shift. Copy a good file instead.', 'note');
      scene.command(line, r.out.some(function (o) { return o.err; }));
      check(); draw();
    }
    function check() {
      var changed = false;
      active.slice().forEach(function (a) {
        if (over || !a.x.ok(sim)) return;
        active.splice(active.indexOf(a), 1);
        fixed++; changed = true;
        var points = a.tapped ? 50 : 100;
        score += points; health = Math.min(100, health + 8);
        print('✔ Fixed: ' + a.x.title + '  +' + points, 'note'); sound([660, 880, 1175]);
      });
      if (!changed) return;
      if (level && fixed >= level.goal) return win();
      if (!active.length) next = Math.min(next, 4);
      drawAlerts();
    }
    function spawn() {
      var x = R.pick(active, level, spawned);
      if (!x) return;
      x.hurt(sim); spawned++;
      active.push({ x: x, about: x.about, choices: shuffle([x.fix].concat(x.wrong)), tapped: false });
      print('🚨 ' + x.title + ': ' + x.story, 'err'); sound([330, 247]);
      drawAlerts();
    }
    function drawAlerts() {
      if (over) return;
      alerts.textContent = '';
      if (!active.length) add(alerts, h('p', { class: 'muted' }, !clock ? 'Press Start when you are ready.' : paused ? 'Paused.' : 'All quiet. For now.'));
      active.forEach(function (a) {
        add(alerts, h('div', { class: 'alert' },
          h('strong', {}, '🚨 ' + a.x.title), h('span', {}, a.x.story),
          h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: function () { run(a.x.look); } }, '🔍 Inspect')),
          h('details', {}, h('summary', {}, 'Tap a fix (half points)'),
            a.choices.map(function (c) { return h('button', { class: 'choice', onclick: function () {
              a.tapped = true;
              if (c !== a.x.fix) health = Math.max(0, health - 5);
              run(c); draw();
            } }, h('code', {}, c)); }))));
      });
    }
    function draw() {
      bar.style.width = health + '%';
      bar.className = health < 35 ? 'low' : '';
      stats.textContent = '';
      add(stats, [h('span', {}, '❤ ' + Math.ceil(health)), h('span', {}, 'Score ' + score), h('span', {}, level ? 'Fixed ' + fixed + ' of ' + level.goal : 'Fixed ' + fixed)]);
      start.textContent = over ? '↻ Play again' : paused ? (clock ? '▶ Resume' : '▶ Start') : '⏸ Pause';
    }
    function finish(title, text, more) {
      over = true; paused = true; clearInterval(timer);
      alerts.textContent = '';
      add(alerts, h('div', { class: 'alert' + (more ? ' won' : '') }, h('strong', {}, title), h('span', {}, text), more || null));
      draw(); alerts.scrollIntoView({ block: 'nearest' });
    }
    function win() {
      var got = window.PATROL.stars(health), first = !(state.rescue && state.rescue[number]);
      state.rescue = state.rescue || {};
      state.rescue[number] = Math.max(got, state.rescue[number] || 0);
      save();
      if (first) addXp(60);
      sound([523, 659, 784, 1047]); confetti();
      finish('Level ' + number + ' cleared!', 'You kept the server up with ' + Math.ceil(health) + ' health.', [
        h('div', { class: 'cheer' }, starRow(got)),
        h('div', { class: 'actions' },
          number < R.LEVELS.length ? h('a', { class: 'btn primary', href: '#rescue-' + (number + 1) }, 'Next level') : null,
          h('a', { class: 'btn', href: '#rescue' }, 'Level map'))]);
    }
    function lose() {
      var text = 'You fixed ' + fixed + (level ? ' of ' + level.goal : '') + ' incidents.';
      if (!level) {
        var best = score > (state.rescueBest || 0);
        if (best) state.rescueBest = score;
        save();
        if (fixed) addXp(fixed * 10);
        text += ' Score ' + score + (best ? '. New best!' : '. Best: ' + state.rescueBest + '.');
      }
      finish('The server went down.', text);
      sound([392, 311, 262, 196]);
    }
    function tick() {
      if (paused || over || document.hidden) return;
      clock++;
      if (--next <= 0 && active.length < (level ? level.max : 3)) { spawn(); next = level ? level.gap : Math.max(10, 22 - fixed); }
      health -= active.length * (level ? level.drain : 0.4 + fixed * 0.02) + R.damage(sim, active).length;
      if (health <= 0) { health = 0; return lose(); }
      draw();
    }
    var form = h('form', { class: 'line', onsubmit: function (e) { e.preventDefault(); var v = input.value; input.value = ''; run(v); } },
      h('div', { class: 'entry' }, input, h('button', { class: 'btn primary', type: 'submit' }, 'Run')));
    view(
      crumb('rescue', level ? 'Level ' + number + ': ' + level.name : 'Endless shift'),
      h('p', { class: 'lead' }, level ? level.note + ' Fix ' + level.goal + ' incidents before the health runs out.' : 'Incidents never stop. Type commands, or tap a fix for half points.'),
      h('div', { class: 'patrol-top' }, start, h('div', { class: 'health' }, bar), stats),
      h('div', { class: 'patrol with-scene' },
        h('section', {}, sceneBox, h('div', { class: 'console' }, h('div', { class: 'term' }, log, form))),
        h('aside', {}, alerts)));
    print('Services here: nginx, api, postgres. Use sudo for changes. Try: systemctl --failed', 'note');
    var scene = window.SCENE.view(sceneBox, { type: 'linux', sim: function () { return sim; }, run: run });
    drawAlerts(); draw();
    timer = setInterval(tick, 1000);
    cleanup.push(function () { clearInterval(timer); scene.stop(); });
  }

  /* ---------- question games ---------- */

  /* Buttons for one multiple-choice question. Calls done(right) once. */
  function choices(item, done) {
    var opts = shuffle(item.options.map(function (t, i) { return { t: t, right: i === 0 }; }));
    var answered = false;
    var buttons = opts.map(function (o, i) {
      return h('button', { class: 'choice', onclick: function () { answer(i); } }, h('kbd', {}, i + 1), h('span', {}, o.t));
    });
    function answer(i) {
      if (answered) return;
      answered = true;
      buttons.forEach(function (b, j) {
        b.disabled = true;
        if (opts[j].right) { b.classList.add('right'); b.appendChild(h('em', {}, 'Correct')); }
        else if (j === i) { b.classList.add('wrong'); b.appendChild(h('em', {}, 'Your pick')); }
      });
      done(i >= 0 && opts[i].right);
    }
    function key(e) {
      var n = Number(e.key);
      if (n >= 1 && n <= opts.length && !e.ctrlKey && !e.metaKey && !e.altKey) answer(n - 1);
    }
    document.addEventListener('keydown', key);
    var off = function () { document.removeEventListener('keydown', key); };
    cleanup.push(off);
    return { el: h('div', { class: 'choices' }, buttons), timeout: function () { answer(-1); }, off: off };
  }

  function orderBoard(item, done) {
    var pool = shuffle(item.items.map(function (t, i) { return i; }));
    if (pool.every(function (v, i) { return v === i; })) pool.reverse();
    var placed = [], checked = false;
    var slots = h('ol', { class: 'slots' }), bank = h('div', { class: 'bank' });
    var check = h('button', { class: 'btn primary', onclick: function () {
      checked = true;
      /* Compare the text, so two identical steps can go either way round. */
      var right = placed.every(function (v, i) { return item.items[v] === item.items[i]; });
      draw(); done(right);
    } }, 'Check order');
    function draw() {
      slots.textContent = ''; bank.textContent = '';
      placed.forEach(function (v, i) {
        var cls = checked ? (item.items[v] === item.items[i] ? 'right' : 'wrong') : '';
        slots.appendChild(h('li', {}, h('button', { class: 'choice ' + cls, disabled: checked, onclick: function () { placed.splice(i, 1); pool.push(v); draw(); } },
          h('span', {}, item.items[v]), checked ? h('em', {}, cls === 'right' ? 'Right place' : 'Wrong place') : null)));
      });
      pool.forEach(function (v, i) {
        bank.appendChild(h('button', { class: 'choice', onclick: function () { pool.splice(i, 1); placed.push(v); draw(); } }, item.items[v]));
      });
      check.disabled = checked || pool.length > 0;
    }
    draw();
    return h('div', {},
      h('p', { class: 'muted' }, 'Tap the steps in order. Tap a placed step to take it back.'),
      slots, bank, h('div', { class: 'actions' }, check));
  }

  function bugBoard(item, done) {
    var answered = false;
    var rows = item.lines.map(function (text, i) {
      return h('button', { class: 'code', onclick: function () {
        if (answered) return;
        answered = true;
        rows.forEach(function (r, j) {
          r.disabled = true;
          if (j === item.bad) { r.classList.add('right'); r.appendChild(h('em', {}, 'Broken line')); }
          else if (j === i) { r.classList.add('wrong'); r.appendChild(h('em', {}, 'Your pick')); }
        });
        done(i === item.bad);
      } }, h('kbd', {}, i + 1), h('code', {}, text));
    });
    return h('div', { class: 'codeblock' }, rows);
  }

  /* One-item-at-a-time games: speed, quiz, order, bug and review. */
  function rounds(back, title, entries, opts) {
    var i = 0, score = 0;
    var stage = h('div', {});
    view(crumb(back, title), stage);
    function next() {
      cleanup.forEach(function (f) { f(); }); cleanup = [];
      stage.textContent = '';
      if (i >= entries.length) return end();
      var e = entries[i], item = e.item, answered = false, timer = null;
      var feedback = h('div', { class: 'result', 'aria-live': 'polite' });
      function done(right) {
        if (answered) return;
        answered = true; clearInterval(timer);
        record(item.id, right);
        if (right) { score++; addXp(e.type === 'speed' || e.type === 'quiz' || e.type === 'choice' ? 5 : 10); }
        var btn = h('button', { class: 'btn primary', onclick: function () { i++; next(); } }, i + 1 < entries.length ? 'Next' : 'Finish');
        add(feedback, [
          h('strong', {}, right ? 'Correct.' : 'Not quite.'),
          item.why && h('p', {}, item.why),
          h('div', { class: 'actions' }, btn)
        ]);
        btn.focus({ preventScroll: true });
        btn.scrollIntoView({ block: 'nearest' });
      }
      add(stage, h('p', { class: 'muted' }, (i + 1) + ' of ' + entries.length));
      if (e.type === 'order') add(stage, [h('h2', {}, item.title), orderBoard(item, done)]);
      else if (e.type === 'bug') add(stage, [h('h2', {}, item.title), h('p', { class: 'muted' }, 'Tap the broken line.'), bugBoard(item, done)]);
      else {
        var c = choices(item, done);
        if (e.type === 'speed') {
          var fill = h('i', {}), left = h('span', {}, SPEED_SECONDS + 's');
          var end_ = Date.now() + SPEED_SECONDS * 1000;
          add(stage, h('div', { class: 'timer' }, h('div', { class: 'bar' }, fill), left));
          timer = setInterval(function () {
            var ms = Math.max(0, end_ - Date.now());
            fill.style.width = (ms / (SPEED_SECONDS * 10)) + '%';
            left.textContent = Math.ceil(ms / 1000) + 's';
            if (!ms) c.timeout();
          }, 100);
          fill.style.width = '100%';
          cleanup.push(function () { clearInterval(timer); });
        }
        add(stage, [h('h2', { class: 'question' }, item.q), c.el]);
      }
      add(stage, feedback);
    }
    function end() {
      if (opts && opts.perfectBadge && score === entries.length) badge(opts.perfectBadge);
      var verdict = score === entries.length ? 'Clean round.' : 'Missed ones will come back until you get each right twice.';
      if (opts && opts.pass) {
        var passed = score >= Math.ceil(entries.length * 0.7);
        if (passed) { if (!state.done[opts.pass]) { state.done[opts.pass] = 1; addXp(50); } badge('examPass'); save(); }
        verdict = passed ? 'Exam passed.' : 'You need 7 in 10 to pass. Practise and try again.';
      }
      add(stage, [
        h('h2', {}, score + ' of ' + entries.length + ' correct'),
        h('p', {}, verdict),
        h('div', { class: 'actions' },
          h('button', { class: 'btn primary', onclick: function () { route(); } }, 'Play again'),
          h('a', { class: 'btn', href: '#' + (back || 'home') }, 'Back'))
      ]);
    }
    next();
  }

  function matchGame(back, lv) {
    var pairs = pick(lv.match, 5), picked = null, left = pairs.length, wrongOnce = {};
    var colA = h('div', { class: 'col' }), colB = h('div', { class: 'col' });
    var status = h('div', { class: 'result', 'aria-live': 'polite' }, h('p', {}, 'Tap a term, then its meaning.'));
    pairs.forEach(function (p) {
      var b = h('button', { class: 'choice term-btn', 'aria-pressed': 'false', onclick: function () {
        if (picked) picked.el.setAttribute('aria-pressed', 'false');
        picked = { p: p, el: b }; b.setAttribute('aria-pressed', 'true');
      } }, p.term);
      colA.appendChild(b);
    });
    shuffle(pairs).forEach(function (p) {
      var b = h('button', { class: 'choice', onclick: function () {
        status.textContent = '';
        if (!picked) return add(status, h('p', {}, 'Pick a term first.'));
        if (picked.p.id === p.id) {
          [picked.el, b].forEach(function (x) { x.disabled = true; x.classList.add('right'); x.setAttribute('aria-pressed', 'false'); });
          if (!wrongOnce[p.id]) record(p.id, true);
          picked = null; left--;
          if (!left) finish();
          else add(status, h('p', {}, 'Matched.'));
        } else {
          wrongOnce[picked.p.id] = wrongOnce[p.id] = true;
          record(picked.p.id, false);
          add(status, h('p', {}, 'Not a match. "' + picked.p.term + '" means something else.'));
        }
      } }, p.meaning);
      colB.appendChild(b);
    });
    function finish() {
      var clean = pairs.filter(function (p) { return !wrongOnce[p.id]; }).length;
      if (clean) addXp(clean * 4);
      add(status, [h('strong', {}, clean + ' of ' + pairs.length + ' right first time.'),
        h('div', { class: 'actions' },
          h('button', { class: 'btn primary', onclick: function () { route(); } }, 'Play again'),
          h('a', { class: 'btn', href: '#' + back }, 'Back'))]);
    }
    view(crumb(back, 'Match-up'), h('div', { class: 'match' }, colA, colB), status);
  }

  function reviewEntries() {
    var list = [];
    TOOLS.forEach(function (tool) { tool.levels.forEach(function (lv) {
      ['speed', 'quiz', 'order', 'bug'].forEach(function (type) {
        lv[type].forEach(function (item) { if (state.missed[item.id]) list.push({ type: type, item: item }); });
      });
      lv.match.forEach(function (p) {
        if (!state.missed[p.id]) return;
        var others = shuffle(lv.match.filter(function (x) { return x.id !== p.id; })).slice(0, 3);
        list.push({ type: 'choice', item: { id: p.id, q: 'What does "' + p.term + '" mean?', options: [p.meaning].concat(others.map(function (x) { return x.meaning; })) } });
      });
    }); });
    return shuffle(list);
  }

  /* ---------- progress, export and import ---------- */
  function progress() {
    var box = h('textarea', { id: 'code', rows: 4, spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off' });
    var msg = h('p', { 'aria-live': 'polite' });
    var confirmReset = false;
    view(
      crumb('home', 'Progress'),
      h('h2', {}, 'Ranks'),
      h('p', {}, RANKS.map(function (r) { return r[1] + ' ' + r[0] + ' XP'; }).join(' · ')),
      h('h2', {}, 'Badges'),
      h('ul', { class: 'badges' }, Object.keys(BADGES).map(function (k) {
        return h('li', { class: state.badges[k] ? 'earned' : null }, h('strong', {}, BADGES[k][0]), h('span', {}, BADGES[k][1]), h('em', {}, state.badges[k] ? 'Earned' : 'Locked'));
      })),
      h('h2', {}, 'Move to another device'),
      h('p', {}, 'Copy your code here, then paste it on the other device and press Import.'),
      h('label', { for: 'code', class: 'sr' }, 'Save code'),
      box,
      h('div', { class: 'actions' },
        h('button', { class: 'btn', onclick: function () {
          box.value = btoa(unescape(encodeURIComponent(JSON.stringify(state))));
          box.select();
          var p = navigator.clipboard && navigator.clipboard.writeText(box.value);
          if (p) p.then(function () { msg.textContent = 'Code copied.'; }, function () { msg.textContent = 'Select the code and copy it.'; });
          else msg.textContent = 'Select the code and copy it.';
        } }, 'Export code'),
        h('button', { class: 'btn', onclick: function () {
          var s = null;
          try { s = JSON.parse(decodeURIComponent(escape(atob(box.value.replace(/\s+/g, ''))))); } catch (e) { /* handled below */ }
          if (!valid(s)) { msg.textContent = 'That code did not work. Copy the whole code and try again.'; return; }
          state = s; save(); header(); msg.textContent = 'Progress imported.';
        } }, 'Import'),
        h('button', { class: 'btn danger', onclick: function (e) {
          if (!confirmReset) { confirmReset = true; e.target.textContent = 'Press again to erase all progress'; return; }
          state = fresh(); save(); header(); route();
        } }, 'Reset progress')),
      msg
    );
  }

  /* ---------- routing: #tool-level-game-number ---------- */
  function route() {
    cleanup.forEach(function (f) { f(); }); cleanup = [];
    var p = (location.hash.slice(1) || 'home').split('-');
    window.scrollTo(0, 0);
    header();
    if (p[0] === 'progress') return progress();
    if (p[0] === 'signin') return window.AUTH.page({ h: h, view: view, crumb: crumb, changed: header }, p[1]);
    if (p[0] === 'patrol') {
      if (p[1] === 'shift') return patrol(0);
      return window.PATROL.LEVELS[p[1] - 1] ? patrol(Number(p[1])) : patrolHub();
    }
    if (p[0] === 'rescue') {
      if (p[1] === 'shift') return rescue(0);
      return window.RESCUE.LEVELS[p[1] - 1] ? rescue(Number(p[1])) : rescueHub();
    }
    if (p[0] === 'final') return mission(null, null, FINAL, 'final');
    if (p[0] === 'review') {
      var list = reviewEntries();
      if (!list.length) return view(crumb('home', 'Review'), h('p', {}, 'Nothing to review. Missed questions show up here.'));
      return rounds('', 'Review', list);
    }
    var t = TOOLS.filter(function (x) { return x.id === p[0]; })[0];
    if (!t) return home();
    var i = t.levels.map(function (l) { return l.id; }).indexOf(p[1]);
    var lv = t.levels[i];
    if (!lv || !unlocked(t, i)) return toolView(t);
    var at = t.id + '-' + lv.id, kind = p[2];
    if (kind === 'task' && lv.missions[p[3]]) return mission(t, lv, lv.missions[p[3]], 'task');
    if (kind === 'boss') return mission(t, lv, lv.boss, 'boss');
    if (kind === 'incident' && lv.incidents.length) return mission(t, lv, lv.incidents[Math.floor(Math.random() * lv.incidents.length)], 'incident');
    if (kind === 'match') return matchGame(at, lv);
    if (kind === 'speed') return rounds(at, 'Speed round', pick(lv.speed, 10).map(wrap('speed')), { perfectBadge: 'quickHands' });
    if (kind === 'quiz') return rounds(at, 'Interview quiz', pick(lv.quiz, 8).map(wrap('quiz')));
    if (kind === 'order') return rounds(at, 'Put in order', pick(lv.order, 3).map(wrap('order')));
    if (kind === 'bug') return rounds(at, 'Bug hunt', pick(lv.bug, 4).map(wrap('bug')));
    if (kind === 'exam') return rounds(at, 'Written exam', shuffle(lv.quiz.map(wrap('quiz')).concat(shuffle(lv.speed).map(wrap('choice')))).slice(0, 10), { pass: at + '-exam' });
    levelView(t, lv);
  }
  function wrap(type) { return function (item) { return { type: type, item: item }; }; }

  window.addEventListener('hashchange', route);
  route();
})();
