(() => {
  const dashboard = document.currentScript.dataset.dashboard;
  const file = location.protocol === 'file:';
  const local = ['127.0.0.1', 'localhost'].includes(location.hostname);
  if (!dashboard) {
    if (file || (local && location.port.startsWith('55'))) {
      window.stop();
      location.replace('../index.html');
    }
    return;
  }
  if (!file && !local) return location.replace(dashboard);

  const origin = 'http://127.0.0.1:4317';
  const target = origin + '/dist/dashboard/index.html';
  const form = document.getElementById('login');
  const canLaunch = window.top === window && /^Win/.test(navigator.platform);
  let launchedAt;
  let ready = false;
  let checking = false;
  let pending = '';
  let timer, timeout;
  let deadline = performance.now() + 30000;

  function launch() {
    if (!canLaunch) return;
    launchedAt = performance.now();
    const link = document.createElement('a');
    link.href = 'swm-rates://open/';
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
  }

  function retry() {
    clearTimeout(timeout);
    ready = false;
    pending = '';
    signIn.error(canLaunch ? 'Unable to connect. Select Sign in and allow the portal to open.' : 'Start the local service and try again.');
  }

  function submitWhenReady() {
    // Keep the original DOM while the user types. If they started early,
    // request a one-use proof from the service before posting the form.
    const frame = document.createElement('iframe');
    frame.hidden = true;
    frame.title = 'Portal connection';
    const cleanup = () => {
      window.removeEventListener('message', accept);
      frame.remove();
      clearTimeout(timeout);
    };
    function accept(event) {
      if (event.origin !== origin || event.source !== frame.contentWindow || !/^[\w-]{43}$/.test(event.data?.swmProof)) return;
      cleanup();
      const proof = document.createElement('input');
      proof.type = 'hidden';
      proof.name = 'proof';
      proof.value = event.data.swmProof;
      form.append(proof);
      form.action = origin + '/entry-login';
      signIn.verify();
      form.submit();
      proof.remove();
    }
    window.addEventListener('message', accept);
    frame.src = origin + '/entry-check';
    document.body.append(frame);
    timeout = setTimeout(() => {
      cleanup();
      retry();
    }, 4000);
  }

  function connected() {
    ready = true;
    clearTimeout(timeout);
    clearTimeout(timer);
    if (pending === 'login') return submitWhenReady();
    if (pending) return location.replace(target + '#' + pending);
    if (form.elements.username.value || form.elements.password.value) return;
    location.replace(target);
  }

  function check() {
    if (checking || ready) return;
    clearTimeout(timer);
    checking = true;
    const probe = new Image();
    const limit = setTimeout(() => finish(false), 450);
    function finish(up) {
      clearTimeout(limit);
      probe.onload = probe.onerror = null;
      checking = false;
      if (up) return connected();
      if (launchedAt === undefined) launch();
      const remaining = deadline - performance.now();
      if (remaining > 0) timer = setTimeout(check, remaining > 26000 ? 180 : 800);
    }
    probe.onload = () => finish(true);
    probe.onerror = () => finish(false);
    // No cross-origin API access or session data is needed for this probe.
    probe.src = origin + '/dist/assets/portal/mark.svg?check=' + Date.now();
  }

  function proceed(action) {
    if (pending) return;
    pending = action;
    signIn.busy('Connecting…');
    if (ready) return connected();
    // Only retry from a deliberate click if the automatic attempt was blocked.
    if (performance.now() - launchedAt > 1800) launch();
    deadline = performance.now() + 30000;
    timeout = setTimeout(retry, 10000);
    check();
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    proceed('login');
  };
  for (const button of form.querySelectorAll('[data-act]')) button.onclick = () => proceed(button.dataset.act);
  window.addEventListener('focus', () => {
    if (ready) return;
    deadline = performance.now() + 30000;
    check();
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) location.replace(target);
  });
  window.addEventListener('pagehide', () => form.reset());
  check();
})();
