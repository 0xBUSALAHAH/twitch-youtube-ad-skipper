
const DEFAULT_STATE = {
  enabled: false,
  ytAutoSkip: false,
  twitchMute: false,
  twitchBypass: false,
  youtubeCount: 0,
  twitchCount: 0
};

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get(Object.keys(DEFAULT_STATE));
  const merged = { ...DEFAULT_STATE, ...existing };
  await chrome.storage.local.set(merged);
  updateRuleset(merged.enabled);
});

async function updateRuleset(enabled) {
  try {
    await chrome.declarativeNetRequest.updateEnabledRulesets({
      enableRulesetIds: enabled ? ["ads"] : [],
      disableRulesetIds: enabled ? [] : ["ads"]
    });
  } catch (_) {}
}

async function broadcastToTabs(payload) {
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (tab.id) {
      chrome.tabs.sendMessage(tab.id, payload).catch(() => {});
    }
  }
}

async function reloadActiveTargetTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && tab.id && tab.url && /(youtube\.com|twitch\.tv)/i.test(tab.url)) {
      await chrome.tabs.reload(tab.id);
    }
  } catch (_) {}
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === "getState") {
    chrome.storage.local.get(DEFAULT_STATE).then((state) => sendResponse(state));
    return true;
  }

  if (msg.type === "setState") {
    (async () => {
      const patchToSave = { ...msg.patch };
      if (patchToSave.enabled === true) {
        try {
          const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
          const url = (tab && tab.url) || "";
          if (/twitch\.tv/i.test(url)) {
            patchToSave.twitchBypass = true;
            patchToSave.twitchMute = true;
          } else if (/youtube\.com/i.test(url)) {
            patchToSave.ytAutoSkip = true;
          }
        } catch (_) {}
      }

      await chrome.storage.local.set(patchToSave);
      const state = await chrome.storage.local.get(DEFAULT_STATE);
      if ("enabled" in msg.patch) {
        await updateRuleset(state.enabled);
      }
      await broadcastToTabs({ type: "stateUpdate", state });
      await reloadActiveTargetTab();
      sendResponse(state);
    })();
    return true;
  }

  if (msg.type === "adBlocked") {
    const key = msg.platform === "twitch" ? "twitchCount" : "youtubeCount";
    chrome.storage.local.get({ [key]: 0 }).then((data) => {
      const next = (data[key] || 0) + (msg.delta || 1);
      chrome.storage.local.set({ [key]: next }).then(() => sendResponse({ ok: true }));
    });
    return true;
  }

  if (msg.type === "resetStats") {
    chrome.storage.local.set({ youtubeCount: 0, twitchCount: 0 }).then(() => {
      sendResponse({ ok: true });
    });
    return true;
  }
});
