let state = { enabled: false, ytAutoSkip: false };
let mutedByAd = false;
let lastAdTimestamp = 0;

function isExtAlive() {
  return typeof chrome !== "undefined" && chrome.runtime && !!chrome.runtime.id;
}

if (isExtAlive()) {
  try {
    chrome.storage.local.get(state).then((s) => {
      state = { ...state, ...s };
      runCheck();
    }).catch(() => {});

    chrome.runtime.onMessage.addListener((msg) => {
      if (msg && msg.type === "stateUpdate" && msg.state) {
        state = { ...state, ...msg.state };
        if (!state.enabled) restoreAll();
        else runCheck();
      }
    });
  } catch (_) {}
}

const AD_SELECTORS = [
  ".ytp-ad-module",
  ".ytp-ad-player-overlay",
  ".ytp-ad-player-overlay-layout",
  ".ytp-ad-skip-button-container",
  ".ytp-ad-text",
  ".ytp-ad-sprite",
  ".ytp-ad-progress",
  ".ytp-ad-persistent-progress-bar-container",
  ".ytp-chrome-top .ytp-cards-teaser",
  "ytd-ad-slot-renderer",
  "ytd-banner-promo-renderer",
  "ytd-promoted-sparkles-web-renderer",
  "#masthead-ad"
];

function reportAd() {
  if (!isExtAlive()) return;
  const now = Date.now();
  if (now - lastAdTimestamp > 2500) {
    lastAdTimestamp = now;
    try {
      chrome.runtime.sendMessage({ type: "adBlocked", platform: "youtube", delta: 1 }, () => {
        void chrome.runtime.lastError;
      });
    } catch (_) {}
  }
}

function restoreAll() {
  document.querySelectorAll("[data-ox-hidden='1']").forEach((el) => {
    el.style.display = "";
    el.removeAttribute("data-ox-hidden");
  });
  const v = document.querySelector("video");
  if (v) {
    if (mutedByAd) {
      v.muted = false;
      mutedByAd = false;
    }
    if (v.playbackRate > 2) v.playbackRate = 1;
  }
}

function runCheck() {
  if (!state.enabled) return;

  for (const sel of AD_SELECTORS) {
    document.querySelectorAll(sel).forEach((el) => {
      if (el.style.display !== "none") {
        el.style.setProperty("display", "none", "important");
        el.setAttribute("data-ox-hidden", "1");
      }
    });
  }

  const player = document.getElementById("movie_player");
  const isAdShowing = player && player.classList.contains("ad-showing");
  const v = document.querySelector("video");

  if (isAdShowing && v) {
    reportAd();
    if (!v.muted) {
      v.muted = true;
      mutedByAd = true;
    }
    if (state.ytAutoSkip) {
      if (Number.isFinite(v.duration) && v.duration > 0 && v.currentTime < v.duration - 0.2) {
        v.currentTime = v.duration;
      }
      v.playbackRate = 16;
    }
    const skip = document.querySelector(
      ".ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button"
    );
    if (skip) skip.click();
  } else if (v) {
    if (mutedByAd) {
      v.muted = false;
      mutedByAd = false;
    }
    if (v.playbackRate > 2) {
      v.playbackRate = 1;
    }
  }
}

const obs = new MutationObserver(() => runCheck());
obs.observe(document.documentElement, { childList: true, subtree: true });
setInterval(runCheck, 500);
