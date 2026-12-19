(function () {
  let state = { enabled: false, twitchMute: false, twitchBypass: false };
  let mutedByAd = false;
  let capturedGqlHeaders = { "Client-ID": "kimne78kx3ncx6brgo4mv6wki5h1ko", "Content-Type": "application/json" };
  let capturedTokenHash = "0828119ded1c13477966434e15800ff57ddacf13ba1911c129dc2200705b0712";
  let lastChannel = "";
  const activeWorkers = new Set();
  const AD_CLASS_REGEX = /(^|[\s_-])(ad-slot|adslot|sponsored|ad-banner)([\s_-]|$)/i;

  function getChannelFromUrl() {
    const parts = (location.pathname || "").split("/").filter(Boolean);
    if (!parts.length) return "";
    const first = parts[0].toLowerCase();
    if (["directory", "videos", "settings", "subscriptions", "inventory", "wallet", "u", "popout"].includes(first)) {
      return first === "popout" && parts[1] ? parts[1].toLowerCase() : "";
    }
    return first;
  }

  function notifyWorkersChannel(channel) {
    if (!channel || channel === lastChannel) return;
    lastChannel = channel;
    for (const w of activeWorkers) {
      try {
        w.postMessage({ type: "0X_CHANNEL_CHANGE", channel });
      } catch (_) {
        activeWorkers.delete(w);
      }
    }
  }

  function hookHistoryMethod(method) {
    const orig = history[method];
    history[method] = function (...args) {
      const res = orig.apply(this, args);
      notifyWorkersChannel(getChannelFromUrl());
      return res;
    };
  }
  hookHistoryMethod("pushState");
  hookHistoryMethod("replaceState");
  window.addEventListener("popstate", () => notifyWorkersChannel(getChannelFromUrl()));

  window.addEventListener("message", (e) => {
    if (e.source === window && e.data && e.data.type === "0X_TWITCH_STATE" && e.data.state) {
      state = { ...state, ...e.data.state };
      for (const w of activeWorkers) {
        try {
          w.postMessage({ type: "0X_WORKER_STATE", state });
        } catch (_) {
          activeWorkers.delete(w);
        }
      }
    }
  });

  const origWindowFetch = window.fetch;
  window.fetch = async function (...args) {
    try {
      const req = args[0];
      const init = args[1] || {};
      const url = typeof req === "string" ? req : (req && req.url) || "";

      if (url.includes("usher.ttvnw.net/api/channel/hls/")) {
        const m = url.match(/\/hls\/([^.?/]+)\.m3u8/i);
        if (m && m[1]) notifyWorkersChannel(m[1].toLowerCase());
      }

      if (url.includes("gql.twitch.tv/gql") && typeof init.body === "string" && init.body.includes("PlaybackAccessToken")) {
        const parsed = JSON.parse(init.body);
        const items = Array.isArray(parsed) ? parsed : [parsed];
        for (const item of items) {
          if (item && item.operationName === "PlaybackAccessToken" && item.extensions?.persistedQuery?.sha256Hash) {
            capturedTokenHash = item.extensions.persistedQuery.sha256Hash;
          }
        }
        if (init.headers && init.headers["Client-ID"]) {
          capturedGqlHeaders["Client-ID"] = init.headers["Client-ID"];
        }
      }
    } catch (_) {}
    return origWindowFetch.apply(this, args);
  };

  function getWorkerBootstrap(originalUrl, isModule, initialChannel, clientId, tokenHash, initialState) {
    const hookCode = `
      (function() {
        const origFetch = self.fetch;
        const CLIENT_ID = ${JSON.stringify(clientId)};
        const TOKEN_HASH = ${JSON.stringify(tokenHash)};
        let workerState = ${JSON.stringify(initialState)};
        let currentChannel = ${JSON.stringify(initialChannel)};
        let stickyBackupUrl = "";
        let stickyChannel = "";
        let lastFailAt = 0;
        let inFlightPromise = null;

        self.addEventListener("message", function(ev) {
          if (!ev || !ev.data) return;
          if (ev.data.type === "0X_CHANNEL_CHANGE") {
            ev.stopImmediatePropagation();
            if (ev.data.channel && ev.data.channel !== currentChannel) {
              currentChannel = ev.data.channel;
              stickyBackupUrl = "";
              stickyChannel = "";
              lastFailAt = 0;
              inFlightPromise = null;
            }
          } else if (ev.data.type === "0X_WORKER_STATE") {
            ev.stopImmediatePropagation();
            if (ev.data.state) workerState = ev.data.state;
          }
        }, true);

        async function fetchWithTimeout(url, init, ms) {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), ms);
          try {
            return await origFetch(url, Object.assign({}, init || {}, { signal: ctrl.signal }));
          } finally {
            clearTimeout(timer);
          }
        }

        async function resolveCleanPlaylist(channel) {
          if (!channel) return null;
          const now = Date.now();
          if (stickyBackupUrl && stickyChannel === channel) {
            try {
              const r = await fetchWithTimeout(stickyBackupUrl, null, 2000);
              if (r.ok) {
                const t = await r.text();
                if (!t.includes("twitch-stitched-ad") && !t.includes("SCTE35-OUT")) {
                  return t;
                }
              }
              stickyBackupUrl = "";
            } catch (_) {
              stickyBackupUrl = "";
            }
          }

          if (now - lastFailAt < 8000) return null;

          const playerTypes = ["embed", "thunderdome", "popout"];
          for (const pType of playerTypes) {
            try {
              const gqlRes = await fetchWithTimeout("https://gql.twitch.tv/gql", {
                method: "POST",
                headers: {
                  "Client-ID": CLIENT_ID,
                  "Content-Type": "application/json"
                },
                body: JSON.stringify({
                  operationName: "PlaybackAccessToken",
                  extensions: {
                    persistedQuery: { version: 1, sha256Hash: TOKEN_HASH }
                  },
                  variables: {
                    isLive: true,
                    login: channel,
                    isVod: false,
                    vodID: "",
                    playerType: pType
                  }
                })
              }, 2000);
              if (!gqlRes.ok) continue;
              const gqlJson = await gqlRes.json();
              const token = gqlJson && gqlJson.data && gqlJson.data.streamPlaybackAccessToken;
              if (!token || !token.value || !token.signature) continue;

              const usherUrl = "https://usher.ttvnw.net/api/channel/hls/" + encodeURIComponent(channel) +
                ".m3u8?allow_source=true&allow_audio_only=true&fast_bread=true&p=" +
                Math.floor(Math.random() * 999999) +
                "&sig=" + encodeURIComponent(token.signature) +
                "&token=" + encodeURIComponent(token.value);

              const masterRes = await fetchWithTimeout(usherUrl, null, 2000);
              if (!masterRes.ok) continue;
              const masterText = await masterRes.text();
              const urls = masterText.split("\\n").filter((l) => l.startsWith("https://"));
              if (!urls.length) continue;

              const candidates = urls.length > 1 ? [urls[0], urls[1]] : [urls[0]];
              for (const candidateUrl of candidates) {
                const mediaRes = await fetchWithTimeout(candidateUrl, null, 2000);
                if (!mediaRes.ok) continue;
                const mediaText = await mediaRes.text();
                if (!mediaText.includes("twitch-stitched-ad") && !mediaText.includes("SCTE35-OUT")) {
                  stickyBackupUrl = candidateUrl;
                  stickyChannel = channel;
                  return mediaText;
                }
              }
            } catch (_) {}
          }
          lastFailAt = Date.now();
          return null;
        }

        function getCleanPlaylist(channel) {
          if (inFlightPromise) return inFlightPromise;
          inFlightPromise = resolveCleanPlaylist(channel).finally(() => {
            inFlightPromise = null;
          });
          return inFlightPromise;
        }

        self.fetch = async function(...args) {
          const req = args[0];
          const url = typeof req === "string" ? req : (req && req.url) || "";

          if (url.includes("usher.ttvnw.net/api/channel/hls/")) {
            const m = url.match(/\\/hls\\/([^.?/]+)\\.m3u8/i);
            if (m && m[1]) {
              const ch = m[1].toLowerCase();
              if (ch !== currentChannel) {
                currentChannel = ch;
                stickyBackupUrl = "";
                stickyChannel = "";
                lastFailAt = 0;
              }
            }
          }

          if (
            workerState.enabled &&
            workerState.twitchBypass &&
            url.includes(".m3u8") &&
            !url.includes("usher.ttvnw.net") &&
            stickyBackupUrl &&
            stickyChannel === currentChannel
          ) {
            try {
              const stickyRes = await fetchWithTimeout(stickyBackupUrl, null, 2000);
              if (stickyRes.ok) {
                const stickyText = await stickyRes.text();
                if (!stickyText.includes("twitch-stitched-ad") && !stickyText.includes("SCTE35-OUT")) {
                  return new Response(stickyText, {
                    status: 200,
                    statusText: "OK",
                    headers: stickyRes.headers
                  });
                }
              }
              stickyBackupUrl = "";
            } catch (_) {
              stickyBackupUrl = "";
            }
          }

          const res = await origFetch.apply(this, args);

          if (
            workerState.enabled &&
            workerState.twitchBypass &&
            url.includes(".m3u8") &&
            res &&
            res.ok &&
            currentChannel
          ) {
            try {
              const clone = res.clone();
              const text = await clone.text();
              if (text.includes("twitch-stitched-ad") || text.includes("SCTE35-OUT")) {
                self.postMessage({ type: "0X_TWITCH_AD_DETECTED" });
                const cleanText = await getCleanPlaylist(currentChannel);
                if (cleanText) {
                  return new Response(cleanText, {
                    status: 200,
                    statusText: "OK",
                    headers: res.headers
                  });
                }
              }
            } catch (_) {}
          }
          return res;
        };
      })();
    `;

    if (isModule) {
      return `${hookCode}\nimport ${JSON.stringify(originalUrl)};`;
    }
    return `${hookCode}\nimportScripts(${JSON.stringify(originalUrl)});`;
  }

  const OrigWorker = window.Worker;
  const origCreateObjectURL = URL.createObjectURL;

  window.Worker = function (scriptURL, options) {
    try {
      const urlStr = scriptURL instanceof URL ? scriptURL.href : String(scriptURL);
      const isModule = options && options.type === "module";
      lastChannel = getChannelFromUrl();
      const bootstrap = getWorkerBootstrap(
        urlStr,
        isModule,
        lastChannel,
        capturedGqlHeaders["Client-ID"],
        capturedTokenHash,
        state
      );
      const blob = new Blob([bootstrap], { type: "application/javascript" });
      const wrappedUrl = origCreateObjectURL.call(URL, blob);
      const worker = new OrigWorker(wrappedUrl, options);
      activeWorkers.add(worker);

      worker.addEventListener("message", (ev) => {
        if (ev.data && ev.data.type === "0X_TWITCH_AD_DETECTED") {
          ev.stopImmediatePropagation();
          window.postMessage({ type: "0X_TWITCH_AD_EVENT" }, "*");
        }
      }, true);
      return worker;
    } catch (_) {
      return new OrigWorker(scriptURL, options);
    }
  };
  window.Worker.prototype = OrigWorker.prototype;

  function isAdElement(el) {
    if (!(el instanceof HTMLElement)) return false;
    const cls = typeof el.className === "string" ? el.className : "";
    return AD_CLASS_REGEX.test(cls);
  }

  function hideAdElements() {
    if (!state.enabled) return;
    document.querySelectorAll("[class]").forEach((el) => {
      if (isAdElement(el)) el.style.setProperty("display", "none", "important");
    });
  }

  function muteAd() {
    if (!state.enabled || !state.twitchMute) return;
    const v = document.querySelector("video");
    if (!v) return;
    const adActive = !!document.querySelector(
      "[data-a-target='video-ad-label'], [data-a-target='video-ad-countdown'], .video-player__overlay--ad"
    );
    if (adActive && !v.muted) {
      v.muted = true;
      mutedByAd = true;
    } else if (!adActive && mutedByAd) {
      v.muted = false;
      mutedByAd = false;
    }
  }

  function run() {
    notifyWorkersChannel(getChannelFromUrl());
    hideAdElements();
    muteAd();
  }

  const obs = new MutationObserver(run);
  obs.observe(document.documentElement, { childList: true, subtree: true });
  setInterval(run, 500);
})();
