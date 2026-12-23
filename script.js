// Add padding function to Number prototype
Number.prototype.pad = function (n, str) {
  return Array(n - String(this).length + 1).join(str || "0") + this;
};

// Add padding function to String prototype
String.prototype.pad = function (n, str) {
  return Array(n - String(this).length + 1).join(str || "0") + this;
};

let showRGB = false;
let isPlaying = false;
let currentInterval = 1; // Default to 1 second
let audioContext = null;
let audioBuffer = null;
let audioSource = null;
let backgroundAudio = null;
let lastAnnouncementTime = 0;
let isMuted = false;
let announceInterval = 5; // Default to 5 minutes
let lastAnnouncedMinute = null;
let lastDisplayedTime = { hours: -1, minutes: -1, seconds: -1, milliseconds: -1 };
let preferredVoice = null;
let copyFeedbackTimeout = null;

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

// Initialize audio context
async function initAudio() {
  try {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
    const response = await fetch("beats.webm");
    const arrayBuffer = await response.arrayBuffer();
    audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
  } catch (error) {
    console.error("Error initializing audio:", error);
  }
}

// Play beep sound
function playBeep() {
  if (!audioContext || !audioBuffer || isMuted) return;

  try {
    const source = audioContext.createBufferSource();
    const gainNode = audioContext.createGain();

    source.buffer = audioBuffer;
    source.connect(gainNode);
    gainNode.connect(audioContext.destination);

    // Set volume to 20% of the background music volume
    const volume = Math.min(
      0.2,
      backgroundAudio ? backgroundAudio.volume * 0.2 : 0.2
    );
    gainNode.gain.value = volume;

    source.start(0);
  } catch (error) {
    console.error("Error playing beep:", error);
  }
}

// Update time and colors
function updateTime() {
  const now = new Date();
  const hours = now.getHours();
  const minutes = now.getMinutes();
  const seconds = now.getSeconds();
  const milliseconds = now.getMilliseconds();

  // Only update elements that have actually changed to prevent jitter
  if (lastDisplayedTime.hours !== hours) {
    document.getElementById("hours").textContent = hours.pad(2);
    lastDisplayedTime.hours = hours;
  }
  
  if (lastDisplayedTime.minutes !== minutes) {
    document.getElementById("minutes").textContent = minutes.pad(2);
    lastDisplayedTime.minutes = minutes;
  }
  
  if (lastDisplayedTime.seconds !== seconds) {
    document.getElementById("seconds").textContent = seconds.pad(2);
    lastDisplayedTime.seconds = seconds;
  }
  
  // Always update milliseconds since they change frequently
  const millisecondsElement = document.getElementById("milliseconds");
  if (millisecondsElement && lastDisplayedTime.milliseconds !== milliseconds) {
    millisecondsElement.textContent = milliseconds.pad(3);
    lastDisplayedTime.milliseconds = milliseconds;
  }

  // Calculate RGB values using the reference implementation's scaling
  const red = Math.round((255 / 23) * hours);
  const green = Math.round((255 / 59) * minutes);
  const blue = Math.round((255 / 59) * seconds);

  // Update date display
  document.getElementById("date").textContent = formatDate(now);

  // Update hex code display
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

  // Update background color
  document.body.style.backgroundColor = rgbCode;

  // Switch between light and dark foreground using relative luminance
  const luminance = (0.299 * red + 0.587 * green + 0.114 * blue) / 255;
  document.body.classList.toggle("theme-light", luminance > 0.65);

  // Announce time at exact multiples of the interval (e.g., 2:05, 2:10, ...)
  if (
    minutes % announceInterval === 0 &&
    seconds === 0 &&
    lastAnnouncedMinute !== minutes
  ) {
    announceTime(hours, minutes);
    lastAnnouncedMinute = minutes;
  }

  // Play beep sound at the specified interval
  if (
    isPlaying &&
    seconds % currentInterval === 0 &&
    seconds !== lastAnnouncementTime
  ) {
    playBeep();
    lastAnnouncementTime = seconds;
  }
}

// Format date in a nice readable format
function formatDate(date) {
  const options = {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  };
  return date.toLocaleDateString("en-US", options);
}

