const SNAP_USERNAME = "K8-5O";
const DISCORD_USERNAME = "a_.l";

const I18N = {
  ar: {
    dir: "rtl",
    title: "تخطي إعلانات تويتش ويوتيوب",
    mainSwitchTitle: "تشغيل / إيقاف حظر الإعلانات",
    statusOn: "حظر الإعلانات شغّال",
    statusOff: "حظر الإعلانات متوقف",
    twAdblock: "تخطي وكتم إعلانات تويتش",
    ytSkip: "تخطي إعلانات يوتيوب تلقائيًا",
    snapTitle: "اضغط لفتح السناب",
    copyUser: "نسخ اليوزر",
    copied: "تم النسخ ✓",
    openDiscord: "فتح ديسكورد ↗",
    rightsPrefix: "جميع الحقوق محفوظة © "
  },
  en: {
    dir: "ltr",
    title: "Twitch & YouTube Ad Skipper",
    mainSwitchTitle: "Enable / Disable Ad Blocker",
    statusOn: "Ad Blocker Active",
    statusOff: "Ad Blocker Paused",
    twAdblock: "Skip & Mute Twitch Ads",
    ytSkip: "Auto-Skip YouTube Ads",
    snapTitle: "Click to open Snapchat",
    copyUser: "Copy User",
    copied: "Copied ✓",
    openDiscord: "Open Discord ↗",
    rightsPrefix: "All Rights Reserved © "
  }
};

const browserLang = (
  (typeof chrome !== "undefined" && chrome.i18n && chrome.i18n.getUILanguage && chrome.i18n.getUILanguage()) ||
  navigator.language ||
  "ar"
).toLowerCase();
const langKey = browserLang.startsWith("ar") ? "ar" : "en";
const t = I18N[langKey];

document.documentElement.lang = langKey;
document.documentElement.dir = t.dir;
document.getElementById("app-title").textContent = t.title;
document.getElementById("main-switch-label").title = t.mainSwitchTitle;
document.getElementById("label-tw-adblock").textContent = t.twAdblock;
document.getElementById("label-yt-skip").textContent = t.ytSkip;
document.getElementById("snap-link").title = t.snapTitle;
document.getElementById("copy-discord").textContent = t.copyUser;
document.getElementById("discord-open").textContent = t.openDiscord;
document.getElementById("footer-rights").innerHTML = `${t.rightsPrefix}<strong dir="ltr">0xBusalahah</strong>`;

const elEnabled = document.getElementById("toggle-enabled");
const elTwAdblock = document.getElementById("toggle-tw-adblock");
const elYtSkip = document.getElementById("toggle-yt-skip");
const elStatusPill = document.getElementById("status-pill");
const elStatusText = document.getElementById("status-text");
const elCopyDiscord = document.getElementById("copy-discord");

function renderUI(state) {
  elEnabled.checked = !!state.enabled;
  elTwAdblock.checked = !!(state.twitchBypass || state.twitchMute);
  elYtSkip.checked = !!state.ytAutoSkip;

  if (state.enabled) {
    elStatusPill.classList.remove("paused");
    elStatusText.textContent = t.statusOn;
  } else {
    elStatusPill.classList.add("paused");
    elStatusText.textContent = t.statusOff;
  }
}

function updatePatch(patch) {
  chrome.runtime.sendMessage({ type: "setState", patch }, (state) => {
    if (state) renderUI(state);
  });
}

const snapUrl = `https://www.snapchat.com/add/${SNAP_USERNAME}`;
document.getElementById("snap-handle").textContent = SNAP_USERNAME;
document.getElementById("snap-link").href = snapUrl;
document.getElementById("snap-qr").innerHTML = window.renderQRCodeSVG(snapUrl, 108);

chrome.runtime.sendMessage({ type: "getState" }, (state) => {
  if (state) renderUI(state);
});

elEnabled.addEventListener("change", () => updatePatch({ enabled: elEnabled.checked }));
elTwAdblock.addEventListener("change", () => {
  const on = elTwAdblock.checked;
  updatePatch({ twitchBypass: on, twitchMute: on });
});
elYtSkip.addEventListener("change", () => updatePatch({ ytAutoSkip: elYtSkip.checked }));

elCopyDiscord.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(DISCORD_USERNAME);
    elCopyDiscord.textContent = t.copied;
    setTimeout(() => {
      elCopyDiscord.textContent = t.copyUser;
    }, 1500);
  } catch (_) {}
});
