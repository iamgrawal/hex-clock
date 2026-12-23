// Add padding function to Number prototype
Number.prototype.pad = function (n, str) {
  return Array(n - String(this).length + 1).join(str || "0") + this;
};

// Add padding function to String prototype
String.prototype.pad = function (n, str) {
  return Array(n - String(this).length + 1).join(str || "0") + this;
};

const STORAGE_KEY = "hexClockState_v2";
const LEGACY_STORAGE_KEY = "hexClockState_v1";

const TIMEZONES = [
  { id: "local", city: "Local Time" },
  { id: "UTC", city: "UTC" },
  { id: "America/New_York", city: "New York" },
  { id: "America/Chicago", city: "Chicago" },
  { id: "America/Los_Angeles", city: "Los Angeles" },
  { id: "America/Toronto", city: "Toronto" },
  { id: "America/Sao_Paulo", city: "São Paulo" },
  { id: "Europe/London", city: "London" },
  { id: "Europe/Paris", city: "Paris" },
  { id: "Europe/Berlin", city: "Berlin" },
  { id: "Asia/Dubai", city: "Dubai" },
  { id: "Asia/Kolkata", city: "Mumbai" },
  { id: "Asia/Singapore", city: "Singapore" },
  { id: "Asia/Hong_Kong", city: "Hong Kong" },
  { id: "Asia/Tokyo", city: "Tokyo" },
  { id: "Asia/Seoul", city: "Seoul" },
  { id: "Australia/Sydney", city: "Sydney" },
  { id: "Pacific/Auckland", city: "Auckland" },
];

const PREFERRED_VOICE_NAMES = [
  "Google US English",
  "Samantha",
  "Microsoft Aria Online (Natural)",
  "Microsoft Jenny Online (Natural)",
  "Google UK English Female",
  "Google UK English Male",
  "Microsoft Zira",
  "Alex",
  "Daniel",
  "Karen",
  "Moira",
];

const NOVELTY_VOICE_NAMES = new Set([
  "albert",
  "bad news",
  "bahh",
  "bells",
  "boing",
  "bubbles",
  "cellos",
  "fred",
  "good news",
  "jester",
  "junior",
  "organ",
  "ralph",
  "superstar",
  "trinoids",
  "whisper",
  "wobble",
  "zarvox",
]);

const TIMER_PRESETS = {
  pomodoro: { seconds: 25 * 60, label: "Focus Session" },
  short: { seconds: 5 * 60, label: "Short Break" },
  long: { seconds: 15 * 60, label: "Long Break" },
  custom: { seconds: 10 * 60, label: "Custom Timer" },
};

const LAST_SCENE_STORAGE_KEY = "hexClockLastScene";
const STATE_DB_KEY = "state";
const LAST_SCENE_DB_KEY = "lastScene";
const AVAILABLE_SCENES = [
  "day-night",
  "world-sun",
  "aurora",
  "cosmic",
  "zen-ocean",
  "hex",
];

const ALARM_TONES = {
  "phone-ring": { label: "Phone Ring", src: "tones/phone-ring.mp3" },
  "bright-bells": { label: "Bright Bells", src: "tones/bright-bells.mp3" },
  "classic-beep": { label: "Classic Beep", src: "tones/classic-beep.mp3" },
  "soft-message": { label: "Soft Message", src: "tones/soft-message.mp3" },
  "gentle-rise": { label: "Gentle Rise", src: "tones/gentle-rise.mp3" },
  "bubble-pop": { label: "Bubble Pop", src: "tones/bubble-pop.mp3" },
  chime: { label: "Classic Chime", src: null },
};
const DEFAULT_ALARM_TONE = "phone-ring";

let lastScene = null;

function recordLastScene(scene) {
  lastScene = scene;
  window.HexClockStore.set(LAST_SCENE_DB_KEY, scene);
}

function pickRandomScene() {
  const candidates = AVAILABLE_SCENES.filter((scene) => scene !== lastScene);
  const pool = candidates.length ? candidates : AVAILABLE_SCENES;
  const chosen = pool[Math.floor(Math.random() * pool.length)];
  recordLastScene(chosen);
  return chosen;
}

// Persisted user preferences & data
function createDefaultState() {
  return {
    showRGB: false,
    use12Hour: false,
    showMs: true,
    showWorldClocks: true,
    primaryTz: "local",
    announceInterval: 30,
    soundscape: "cortisol",
    alarmTone: DEFAULT_ALARM_TONE,
    bgTheme: AVAILABLE_SCENES[0],
    volume: 0.35,
    worldClocks: ["America/New_York", "Europe/London", "Asia/Tokyo"],
    alarms: [],
    notes: [],
  };
}

/** One-time import of data saved by earlier versions that used localStorage. */
function readLegacyLocalStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
    const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw);
      return {
        showRGB: legacy.showRGB,
        use12Hour: legacy.use12Hour,
        showMs: legacy.showMs,
        showWorldClocks: legacy.showWorldClocks,
        primaryTz: legacy.primaryTz,
        worldClocks: legacy.worldClocks,
        alarms: legacy.alarms,
      };
    }
  } catch {
    // Ignore unreadable legacy data
  }
  return null;
}

function clearLegacyLocalStorage() {
  try {
    [STORAGE_KEY, LEGACY_STORAGE_KEY, LAST_SCENE_STORAGE_KEY].forEach((key) => localStorage.removeItem(key));
  } catch {
    // Ignore storage access errors
  }
}

const state = createDefaultState();
let isStateLoaded = false;

async function loadState() {
  let persisted = await window.HexClockStore.get(STATE_DB_KEY);
  lastScene = (await window.HexClockStore.get(LAST_SCENE_DB_KEY)) ?? null;

  if (!persisted) {
    const legacy = readLegacyLocalStorage();
    if (legacy) {
      persisted = Object.fromEntries(Object.entries(legacy).filter(([, value]) => value !== undefined));
      await window.HexClockStore.set(STATE_DB_KEY, persisted);
      clearLegacyLocalStorage();
    }
  }

  const { bgTheme: _ignoredScene, ...saved } = persisted || {};
  Object.assign(state, saved, { bgTheme: pickRandomScene() });
  if (!ALARM_TONES[state.alarmTone]) state.alarmTone = DEFAULT_ALARM_TONE;
  isStateLoaded = true;
}

function saveState() {
  if (!isStateLoaded) return;
  const { bgTheme: _ephemeralScene, ...persistedState } = state;
  window.HexClockStore.set(STATE_DB_KEY, persistedState);
}

// Runtime variables
let showRGB = state.showRGB;
let isPlaying = false;
let audioContext = null;
let cortisolAudio = null;
let backgroundAudio = null;
let isMuted = false;
let scenicManager = null;
let announceInterval = state.announceInterval;
let lastAnnouncedMinute = null;
let lastDisplayedTime = { hours: -1, minutes: -1, seconds: -1, milliseconds: -1 };
let preferredVoice = null;
let copyFeedbackTimeout = null;
let activeMode = "clock";

// Color explorer state
let isColorFrozen = false;
let frozenColor = null;
let colorHistory = [];
let lastHistorySampleSecond = -1;

// Zen mode state
let zenIdleTimer = null;

// Alarm runtime state
let lastTriggeredAlarmKey = "";
let activeAlert = null;
let chimeLoopInterval = null;

// Timer / Pomodoro state
let timerPreset = "pomodoro";
let timerTotalSeconds = TIMER_PRESETS.pomodoro.seconds;
let timerRemainingMs = timerTotalSeconds * 1000;
let timerRunning = false;
let timerEndTime = 0;
let pomodoroCount = 1;

// Stopwatch state
let swRunning = false;
let swStartTime = 0;
let swAccumulatedMs = 0;
let swLaps = [];

// Audio initialization & synthesized chime
function ensureAudioContext() {
  if (!audioContext) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) {
      audioContext = new AudioCtx();
    }
  }
  if (audioContext && audioContext.state === "suspended") {
    audioContext.resume().catch(() => {});
  }
  return audioContext;
}

