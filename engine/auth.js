/* Sign up, sign in and password reset, using Firebase Authentication over its web API.
   Accounts and passwords live in Firebase. This page only remembers the name and email. */
(function (g) {
  'use strict';
  var KEY = 'devops-games:user';
  var BASE = 'https://identitytoolkit.googleapis.com/v1/accounts:';
  var MESSAGES = {
    EMAIL_EXISTS: 'There is already an account for that email. Sign in, or reset the password.',
    INVALID_LOGIN_CREDENTIALS: 'Wrong email or password.',
    INVALID_PASSWORD: 'Wrong email or password.',
    EMAIL_NOT_FOUND: 'Wrong email or password.',
    INVALID_EMAIL: 'That email address is not valid.',
    WEAK_PASSWORD: 'Use a password of at least 8 characters.',
    USER_DISABLED: 'This account has been turned off.',
    TOO_MANY_ATTEMPTS_TRY_LATER: 'Too many tries. Wait a few minutes and try again.',
    OPERATION_NOT_ALLOWED: 'This way of signing in is not turned on in Firebase yet.'
  };
  var RESET_SENT = 'If there is an account for that email, a reset link is on its way. Check your spam folder too.';

  function config() { return g.AUTH_CONFIG || {}; }
  function message(code) { return MESSAGES[String(code).split(' ')[0]] || 'Something went wrong (' + code + '). Try again.'; }
  /* What is wrong with the form, or null. */
  function check(mode, f) {
    if (mode === 'signup' && !String(f.name || '').trim()) return 'Enter your name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(f.email || '').trim())) return 'Enter a valid email address.';
    if (mode === 'reset') return null;
    if (!f.password) return 'Enter your password.';
    if (mode === 'signup' && f.password.length < 8) return MESSAGES.WEAK_PASSWORD;
    return null;
  }
  function call(action, body, send) {
    return (send || g.fetch)(BASE + action + '?key=' + encodeURIComponent(config().apiKey), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(message(j.error && j.error.message)); return j; }); }, function () { throw new Error('Could not reach the sign-in server. Check your connection.'); });
  }

  function user() { try { return JSON.parse(g.localStorage.getItem(KEY)); } catch (e) { return null; } }
  function remember(u) { try { if (u) g.localStorage.setItem(KEY, JSON.stringify(u)); else g.localStorage.removeItem(KEY); } catch (e) { /* signed in until the page closes */ } }
  function done(j, name) { var u = { email: j.email, name: name || j.displayName || j.email.split('@')[0] }; remember(u); return u; }

  function submit(mode, f, send) {
    var bad = check(mode, f);
    if (bad) return Promise.reject(new Error(bad));
    var email = String(f.email).trim();
    if (mode === 'reset') {
      return call('sendOobCode', { requestType: 'PASSWORD_RESET', email: email }, send).then(function () { return RESET_SENT; },
        /* never say whether an email has an account */
        function (e) { if (e.message === MESSAGES.EMAIL_NOT_FOUND) return RESET_SENT; throw e; });
    }
    if (mode === 'signup') {
      var name = String(f.name).trim();
      return call('signUp', { email: email, password: f.password, returnSecureToken: true }, send).then(function (j) {
        return call('update', { idToken: j.idToken, displayName: name }, send).then(function () { return done(j, name); }, function () { return done(j, name); });
      });
    }
    return call('signInWithPassword', { email: email, password: f.password, returnSecureToken: true }, send).then(function (j) { return done(j); });
  }
  function google(credential, send) {
    return call('signInWithIdp', { postBody: 'id_token=' + encodeURIComponent(credential) + '&providerId=google.com', requestUri: g.location.origin, returnSecureToken: true }, send)
      .then(function (j) { return done(j, j.displayName || j.fullName); });
  }

  /* Google's own button. It only works on a website, not inside the apps. */
  function googleButton(box, ok, fail) {
    var id = config().googleClientId, doc = g.document;
    if (!id || !/^https?:$/.test(g.location.protocol)) return;
    function draw() {
      g.google.accounts.id.initialize({ client_id: id, callback: function (res) { google(res.credential).then(ok, fail); } });
      g.google.accounts.id.renderButton(box, { theme: 'outline', size: 'large', text: 'continue_with', width: 260 });
    }
    if (g.google && g.google.accounts) return draw();
    var s = doc.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = draw;
    s.onerror = function () { box.textContent = 'Google sign-in could not load here.'; };
    doc.head.appendChild(s);
  }

  var TITLES = { signin: 'Sign in', signup: 'Create your account', reset: 'Reset your password' };
  /* ui: { h, view, crumb, changed } from the game. */
  function page(ui, mode) {
    var h = ui.h, u = user(), ready = !!config().apiKey;
    mode = TITLES[mode] ? mode : 'signin';
    if (u) {
      return ui.view(ui.crumb('home', 'Your account'),
        h('p', { class: 'lead' }, 'Signed in as ' + u.name + ' (' + u.email + ').'),
        h('p', {}, 'Your progress is still saved on this device only.'),
        h('button', { type: 'button', class: 'btn', onclick: function () { remember(null); ui.changed(); page(ui, 'signin'); } }, 'Sign out'));
    }
    var note = h('p', { class: 'auth-note', role: 'alert' });
    var fields = {};
    var field = function (id, label, type, complete) {
      fields[id] = h('input', { id: 'auth-' + id, type: type, autocomplete: complete, disabled: !ready });
      return h('label', { for: 'auth-' + id }, label, fields[id]);
    };
    var go = h('button', { type: 'submit', class: 'btn primary', disabled: !ready }, mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Sign up' : 'Send reset email');
    var say = function (text, bad) { note.textContent = text; note.className = 'auth-note ' + (bad ? 'bad' : 'good'); };
    var signedIn = function () { ui.changed(); page(ui, 'signin'); };
    var form = h('form', { class: 'auth', novalidate: true, onsubmit: function (e) {
      e.preventDefault();
      var f = {}; Object.keys(fields).forEach(function (k) { f[k] = fields[k].value; });
      go.disabled = true; note.textContent = '';
      submit(mode, f).then(function (result) {
        if (mode !== 'reset') return signedIn();
        go.disabled = false; say(result);
      }, function (err) { go.disabled = false; say(err.message, true); });
    } },
      mode === 'signup' && field('name', 'Name', 'text', 'name'),
      field('email', 'Email (your username)', 'email', 'username'),
      mode !== 'reset' && field('password', 'Password', 'password', mode === 'signup' ? 'new-password' : 'current-password'),
      go, note);
    var box = h('div', { class: 'auth-google' });
    var link = function (to, text) { return h('a', { href: '#signin-' + to }, text); };
    ui.view(ui.crumb('home', TITLES[mode]),
      !ready && h('p', { class: 'warn' }, 'Sign-in is not set up yet. The owner of this site needs to add the Firebase settings. You can play without an account.'),
      form, mode !== 'reset' && box,
      h('p', { class: 'auth-links' },
        mode === 'signin' ? [link('signup', 'Create an account'), link('reset', 'Forgot password?')] : link('signin', 'I already have an account')));
    if (ready && mode !== 'reset') googleButton(box, signedIn, function (err) { say(err.message, true); });
  }

  g.AUTH = { check: check, message: message, submit: submit, google: google, user: user, page: page, RESET_SENT: RESET_SENT };
})(typeof window !== 'undefined' ? window : globalThis);
