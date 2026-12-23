let socket = null;
let cachedToken = '';
let cachedPort = 47821;

async function sendTabsSnapshot() {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  const rawTabs = await browser.tabs.query({});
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
  socket.send(JSON.stringify({ type: 'tabs_snapshot', browser: 'firefox', tabs }));
}

async function handleCommand(msg) {
  if (msg.type === 'request_tabs') {
    await sendTabsSnapshot();
  } else if (msg.type === 'discard_tabs') {
    const ids = (msg.tab_ids || []).map(Number).filter(Number.isFinite);
    if (ids.length > 0) await browser.tabs.discard(ids).catch(() => {});
    await sendTabsSnapshot();
  } else if (msg.type === 'close_tabs') {
    const ids = (msg.tab_ids || []).map(Number).filter(Number.isFinite);
    if (ids.length > 0) await browser.tabs.remove(ids).catch(() => {});
    await sendTabsSnapshot();
  } else if (msg.type === 'group_tabs') {
    const ids = (msg.tab_ids || []).map(Number).filter(Number.isFinite);
    if (ids.length > 0) {
      const win = await browser.windows.create({ focused: false }).catch(() => null);
      if (win && typeof win.id === 'number') {
        await browser.tabs.move(ids, { windowId: win.id, index: -1 }).catch(() => {});
      }
    }
    await sendTabsSnapshot();
  } else if (msg.type === 'open_tabs') {
    for (const url of msg.urls || []) {
      await browser.tabs.create({ url, active: true }).catch(() => {});
    }
    await sendTabsSnapshot();
  } else if (msg.type === 'focus_tab') {
    const id = Number(msg.tab_id);
    if (Number.isFinite(id)) {
      const tab = await browser.tabs.update(id, { active: true }).catch(() => null);
      if (tab && typeof tab.windowId === 'number') {
        await browser.windows.update(tab.windowId, { focused: true }).catch(() => {});
      }
    }
  }
}

function connect(token, port) {
  if (!token) return Promise.resolve({ connected: false, error: 'Pairing token required.' });
  cachedToken = token.trim();
  cachedPort = Number(port) || 47821;
  if (socket) socket.close();

  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${cachedPort}`);
    socket = ws;

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'hello',
          token: cachedToken,
          browser: 'firefox',
          extension_version: browser.runtime.getManifest().version,
        })
      );
      browser.storage.local.set({ token: cachedToken, port: cachedPort, connected: true });
      resolve({ connected: true, browser: 'firefox' });
    };

    ws.onmessage = (event) => {
      try {
        handleCommand(JSON.parse(event.data));
      } catch {
        // Ignore malformed payloads.
      }
    };

    ws.onerror = () => {
      browser.storage.local.set({ connected: false });
      resolve({ connected: false, error: 'Could not reach tabline desktop app.' });
    };

    ws.onclose = () => {
      browser.storage.local.set({ connected: false });
      socket = null;
    };
  });
}

browser.runtime.onMessage.addListener((message) => {
  if (message.type === 'connect') return connect(message.token, message.port);
  if (message.type === 'disconnect') {
    if (socket) socket.close();
    browser.storage.local.set({ connected: false });
    return Promise.resolve({ connected: false });
  }
  if (message.type === 'sync') return sendTabsSnapshot().then(() => ({ ok: true }));
  return undefined;
});

browser.tabs.onCreated.addListener(() => sendTabsSnapshot());
browser.tabs.onRemoved.addListener(() => sendTabsSnapshot());
browser.tabs.onUpdated.addListener((_id, changeInfo) => {
  if (changeInfo.status === 'complete' || changeInfo.title || changeInfo.discarded !== undefined) {
    sendTabsSnapshot();
  }
});
