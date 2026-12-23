/*
 * Hex Clock service worker — offline support.
 *
 * - App shell (HTML/CSS/JS/icons): network-first with a short timeout, falling
 *   back to the cache, so deploys show up immediately while offline still works.
 * - Google Fonts + Firebase SDK: stale-while-revalidate (URLs are versioned).
 * - Ambient audio (cortisol.mp3, beats.webm): too large to precache, so each
 *   track is downloaded into the cache the first time it is played and then
 *   served from cache, including the HTTP Range requests <audio> makes.
 */

const VERSION = "v3";
const SHELL_CACHE = `hex-clock-shell-${VERSION}`;
const RUNTIME_CACHE = `hex-clock-runtime-${VERSION}`;
/* Fixed name: the audio files never change, so app updates keep the ~100 MB download. */
const MEDIA_CACHE = "hex-clock-media-v2";
const ACTIVE_CACHES = [SHELL_CACHE, RUNTIME_CACHE, MEDIA_CACHE];

const NETWORK_TIMEOUT_MS = 3000;

const SHELL_ASSETS = [
  "/index.html",
  "/styles.css",
  "/storage.js",
  "/markdown.js",
  "/world-data.js",
  "/lighthouse-scene.js",
  "/scenes.js",
  "/script.js",
  "/favicon.svg",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/maskable-512.png",
  "/icons/apple-touch-icon.png",
];

/* Alarm tones are small and must ring offline; cached best-effort so one
   missing file cannot fail the whole install. */
const TONE_ASSETS = [
  "/tones/phone-ring.mp3",
  "/tones/bright-bells.mp3",
  "/tones/classic-beep.mp3",
  "/tones/soft-message.mp3",
  "/tones/gentle-rise.mp3",
  "/tones/bubble-pop.mp3",
];

const MEDIA_PATHS = new Set(["/cortisol.mp3", "/beats.webm"]);

const RUNTIME_HOSTS = new Set(["fonts.googleapis.com", "fonts.gstatic.com", "www.gstatic.com"]);

const mediaDownloads = new Map();

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) =>
        cache.addAll(SHELL_ASSETS).then(() =>
          Promise.all(TONE_ASSETS.map((url) => cache.add(url).catch(() => undefined)))
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("hex-clock-") && !ACTIVE_CACHES.includes(key))
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  if (url.origin === self.location.origin) {
    if (request.mode === "navigate") {
      event.respondWith(networkFirst(request, "/index.html"));
    } else if (MEDIA_PATHS.has(url.pathname)) {
      event.respondWith(serveMedia(event, url.pathname));
    } else {
      event.respondWith(networkFirst(request));
    }
    return;
  }

  if (RUNTIME_HOSTS.has(url.hostname)) {
    event.respondWith(staleWhileRevalidate(event, request));
  }
});

function isCacheable(response) {
  return response && (response.ok || response.type === "opaque");
}

/**
 * Network-first with timeout. `cacheKey` lets every navigation (the hosting
 * config rewrites all routes to index.html) share one cached document.
 */
async function networkFirst(request, cacheKey = request) {
  const cache = await caches.open(SHELL_CACHE);

  const network = fetch(request).then((response) => {
    if (response.ok) cache.put(cacheKey, response.clone());
    return response;
  });
  network.catch(() => undefined);

  const timeout = new Promise((resolve) => setTimeout(resolve, NETWORK_TIMEOUT_MS));

  try {
    const response = await Promise.race([network, timeout]);
    if (response) return response;
  } catch {
    // Offline or network error: fall through to cache.
  }

  const cached = await cache.match(cacheKey, { ignoreSearch: true });
  if (cached) return cached;
  return network;
}

async function staleWhileRevalidate(event, request) {
  const cache = await caches.open(RUNTIME_CACHE);
  const cached = await cache.match(request);

  const network = fetch(request).then((response) => {
    if (isCacheable(response)) cache.put(request, response.clone());
    return response;
  });

  if (cached) {
    event.waitUntil(network.catch(() => undefined));
    return cached;
  }
  return network;
}

/**
 * Online, media streams straight from the network: Safari's media stack is
 * unreliable with Range responses synthesised by a service worker. The cached
 * copy (downloaded once in the background) is only used when offline.
 */
async function serveMedia(event, path) {
  const cache = await caches.open(MEDIA_CACHE);
  try {
    const response = await fetch(event.request);
    if (response.ok) {
      event.waitUntil(
        cache.match(path).then((cached) => (cached ? undefined : downloadMedia(cache, path)))
      );
    }
    return response;
  } catch (error) {
    const cached = await cache.match(path);
    if (!cached) throw error;
    const range = event.request.headers.get("range");
    return range ? sliceResponse(cached, range) : cached;
  }
}

/** Fetch the full file once in the background so later plays work offline. */
function downloadMedia(cache, path) {
  if (!mediaDownloads.has(path)) {
    const download = fetch(path)
      .then((response) => {
        if (response.status === 200) return cache.put(path, response);
      })
      .catch(() => undefined)
      .finally(() => mediaDownloads.delete(path));
    mediaDownloads.set(path, download);
  }
  return mediaDownloads.get(path);
}

/** Build a 206 Partial Content response from a full cached response. */
async function sliceResponse(response, rangeHeader) {
  const blob = await response.blob();
  const size = blob.size;
  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());

  if (!match || (match[1] === "" && match[2] === "")) {
    return new Response(null, {
      status: 416,
      headers: { "Content-Range": `bytes */${size}` },
    });
  }

  let start;
  let end;
  if (match[1] === "") {
    const suffixLength = Number(match[2]);
    start = Math.max(0, size - suffixLength);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] === "" ? size - 1 : Math.min(Number(match[2]), size - 1);
  }

  if (start >= size || start > end) {
    return new Response(null, {
      status: 416,
      headers: { "Content-Range": `bytes */${size}` },
    });
  }

  const slice = blob.slice(start, end + 1);
  return new Response(slice, {
    status: 206,
    statusText: "Partial Content",
    headers: {
      "Content-Type": response.headers.get("Content-Type") || blob.type,
      "Content-Length": String(slice.size),
      "Content-Range": `bytes ${start}-${end}/${size}`,
      "Accept-Ranges": "bytes",
    },
  });
}
