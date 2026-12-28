'use strict';

// Both the static entry and the server login use the same controls.
const signIn = (() => {
  const form = document.getElementById('login');
  const submit = form.querySelector('[type=submit]');
  const label = submit.querySelector('.login-label');
  const alert = document.getElementById('login-alert');
  const reveal = document.getElementById('reveal');
  const password = document.getElementById('password');
  const status = document.getElementById('access-status');
  const motion = matchMedia('(prefers-reduced-motion: no-preference)');

  function showPassword(show) {
    password.type = show ? 'text' : 'password';
    const use = reveal.querySelector('use');
    use.setAttribute('href', use.getAttribute('href').split('#')[0] + (show ? '#eye' : '#eye-off'));
    reveal.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  }
  reveal.onclick = () => showPassword(password.type === 'password');
  form.addEventListener('reset', () => showPassword(false));

  function busy(message = '') {
    const active = Boolean(message);
    submit.disabled = active;
    submit.setAttribute('aria-busy', String(active));
    form.querySelectorAll('input').forEach((input) => (input.readOnly = active));
    label.textContent = message || 'Sign in';
    if (active) {
      showPassword(false);
      alert.hidden = true;
    } else {
      delete form.dataset.access;
      status.querySelector('strong').textContent = '';
      status.querySelector('p').textContent = '';
    }
  }
  function showAccess(stage, title, detail, duration) {
    form.dataset.access = stage;
    status.querySelector('strong').textContent = title;
    status.querySelector('p').textContent = detail;
    return new Promise((resolve) => setTimeout(resolve, duration));
  }
  function verify() {
    busy('Verifying…');
    if (form.contains(document.activeElement)) document.activeElement.blur();
    return showAccess('checking', 'Verifying your access', 'Checking your SWM employee credentials…', 1050);
  }
  function welcome(name) {
    const first = name.trim().split(/\s+/)[0];
    return showAccess('verified', first ? 'Welcome, ' + first : 'Welcome', 'Access verified. Opening your dashboard…', 850);
  }
  function enter(render) {
    const open = () => {
      document.getElementById('signin').hidden = true;
      busy();
      form.reset();
      document.getElementById('workspace').hidden = false;
      render();
    };
    if (motion.matches && document.startViewTransition) return document.startViewTransition(open);
    open();
    if (motion.matches) {
      document.getElementById('workspace').animate(
        [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }],
        { duration: 360, easing: 'ease-out' }
      );
    }
  }
  function error(message) {
    const checking = form.dataset.access === 'checking';
    busy();
    alert.textContent = message;
    alert.hidden = !message;
    if (checking && message) {
      password.focus();
      password.select();
    }
  }
  return { busy, verify, welcome, enter, error };
})();