// Ambient cortisol-reduction soundscape engine (Web Audio API + clean beats.webm streaming)
const ambientEngine = {
  masterGain: null,
  activeNodes: [],
  activeType: null,
  noiseBuffers: {},

  createSeamlessNoiseBuffer(ctx, mode) {
    if (this.noiseBuffers[mode]) return this.noiseBuffers[mode];

    const sampleRate = ctx.sampleRate;
    const durationSec = 6;
    const length = sampleRate * durationSec;
    const buffer = ctx.createBuffer(2, length, sampleRate);
    const fadeSamples = Math.floor(sampleRate * 0.25);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      if (mode === "brown") {
        let lastOut = 0;
        for (let i = 0; i < length; i++) {
          const white = Math.random() * 2 - 1;
          lastOut = (lastOut + 0.02 * white) / 1.02;
          data[i] = lastOut * 3.2;
        }
      } else {
        // Soft pink noise (Paul Kellet filter) for gentle rain
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < length; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.96900 * b2 + white * 0.1538520;
          b3 = 0.86650 * b3 + white * 0.3104856;
          b4 = 0.55000 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.0168980;
          data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.06;
          b6 = white * 0.115926;
        }
      }

      // Crossfade loop boundary so playback is completely seamless
      for (let i = 0; i < fadeSamples; i++) {
        const t = i / fadeSamples;
        const tailIdx = length - fadeSamples + i;
        data[tailIdx] = data[tailIdx] * (1 - t) + data[i] * t;
      }
    }

    this.noiseBuffers[mode] = buffer;
    return buffer;
  },

  getTargetGain(type) {
    if (isMuted) return 0;
    const baseScale = type === "pad432" ? 0.24 : type === "rain" ? 0.42 : 0.45;
    return Math.max(0, Math.min(1, state.volume)) * baseScale;
  },

  stopImmediate() {
    if (cortisolAudio) {
      cortisolAudio.pause();
    }
    if (backgroundAudio) {
      backgroundAudio.pause();
    }
    this.activeNodes.forEach((node) => {
      try {
        if (typeof node.stop === "function") node.stop();
        if (typeof node.disconnect === "function") node.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    });
    this.activeNodes = [];
    if (this.masterGain) {
      try {
        this.masterGain.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      this.masterGain = null;
    }
    this.activeType = null;
  },

  /** Starts a soundscape; resolves to false when the browser blocks playback. */
  start(type) {
    this.stopImmediate();
    this.activeType = type;

    if (type === "cortisol") {
      if (!cortisolAudio) return Promise.resolve(false);
      cortisolAudio.playbackRate = 1.0;
      cortisolAudio.muted = isMuted;
      cortisolAudio.volume = Math.max(0, Math.min(1, state.volume));
      return cortisolAudio.play().then(() => true, () => false);
    }

    if (type === "beats") {
      if (!backgroundAudio) return Promise.resolve(false);
      backgroundAudio.playbackRate = 1.0;
      backgroundAudio.muted = isMuted;
      backgroundAudio.volume = Math.max(0, Math.min(1, state.volume * 0.5));
      return backgroundAudio.play().then(() => true, () => false);
    }

    const ctx = ensureAudioContext();
    if (!ctx) return Promise.resolve(false);
    const isRunning = ctx.state === "running";

    const now = ctx.currentTime;
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.linearRampToValueAtTime(
      Math.max(0.0001, this.getTargetGain(type)),
      now + 0.65
    );
    masterGain.connect(ctx.destination);
    this.masterGain = masterGain;

    if (type === "brown") {
      const source = ctx.createBufferSource();
      source.buffer = this.createSeamlessNoiseBuffer(ctx, "brown");
      source.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(340, now);
      filter.Q.setValueAtTime(0.6, now);

      // Slow breathing LFO (~5 breaths/min) to gently modulate warmth
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.type = "sine";
      lfo.frequency.setValueAtTime(0.08, now);
      lfoGain.gain.setValueAtTime(95, now);
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      source.connect(filter);
      filter.connect(masterGain);

      source.start(now);
      lfo.start(now);
      this.activeNodes.push(source, filter, lfo, lfoGain);
    } else if (type === "rain") {
      const source = ctx.createBufferSource();
      source.buffer = this.createSeamlessNoiseBuffer(ctx, "rain");
      source.loop = true;

      const highpass = ctx.createBiquadFilter();
      highpass.type = "highpass";
      highpass.frequency.setValueAtTime(170, now);

      const lowpass = ctx.createBiquadFilter();
      lowpass.type = "lowpass";
      lowpass.frequency.setValueAtTime(1150, now);
      lowpass.Q.setValueAtTime(0.5, now);

      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.type = "sine";
      lfo.frequency.setValueAtTime(0.07, now);
      lfoGain.gain.setValueAtTime(220, now);
      lfo.connect(lfoGain);
      lfoGain.connect(lowpass.frequency);

      source.connect(highpass);
      highpass.connect(lowpass);
      lowpass.connect(masterGain);

      source.start(now);
      lfo.start(now);
      this.activeNodes.push(source, highpass, lowpass, lfo, lfoGain);
    } else if (type === "pad432") {
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = "lowpass";
      lowpass.frequency.setValueAtTime(560, now);
      lowpass.connect(masterGain);

      const breathGain = ctx.createGain();
      breathGain.gain.setValueAtTime(0.85, now);
      breathGain.connect(lowpass);

      const breathLfo = ctx.createOscillator();
      const breathDepth = ctx.createGain();
      breathLfo.type = "sine";
      breathLfo.frequency.setValueAtTime(0.09, now);
      breathDepth.gain.setValueAtTime(0.14, now);
      breathLfo.connect(breathDepth);
      breathDepth.connect(breathGain.gain);
      breathLfo.start(now);
      this.activeNodes.push(lowpass, breathGain, breathLfo, breathDepth);

      // Warm 432Hz harmonic drone with subtle 4Hz theta stereo shimmer
      const voices = [
        { freq: 216, pan: -0.45, gain: 0.34, wave: "sine" },
        { freq: 220, pan: 0.45, gain: 0.34, wave: "sine" },
        { freq: 324, pan: 0.0, gain: 0.16, wave: "triangle" },
        { freq: 432, pan: 0.0, gain: 0.12, wave: "sine" },
      ];

      voices.forEach((v) => {
        const osc = ctx.createOscillator();
        const vGain = ctx.createGain();
        osc.type = v.wave;
        osc.frequency.setValueAtTime(v.freq, now);
        vGain.gain.setValueAtTime(v.gain, now);

        if (typeof ctx.createStereoPanner === "function") {
          const panner = ctx.createStereoPanner();
          panner.pan.setValueAtTime(v.pan, now);
          osc.connect(vGain);
          vGain.connect(panner);
          panner.connect(breathGain);
          this.activeNodes.push(panner);
        } else {
          osc.connect(vGain);
          vGain.connect(breathGain);
        }

        osc.start(now);
        this.activeNodes.push(osc, vGain);
      });
    }
    if (isRunning) return Promise.resolve(true);
    return Promise.race([
      ctx.resume().then(() => ctx.state === "running"),
      new Promise((resolve) => setTimeout(() => resolve(false), 400)),
    ]);
  },

  stop() {
    if (this.activeType === "beats" || this.activeType === "cortisol") {
      this.stopImmediate();
      return;
    }
    if (this.masterGain && audioContext) {
      const now = audioContext.currentTime;
      const gainToFade = this.masterGain;
      const nodesToStop = [...this.activeNodes];
      this.masterGain = null;
      this.activeNodes = [];
      this.activeType = null;

      gainToFade.gain.cancelScheduledValues(now);
      gainToFade.gain.setValueAtTime(Math.max(0.0001, gainToFade.gain.value), now);
      gainToFade.gain.linearRampToValueAtTime(0.0001, now + 0.25);

      setTimeout(() => {
        nodesToStop.forEach((node) => {
          try {
            if (typeof node.stop === "function") node.stop();
            if (typeof node.disconnect === "function") node.disconnect();
          } catch {
            // Ignore cleanup errors
          }
        });
        try {
          gainToFade.disconnect();
        } catch {
          // Ignore cleanup errors
        }
      }, 280);
    } else {
      this.stopImmediate();
    }
  },

  updateVolume() {
    if (cortisolAudio) {
      cortisolAudio.muted = isMuted;
      cortisolAudio.volume = Math.max(0, Math.min(1, state.volume));
    }
    if (backgroundAudio) {
      backgroundAudio.muted = isMuted;
      backgroundAudio.volume = Math.max(0, Math.min(1, state.volume * 0.5));
    }
    if (this.masterGain && audioContext && this.activeType) {
      const now = audioContext.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(
        this.getTargetGain(this.activeType),
        now,
        0.06
      );
    }
  },
};

function playChime() {
  if (isMuted) return;
  const ctx = ensureAudioContext();
  if (!ctx) return;

  const notes = [523.25, 659.25, 783.99]; // C5, E5, G5 pleasant triad
  const now = ctx.currentTime;

  notes.forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, now + idx * 0.14);

    gain.gain.setValueAtTime(0.0001, now + idx * 0.14);
    gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.14 + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 0.65);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + idx * 0.14);
    osc.stop(now + idx * 0.14 + 0.7);
  });
}

// Speech Synthesis
function selectPreferredVoice() {
  if (!("speechSynthesis" in window)) return null;

  const voices = window.speechSynthesis.getVoices();
  if (!voices || voices.length === 0) return null;

  for (const preferredName of PREFERRED_VOICE_NAMES) {
    const target = preferredName.toLowerCase();
    const match =
      voices.find((voice) => voice.name.toLowerCase() === target) ||
      voices.find((voice) => voice.name.toLowerCase().includes(target));
    if (match) {
      preferredVoice = match;
      return preferredVoice;
    }
  }

  const standardVoices = voices.filter(
    (voice) => !NOVELTY_VOICE_NAMES.has(voice.name.toLowerCase())
  );
  const candidates = standardVoices.length > 0 ? standardVoices : voices;

  const isNaturalVoice = (voice) =>
    /natural|neural|enhanced|premium|google|siri/i.test(voice.name);
  const isEnUS = (voice) => /^en[-_]US$/i.test(voice.lang);
  const isEnglish = (voice) => /^en([-_]|$)/i.test(voice.lang);

  preferredVoice =
    candidates.find((voice) => isEnUS(voice) && isNaturalVoice(voice)) ||
    candidates.find((voice) => isEnglish(voice) && isNaturalVoice(voice)) ||
    candidates.find((voice) => isEnUS(voice) && voice.default) ||
    candidates.find((voice) => isEnUS(voice)) ||
    candidates.find((voice) => isEnglish(voice) && voice.default) ||
    candidates.find((voice) => isEnglish(voice)) ||
    candidates.find((voice) => voice.default) ||
    candidates[0] ||
    null;

  return preferredVoice;
}

function initSpeechSynthesis() {
  if (!("speechSynthesis" in window)) return;

  selectPreferredVoice();
  if (typeof window.speechSynthesis.addEventListener === "function") {
    window.speechSynthesis.addEventListener("voiceschanged", selectPreferredVoice);
  } else {
    window.speechSynthesis.onvoiceschanged = selectPreferredVoice;
  }
}

function speakText(text) {
  if (!("speechSynthesis" in window) || isMuted) return;

  const utterance = new SpeechSynthesisUtterance(text);
  const voice = preferredVoice || selectPreferredVoice();

  if (voice) {
    utterance.voice = voice;
    utterance.lang = voice.lang;
  } else {
    utterance.lang = "en-US";
  }

  utterance.rate = 1;
  utterance.pitch = 1;
  utterance.volume = 0.5;

  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);
}

function formatSpokenTime(hours, minutes) {
  const minsPadded = minutes.toString().padStart(2, "0");
  if (state.use12Hour) {
    const period = hours >= 12 ? "PM" : "AM";
    const h12 = hours % 12 === 0 ? 12 : hours % 12;
    return `${h12}:${minsPadded} ${period}`;
  }
  return `${hours.toString().padStart(2, "0")}:${minsPadded}`;
}

function announceTime(hours, minutes) {
  speakText(`The time is ${formatSpokenTime(hours, minutes)}`);
}

