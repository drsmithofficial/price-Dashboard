if (
  location.protocol === 'file:' ||
  ((location.hostname === 'localhost' || location.hostname === '127.0.0.1') && location.port.startsWith('55'))
) {
  location.replace('http://127.0.0.1:4317/dist/dashboard/index.html');
}
