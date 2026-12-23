let socket = null;
let cachedToken = '';
let cachedPort = 47821;
let browserKind = 'chrome';

async function detectBrowser() {
  const ua = navigator.userAgent.toLowerCase();
  if (navigator.brave && typeof navigator.brave.isBrave === 'function') {
    const isBrave = await navigator.brave.isBrave();
    if (isBrave) return 'brave';
  }
  if (ua.includes('edg/')) return 'edge';
  if (ua.includes('chromium')) return 'chromium';
  return 'chrome';
}

async function sendTabsSnapshot() {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  const rawTabs = await chrome.tabs.query({});
  const tabs = rawTabs
    .filter((t) => typeof t.id === 'number' && typeof t.url === 'string')
    .map((t) => ({
      id: String(t.id),
      windowId: t.windowId ?? 0,
      index: t.index ?? 0,
      title: t.title || t.url,
      url: t.url,
      active: Boolean(t.active),
      pinned: Boolean(t.pinned),
      discarded: Boolean(t.discarded),
      audible: Boolean(t.audible),
      lastAccessedMs: t.lastAccessed ? Math.round(t.lastAccessed) : Date.now(),
    }));
  socket.send(
    JSON.stringify({
      type: 'tabs_snapshot',
      browser: browserKind,
      tabs,
    })
  );
}

async function handleCommand(msg) {
  switch (msg.type) {
    case 'request_tabs':
      await sendTabsSnapshot();
      break;
    case 'discard_tabs':
      for (const rawId of msg.tab_ids || []) {
        const id = Number(rawId);
        if (Number.isFinite(id)) {
          await chrome.tabs.discard(id).catch(() => {});
        }
      }
      await sendTabsSnapshot();
      break;
    case 'close_tabs': {
      const ids = (msg.tab_ids || []).map(Number).filter(Number.isFinite);
      if (ids.length > 0) {
        await chrome.tabs.remove(ids).catch(() => {});
      }
      await sendTabsSnapshot();
      break;
    }
    case 'group_tabs': {
      const ids = (msg.tab_ids || []).map(Number).filter(Number.isFinite);
      if (ids.length > 0 && chrome.tabGroups) {
        const groupId = await chrome.tabs.group({ tabIds: ids }).catch(() => null);
        if (typeof groupId === 'number') {
          await chrome.tabGroups.update(groupId, { title: String(msg.name || 'Group') }).catch(() => {});
        }
      }
      await sendTabsSnapshot();
      break;
    }
    case 'open_tabs':
      for (const url of msg.urls || []) {
        await chrome.tabs.create({ url, active: true }).catch(() => {});
      }
      await sendTabsSnapshot();
      break;
    case 'focus_tab': {
      const id = Number(msg.tab_id);
      if (Number.isFinite(id)) {
        const tab = await chrome.tabs.update(id, { active: true }).catch(() => null);
        if (tab && typeof tab.windowId === 'number') {
          await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
        }
      }
      break;
    }
    default:
      break;
  }
}

async function connect(token, port) {
  if (!token) return { connected: false, error: 'Pairing token required.' };
  cachedToken = token.trim();
  cachedPort = Number(port) || 47821;
  browserKind = await detectBrowser();

  if (socket) {
    socket.close();
    socket = null;
  }

  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${cachedPort}`);
    socket = ws;

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'hello',
          token: cachedToken,
          browser: browserKind,
          extension_version: chrome.runtime.getManifest().version,
        })
      );
      chrome.storage.local.set({ token: cachedToken, port: cachedPort, connected: true });
      resolve({ connected: true, browser: browserKind });
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        handleCommand(msg);
      } catch {
        // Ignore malformed payloads.
      }
    };

    ws.onerror = () => {
      chrome.storage.local.set({ connected: false });
      resolve({ connected: false, error: 'Could not reach tabline desktop app.' });
    };

    ws.onclose = () => {
      chrome.storage.local.set({ connected: false });
      socket = null;
    };
  });
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === 'connect') {
    connect(message.token, message.port).then(sendResponse);
    return true;
  }
  if (message.type === 'disconnect') {
    if (socket) socket.close();
    chrome.storage.local.set({ connected: false });
    sendResponse({ connected: false });
    return true;
  }
  if (message.type === 'sync') {
    sendTabsSnapshot().then(() => sendResponse({ ok: true }));
    return true;
  }
  return false;
});

chrome.tabs.onCreated.addListener(() => sendTabsSnapshot());
chrome.tabs.onRemoved.addListener(() => sendTabsSnapshot());
chrome.tabs.onUpdated.addListener((_id, changeInfo) => {
  if (changeInfo.status === 'complete' || changeInfo.title || changeInfo.discarded !== undefined) {
    sendTabsSnapshot();
  }
});

chrome.alarms.create('tabline-keepalive', { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'tabline-keepalive' && (!socket || socket.readyState !== WebSocket.OPEN)) {
    const saved = await chrome.storage.local.get(['token', 'port']);
    if (saved.token) {
      connect(saved.token, saved.port);
    }
  }
});