// Timezone helpers
function getTimePartsInZone(date, tzId) {
  if (!tzId || tzId === "local") {
    return {
      hours: date.getHours(),
      minutes: date.getMinutes(),
      seconds: date.getSeconds(),
      milliseconds: date.getMilliseconds(),
      year: date.getFullYear(),
      month: date.getMonth() + 1,
      day: date.getDate(),
    };
  }

  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: tzId,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  const parts = {};
  for (const part of formatter.formatToParts(date)) {
    parts[part.type] = part.value;
  }

  return {
    hours: parseInt(parts.hour, 10) % 24,
    minutes: parseInt(parts.minute, 10),
    seconds: parseInt(parts.second, 10),
    milliseconds: date.getMilliseconds(),
    year: parseInt(parts.year, 10),
    month: parseInt(parts.month, 10),
    day: parseInt(parts.day, 10),
  };
}

function formatDateInZone(date, tzId) {
  const options = {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  };
  if (tzId && tzId !== "local") {
    options.timeZone = tzId;
  }
  return date.toLocaleDateString("en-US", options);
}

function formatClockHours(hours24) {
  if (!state.use12Hour) {
    return { displayHours: hours24.pad(2), ampm: "" };
  }
  const ampm = hours24 >= 12 ? "PM" : "AM";
  const h12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return { displayHours: h12.pad(2), ampm };
}

const LOCAL_TZ_ID = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const TZ_REGION_ORDER = ["America", "Europe", "Asia", "Africa", "Australia", "Pacific", "Atlantic", "Indian", "Antarctica", "Arctic"];
const zoneLabelCache = new Map();

function resolveZoneId(tzId) {
  return !tzId || tzId === "local" ? LOCAL_TZ_ID : tzId;
}

function formatZoneName(tzId, style) {
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZone: resolveZoneId(tzId), timeZoneName: style })
      .formatToParts(new Date())
      .find((p) => p.type === "timeZoneName");
    return part ? part.value : "";
  } catch {
    return "";
  }
}

/** Cached "GMT+5:30"-style offset and long zone name ("India Standard Time"). */
function getZoneLabels(tzId) {
  const key = resolveZoneId(tzId);
  if (!zoneLabelCache.has(key)) {
    zoneLabelCache.set(key, {
      offset: formatZoneName(key, "shortOffset") || formatZoneName(key, "short"),
      longName: formatZoneName(key, "long"),
    });
  }
  return zoneLabelCache.get(key);
}

function getAllTimeZoneIds() {
  const ids = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  const all = new Set([...ids, ...TIMEZONES.map((tz) => tz.id).filter((id) => id !== "local")]);
  return [...all];
}

/** Browsers still report some legacy IANA names; show the current city names. */
const LEGACY_CITY_NAMES = {
  "Asia/Calcutta": "Kolkata",
  "Asia/Saigon": "Ho Chi Minh City",
  "Asia/Katmandu": "Kathmandu",
  "Asia/Rangoon": "Yangon",
  "Europe/Kiev": "Kyiv",
  "America/Godthab": "Nuuk",
  "Pacific/Truk": "Chuuk",
  "Pacific/Ponape": "Pohnpei",
  "Atlantic/Faeroe": "Faroe",
};

function getZoneCityName(tzId) {
  const found = TIMEZONES.find((tz) => tz.id === tzId);
  if (found) return found.city;
  if (LEGACY_CITY_NAMES[tzId]) return LEGACY_CITY_NAMES[tzId];
  return tzId.split("/").pop().replace(/_/g, " ");
}

/** "Knox, Indiana" for America/Indiana/Knox; "Tokyo" for Asia/Tokyo. */
function getZonePlaceLabel(tzId) {
  if (LEGACY_CITY_NAMES[tzId]) return LEGACY_CITY_NAMES[tzId];
  const segments = tzId.split("/").slice(1).reverse().map((s) => s.replace(/_/g, " "));
  return segments.length ? segments.join(", ") : tzId;
}

function getZoneCaption(tzId) {
  const { longName, offset } = getZoneLabels(tzId);
  const city = tzId === "local" ? `Local Time · ${getZoneCityName(LOCAL_TZ_ID)}` : getZoneCityName(tzId);
  if (!longName) return city;
  return `${city} · ${longName}${offset && offset !== longName ? ` (${offset})` : ""}`;
}

function getRelativeDayLabel(now, tzId) {
  const localParts = getTimePartsInZone(now, "local");
  const zoneParts = getTimePartsInZone(now, tzId);
  const localDate = Date.UTC(localParts.year, localParts.month - 1, localParts.day);
  const zoneDate = Date.UTC(zoneParts.year, zoneParts.month - 1, zoneParts.day);
  const diffDays = Math.round((zoneDate - localDate) / 86400000);
  if (diffDays === 1) return "Tomorrow";
  if (diffDays === -1) return "Yesterday";
  return "Today";
}

// Scenic Dynamic Backgrounds (powered by scenes.js & StableBar lighthouse-scene.js)
function initScenicBackgrounds() {
  if (!window.HexClockScenes || !window.HexClockScenes.ScenicManager) return;
  if (!AVAILABLE_SCENES.includes(state.bgTheme)) {
    state.bgTheme = pickRandomScene();
  }
  scenicManager = new window.HexClockScenes.ScenicManager(state.bgTheme);
  scenicManager.setInfoProvider(() => {
    const now = new Date();
    const parts = getTimePartsInZone(now, state.primaryTz);
    return {
      hours: parts.hours,
      minutes: parts.minutes,
      seconds: parts.seconds,
      primaryTz: state.primaryTz,
      now,
    };
  });
  scenicManager.setTheme(state.bgTheme);
}

function applyBackgroundTheme() {
  if (scenicManager) {
    scenicManager.setTheme(state.bgTheme);
  }
}

// Color Explorer & History
function applyColorToPage(red, green, blue) {
  const hexCode = (
    "#" +
    red.toString(16).pad(2) +
    green.toString(16).pad(2) +
    blue.toString(16).pad(2)
  ).toUpperCase();
  const rgbCode = `rgb(${red}, ${green}, ${blue})`;

  document.getElementById("hexCode").textContent = showRGB ? rgbCode : hexCode;

  const colorSwatch = document.getElementById("colorSwatch");
  if (colorSwatch) {
    colorSwatch.style.backgroundColor = rgbCode;
  }

  if (state.bgTheme === "hex") {
    document.body.style.backgroundColor = rgbCode;
    const luminance = (0.299 * red + 0.587 * green + 0.114 * blue) / 255;
    document.body.classList.toggle("theme-light", luminance > 0.65);
  }

  return { red, green, blue, hexCode, rgbCode };
}

function recordColorHistory(hexCode) {
  if (colorHistory[0] === hexCode) return;
  colorHistory.unshift(hexCode);
  if (colorHistory.length > 10) {
    colorHistory.pop();
  }
  renderColorHistory();
}

function renderColorHistory() {
  const strip = document.getElementById("colorHistoryStrip");
  if (!strip) return;
  strip.innerHTML = "";

  colorHistory.forEach((hex) => {
    const dot = document.createElement("button");
    dot.type = "button";
    dot.className = "history-dot";
    dot.style.backgroundColor = hex;
    dot.title = `Copy ${hex}`;
    dot.setAttribute("aria-label", `Copy color ${hex}`);
    dot.addEventListener("click", () => copyTextWithFeedback(hex));
    strip.appendChild(dot);
  });
}

async function copyTextWithFeedback(text) {
  const hexCodeBtn = document.getElementById("hexCodeBtn");
  const feedbackEl = document.getElementById("copyFeedback");
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    }
    if (feedbackEl) {
      feedbackEl.textContent = `Copied ${text}`;
    }
    if (hexCodeBtn) {
      hexCodeBtn.classList.add("copied");
      clearTimeout(copyFeedbackTimeout);
      copyFeedbackTimeout = setTimeout(() => {
        hexCodeBtn.classList.remove("copied");
      }, 1600);
    }
  } catch (error) {
    console.error("Error copying color code:", error);
  }
}

// World Clocks UI
function renderWorldClocks(now = new Date()) {
  const section = document.getElementById("worldClocksSection");
  const list = document.getElementById("worldClocksList");
  if (!section || !list) return;

  section.classList.toggle("hidden", !state.showWorldClocks);
  if (!state.showWorldClocks) return;

  const listKey = state.worldClocks.join("|");
  if (list.dataset.key !== listKey) {
    list.dataset.key = listKey;
    list.innerHTML = "";
    state.worldClocks.forEach((tzId) => {
      const cityName = getZoneCityName(tzId);
      const card = document.createElement("div");
      card.className = "world-card";
      card.dataset.tz = tzId;
      card.tabIndex = 0;
      card.setAttribute("role", "button");
      card.title = `Make ${cityName} the main clock`;
      card.setAttribute("aria-label", `${cityName}. Make it the main clock`);
      card.addEventListener("click", () => setPrimaryTimezone(tzId));
      card.addEventListener("keydown", (e) => {
        if (e.target !== card || (e.key !== "Enter" && e.key !== " ")) return;
        e.preventDefault();
        setPrimaryTimezone(tzId);
      });

      const header = document.createElement("div");
      header.className = "world-card-header";

      const city = document.createElement("span");
      city.className = "world-city";
      city.textContent = cityName;

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "world-remove-btn";
      removeBtn.textContent = "×";
      removeBtn.title = `Remove ${cityName}`;
      removeBtn.setAttribute("aria-label", `Remove ${cityName}`);
      removeBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        state.worldClocks = state.worldClocks.filter((id) => id !== tzId);
        saveState();
        populateTimezoneSelects();
        renderWorldClocks(new Date());
      });

      header.appendChild(city);
      header.appendChild(removeBtn);

      const timeEl = document.createElement("div");
      timeEl.className = "world-time";

      const metaEl = document.createElement("div");
      metaEl.className = "world-meta";

      card.appendChild(header);
      card.appendChild(timeEl);
      card.appendChild(metaEl);
      list.appendChild(card);
    });
  }

  Array.from(list.children).forEach((card) => {
    const tzId = card.dataset.tz;
    const parts = getTimePartsInZone(now, tzId);
    const { displayHours, ampm } = formatClockHours(parts.hours);
    const timeText = `${displayHours}:${parts.minutes.pad(2)}${ampm ? " " + ampm : ""}`;
    card.querySelector(".world-time").textContent = timeText;
    card.querySelector(".world-meta").textContent = getRelativeDayLabel(now, tzId);
  });
}

