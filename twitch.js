let state = { enabled: false, twitchMute: false, twitchBypass: false };
let mutedByAd = false;
let lastAdTimestamp = 0;

function isExtAlive() {
  return typeof chrome !== "undefined" && chrome.runtime && !!chrome.runtime.id;
}

function syncPageState() {
  window.postMessage({ type: "0X_TWITCH_STATE", state }, "*");
}

if (isExtAlive()) {
  try {
    chrome.storage.local.get(state).then((s) => {
      state = { ...state, ...s };
      syncPageState();
      hideAds();
    }).catch(() => {});

    chrome.runtime.onMessage.addListener((msg) => {
      if (msg && msg.type === "stateUpdate" && msg.state) {
        state = { ...state, ...msg.state };
        syncPageState();
        if (!state.enabled) restoreAll();
        else hideAds();
      }
    });
  } catch (_) {}
}

window.addEventListener("message", (e) => {
  if (e.source === window && e.data && e.data.type === "0X_TWITCH_AD_EVENT") {
    reportAd();
  }
});

const AD_SELECTORS = [
  ".video-player__overlay--ad",
  ".stream-chat-header__edge",
  ".chat-room__placeholder .community-highlight",
  ".tw-channel-points-highlight",
  "[class*='AdSlot']",
  "[class*='ad-slot']",
  "[data-test-selector='sad-overlay']",
  "[data-a-target='video-ad-label']",
  "[data-a-target='video-ad-countdown']"
];

function reportAd() {
  if (!isExtAlive()) return;
  const now = Date.now();
  if (now - lastAdTimestamp > 3000) {
    lastAdTimestamp = now;
    try {
      chrome.runtime.sendMessage({ type: "adBlocked", platform: "twitch", delta: 1 }, () => {
        void chrome.runtime.lastError;
      });
    } catch (_) {}
  }
}

function isTwitchAdPlaying() {
  return !!document.querySelector(
    "[data-a-target='video-ad-label'], [data-a-target='video-ad-countdown'], .video-player__overlay--ad"
  );
}

function restoreAll() {
  document.querySelectorAll("[data-ox-hidden='1']").forEach((el) => {
    el.style.display = "";
    el.removeAttribute("data-ox-hidden");
  });
  const v = document.querySelector("video");
  if (v && mutedByAd) {
    v.muted = false;
    mutedByAd = false;
  }
}

function hideAds() {
  if (!state.enabled) return;

  for (const sel of AD_SELECTORS) {
    document.querySelectorAll(sel).forEach((el) => {
      if (el.style.display !== "none") {
        el.style.setProperty("display", "none", "important");
        el.setAttribute("data-ox-hidden", "1");
      }
    });
  }

  const v = document.querySelector("video");
  if (v && state.twitchMute) {
    const adPlaying = isTwitchAdPlaying();
    if (adPlaying) {
      reportAd();
      if (!v.muted) {
        v.muted = true;
        mutedByAd = true;
      }
    } else if (mutedByAd) {
      v.muted = false;
      mutedByAd = false;
    }
  }
}

const obs = new MutationObserver(() => hideAds());
obs.observe(document.documentElement, { childList: true, subtree: true });
setInterval(hideAds, 500);
