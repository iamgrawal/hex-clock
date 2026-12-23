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

// Persisted user preferences & data
function loadState() {
  const defaults = {
    showRGB: false,
    use12Hour: false,
    showMs: true,
    showWorldClocks: true,
    primaryTz: "local",
    announceInterval: 30,
    soundscape: "cortisol",
    bgTheme: "day-night",
    volume: 0.35,
    worldClocks: ["America/New_York", "Europe/London", "Asia/Tokyo"],
    alarms: [],
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return { ...defaults, ...JSON.parse(raw) };
    }
    const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw);
      return {
        ...defaults,
        showRGB: legacy.showRGB ?? defaults.showRGB,
        use12Hour: legacy.use12Hour ?? defaults.use12Hour,
        showMs: legacy.showMs ?? defaults.showMs,
        showWorldClocks: legacy.showWorldClocks ?? defaults.showWorldClocks,
        primaryTz: legacy.primaryTz ?? defaults.primaryTz,
        worldClocks: legacy.worldClocks ?? defaults.worldClocks,
        alarms: legacy.alarms ?? defaults.alarms,
      };
    }
    return defaults;
  } catch {
    return defaults;
  }
}

const state = loadState();

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota / private-mode errors
  }
}

// Runtime variables
let showRGB = state.showRGB;
let isPlaying = false;
let audioContext = null;
let cortisolAudio = null;
let backgroundAudio = null;
let isMuted = false;
let lastWorldSunRenderMinute = -1;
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

  start(type) {
    this.stopImmediate();
    this.activeType = type;

    if (type === "cortisol") {
      if (cortisolAudio) {
        cortisolAudio.playbackRate = 1.0;
        cortisolAudio.muted = isMuted;
        cortisolAudio.volume = Math.max(0, Math.min(1, state.volume));
        cortisolAudio.play().catch(() => {});
      }
      return;
    }

    if (type === "beats") {
      if (backgroundAudio) {
        backgroundAudio.playbackRate = 1.0;
        backgroundAudio.muted = isMuted;
        backgroundAudio.volume = Math.max(0, Math.min(1, state.volume * 0.5));
        backgroundAudio.play().catch(() => {});
      }
      return;
    }

    const ctx = ensureAudioContext();
    if (!ctx) return;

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

function getZoneCityName(tzId) {
  const found = TIMEZONES.find((tz) => tz.id === tzId);
  if (found) return found.city;
  return tzId.split("/").pop().replace(/_/g, " ");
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

// Scenic Dynamic Backgrounds
const DAY_NIGHT_PHASES = {
  night: {
    sky: ["#060c1a", "#0f1c34", "#1b2e4c"],
    lake: ["#112038", "#050b16"],
    mounts: ["#13233c", "#0c1729", "#050a14"],
    stars: 0.92,
    clouds: 0.14,
    lightTheme: false,
  },
  dawn: {
    sky: ["#1d2549", "#7c4569", "#f4976c"],
    lake: ["#8f5769", "#1c2038"],
    mounts: ["#493452", "#2c223c", "#151224"],
    stars: 0.35,
    clouds: 0.34,
    lightTheme: false,
  },
  morning: {
    sky: ["#38bdf8", "#7dd3fc", "#fef08a"],
    lake: ["#60a5fa", "#1e3a8a"],
    mounts: ["#4f7fa3", "#2f5778", "#17344d"],
    stars: 0,
    clouds: 0.55,
    lightTheme: true,
  },
  midday: {
    sky: ["#0284c7", "#38bdf8", "#bae6fd"],
    lake: ["#38bdf8", "#0369a1"],
    mounts: ["#3b82a6", "#1e5b7a", "#0f384f"],
    stars: 0,
    clouds: 0.58,
    lightTheme: true,
  },
  sunset: {
    sky: ["#2c1d4c", "#b83b5e", "#f08a5d"],
    lake: ["#9c3d58", "#1b1530"],
    mounts: ["#552a4c", "#301936", "#170c20"],
    stars: 0.25,
    clouds: 0.38,
    lightTheme: false,
  },
  dusk: {
    sky: ["#0f172a", "#312e81", "#6d28d9"],
    lake: ["#2e235c", "#0a0e1f"],
    mounts: ["#251f4d", "#151333", "#09081a"],
    stars: 0.7,
    clouds: 0.2,
    lightTheme: false,
  },
};

function getDayPhase(hourFloat) {
  if (hourFloat >= 5 && hourFloat < 7) return DAY_NIGHT_PHASES.dawn;
  if (hourFloat >= 7 && hourFloat < 11) return DAY_NIGHT_PHASES.morning;
  if (hourFloat >= 11 && hourFloat < 16) return DAY_NIGHT_PHASES.midday;
  if (hourFloat >= 16 && hourFloat < 19) return DAY_NIGHT_PHASES.sunset;
  if (hourFloat >= 19 && hourFloat < 21) return DAY_NIGHT_PHASES.dusk;
  return DAY_NIGHT_PHASES.night;
}

function updateDayNightScene(hours, minutes) {
  const hourFloat = hours + minutes / 60;
  const phase = getDayPhase(hourFloat);

  const setAttr = (id, attr, val) => {
    const el = document.getElementById(id);
    if (el) el.setAttribute(attr, val);
  };

  setAttr("dnSkyTop", "stop-color", phase.sky[0]);
  setAttr("dnSkyMid", "stop-color", phase.sky[1]);
  setAttr("dnSkyBot", "stop-color", phase.sky[2]);
  setAttr("dnLakeTop", "stop-color", phase.lake[0]);
  setAttr("dnLakeBot", "stop-color", phase.lake[1]);
  setAttr("dnMountFar", "fill", phase.mounts[0]);
  setAttr("dnMountMid", "fill", phase.mounts[1]);
  setAttr("dnMountNear", "fill", phase.mounts[2]);
  setAttr("dnPines", "fill", phase.mounts[2]);

  const starsEl = document.getElementById("dnStars");
  if (starsEl) starsEl.style.opacity = String(phase.stars);
  const cloudsEl = document.getElementById("dnClouds");
  if (cloudsEl) cloudsEl.style.opacity = String(phase.clouds);

  // Position Sun along smooth daytime arc (06:00 -> 18:00)
  const sunGroup = document.getElementById("dnSunGroup");
  if (sunGroup) {
    if (hourFloat >= 5.5 && hourFloat <= 18.5) {
      const t = Math.max(0, Math.min(1, (hourFloat - 6) / 12));
      const x = 140 + t * 1160;
      const y = 620 - Math.sin(t * Math.PI) * 440;
      sunGroup.setAttribute("transform", `translate(${x.toFixed(1)}, ${y.toFixed(1)})`);
      sunGroup.style.opacity = "1";
    } else {
      sunGroup.style.opacity = "0";
    }
  }

  // Position Crescent Moon along night arc (18:00 -> 06:00)
  const moonGroup = document.getElementById("dnMoonGroup");
  if (moonGroup) {
    if (hourFloat >= 18.5 || hourFloat < 6) {
      const nightHours = hourFloat >= 18.5 ? hourFloat - 18.5 : hourFloat + 5.5;
      const t = Math.max(0, Math.min(1, nightHours / 11.5));
      const x = 180 + t * 1080;
      const y = 520 - Math.sin(t * Math.PI) * 350;
      moonGroup.setAttribute("transform", `translate(${x.toFixed(1)}, ${y.toFixed(1)})`);
      moonGroup.style.opacity = "0.95";
    } else {
      moonGroup.style.opacity = "0";
    }
  }

  document.body.classList.toggle("theme-light", phase.lightTheme);
}

// Simplified equirectangular continent outlines (lon, lat) for live World Sunrise/Sunset map
const WORLD_CONTINENTS = [
  // North America
  [[-168,65],[-140,70],[-95,70],[-60,48],[-80,25],[-98,18],[-105,22],[-124,42],[-135,58]],
  // Greenland
  [[-52,60],[-20,72],[-35,82],[-60,76]],
  // South America
  [[-80,10],[-60,5],[-35,-8],[-48,-28],[-68,-54],[-76,-42],[-81,-5]],
  // Europe
  [[-10,36],[0,44],[10,54],[28,70],[50,62],[38,45],[22,38],[5,42]],
  // Africa
  [[-16,15],[10,35],[34,30],[50,12],[40,-18],[20,-34],[10,-5],[-8,5]],
  // Asia
  [[42,40],[60,68],[135,70],[168,62],[142,40],[122,22],[104,2],[78,8],[62,25],[38,30]],
  // Australia
  [[114,-22],[136,-12],[153,-26],[146,-38],[116,-34]],
];

const WORLD_CITIES = [
  { lon: -74, lat: 40.7 },  // New York
  { lon: -118.2, lat: 34 }, // Los Angeles
  { lon: -46.6, lat: -23.5 }, // Sao Paulo
  { lon: -0.1, lat: 51.5 }, // London
  { lon: 2.3, lat: 48.8 },  // Paris
  { lon: 31.2, lat: 30.0 }, // Cairo
  { lon: 55.3, lat: 25.2 }, // Dubai
  { lon: 72.8, lat: 19.1 }, // Mumbai
  { lon: 103.8, lat: 1.3 }, // Singapore
  { lon: 139.7, lat: 35.7 }, // Tokyo
  { lon: 151.2, lat: -33.8 }, // Sydney
];

function renderWorldSunMap(now = new Date()) {
  const canvas = document.getElementById("worldSunCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Day-of-year solar declination & UTC subsolar longitude
  const startOfYear = Date.UTC(now.getUTCFullYear(), 0, 0);
  const dayOfYear = Math.floor((now.getTime() - startOfYear) / 86400000);
  const declRad = (-23.44 * Math.PI / 180) * Math.cos((2 * Math.PI / 365) * (dayOfYear + 10));
  const utcHours = now.getUTCHours() + now.getUTCMinutes() / 60 + now.getUTCSeconds() / 3600;
  let subsolarLon = (12 - utcHours) * 15;
  while (subsolarLon > 180) subsolarLon -= 360;
  while (subsolarLon < -180) subsolarLon += 360;
  const subsolarLat = (declRad * 180) / Math.PI;

  const lonToX = (lon) => ((lon + 180) / 360) * w;
  const latToY = (lat) => ((90 - lat) / 180) * h;

  // Base sunlit ocean gradient
  const dayGrad = ctx.createLinearGradient(0, 0, 0, h);
  dayGrad.addColorStop(0, "#0c2d4d");
  dayGrad.addColorStop(0.5, "#154c79");
  dayGrad.addColorStop(1, "#0b2540");
  ctx.fillStyle = dayGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle latitude/longitude graticule
  ctx.strokeStyle = "rgba(255, 255, 255, 0.05)";
  ctx.lineWidth = 1;
  for (let lon = -150; lon <= 150; lon += 30) {
    const x = lonToX(lon);
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    const y = latToY(lat);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Draw continents
  ctx.fillStyle = "rgba(186, 230, 253, 0.16)";
  ctx.strokeStyle = "rgba(224, 242, 254, 0.25)";
  ctx.lineWidth = 1.2;
  WORLD_CONTINENTS.forEach((poly) => {
    ctx.beginPath();
    poly.forEach(([lon, lat], idx) => {
      const x = lonToX(lon);
      const y = latToY(lat);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });

  // Compute solar terminator curve across longitudes
  const terminatorPoints = [];
  const tanDecl = Math.tan(declRad);
  const safeTanDecl = Math.abs(tanDecl) < 0.0001 ? 0.0001 : tanDecl;
  for (let i = 0; i <= 180; i++) {
    const lon = -180 + i * 2;
    const hourAngleRad = ((lon - subsolarLon) * Math.PI) / 180;
    const latRad = Math.atan(-Math.cos(hourAngleRad) / safeTanDecl);
    const lat = (latRad * 180) / Math.PI;
    terminatorPoints.push([lonToX(lon), latToY(lat)]);
  }

  // Shade the night hemisphere
  const nightIsSouth = declRad >= 0;
  ctx.save();
  ctx.beginPath();
  terminatorPoints.forEach(([x, y], idx) => {
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.lineTo(w, nightIsSouth ? h : 0);
  ctx.lineTo(0, nightIsSouth ? h : 0);
  ctx.closePath();
  ctx.fillStyle = "rgba(4, 9, 24, 0.72)";
  ctx.fill();

  // Golden sunrise/sunset twilight ribbon along terminator
  ctx.beginPath();
  terminatorPoints.forEach(([x, y], idx) => {
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = "rgba(251, 146, 60, 0.42)";
  ctx.lineWidth = 18;
  ctx.filter = "blur(10px)";
  ctx.stroke();

  ctx.filter = "none";
  ctx.strokeStyle = "rgba(253, 224, 71, 0.55)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  // Glowing subsolar Sun point
  const sunX = lonToX(subsolarLon);
  const sunY = latToY(subsolarLat);
  const sunGrad = ctx.createRadialGradient(sunX, sunY, 2, sunX, sunY, 56);
  sunGrad.addColorStop(0, "rgba(254, 249, 195, 0.95)");
  sunGrad.addColorStop(0.3, "rgba(251, 191, 36, 0.42)");
  sunGrad.addColorStop(1, "rgba(251, 191, 36, 0)");
  ctx.fillStyle = sunGrad;
  ctx.beginPath();
  ctx.arc(sunX, sunY, 56, 0, Math.PI * 2);
  ctx.fill();

  // Glowing city lights on the night hemisphere
  WORLD_CITIES.forEach(({ lon, lat }) => {
    const latRad = (lat * Math.PI) / 180;
    const haRad = ((lon - subsolarLon) * Math.PI) / 180;
    const sinElev =
      Math.sin(latRad) * Math.sin(declRad) +
      Math.cos(latRad) * Math.cos(declRad) * Math.cos(haRad);
    if (sinElev < 0.04) {
      const cx = lonToX(lon);
      const cy = latToY(lat);
      const glow = ctx.createRadialGradient(cx, cy, 0.5, cx, cy, 10);
      glow.addColorStop(0, "rgba(254, 240, 138, 0.95)");
      glow.addColorStop(1, "rgba(251, 191, 36, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, 10, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

function applyBackgroundTheme(hours, minutes, now = new Date()) {
  const theme = state.bgTheme || "day-night";
  const ambientLayer = document.getElementById("ambientLayer");
  if (ambientLayer) {
    ambientLayer.classList.toggle("hidden-bg", theme !== "hex");
  }

  document.querySelectorAll("#scenicLayer .scene").forEach((sceneEl) => {
    sceneEl.classList.toggle("active", sceneEl.id === `scene-${theme}`);
  });

  if (theme !== "hex") {
    document.body.style.backgroundColor = "";
  }

  if (theme === "day-night") {
    updateDayNightScene(hours, minutes);
  } else if (theme === "world-sun") {
    document.body.classList.remove("theme-light");
    const currentMin = now.getUTCMinutes();
    if (lastWorldSunRenderMinute !== currentMin) {
      renderWorldSunMap(now);
      lastWorldSunRenderMinute = currentMin;
    }
  } else if (theme !== "hex") {
    document.body.classList.remove("theme-light");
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

  if (list.childElementCount !== state.worldClocks.length) {
    list.innerHTML = "";
    state.worldClocks.forEach((tzId) => {
      const card = document.createElement("div");
      card.className = "world-card";
      card.dataset.tz = tzId;

      const header = document.createElement("div");
      header.className = "world-card-header";

      const city = document.createElement("span");
      city.className = "world-city";
      city.textContent = getZoneCityName(tzId);

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "world-remove-btn";
      removeBtn.textContent = "×";
      removeBtn.title = `Remove ${getZoneCityName(tzId)}`;
      removeBtn.setAttribute("aria-label", `Remove ${getZoneCityName(tzId)}`);
      removeBtn.addEventListener("click", () => {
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

function populateTimezoneSelects() {
  const primarySelect = document.getElementById("primaryTzSelect");
  if (primarySelect) {
    primarySelect.innerHTML = "";
    TIMEZONES.forEach((tz) => {
      const opt = document.createElement("option");
      opt.value = tz.id;
      opt.textContent = tz.city;
      if (tz.id === state.primaryTz) opt.selected = true;
      primarySelect.appendChild(opt);
    });
  }

  const worldSelect = document.getElementById("worldTzSelect");
  if (worldSelect) {
    worldSelect.innerHTML = "";
    TIMEZONES.filter(
      (tz) => tz.id !== "local" && !state.worldClocks.includes(tz.id)
    ).forEach((tz) => {
      const opt = document.createElement("option");
      opt.value = tz.id;
      opt.textContent = `${tz.city} (${tz.id})`;
      worldSelect.appendChild(opt);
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

  // Update scenic background theme
  applyBackgroundTheme(hours, minutes, now);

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

  playChime();
  speakText(speech);

  clearInterval(chimeLoopInterval);
  chimeLoopInterval = setInterval(playChime, 3200);
}

function dismissAlert() {
  activeAlert = null;
  clearInterval(chimeLoopInterval);
  chimeLoopInterval = null;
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
  document.getElementById("intervalSelect").value = String(announceInterval);
  document.getElementById("soundscapeSelect").value = state.soundscape;
  document.getElementById("volumeSlider").value = String(state.volume);
  const bgSelect = document.getElementById("bgThemeSelect");
  if (bgSelect) bgSelect.value = state.bgTheme;

  const tzCaption = document.getElementById("primaryTzCaption");
  if (tzCaption) {
    tzCaption.textContent = getZoneCityName(state.primaryTz);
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

// Initialize everything
async function initialize() {
  initBackgroundAudio();
  initSpeechSynthesis();
  populateTimezoneSelects();
  updateToggleFormat();
  updateDisplaySettingsUI();
  updatePlayButtonUI();
  renderAlarms();
  updateTimerUI();
  updateStopwatchControls();
  renderWorldClocks(new Date());
  updateTime();
  setInterval(updateTime, 100);
}

// Event Listeners
document.addEventListener("DOMContentLoaded", initialize);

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
    lastWorldSunRenderMinute = -1;
    saveState();
    const now = new Date();
    const parts = getTimePartsInZone(now, state.primaryTz);
    applyBackgroundTheme(parts.hours, parts.minutes, now);
    updateTime();
  });
}

window.addEventListener("resize", () => {
  if (state.bgTheme === "world-sun") {
    renderWorldSunMap(new Date());
  }
});

document.getElementById("speakNow").addEventListener("click", function () {
  const parts = getTimePartsInZone(new Date(), state.primaryTz);
  announceTime(parts.hours, parts.minutes);
});

document.getElementById("intervalSelect").addEventListener("change", function (e) {
  announceInterval = parseInt(e.target.value, 10);
  state.announceInterval = announceInterval;
  lastAnnouncedMinute = null;
  saveState();
});

// Mode switching
document.querySelectorAll(".mode-btn").forEach((btn) => {
  btn.addEventListener("click", () => switchMode(btn.dataset.mode));
});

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
  state.primaryTz = e.target.value;
  lastDisplayedTime = { hours: -1, minutes: -1, seconds: -1, milliseconds: -1 };
  saveState();
  updateDisplaySettingsUI();
  updateTime();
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