/** Popular zones first, then every IANA zone grouped by region. */
function buildTimezoneGroups() {
  const popular = TIMEZONES.map((tz) => ({
    id: tz.id,
    label: tz.id === "local" ? `Local Time (${getZoneCityName(LOCAL_TZ_ID)})` : tz.city,
  }));

  const regions = new Map();
  getAllTimeZoneIds().forEach((id) => {
    const region = id.includes("/") ? id.split("/")[0] : "Other";
    if (!regions.has(region)) regions.set(region, []);
    regions.get(region).push({ id, label: getZonePlaceLabel(id) });
  });

  const regionOrder = (name) => {
    const index = TZ_REGION_ORDER.indexOf(name);
    return index === -1 ? TZ_REGION_ORDER.length : index;
  };
  const regionGroups = [...regions.entries()]
    .sort(([a], [b]) => regionOrder(a) - regionOrder(b) || a.localeCompare(b))
    .map(([region, zones]) => ({
      label: region,
      zones: zones.sort((a, b) => a.label.localeCompare(b.label)),
    }));

  return [{ label: "Popular", zones: popular }, ...regionGroups];
}

function fillTimezoneSelect(select, groups, { selectedId, excludeIds }) {
  select.innerHTML = "";
  groups.forEach((group) => {
    const zones = group.zones.filter((zone) => !excludeIds.has(zone.id));
    if (!zones.length) return;
    const optgroup = document.createElement("optgroup");
    optgroup.label = group.label;
    zones.forEach((zone) => {
      const opt = document.createElement("option");
      opt.value = zone.id;
      const { offset } = getZoneLabels(zone.id);
      opt.textContent = offset ? `${zone.label} · ${offset}` : zone.label;
      optgroup.appendChild(opt);
    });
    select.appendChild(optgroup);
  });
  if (selectedId) select.value = selectedId;
}

/**
 * Make `tzId` the main clock. When it comes from the world-clock strip, the
 * previous main zone takes its slot so neither disappears.
 */
function setPrimaryTimezone(tzId) {
  const previous = state.primaryTz;
  if (!tzId || tzId === previous) return;

  const slot = state.worldClocks.indexOf(tzId);
  if (slot !== -1) {
    state.worldClocks[slot] = previous;
    state.worldClocks = state.worldClocks.filter((id, index, all) => all.indexOf(id) === index);
  }
  state.primaryTz = tzId;

  lastDisplayedTime = { hours: -1, minutes: -1, seconds: -1, milliseconds: -1 };
  saveState();
  populateTimezoneSelects();
  updateDisplaySettingsUI();
  if (scenicManager) {
    scenicManager.zenOcean.clearManualOverride();
    scenicManager.updateZenNightButton();
  }
  updateTime();
  renderWorldClocks(new Date());

  const clock = document.querySelector(".clock-container");
  if (clock) {
    clock.classList.remove("zone-swapped");
    void clock.offsetWidth;
    clock.classList.add("zone-swapped");
  }
}

function populateTimezoneSelects() {
  const groups = buildTimezoneGroups();

  const primarySelect = document.getElementById("primaryTzSelect");
  if (primarySelect) {
    fillTimezoneSelect(primarySelect, groups, { selectedId: state.primaryTz, excludeIds: new Set() });
  }

  const worldSelect = document.getElementById("worldTzSelect");
  if (worldSelect) {
    fillTimezoneSelect(worldSelect, groups, {
      selectedId: null,
      excludeIds: new Set(["local", state.primaryTz, ...state.worldClocks]),
    });
  }
}

// Main Clock Loop
function updateTime() {
  const now = new Date();
  const parts = getTimePartsInZone(now, state.primaryTz);
  const { hours, minutes, seconds, milliseconds } = parts;
  const { displayHours, ampm } = formatClockHours(hours);

  const hoursKey = `${displayHours}-${ampm}`;
  if (lastDisplayedTime.hours !== hoursKey) {
    document.getElementById("hours").textContent = displayHours;
    const ampmBadge = document.getElementById("ampmBadge");
    if (ampmBadge) {
      ampmBadge.textContent = ampm;
      ampmBadge.classList.toggle("hidden", !state.use12Hour);
    }
    lastDisplayedTime.hours = hoursKey;
  }

  if (lastDisplayedTime.minutes !== minutes) {
    document.getElementById("minutes").textContent = minutes.pad(2);
    lastDisplayedTime.minutes = minutes;
  }

  if (lastDisplayedTime.seconds !== seconds) {
    document.getElementById("seconds").textContent = seconds.pad(2);
    lastDisplayedTime.seconds = seconds;
    document.getElementById("date").textContent = formatDateInZone(now, state.primaryTz);
    renderWorldClocks(now);
  }

  const msGroup = document.getElementById("msGroup");
  if (msGroup) {
    msGroup.classList.toggle("hidden", !state.showMs);
  }
  const millisecondsElement = document.getElementById("milliseconds");
  if (state.showMs && millisecondsElement && lastDisplayedTime.milliseconds !== milliseconds) {
    millisecondsElement.textContent = milliseconds.pad(3);
    lastDisplayedTime.milliseconds = milliseconds;
  }

  // Calculate RGB values from time
  const red = Math.round((255 / 23) * hours);
  const green = Math.round((255 / 59) * minutes);
  const blue = Math.round((255 / 59) * seconds);

  if (isColorFrozen && frozenColor) {
    applyColorToPage(frozenColor.red, frozenColor.green, frozenColor.blue);
  } else {
    const color = applyColorToPage(red, green, blue);
    if (
      lastHistorySampleSecond === -1 ||
      (seconds % 5 === 0 && seconds !== lastHistorySampleSecond)
    ) {
      recordColorHistory(color.hexCode);
      lastHistorySampleSecond = seconds;
    }
  }

  // Announce time at exact multiples of the interval
  if (
    minutes % announceInterval === 0 &&
    seconds === 0 &&
    lastAnnouncedMinute !== minutes
  ) {
    announceTime(hours, minutes);
    lastAnnouncedMinute = minutes;
  }

  // Check alarms against local wall-clock time
  checkAlarms(now);

  // Update active timer & stopwatch displays
  updateTimerTick();
  updateStopwatchTick();
}

