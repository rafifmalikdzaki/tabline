const tokenInput = document.getElementById('token');
const portInput = document.getElementById('port');
const statusEl = document.getElementById('status');
const feedbackEl = document.getElementById('feedback');

function setStatus(connected, text) {
  statusEl.textContent = text || (connected ? 'Connected' : 'Disconnected');
  statusEl.dataset.connected = String(connected);
}

browser.storage.local.get(['token', 'port', 'connected']).then((data) => {
  if (data.token) tokenInput.value = data.token;
  if (data.port) portInput.value = String(data.port);
  setStatus(Boolean(data.connected));
});

document.getElementById('connect').addEventListener('click', () => {
  feedbackEl.textContent = 'Connecting...';
  browser.runtime
    .sendMessage({ type: 'connect', token: tokenInput.value, port: Number(portInput.value) })
    .then((resp) => {
      if (resp && resp.connected) {
        setStatus(true, 'Connected (firefox)');
        feedbackEl.textContent = 'Live tab sync active.';
      } else {
        setStatus(false, 'Disconnected');
        feedbackEl.textContent = (resp && resp.error) || 'Connection failed.';
      }
    });
});

document.getElementById('sync').addEventListener('click', () => {
  browser.runtime.sendMessage({ type: 'sync' }).then(() => {
    feedbackEl.textContent = 'Snapshot sent.';
  });
});
