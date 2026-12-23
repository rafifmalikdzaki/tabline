const tokenInput = document.getElementById('token');
const portInput = document.getElementById('port');
const statusEl = document.getElementById('status');
const feedbackEl = document.getElementById('feedback');

function setStatus(connected, text) {
  statusEl.textContent = text || (connected ? 'Connected' : 'Disconnected');
  statusEl.dataset.connected = String(connected);
}

chrome.storage.local.get(['token', 'port', 'connected'], (data) => {
  if (data.token) tokenInput.value = data.token;
  if (data.port) portInput.value = String(data.port);
  setStatus(Boolean(data.connected));
});

document.getElementById('connect').addEventListener('click', () => {
  feedbackEl.textContent = 'Connecting...';
  chrome.runtime.sendMessage(
    { type: 'connect', token: tokenInput.value, port: Number(portInput.value) },
    (resp) => {
      if (resp && resp.connected) {
        setStatus(true, `Connected (${resp.browser})`);
        feedbackEl.textContent = 'Live tab sync active.';
      } else {
        setStatus(false, 'Disconnected');
        feedbackEl.textContent = (resp && resp.error) || 'Connection failed.';
      }
    }
  );
});

document.getElementById('sync').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'sync' }, () => {
    feedbackEl.textContent = 'Snapshot sent.';
  });
});