// Alarms Management
function checkAlarms(now) {
  if (state.alarms.length === 0) return;

  const hh = now.getHours().pad(2);
  const mm = now.getMinutes().pad(2);
  const ss = now.getSeconds();
  if (ss !== 0) return;

  const currentHHMM = `${hh}:${mm}`;
  const minuteKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}-${currentHHMM}`;

  state.alarms.forEach((alarm) => {
    if (!alarm.enabled) return;
    if (alarm.time !== currentHHMM) return;

    const triggerKey = `${alarm.id}:${minuteKey}`;
    if (lastTriggeredAlarmKey === triggerKey) return;
    lastTriggeredAlarmKey = triggerKey;

    if (!alarm.repeat) {
      alarm.enabled = false;
      if (alarm.isSnooze) {
        state.alarms = state.alarms.filter((a) => a.id !== alarm.id);
      }
      saveState();
      renderAlarms();
    }

    const [alarmH, alarmM] = alarm.time.split(":").map((n) => parseInt(n, 10));
    triggerAlert({
      type: "alarm",
      title: alarm.label || "Alarm",
      subtitle: formatAlarmTimeDisplay(alarm.time),
      speech: `Alarm: ${alarm.label || "Time is up"}. The time is ${formatSpokenTime(alarmH, alarmM)}.`,
      allowSnooze: true,
    });
  });
}

function formatAlarmTimeDisplay(timeHHMM) {
  const [hStr, mStr] = timeHHMM.split(":");
  const h = parseInt(hStr, 10);
  const { displayHours, ampm } = formatClockHours(h);
  return `${displayHours}:${mStr}${ampm ? " " + ampm : ""}`;
}

function triggerAlert({ type, title, subtitle, speech, allowSnooze }) {
  activeAlert = { type, title, subtitle };

  const banner = document.getElementById("alertBanner");
  document.getElementById("alertTitle").textContent = title;
  document.getElementById("alertSubtitle").textContent = subtitle;
  document
    .getElementById("alertSnoozeBtn")
    .classList.toggle("hidden", !allowSnooze);
  banner.classList.remove("hidden");

  startAlarmTone();
  speakText(speech);
}

const TONE_REPEAT_GAP_MS = 1200;
let alarmToneAudio = null;
let alarmToneRepeatTimer = null;
let isPreviewingTone = false;

function startChimeLoop() {
  playChime();
  chimeLoopInterval = setInterval(playChime, 3200);
}

/**
 * Play the chosen alarm tone until stopped. Short tones repeat with a gap so
 * they read as rings rather than a continuous buzz.
 */
function startAlarmTone({ once = false } = {}) {
  stopAlarmTone();
  if (isMuted && !once) return;
  const tone = ALARM_TONES[state.alarmTone] || ALARM_TONES[DEFAULT_ALARM_TONE];
  if (!tone.src) {
    if (once) playChime();
    else startChimeLoop();
    return;
  }

  const audio = new Audio(tone.src);
  audio.volume = 0.9;
  audio.addEventListener("ended", () => {
    if (alarmToneAudio !== audio) return;
    if (once) {
      stopAlarmTone();
      return;
    }
    alarmToneRepeatTimer = setTimeout(() => {
      if (alarmToneAudio !== audio) return;
      audio.currentTime = 0;
      audio.play().catch(() => {});
    }, TONE_REPEAT_GAP_MS);
  });
  alarmToneAudio = audio;
  audio.play().catch(() => {
    if (alarmToneAudio !== audio) return;
    alarmToneAudio = null;
    if (once) playChime();
    else startChimeLoop();
  });
}

function stopAlarmTone() {
  clearInterval(chimeLoopInterval);
  chimeLoopInterval = null;
  clearTimeout(alarmToneRepeatTimer);
  alarmToneRepeatTimer = null;
  if (alarmToneAudio) {
    alarmToneAudio.pause();
    alarmToneAudio = null;
  }
  setTonePreviewState(false);
}

function setTonePreviewState(previewing) {
  isPreviewingTone = previewing;
  const btn = document.getElementById("alarmTonePreviewBtn");
  if (!btn) return;
  btn.classList.toggle("is-previewing", previewing);
  btn.setAttribute("aria-pressed", String(previewing));
  btn.setAttribute("aria-label", previewing ? "Stop tone preview" : "Preview alarm tone");
  btn.title = previewing ? "Stop preview" : "Preview tone";
}

function previewAlarmTone() {
  if (activeAlert) return;
  if (isPreviewingTone) {
    stopAlarmTone();
    return;
  }
  startAlarmTone({ once: true });
  if (alarmToneAudio) setTonePreviewState(true);
}

function populateAlarmToneSelect() {
  const select = document.getElementById("alarmToneSelect");
  if (!select) return;
  select.innerHTML = "";
  Object.entries(ALARM_TONES).forEach(([id, tone]) => {
    const opt = document.createElement("option");
    opt.value = id;
    opt.textContent = tone.label;
    select.appendChild(opt);
  });
  select.value = state.alarmTone;
}

function dismissAlert() {
  activeAlert = null;
  stopAlarmTone();
  document.getElementById("alertBanner").classList.add("hidden");
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}

function snoozeAlert() {
  if (!activeAlert) return;
  const snoozeDate = new Date(Date.now() + 5 * 60 * 1000);
  const snoozeTime = `${snoozeDate.getHours().pad(2)}:${snoozeDate
    .getMinutes()
    .pad(2)}`;

  state.alarms.push({
    id: `snooze-${Date.now()}`,
    time: snoozeTime,
    label: `${activeAlert.title} (Snoozed)`,
    repeat: false,
    enabled: true,
    isSnooze: true,
  });
  saveState();
  renderAlarms();
  dismissAlert();
}

function renderAlarms() {
  const list = document.getElementById("alarmsList");
  const empty = document.getElementById("alarmsEmptyState");
  const dot = document.getElementById("alarmStatusDot");
  if (!list || !empty) return;

  const hasEnabled = state.alarms.some((a) => a.enabled);
  if (dot) dot.classList.toggle("hidden", !hasEnabled);

  empty.classList.toggle("hidden", state.alarms.length > 0);
  list.innerHTML = "";

  const sorted = [...state.alarms].sort((a, b) => a.time.localeCompare(b.time));
  sorted.forEach((alarm) => {
    const li = document.createElement("li");
    li.className = `alarm-item${alarm.enabled ? "" : " disabled"}`;

    const info = document.createElement("div");
    info.className = "alarm-info";

    const timeEl = document.createElement("span");
    timeEl.className = "alarm-time";
    timeEl.textContent = formatAlarmTimeDisplay(alarm.time);

    const labelEl = document.createElement("span");
    labelEl.className = "alarm-label";
    labelEl.textContent = alarm.label || "Alarm";

    const badge = document.createElement("span");
    badge.className = "alarm-badge";
    badge.textContent = alarm.repeat ? "Daily" : "Once";

    info.appendChild(timeEl);
    info.appendChild(labelEl);
    info.appendChild(badge);

    const controls = document.createElement("div");
    controls.className = "alarm-controls";

    const toggleLabel = document.createElement("label");
    toggleLabel.className = "switch";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = alarm.enabled;
    checkbox.setAttribute("aria-label", `Toggle alarm ${alarm.time}`);
    checkbox.addEventListener("change", () => {
      alarm.enabled = checkbox.checked;
      saveState();
      renderAlarms();
    });
    const slider = document.createElement("span");
    slider.className = "switch-slider";
    toggleLabel.appendChild(checkbox);
    toggleLabel.appendChild(slider);

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "alarm-delete-btn";
    deleteBtn.title = "Delete alarm";
    deleteBtn.setAttribute("aria-label", `Delete alarm ${alarm.time}`);
    deleteBtn.textContent = "×";
    deleteBtn.addEventListener("click", () => {
      state.alarms = state.alarms.filter((a) => a.id !== alarm.id);
      saveState();
      renderAlarms();
    });

    controls.appendChild(toggleLabel);
    controls.appendChild(deleteBtn);

    li.appendChild(info);
    li.appendChild(controls);
    list.appendChild(li);
  });
}

// Timer & Pomodoro
function formatDurationMs(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs.pad(2)}:${mins.pad(2)}:${secs.pad(2)}`;
  }
  return `${mins.pad(2)}:${secs.pad(2)}`;
}

function getCustomTimerSeconds() {
  const h = Math.max(0, parseInt(document.getElementById("customHours").value, 10) || 0);
  const m = Math.max(0, parseInt(document.getElementById("customMinutes").value, 10) || 0);
  const s = Math.max(0, parseInt(document.getElementById("customSeconds").value, 10) || 0);
  return Math.max(1, h * 3600 + m * 60 + s);
}

function selectTimerPreset(preset) {
  timerPreset = preset;
  timerRunning = false;

  document.querySelectorAll(".submode-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.preset === preset);
  });

  const customInputs = document.getElementById("customTimerInputs");
  customInputs.classList.toggle("hidden", preset !== "custom");

  timerTotalSeconds =
    preset === "custom" ? getCustomTimerSeconds() : TIMER_PRESETS[preset].seconds;
  timerRemainingMs = timerTotalSeconds * 1000;

  updateTimerUI();
}

function updateTimerUI() {
  document.getElementById("timerDisplay").textContent = formatDurationMs(timerRemainingMs);

  const progress =
    timerTotalSeconds > 0
      ? Math.max(0, Math.min(100, (timerRemainingMs / (timerTotalSeconds * 1000)) * 100))
      : 0;
  document.getElementById("timerProgressBar").style.width = `${progress}%`;

  const metaEl = document.getElementById("pomodoroMeta");
  if (timerPreset === "pomodoro") {
    metaEl.textContent = `Focus Session ${pomodoroCount} of 4`;
  } else {
    metaEl.textContent = TIMER_PRESETS[timerPreset].label;
  }

  document.getElementById("timerStartPauseBtn").textContent = timerRunning
    ? "Pause"
    : timerRemainingMs < timerTotalSeconds * 1000 && timerRemainingMs > 0
      ? "Resume"
      : "Start";

  const dot = document.getElementById("timerStatusDot");
  if (dot) dot.classList.toggle("hidden", !timerRunning);
}

function updateTimerTick() {
  if (!timerRunning) return;

  timerRemainingMs = Math.max(0, timerEndTime - Date.now());
  updateTimerUI();

  if (timerRemainingMs <= 0) {
    timerRunning = false;
    updateTimerUI();

    const label = TIMER_PRESETS[timerPreset].label;
    let speech = `${label} complete.`;
    if (timerPreset === "pomodoro") {
      pomodoroCount = pomodoroCount >= 4 ? 1 : pomodoroCount + 1;
      speech = "Focus session complete. Time for a break.";
    }

    triggerAlert({
      type: "timer",
      title: `${label} Complete`,
      subtitle: "Time is up",
      speech,
      allowSnooze: false,
    });
  }
}

// Stopwatch
function formatStopwatchParts(ms) {
  const totalCentis = Math.floor(ms / 10);
  const centis = totalCentis % 100;
  const totalSec = Math.floor(totalCentis / 100);
  const secs = totalSec % 60;
  const mins = Math.floor(totalSec / 60);
  return {
    main: `${mins.pad(2)}:${secs.pad(2)}`,
    ms: centis.pad(2),
    full: `${mins.pad(2)}:${secs.pad(2)}.${centis.pad(2)}`,
  };
}

function getStopwatchElapsedMs() {
  return swRunning ? swAccumulatedMs + (performance.now() - swStartTime) : swAccumulatedMs;
}

function updateStopwatchTick() {
  const elapsed = getStopwatchElapsedMs();
  const formatted = formatStopwatchParts(elapsed);
  document.getElementById("swMain").textContent = formatted.main;
  document.getElementById("swMs").textContent = formatted.ms;
}

function updateStopwatchControls() {
  document.getElementById("swStartPauseBtn").textContent = swRunning ? "Pause" : "Start";
  document.getElementById("swLapBtn").disabled = !swRunning;
  document.getElementById("swResetBtn").disabled = swRunning || swAccumulatedMs === 0;
  const dot = document.getElementById("stopwatchStatusDot");
  if (dot) dot.classList.toggle("hidden", !swRunning);
}

function renderStopwatchLaps() {
  const container = document.getElementById("swLapsContainer");
  const list = document.getElementById("swLapsList");
  if (!container || !list) return;

  container.classList.toggle("hidden", swLaps.length === 0);
  list.innerHTML = "";

  let fastest = Infinity;
  let slowest = -1;
  if (swLaps.length >= 2) {
    swLaps.forEach((lap) => {
      if (lap.split < fastest) fastest = lap.split;
      if (lap.split > slowest) slowest = lap.split;
    });
  }

  [...swLaps].reverse().forEach((lap) => {
    const li = document.createElement("li");
    li.className = "lap-row";
    if (swLaps.length >= 2) {
      if (lap.split === fastest) li.classList.add("fastest");
      else if (lap.split === slowest) li.classList.add("slowest");
    }

    const num = document.createElement("span");
    num.textContent = `#${lap.number}`;
    const split = document.createElement("span");
    split.textContent = formatStopwatchParts(lap.split).full;
    const total = document.createElement("span");
    total.textContent = formatStopwatchParts(lap.total).full;

    li.appendChild(num);
    li.appendChild(split);
    li.appendChild(total);
    list.appendChild(li);
  });
}

// Mode Switcher
function switchMode(mode) {
  activeMode = mode;
  document.querySelectorAll(".mode-btn").forEach((btn) => {
    const isActive = btn.dataset.mode === mode;
    btn.classList.toggle("active", isActive);
    btn.setAttribute("aria-selected", String(isActive));
  });

  document.querySelectorAll(".mode-panel").forEach((panel) => {
    const isActive = panel.id === `panel-${mode}`;
    panel.classList.toggle("active", isActive);
    panel.hidden = !isActive;
  });
}