// Toggle between RGB and HEX display
function toggleDisplay() {
  showRGB = !showRGB;
  updateTime();
}

// Initialize background audio
function initBackgroundAudio() {
  backgroundAudio = new Audio("beats.webm");
  backgroundAudio.loop = true;
  backgroundAudio.volume = 0.02; // Start at 2% volume
}

// Attempt to start background audio
async function attemptAutoplay() {
  if (!backgroundAudio) return;

  try {
    // Try to play with user interaction
    const playPromise = backgroundAudio.play();

    if (playPromise !== undefined) {
      playPromise
        .then(() => {
          console.log("Autoplay started successfully");
        })
        .catch((error) => {
          console.log("Autoplay prevented:", error);
          // If autoplay fails, we'll wait for user interaction
        });
    }
  } catch (error) {
    console.error("Error attempting autoplay:", error);
  }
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

function announceTime(hours, minutes) {
  if (!("speechSynthesis" in window)) return;

  const timeString = `${hours.toString().padStart(2, "0")}:${minutes
    .toString()
    .padStart(2, "0")}`;
  const utterance = new SpeechSynthesisUtterance(`The time is ${timeString}`);
  const voice = preferredVoice || selectPreferredVoice();

  if (voice) {
    utterance.voice = voice;
    utterance.lang = voice.lang;
  } else {
    utterance.lang = "en-US";
  }

  utterance.rate = 1;
  utterance.pitch = 1;
  utterance.volume = 0.5; // 50% volume, not affected by volume knob

  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);
}

// Initialize everything
async function initialize() {
  initBackgroundAudio();
  attemptAutoplay();
  initSpeechSynthesis();
  updateToggleFormat();
  updateTime();
  // Use 300ms interval for millisecond updates
  setInterval(updateTime, 100);
  await initAudio();
}

// Event Listeners
document.addEventListener("DOMContentLoaded", initialize);

document.getElementById("togglePlay").addEventListener("click", function () {
  isPlaying = !isPlaying;
  this.classList.toggle("playing");
  this.classList.toggle("paused");
  this.setAttribute("aria-pressed", String(isPlaying));
  if (isPlaying) {
    playBeep();
  }
});

document.getElementById("toggleMute").addEventListener("click", function () {
  isMuted = !isMuted;
  this.classList.toggle("muted");
  this.setAttribute("aria-pressed", String(isMuted));
  if (backgroundAudio) {
    backgroundAudio.muted = isMuted;
  }
});

const speakNowButton = document.getElementById("speakNow");
if (speakNowButton) {
  speakNowButton.addEventListener("click", function () {
    const now = new Date();
    announceTime(now.getHours(), now.getMinutes());
  });
}

const hexCodeBtn = document.getElementById("hexCodeBtn");
if (hexCodeBtn) {
  hexCodeBtn.addEventListener("click", async function () {
    const colorText = document.getElementById("hexCode").textContent;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(colorText);
      }
      this.classList.add("copied");
      clearTimeout(copyFeedbackTimeout);
      copyFeedbackTimeout = setTimeout(() => {
        this.classList.remove("copied");
      }, 1500);
    } catch (error) {
      console.error("Error copying color code:", error);
    }
  });
}

document.getElementById("volumeSlider").addEventListener("input", function (e) {
  const volume = parseFloat(e.target.value);
  if (backgroundAudio) {
    backgroundAudio.volume = volume;
  }
});

document
  .getElementById("intervalSelect")
  .addEventListener("change", function (e) {
    announceInterval = parseInt(e.target.value);
    lastAnnouncedMinute = null; // Reset so it announces at the next interval
  });

// Add event listeners for the new toggle-format
const rgbToggle = document.getElementById("rgbToggle");
const hexToggle = document.getElementById("hexToggle");
const toggleFormat = document.getElementById("toggleFormat");

rgbToggle.addEventListener("click", function () {
  showRGB = true;
  updateTime();
  updateToggleFormat();
});

hexToggle.addEventListener("click", function () {
  showRGB = false;
  updateTime();
  updateToggleFormat();
});