// Background audio & UI toggles
function initBackgroundAudio() {
  cortisolAudio = document.getElementById("cortisolAudio") || new Audio("cortisol.mp3");
  cortisolAudio.loop = true;
  cortisolAudio.playbackRate = 1.0;
  cortisolAudio.volume = Math.max(0, Math.min(1, state.volume));

  backgroundAudio = document.getElementById("backgroundAudio") || new Audio("beats.webm");
  backgroundAudio.loop = true;
  backgroundAudio.playbackRate = 1.0;
  backgroundAudio.volume = Math.max(0, Math.min(1, state.volume * 0.5));
}

/* Only these grant the "user activation" browsers need to start audio;
   iOS Safari ignores pointerdown/touchstart for media playback. */
const USER_GESTURE_EVENTS = ["touchend", "click", "keydown"];
let isAwaitingAutoplayGesture = false;

/**
 * Autoplay the saved soundscape (Cortisol Calm by default). Browsers block
 * audio before the first interaction, so on refusal it starts on the first
 * click/tap/keypress anywhere — unless that interaction is on the audio
 * controls themselves, which then take over.
 */
async function autoplayAmbient() {
  if (isPlaying) return;
  const soundscape = state.soundscape;
  const started = await ambientEngine.start(soundscape);
  if (started) {
    isPlaying = true;
    updatePlayButtonUI();
    return;
  }
  if (isPlaying) return;
  ambientEngine.stopImmediate();
  if (isAwaitingAutoplayGesture) return;
  isAwaitingAutoplayGesture = true;

  const stopListening = () => {
    isAwaitingAutoplayGesture = false;
    USER_GESTURE_EVENTS.forEach((evt) => document.removeEventListener(evt, startOnGesture, true));
  };
  let attemptInFlight = false;
  const startOnGesture = (event) => {
    if (isPlaying || (event.target instanceof Element && event.target.closest("#audioControlsPill"))) {
      stopListening();
      return;
    }
    if (attemptInFlight) return;
    attemptInFlight = true;
    ambientEngine.start(state.soundscape).then((started) => {
      attemptInFlight = false;
      if (isPlaying) return;
      if (started) {
        stopListening();
        isPlaying = true;
        updatePlayButtonUI();
      } else {
        ambientEngine.stopImmediate();
      }
    });
  };
  USER_GESTURE_EVENTS.forEach((evt) => document.addEventListener(evt, startOnGesture, true));
}

function updatePlayButtonUI() {
  const btn = document.getElementById("togglePlay");
  const pill = document.getElementById("audioControlsPill");
  if (btn) {
    btn.classList.toggle("playing", isPlaying);
    btn.classList.toggle("paused", !isPlaying);
    btn.setAttribute("aria-pressed", String(isPlaying));
    btn.setAttribute("aria-label", isPlaying ? "Pause ambient sound" : "Play ambient sound");
  }
  if (pill) {
    pill.classList.toggle("is-playing", isPlaying);
    pill.classList.toggle("is-muted", isMuted);
  }
  updateVolumeSliderFill();
}

function updateVolumeSliderFill() {
  const slider = document.getElementById("volumeSlider");
  if (!slider) return;
  const pct = isMuted ? 0 : Math.round(state.volume * 100);
  slider.style.setProperty("--vol-pct", `${pct}%`);
}

function updateToggleFormat() {
  if (showRGB) {
    rgbToggle.classList.add("active");
    hexToggle.classList.remove("active");
  } else {
    rgbToggle.classList.remove("active");
    hexToggle.classList.add("active");
  }
}

function updateDisplaySettingsUI() {
  document.getElementById("format24Btn").classList.toggle("active", !state.use12Hour);
  document.getElementById("format12Btn").classList.toggle("active", state.use12Hour);
  document.getElementById("toggleMsCheckbox").checked = state.showMs;
  document.getElementById("toggleWorldClocksCheckbox").checked = state.showWorldClocks;
  document.querySelectorAll("[data-interval-select]").forEach((select) => {
    select.value = String(announceInterval);
  });
  document.getElementById("soundscapeSelect").value = state.soundscape;
  document.getElementById("volumeSlider").value = String(state.volume);
  const bgSelect = document.getElementById("bgThemeSelect");
  if (bgSelect) bgSelect.value = state.bgTheme;

  const tzCaption = document.getElementById("primaryTzCaption");
  if (tzCaption) {
    tzCaption.textContent = getZoneCaption(state.primaryTz);
  }
}

// Zen / Fullscreen Mode
function resetZenIdleTimer() {
  if (!document.body.classList.contains("zen-mode")) return;
  document.body.classList.remove("zen-idle");
  clearTimeout(zenIdleTimer);
  zenIdleTimer = setTimeout(() => {
    if (document.body.classList.contains("zen-mode")) {
      document.body.classList.add("zen-idle");
    }
  }, 2600);
}

async function toggleZenMode() {
  const isZen = document.body.classList.toggle("zen-mode");
  const zenBtn = document.getElementById("zenBtn");
  zenBtn.setAttribute("aria-pressed", String(isZen));

  if (isZen) {
    resetZenIdleTimer();
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
  } else {
    clearTimeout(zenIdleTimer);
    document.body.classList.remove("zen-idle");
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  }
}

// Notes
const NOTE_SAVE_DEBOUNCE_MS = 300;
let activeNoteId = null;
let noteSaveTimer = null;

function getActiveNote() {
  return state.notes.find((note) => note.id === activeNoteId) || null;
}

function splitNoteText(text) {
  const lines = text
    .split("\n")
    .map((line) => window.HexClockMarkdown.toPlainText(line))
    .filter(Boolean);
  return {
    title: lines[0] || "New note",
    preview: lines.slice(1).join(" ") || "No additional text",
  };
}

function formatNoteTime(timestamp) {
  const date = new Date(timestamp);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: state.use12Hour });
  }
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString([], { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
}

function flushNoteSave() {
  if (noteSaveTimer === null) return;
  clearTimeout(noteSaveTimer);
  noteSaveTimer = null;
  saveState();
}

function renderNotesBadge() {
  const badge = document.getElementById("notesCountBadge");
  badge.textContent = String(state.notes.length);
  badge.classList.toggle("hidden", state.notes.length === 0);
}

function renderNotesList() {
  const list = document.getElementById("notesList");
  const empty = document.getElementById("notesEmptyState");
  empty.classList.toggle("hidden", state.notes.length > 0);
  list.innerHTML = "";

  const sorted = [...state.notes].sort((a, b) => b.updatedAt - a.updatedAt);
  sorted.forEach((note) => {
    const { title, preview } = splitNoteText(note.text);
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "note-item";

    const titleEl = document.createElement("span");
    titleEl.className = "note-item-title";
    titleEl.textContent = title;

    const previewEl = document.createElement("span");
    previewEl.className = "note-item-preview";
    previewEl.textContent = preview;

    const timeEl = document.createElement("span");
    timeEl.className = "note-item-time";
    timeEl.textContent = formatNoteTime(note.updatedAt);

    btn.appendChild(titleEl);
    btn.appendChild(previewEl);
    btn.appendChild(timeEl);
    btn.addEventListener("click", () => openNoteEditor(note.id));
    li.appendChild(btn);
    list.appendChild(li);
  });
  renderNotesBadge();
}

function updateNoteEditorMeta() {
  const note = getActiveNote();
  const meta = document.getElementById("notesEditorMeta");
  meta.textContent = note && note.text.trim() ? `Edited ${formatNoteTime(note.updatedAt)}` : "New note";
}

function showNotesListView() {
  flushNoteSave();
  const note = getActiveNote();
  if (note && !note.text.trim()) {
    state.notes = state.notes.filter((n) => n.id !== note.id);
    saveState();
  }
  activeNoteId = null;
  document.getElementById("notesEditorView").classList.add("hidden");
  document.getElementById("notesListView").classList.remove("hidden");
  renderNotesList();
}

/** Switch the open note between the Markdown source and its rendered preview. */
function setNoteEditorMode(mode) {
  const note = getActiveNote();
  const isPreview = mode === "preview" && note !== null;
  const textarea = document.getElementById("notesTextarea");
  const preview = document.getElementById("notesPreview");
  const writeBtn = document.getElementById("notesWriteBtn");
  const previewBtn = document.getElementById("notesPreviewBtn");

  if (isPreview) {
    preview.innerHTML = note.text.trim()
      ? window.HexClockMarkdown.render(note.text)
      : '<p class="notes-preview-empty">Nothing to preview yet.</p>';
  }
  textarea.classList.toggle("hidden", isPreview);
  preview.classList.toggle("hidden", !isPreview);
  writeBtn.classList.toggle("active", !isPreview);
  previewBtn.classList.toggle("active", isPreview);
  writeBtn.setAttribute("aria-pressed", String(!isPreview));
  previewBtn.setAttribute("aria-pressed", String(isPreview));

  if (!isPreview) {
    textarea.focus();
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
  }
}

function isNotePreviewMode() {
  return !document.getElementById("notesPreview").classList.contains("hidden");
}

function updateActiveNoteText(text) {
  const note = getActiveNote();
  if (!note) return;
  note.text = text;
  note.updatedAt = Date.now();
  updateNoteEditorMeta();
  clearTimeout(noteSaveTimer);
  noteSaveTimer = setTimeout(flushNoteSave, NOTE_SAVE_DEBOUNCE_MS);
}

function openNoteEditor(noteId) {
  activeNoteId = noteId;
  const note = getActiveNote();
  if (!note) return;
  document.getElementById("notesTextarea").value = note.text;
  document.getElementById("notesListView").classList.add("hidden");
  document.getElementById("notesEditorView").classList.remove("hidden");
  updateNoteEditorMeta();
  setNoteEditorMode(note.text.trim() ? "preview" : "write");
}

function createNote() {
  const now = Date.now();
  const note = { id: `note-${now}`, text: "", createdAt: now, updatedAt: now };
  state.notes.push(note);
  openNoteEditor(note.id);
}

function setNotesPanelOpen(open) {
  const widget = document.getElementById("notesWidget");
  const panel = document.getElementById("notesPanel");
  const fab = document.getElementById("notesFab");
  if (!open) showNotesListView();
  widget.classList.toggle("open", open);
  panel.classList.toggle("hidden", !open);
  fab.setAttribute("aria-expanded", String(open));
  fab.setAttribute("aria-label", open ? "Close notes" : "Open notes");
  if (open) renderNotesList();
}

function isNotesPanelOpen() {
  return !document.getElementById("notesPanel").classList.contains("hidden");
}

// Initialize everything
async function initialize() {
  await loadState();
  showRGB = state.showRGB;
  announceInterval = state.announceInterval;
  initBackgroundAudio();
  initSpeechSynthesis();
  initScenicBackgrounds();
  populateTimezoneSelects();
  updateToggleFormat();
  updateDisplaySettingsUI();
  updatePlayButtonUI();
  renderAlarms();
  populateAlarmToneSelect();
  state.notes = state.notes.filter((note) => note.text.trim());
  renderNotesBadge();
  updateTimerUI();
  updateStopwatchControls();
  renderWorldClocks(new Date());
  updateTime();
  setInterval(updateTime, 100);
  autoplayAmbient();
}

// Event Listeners
document.addEventListener("DOMContentLoaded", initialize);

/* Safari (especially on iOS) can restore a page from the back/forward cache
   instead of reloading it: pick a fresh scene and re-arm audio then too. */
window.addEventListener("pageshow", (e) => {
  if (!e.persisted || !isStateLoaded) return;
  state.bgTheme = pickRandomScene();
  applyBackgroundTheme();
  updateDisplaySettingsUI();
  isPlaying = false;
  updatePlayButtonUI();
  autoplayAmbient();
});

document.getElementById("togglePlay").addEventListener("click", function () {
  isPlaying = !isPlaying;
  updatePlayButtonUI();
  if (isPlaying) {
    ambientEngine.start(state.soundscape);
  } else {
    ambientEngine.stop();
  }
});

document.getElementById("toggleMute").addEventListener("click", function () {
  isMuted = !isMuted;
  this.classList.toggle("muted", isMuted);
  this.setAttribute("aria-pressed", String(isMuted));
  ambientEngine.updateVolume();
  updatePlayButtonUI();
});

document.getElementById("volumeSlider").addEventListener("input", function (e) {
  state.volume = parseFloat(e.target.value);
  if (isMuted && state.volume > 0) {
    isMuted = false;
    const muteBtn = document.getElementById("toggleMute");
    muteBtn.classList.remove("muted");
    muteBtn.setAttribute("aria-pressed", "false");
  }
  saveState();
  ambientEngine.updateVolume();
  updatePlayButtonUI();
});

document.getElementById("soundscapeSelect").addEventListener("change", function (e) {
  state.soundscape = e.target.value;
  saveState();
  if (!isPlaying) {
    isPlaying = true;
    updatePlayButtonUI();
  }
  ambientEngine.start(state.soundscape);
});

const bgThemeSelect = document.getElementById("bgThemeSelect");
if (bgThemeSelect) {
  bgThemeSelect.addEventListener("change", function (e) {
    state.bgTheme = e.target.value;
    recordLastScene(state.bgTheme);
    applyBackgroundTheme();
    updateTime();
  });
}

// Zen Ocean (StableBar Lighthouse Hill) interactive controls
const zenDropSheepBtn = document.getElementById("zenDropSheepBtn");
if (zenDropSheepBtn) {
  zenDropSheepBtn.addEventListener("click", () => {
    if (scenicManager) scenicManager.zenOcean.dropSheep();
  });
}

const zenDropDuckBtn = document.getElementById("zenDropDuckBtn");
if (zenDropDuckBtn) {
  zenDropDuckBtn.addEventListener("click", () => {
    if (scenicManager) scenicManager.zenOcean.dropDuck();
  });
}

const zenToggleNightBtn = document.getElementById("zenToggleNightBtn");
if (zenToggleNightBtn) {
  zenToggleNightBtn.addEventListener("click", () => {
    if (!scenicManager) return;
    const parts = getTimePartsInZone(new Date(), state.primaryTz);
    scenicManager.zenOcean.toggleDayNight(parts.hours, parts.minutes);
    scenicManager.updateZenNightButton();
  });
}

const zenPlayBallBtn = document.getElementById("zenPlayBallBtn");
if (zenPlayBallBtn) {
  zenPlayBallBtn.addEventListener("click", () => {
    if (scenicManager) scenicManager.zenOcean.playBall();
  });
}

document.getElementById("speakNow").addEventListener("click", function () {
  const parts = getTimePartsInZone(new Date(), state.primaryTz);
  announceTime(parts.hours, parts.minutes);
});

document.querySelectorAll("[data-interval-select]").forEach((select) => {
  select.addEventListener("change", (e) => {
    announceInterval = parseInt(e.target.value, 10);
    state.announceInterval = announceInterval;
    lastAnnouncedMinute = null;
    saveState();
    updateDisplaySettingsUI();
  });
});

// Mode switching
document.querySelectorAll(".mode-btn").forEach((btn) => {
  btn.addEventListener("click", () => switchMode(btn.dataset.mode));
});

// Compact mobile navbar: each side shows one button; its other controls open as a tray
const compactNavQuery = window.matchMedia("(max-width: 600px)");
const audioControlsPill = document.getElementById("audioControlsPill");
const utilityControlsPill = document.getElementById("utilityControlsPill");
const utilityToggleBtn = document.getElementById("utilityToggleBtn");

function setAudioTrayOpen(open) {
  audioControlsPill.classList.toggle("tray-open", open);
}

function setUtilityTrayOpen(open) {
  utilityControlsPill.classList.toggle("tray-open", open);
  utilityToggleBtn.setAttribute("aria-expanded", String(open));
  if (!open) {
    settingsPopover.classList.add("hidden");
    settingsBtn.setAttribute("aria-expanded", "false");
  }
}

document.getElementById("togglePlay").addEventListener("click", () => {
  if (compactNavQuery.matches) {
    setAudioTrayOpen(true);
    setUtilityTrayOpen(false);
  }
});

utilityToggleBtn.addEventListener("click", () => {
  const willOpen = !utilityControlsPill.classList.contains("tray-open");
  setUtilityTrayOpen(willOpen);
  if (willOpen) setAudioTrayOpen(false);
});

compactNavQuery.addEventListener("change", () => {
  setAudioTrayOpen(false);
  setUtilityTrayOpen(false);
});

document.addEventListener("click", (e) => {
  if (!(e.target instanceof Node)) return;
  if (!audioControlsPill.contains(e.target)) setAudioTrayOpen(false);
  if (!utilityControlsPill.contains(e.target)) setUtilityTrayOpen(false);
});

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  setAudioTrayOpen(false);
  setUtilityTrayOpen(false);
});

// Show focus rings for keyboard navigation only, not after taps and clicks
document.addEventListener(
  "keydown",
  (e) => {
    if (e.key === "Tab" || e.key.startsWith("Arrow")) document.body.classList.add("keyboard-nav");
  },
  true
);
document.addEventListener("pointerdown", () => document.body.classList.remove("keyboard-nav"), true);

// Install App: Chrome/Edge/Android expose an install prompt; iOS Safari needs Share → Add to Home Screen
const installAppBtn = document.getElementById("installAppBtn");
const installHelp = document.getElementById("installHelp");
let deferredInstallPrompt = null;

function isRunningInstalled() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    navigator.standalone === true
  );
}

function isIosSafari() {
  const ua = navigator.userAgent;
  const isIos = /iP(hone|ad|od)/.test(ua) || (ua.includes("Macintosh") && navigator.maxTouchPoints > 1);
  return isIos && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
}

function updateInstallButton() {
  const canInstall = !isRunningInstalled() && (deferredInstallPrompt !== null || isIosSafari());
  installAppBtn.classList.toggle("hidden", !canInstall);
  if (!canInstall) setInstallHelpOpen(false);
}

function setInstallHelpOpen(open) {
  installHelp.classList.toggle("hidden", !open);
  installAppBtn.setAttribute("aria-expanded", String(open));
}

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  updateInstallButton();
});

window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  updateInstallButton();
});

installAppBtn.addEventListener("click", async (e) => {
  e.stopPropagation();
  if (deferredInstallPrompt) {
    const promptEvent = deferredInstallPrompt;
    deferredInstallPrompt = null;
    promptEvent.prompt();
    await promptEvent.userChoice.catch(() => undefined);
    updateInstallButton();
    return;
  }
  setInstallHelpOpen(installHelp.classList.contains("hidden"));
});

installHelp.addEventListener("click", (e) => e.stopPropagation());
document.addEventListener("click", () => setInstallHelpOpen(false));

updateInstallButton();

// Display Settings Popover
const settingsBtn = document.getElementById("settingsBtn");
const settingsPopover = document.getElementById("settingsPopover");

settingsBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  const willOpen = settingsPopover.classList.contains("hidden");
  settingsPopover.classList.toggle("hidden", !willOpen);
  settingsBtn.setAttribute("aria-expanded", String(willOpen));
});

document.getElementById("format24Btn").addEventListener("click", () => {
  state.use12Hour = false;
  lastDisplayedTime.hours = -1;
  saveState();
  updateDisplaySettingsUI();
  updateTime();
  renderWorldClocks(new Date());
  renderAlarms();
});

document.getElementById("format12Btn").addEventListener("click", () => {
  state.use12Hour = true;
  lastDisplayedTime.hours = -1;
  saveState();
  updateDisplaySettingsUI();
  updateTime();
  renderWorldClocks(new Date());
  renderAlarms();
});

document.getElementById("toggleMsCheckbox").addEventListener("change", (e) => {
  state.showMs = e.target.checked;
  saveState();
  updateTime();
});

document.getElementById("toggleWorldClocksCheckbox").addEventListener("change", (e) => {
  state.showWorldClocks = e.target.checked;
  saveState();
  renderWorldClocks(new Date());
});

document.getElementById("primaryTzSelect").addEventListener("change", (e) => {
  setPrimaryTimezone(e.target.value);
});

// World Clock Picker
const addWorldTzBtn = document.getElementById("addWorldTzBtn");
const worldTzPicker = document.getElementById("worldTzPicker");

addWorldTzBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  populateTimezoneSelects();
  const willOpen = worldTzPicker.classList.contains("hidden");
  worldTzPicker.classList.toggle("hidden", !willOpen);
  addWorldTzBtn.setAttribute("aria-expanded", String(willOpen));
});

document.getElementById("confirmAddTzBtn").addEventListener("click", () => {
  const select = document.getElementById("worldTzSelect");
  if (select.value && !state.worldClocks.includes(select.value)) {
    state.worldClocks.push(select.value);
    saveState();
    populateTimezoneSelects();
    renderWorldClocks(new Date());
  }
  worldTzPicker.classList.add("hidden");
  addWorldTzBtn.setAttribute("aria-expanded", "false");
});

// Close popovers on outside click
document.addEventListener("click", (e) => {
  if (!settingsPopover.contains(e.target) && e.target !== settingsBtn) {
    settingsPopover.classList.add("hidden");
    settingsBtn.setAttribute("aria-expanded", "false");
  }
  if (!worldTzPicker.contains(e.target) && !addWorldTzBtn.contains(e.target)) {
    worldTzPicker.classList.add("hidden");
    addWorldTzBtn.setAttribute("aria-expanded", "false");
  }
});

// Zen Mode listeners
document.getElementById("zenBtn").addEventListener("click", toggleZenMode);
["mousemove", "mousedown", "keydown", "touchstart"].forEach((evt) => {
  document.addEventListener(evt, resetZenIdleTimer, { passive: true });
});
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement && document.body.classList.contains("zen-mode")) {
    document.body.classList.remove("zen-mode", "zen-idle");
    clearTimeout(zenIdleTimer);
    document.getElementById("zenBtn").setAttribute("aria-pressed", "false");
  }
});

// Timer / Pomodoro listeners
document.querySelectorAll(".submode-btn").forEach((btn) => {
  btn.addEventListener("click", () => selectTimerPreset(btn.dataset.preset));
});

["customHours", "customMinutes", "customSeconds"].forEach((id) => {
  document.getElementById(id).addEventListener("input", () => {
    if (timerPreset === "custom" && !timerRunning) {
      timerTotalSeconds = getCustomTimerSeconds();
      timerRemainingMs = timerTotalSeconds * 1000;
      updateTimerUI();
    }
  });
});

document.getElementById("timerStartPauseBtn").addEventListener("click", () => {
  ensureAudioContext();
  if (timerRunning) {
    timerRemainingMs = Math.max(0, timerEndTime - Date.now());
    timerRunning = false;
  } else {
    if (timerRemainingMs <= 0) {
      timerTotalSeconds =
        timerPreset === "custom"
          ? getCustomTimerSeconds()
          : TIMER_PRESETS[timerPreset].seconds;
      timerRemainingMs = timerTotalSeconds * 1000;
    }
    timerEndTime = Date.now() + timerRemainingMs;
    timerRunning = true;
  }
  updateTimerUI();
});

document.getElementById("timerResetBtn").addEventListener("click", () => {
  timerRunning = false;
  timerTotalSeconds =
    timerPreset === "custom" ? getCustomTimerSeconds() : TIMER_PRESETS[timerPreset].seconds;
  timerRemainingMs = timerTotalSeconds * 1000;
  updateTimerUI();
});

// Stopwatch listeners
document.getElementById("swStartPauseBtn").addEventListener("click", () => {
  if (swRunning) {
    swAccumulatedMs += performance.now() - swStartTime;
    swRunning = false;
  } else {
    swStartTime = performance.now();
    swRunning = true;
  }
  updateStopwatchControls();
  updateStopwatchTick();
});

document.getElementById("swLapBtn").addEventListener("click", () => {
  if (!swRunning) return;
  const total = getStopwatchElapsedMs();
  const prevTotal = swLaps.length > 0 ? swLaps[swLaps.length - 1].total : 0;
  swLaps.push({
    number: swLaps.length + 1,
    split: total - prevTotal,
    total,
  });
  renderStopwatchLaps();
});

document.getElementById("swResetBtn").addEventListener("click", () => {
  swRunning = false;
  swAccumulatedMs = 0;
  swLaps = [];
  updateStopwatchControls();
  updateStopwatchTick();
  renderStopwatchLaps();
});

// Alarms listeners
document.getElementById("alarmForm").addEventListener("submit", (e) => {
  e.preventDefault();
  ensureAudioContext();
  const timeInput = document.getElementById("alarmTimeInput");
  const labelInput = document.getElementById("alarmLabelInput");
  const repeatInput = document.getElementById("alarmRepeatInput");
  if (!timeInput.value) return;

  state.alarms.push({
    id: `alarm-${Date.now()}`,
    time: timeInput.value,
    label: labelInput.value.trim(),
    repeat: repeatInput.checked,
    enabled: true,
  });
  saveState();
  renderAlarms();

  labelInput.value = "";
});

// Notes listeners
document.getElementById("notesFab").addEventListener("click", (e) => {
  e.stopPropagation();
  setNotesPanelOpen(!isNotesPanelOpen());
});
document.getElementById("notesCloseBtn").addEventListener("click", () => setNotesPanelOpen(false));
document.getElementById("notesNewBtn").addEventListener("click", createNote);
document.getElementById("notesBackBtn").addEventListener("click", showNotesListView);

document.getElementById("notesDeleteBtn").addEventListener("click", () => {
  const note = getActiveNote();
  if (note && note.text.trim() && !confirm("Delete this note?")) return;
  clearTimeout(noteSaveTimer);
  noteSaveTimer = null;
  state.notes = state.notes.filter((n) => n.id !== activeNoteId);
  saveState();
  showNotesListView();
});

const notesTextarea = document.getElementById("notesTextarea");
const notesPreview = document.getElementById("notesPreview");

notesTextarea.addEventListener("input", (e) => updateActiveNoteText(e.target.value));

notesTextarea.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.shiftKey || e.isComposing || e.metaKey || e.ctrlKey) return;
  const { selectionStart, selectionEnd, value } = notesTextarea;
  if (selectionStart !== selectionEnd) return;
  const lineStart = value.lastIndexOf("\n", selectionStart - 1) + 1;
  const continuation = window.HexClockMarkdown.continueList(value.slice(lineStart, selectionStart));
  if (!continuation) return;
  e.preventDefault();
  if (continuation.endList) {
    notesTextarea.setRangeText("", lineStart, selectionStart, "end");
  } else {
    notesTextarea.setRangeText(continuation.insert, selectionStart, selectionEnd, "end");
  }
  updateActiveNoteText(notesTextarea.value);
});

document.getElementById("notesWriteBtn").addEventListener("click", () => setNoteEditorMode("write"));
document.getElementById("notesPreviewBtn").addEventListener("click", () => setNoteEditorMode("preview"));

notesPreview.addEventListener("change", (e) => {
  const checkbox = e.target;
  if (!(checkbox instanceof HTMLInputElement) || checkbox.dataset.line === undefined) return;
  const note = getActiveNote();
  if (!note) return;
  const text = window.HexClockMarkdown.toggleTask(note.text, Number(checkbox.dataset.line));
  notesTextarea.value = text;
  updateActiveNoteText(text);
  checkbox.closest(".task-item")?.classList.toggle("done", checkbox.checked);
});

notesPreview.addEventListener("dblclick", (e) => {
  if (e.target instanceof Element && e.target.closest("a, input, label")) return;
  setNoteEditorMode("write");
});

document.getElementById("notesEditorView").addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "e") {
    e.preventDefault();
    setNoteEditorMode(isNotePreviewMode() ? "write" : "preview");
  }
});

document.getElementById("notesWidget").addEventListener("click", (e) => e.stopPropagation());

document.addEventListener("click", () => {
  if (isNotesPanelOpen()) setNotesPanelOpen(false);
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && isNotesPanelOpen()) {
    setNotesPanelOpen(false);
    document.getElementById("notesFab").focus();
  }
});

window.addEventListener("pagehide", flushNoteSave);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") flushNoteSave();
});

document.getElementById("alarmToneSelect").addEventListener("change", (e) => {
  state.alarmTone = e.target.value;
  saveState();
  stopAlarmTone();
  previewAlarmTone();
});
document.getElementById("alarmTonePreviewBtn").addEventListener("click", previewAlarmTone);

document.getElementById("alertDismissBtn").addEventListener("click", dismissAlert);
document.getElementById("alertSnoozeBtn").addEventListener("click", snoozeAlert);

// Color Explorer & Format Toggle listeners
const rgbToggle = document.getElementById("rgbToggle");
const hexToggle = document.getElementById("hexToggle");

document.getElementById("freezeColorBtn").addEventListener("click", function () {
  isColorFrozen = !isColorFrozen;
  this.classList.toggle("active-toggle", isColorFrozen);
  this.setAttribute("aria-pressed", String(isColorFrozen));
  document.getElementById("frozenTag").classList.toggle("hidden", !isColorFrozen);

  if (isColorFrozen) {
    const parts = getTimePartsInZone(new Date(), state.primaryTz);
    frozenColor = {
      red: Math.round((255 / 23) * parts.hours),
      green: Math.round((255 / 59) * parts.minutes),
      blue: Math.round((255 / 59) * parts.seconds),
    };
    const applied = applyColorToPage(frozenColor.red, frozenColor.green, frozenColor.blue);
    recordColorHistory(applied.hexCode);
  } else {
    frozenColor = null;
    updateTime();
  }
});

document.getElementById("hexCodeBtn").addEventListener("click", () => {
  const colorText = document.getElementById("hexCode").textContent;
  copyTextWithFeedback(colorText);
});

rgbToggle.addEventListener("click", function () {
  showRGB = true;
  state.showRGB = true;
  saveState();
  updateTime();
  updateToggleFormat();
});

hexToggle.addEventListener("click", function () {
  showRGB = false;
  state.showRGB = false;
  saveState();
  updateTime();
  updateToggleFormat();
});
