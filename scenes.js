// High-craft 60fps Canvas 2D dynamic backgrounds & interactive StableBar Zen Ocean controller
(() => {
  "use strict";

  const TAU = Math.PI * 2;
  const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;

  function parseHex(h) {
    return [
      parseInt(h.slice(1, 3), 16),
      parseInt(h.slice(3, 5), 16),
      parseInt(h.slice(5, 7), 16),
    ];
  }

  function mixRgb(a, b, t) {
    return [
      Math.round(lerp(a[0], b[0], t)),
      Math.round(lerp(a[1], b[1], t)),
      Math.round(lerp(a[2], b[2], t)),
    ];
  }

  function rgbStr(c, alpha = 1) {
    return alpha >= 0.999
      ? `rgb(${c[0]},${c[1]},${c[2]})`
      : `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;
  }

  function hexLuminance(hexColor) {
    if (!hexColor || hexColor.length < 7) return 0;
    const [r, g, b] = parseHex(hexColor).map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  // Deterministic pseudo-random helper
  function seededRandom(seed) {
    let s = seed >>> 0 || 1;
    return () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Shared location metadata (lat, lon, display name)
  const TIMEZONE_COORDS = {
    UTC: { lat: 51.48, lon: 0.0, city: "UTC / Greenwich" },
    "America/New_York": { lat: 40.71, lon: -74.01, city: "New York" },
    "America/Chicago": { lat: 41.88, lon: -87.63, city: "Chicago" },
    "America/Los_Angeles": { lat: 34.05, lon: -118.24, city: "Los Angeles" },
    "America/Toronto": { lat: 43.65, lon: -79.38, city: "Toronto" },
    "America/Sao_Paulo": { lat: -23.55, lon: -46.63, city: "São Paulo" },
    "Europe/London": { lat: 51.51, lon: -0.13, city: "London" },
    "Europe/Paris": { lat: 48.86, lon: 2.35, city: "Paris" },
    "Europe/Berlin": { lat: 52.52, lon: 13.41, city: "Berlin" },
    "Asia/Dubai": { lat: 25.2, lon: 55.27, city: "Dubai" },
    "Asia/Kolkata": { lat: 19.08, lon: 72.88, city: "Mumbai" },
    "Asia/Singapore": { lat: 1.35, lon: 103.82, city: "Singapore" },
    "Asia/Hong_Kong": { lat: 22.32, lon: 114.17, city: "Hong Kong" },
    "Asia/Tokyo": { lat: 35.68, lon: 139.69, city: "Tokyo" },
    "Asia/Seoul": { lat: 37.57, lon: 126.98, city: "Seoul" },
    "Australia/Sydney": { lat: -33.87, lon: 151.21, city: "Sydney" },
    "Pacific/Auckland": { lat: -36.85, lon: 174.76, city: "Auckland" },
  };

  function getCoordsForTimezone(tzId) {
    if (tzId && tzId !== "local" && TIMEZONE_COORDS[tzId]) {
      return TIMEZONE_COORDS[tzId];
    }
    try {
      const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (resolved && TIMEZONE_COORDS[resolved]) {
        return TIMEZONE_COORDS[resolved];
      }
      // Estimate longitude from timezone offset if city not in table
      const offsetHours = -new Date().getTimezoneOffset() / 60;
      return {
        lat: 38,
        lon: clamp(offsetHours * 15, -180, 180),
        city: resolved ? resolved.split("/").pop().replace(/_/g, " ") : "Local",
      };
    } catch {
      return { lat: 40.71, lon: -74.01, city: "Local" };
    }
  }

  // Smooth pointer state for parallax across scenes
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  window.addEventListener(
    "pointermove",
    (e) => {
      pointer.tx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      pointer.ty = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
    },
    { passive: true }
  );

  function resizeCanvas(canvas) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    const pw = Math.floor(w * dpr);
    const ph = Math.floor(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    return { w, h, dpr };
  }

  /* =========================================================================
   * 1. DAY & NIGHT HORIZON — Realistic 60fps Atmospheric Canvas Painting
   * ========================================================================= */
  const SKY_KEYFRAMES = [
    { h: 0.0, top: "#040814", mid: "#0b152a", bot: "#172742", m1: "#111f36", m2: "#0a1426", m3: "#060c18", water: "#070f1e", light: 0 },
    { h: 4.5, top: "#0a1026", mid: "#1c2246", bot: "#42335c", m1: "#252447", m2: "#161936", m3: "#0b0e20", water: "#101730", light: 0 },
    { h: 6.0, top: "#1e2a55", mid: "#8b4b70", bot: "#f7a278", m1: "#583c5e", m2: "#332544", m3: "#181428", water: "#362845", light: 0.25 },
    { h: 8.0, top: "#1d6fa5", mid: "#63b3df", bot: "#fde2b8", m1: "#5a89ae", m2: "#356082", m3: "#1b3952", water: "#2a5d84", light: 0.85 },
    { h: 12.5, top: "#0f63a8", mid: "#4ca6df", bot: "#c2e7fa", m1: "#4d89b3", m2: "#2c6389", m3: "#163b54", water: "#1c6ea4", light: 1.0 },
    { h: 16.5, top: "#195a96", mid: "#6099c4", bot: "#f8d49d", m1: "#567596", m2: "#334d6e", m3: "#1a2d45", water: "#2c5377", light: 0.72 },
    { h: 18.2, top: "#1b1d45", mid: "#a63d61", bot: "#f89865", m1: "#592b4e", m2: "#321a38", m3: "#160d22", water: "#3a1e3e", light: 0.15 },
    { h: 20.0, top: "#0b1026", mid: "#1f2252", bot: "#4b386e", m1: "#221f45", m2: "#131430", m3: "#090a1b", water: "#11142d", light: 0 },
    { h: 24.0, top: "#040814", mid: "#0b152a", bot: "#172742", m1: "#111f36", m2: "#0a1426", m3: "#060c18", water: "#070f1e", light: 0 },
  ].map((k) => ({
    ...k,
    top: parseHex(k.top),
    mid: parseHex(k.mid),
    bot: parseHex(k.bot),
    m1: parseHex(k.m1),
    m2: parseHex(k.m2),
    m3: parseHex(k.m3),
    water: parseHex(k.water),
  }));

  function sampleSkyPalette(hourFloat) {
    const h = ((hourFloat % 24) + 24) % 24;
    let i = 0;
    while (i < SKY_KEYFRAMES.length - 2 && h > SKY_KEYFRAMES[i + 1].h) i++;
    const a = SKY_KEYFRAMES[i];
    const b = SKY_KEYFRAMES[i + 1];
    const t = clamp((h - a.h) / Math.max(0.001, b.h - a.h));
    const s = t * t * (3 - 2 * t);
    return {
      top: mixRgb(a.top, b.top, s),
      mid: mixRgb(a.mid, b.mid, s),
      bot: mixRgb(a.bot, b.bot, s),
      m1: mixRgb(a.m1, b.m1, s),
      m2: mixRgb(a.m2, b.m2, s),
      m3: mixRgb(a.m3, b.m3, s),
      water: mixRgb(a.water, b.water, s),
      light: lerp(a.light, b.light, s),
    };
  }

  class DayNightRenderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      const r = seededRandom(42);

      // Stars
      this.stars = Array.from({ length: 140 }, () => ({
        x: r(),
        y: r() * 0.62,
        size: 0.6 + r() * 1.6,
        phase: r() * TAU,
        speed: 0.8 + r() * 2.2,
      }));

      // Volumetric multi-puff clouds
      this.clouds = Array.from({ length: 9 }, (_, i) => ({
        x: r() * 1.3 - 0.15,
        y: 0.11 + (i % 4) * 0.085 + r() * 0.04,
        scale: 0.65 + r() * 0.85,
        speed: (0.003 + r() * 0.005) * (i % 2 === 0 ? 1 : 0.7),
        layer: i % 2,
        puffs: Array.from({ length: 5 }, (_, p) => ({
          dx: (p - 2) * 34 + (r() - 0.5) * 14,
          dy: Math.abs(p - 2) * 6 + (r() - 0.5) * 8,
          rx: 42 + r() * 26 - Math.abs(p - 2) * 7,
          ry: 18 + r() * 10 - Math.abs(p - 2) * 2.5,
        })),
      }));

      // Distant gliding birds
      this.birds = Array.from({ length: 7 }, (_, i) => ({
        x: r(),
        y: 0.24 + r() * 0.24,
        speed: 0.012 + r() * 0.01,
        wingPhase: r() * TAU,
        wingSpeed: 5.5 + r() * 2.5,
        size: 5 + (i % 3) * 2.2,
      }));

      // Dusk / Night fireflies near pine treeline
      this.fireflies = Array.from({ length: 24 }, () => ({
        x: r(),
        y: 0.74 + r() * 0.18,
        phase: r() * TAU,
        vx: (r() - 0.5) * 0.008,
        vy: (r() - 0.5) * 0.004,
      }));

      // Procedural mountain ridge profiles (multi-octave harmonic heights)
      this.ridges = [
        this.buildRidge(101, 140, 0.24, 0.085),
        this.buildRidge(202, 140, 0.18, 0.068),
        this.buildRidge(303, 140, 0.12, 0.042),
      ];

      // Shoreline pine silhouettes
      this.pines = Array.from({ length: 42 }, (_, i) => {
        const edgeCluster = i < 21 ? r() * 0.34 : 0.66 + r() * 0.34;
        return {
          x: edgeCluster,
          h: 34 + r() * 58,
          w: 14 + r() * 18,
          tiers: 3 + Math.floor(r() * 3),
        };
      });

      this.meteor = null;
      this.nextMeteor = 5;
    }

    buildRidge(seed, count, baseAmp, detailAmp) {
      const r = seededRandom(seed);
      const phases = Array.from({ length: 7 }, () => r() * TAU);
      const pts = [];
      for (let i = 0; i <= count; i++) {
        const u = i / count;
        let y =
          Math.sin(u * TAU * 1.4 + phases[0]) * baseAmp * 0.55 +
          Math.sin(u * TAU * 3.1 + phases[1]) * baseAmp * 0.3 +
          Math.sin(u * TAU * 6.7 + phases[2]) * detailAmp * 0.65 +
          Math.sin(u * TAU * 13.5 + phases[3]) * detailAmp * 0.35 +
          Math.sin(u * TAU * 27.0 + phases[4]) * detailAmp * 0.14;
        pts.push(y);
      }
      return pts;
    }

    draw(t, dt, info) {
      const { w, h, dpr } = resizeCanvas(this.canvas);
      const ctx = this.ctx;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const hourFloat = info.hours + info.minutes / 60 + info.seconds / 3600;
      const pal = sampleSkyPalette(hourFloat);
      const nightFactor = clamp(1 - pal.light * 1.6);
      const horizonY = h * 0.72;
      const px = pointer.x * 16;
      const py = pointer.y * 8;

      // 1. Atmospheric Sky Gradient
      const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
      skyGrad.addColorStop(0, rgbStr(pal.top));
      skyGrad.addColorStop(0.56, rgbStr(pal.mid));
      skyGrad.addColorStop(1, rgbStr(pal.bot));
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, w, horizonY + 2);

      // 2. Stars & Occasional Shooting Star (Night / Dawn / Dusk)
      if (nightFactor > 0.04) {
        for (const s of this.stars) {
          const twinkle = 0.45 + 0.55 * Math.sin(t * s.speed + s.phase);
          const alpha = nightFactor * twinkle * (1 - s.y / 0.75);
          if (alpha <= 0.01) continue;
          ctx.fillStyle = `rgba(240, 248, 255, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(s.x * w + px * 0.15, s.y * h + py * 0.15, s.size, 0, TAU);
          ctx.fill();
        }

        // Occasional shooting star
        this.nextMeteor -= dt;
        if (this.nextMeteor <= 0 && !this.meteor) {
          this.meteor = {
            x: (0.25 + Math.random() * 0.65) * w,
            y: (0.06 + Math.random() * 0.25) * h,
            vx: -380 - Math.random() * 220,
            vy: 150 + Math.random() * 110,
            age: 0,
            life: 0.75,
          };
          this.nextMeteor = 7 + Math.random() * 10;
        }
        if (this.meteor) {
          const m = this.meteor;
          m.age += dt;
          m.x += m.vx * dt;
          m.y += m.vy * dt;
          const fade = Math.sin((m.age / m.life) * Math.PI) * nightFactor;
          if (m.age >= m.life) {
            this.meteor = null;
          } else {
            const grad = ctx.createLinearGradient(
              m.x,
              m.y,
              m.x - m.vx * 0.22,
              m.y - m.vy * 0.22
            );
            grad.addColorStop(0, `rgba(255,255,255,${fade})`);
            grad.addColorStop(1, "rgba(255,255,255,0)");
            ctx.strokeStyle = grad;
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.moveTo(m.x, m.y);
            ctx.lineTo(m.x - m.vx * 0.22, m.y - m.vy * 0.22);
            ctx.stroke();
          }
        }
      }

      // 3. Sun or Realistic Textured Moon
      let celestialX = w * 0.5;
      let celestialColor = [255, 240, 195];
      let celestialGlowAlpha = 0;

      if (hourFloat >= 5.2 && hourFloat <= 18.8) {
        const sunT = clamp((hourFloat - 5.5) / 13.0);
        const sx = w * (0.1 + sunT * 0.8) + px * 0.25;
        const sy = horizonY - Math.sin(sunT * Math.PI) * (h * 0.54) + py * 0.25;
        celestialX = sx;
        celestialGlowAlpha = Math.sin(sunT * Math.PI);
        const isGolden = sunT < 0.2 || sunT > 0.8;
        celestialColor = isGolden ? [255, 192, 128] : [255, 250, 224];

        // Multi-layer atmospheric corona
        const outer = ctx.createRadialGradient(sx, sy, 8, sx, sy, 180);
        outer.addColorStop(0, `rgba(${celestialColor[0]},${celestialColor[1]},${celestialColor[2]},0.65)`);
        outer.addColorStop(0.35, `rgba(${celestialColor[0]},${celestialColor[1]},${celestialColor[2]},0.2)`);
        outer.addColorStop(1, "rgba(255,220,160,0)");
        ctx.fillStyle = outer;
        ctx.beginPath();
        ctx.arc(sx, sy, 180, 0, TAU);
        ctx.fill();

        const disc = ctx.createRadialGradient(sx, sy, 2, sx, sy, 32);
        disc.addColorStop(0, "#ffffff");
        disc.addColorStop(0.75, rgbStr(celestialColor, 0.96));
        disc.addColorStop(1, rgbStr(celestialColor, 0));
        ctx.fillStyle = disc;
        ctx.beginPath();
        ctx.arc(sx, sy, 32, 0, TAU);
        ctx.fill();
      } else {
        const nightH = hourFloat >= 18.8 ? hourFloat - 18.8 : hourFloat + 5.2;
        const moonT = clamp(nightH / 10.4);
        const mx = w * (0.15 + moonT * 0.7) + px * 0.25;
        const my = horizonY - Math.sin(moonT * Math.PI) * (h * 0.5) + py * 0.25;
        celestialX = mx;
        celestialColor = [215, 232, 255];
        celestialGlowAlpha = 0.7 * Math.sin(moonT * Math.PI);

        // Cool lunar halo
        const halo = ctx.createRadialGradient(mx, my, 18, mx, my, 130);
        halo.addColorStop(0, "rgba(210, 232, 255, 0.35)");
        halo.addColorStop(0.5, "rgba(147, 197, 253, 0.1)");
        halo.addColorStop(1, "rgba(147, 197, 253, 0)");
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(mx, my, 130, 0, TAU);
        ctx.fill();

        // Moon disc with subtle lunar maria shading
        ctx.save();
        ctx.beginPath();
        ctx.arc(mx, my, 27, 0, TAU);
        ctx.clip();
        const mGrad = ctx.createRadialGradient(mx - 8, my - 8, 4, mx, my, 30);
        mGrad.addColorStop(0, "#f8fafc");
        mGrad.addColorStop(0.7, "#cbd5e1");
        mGrad.addColorStop(1, "#94a3b8");
        ctx.fillStyle = mGrad;
        ctx.fillRect(mx - 30, my - 30, 60, 60);

        // Subtle craters / maria
        ctx.fillStyle = "rgba(100, 116, 139, 0.24)";
        [
          [-7, -5, 8],
          [6, -9, 5],
          [8, 6, 7],
          [-5, 9, 5.5],
          [1, 1, 4],
        ].forEach(([dx, dy, rad]) => {
          ctx.beginPath();
          ctx.arc(mx + dx, my + dy, rad, 0, TAU);
          ctx.fill();
        });
        ctx.restore();
      }

      // 4. Drifting Volumetric Clouds
      const cloudBase = mixRgb([55, 68, 102], [255, 252, 248], clamp(pal.light + 0.15));
      const cloudHighlight = mixRgb(pal.bot, [255, 255, 255], 0.45);
      for (const cl of this.clouds) {
        cl.x += cl.speed * dt;
        if (cl.x > 1.25) cl.x = -0.25;
        const cx = cl.x * w + px * (cl.layer === 0 ? 0.35 : 0.6);
        const cy = cl.y * h + py * 0.25;

        for (const p of cl.puffs) {
          const rx = p.rx * cl.scale;
          const ry = p.ry * cl.scale;
          const gx = cx + p.dx * cl.scale;
          const gy = cy + p.dy * cl.scale;
          const g = ctx.createRadialGradient(gx, gy - ry * 0.35, ry * 0.15, gx, gy, rx);
          const alpha = cl.layer === 0 ? 0.22 + pal.light * 0.22 : 0.16 + pal.light * 0.18;
          g.addColorStop(0, rgbStr(cloudHighlight, alpha));
          g.addColorStop(0.55, rgbStr(cloudBase, alpha * 0.65));
          g.addColorStop(1, rgbStr(cloudBase, 0));
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.ellipse(gx, gy, rx, ry, 0, 0, TAU);
          ctx.fill();
        }
      }

      // 5. Distant Gliding Birds (Day & Golden Hour)
      if (pal.light > 0.18) {
        const birdAlpha = clamp((pal.light - 0.15) * 0.65, 0, 0.55);
        ctx.strokeStyle = rgbStr(pal.m3, birdAlpha);
        ctx.lineWidth = 1.4;
        ctx.lineCap = "round";
        for (const b of this.birds) {
          b.x += b.speed * dt;
          if (b.x > 1.08) b.x = -0.08;
          const bx = b.x * w;
          const by = b.y * h + Math.sin(t * 1.4 + b.wingPhase) * 6;
          const flap = Math.sin(t * b.wingSpeed + b.wingPhase) * b.size * 0.55;
          ctx.beginPath();
          ctx.moveTo(bx - b.size, by + flap);
          ctx.quadraticCurveTo(bx - b.size * 0.4, by - b.size * 0.45, bx, by);
          ctx.quadraticCurveTo(bx + b.size * 0.4, by - b.size * 0.45, bx + b.size, by + flap);
          ctx.stroke();
        }
      }

      // 6. Layered Procedural Mountains with Atmospheric Perspective
      const drawMountainLayer = (ridge, baseY, color, parallaxMult, mistAlpha) => {
        ctx.beginPath();
        const step = w / (ridge.length - 1);
        ctx.moveTo(-40, horizonY + 10);
        for (let i = 0; i < ridge.length; i++) {
          const x = i * step + px * parallaxMult;
          const y = baseY - ridge[i] * h * 0.55 + py * parallaxMult * 0.4;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w + 40, horizonY + 10);
        ctx.closePath();

        const mGrad = ctx.createLinearGradient(0, baseY - h * 0.18, 0, horizonY);
        mGrad.addColorStop(0, rgbStr(mixRgb(color, pal.bot, mistAlpha * 0.35)));
        mGrad.addColorStop(1, rgbStr(mixRgb(color, pal.bot, mistAlpha)));
        ctx.fillStyle = mGrad;
        ctx.fill();
      };

      drawMountainLayer(this.ridges[0], horizonY - h * 0.08, pal.m1, 0.45, 0.48);
      drawMountainLayer(this.ridges[1], horizonY - h * 0.03, pal.m2, 0.75, 0.25);
      drawMountainLayer(this.ridges[2], horizonY + h * 0.015, pal.m3, 1.0, 0.08);

      // 7. Animated Shimmering Lake Surface
      const waterGrad = ctx.createLinearGradient(0, horizonY, 0, h);
      waterGrad.addColorStop(0, rgbStr(mixRgb(pal.bot, pal.water, 0.55)));
      waterGrad.addColorStop(0.35, rgbStr(pal.water));
      waterGrad.addColorStop(1, rgbStr(mixRgb(pal.water, [4, 8, 18], 0.55)));
      ctx.fillStyle = waterGrad;
      ctx.fillRect(0, horizonY, w, h - horizonY);

      // Animated Sun/Moon reflection shimmer ripples across water
      if (celestialGlowAlpha > 0.05) {
        const rippleRows = 26;
        for (let i = 0; i < rippleRows; i++) {
          const frac = i / rippleRows;
          const ry = horizonY + 4 + frac * frac * (h - horizonY - 6);
          const halfW = (18 + frac * 110) * (0.65 + 0.35 * Math.sin(t * 1.9 + i * 1.3));
          const drift = Math.sin(t * 2.2 + i * 0.9) * (6 + frac * 16);
          const alpha = (1 - frac * 0.75) * celestialGlowAlpha * 0.45;
          ctx.fillStyle = rgbStr(celestialColor, alpha);
          ctx.fillRect(celestialX - halfW + drift, ry, halfW * 2, 1.5 + frac * 2.4);
        }
      }

      // Gentle ambient horizontal water glint lines
      ctx.fillStyle = `rgba(255,255,255,${0.05 + pal.light * 0.06})`;
      for (let i = 0; i < 18; i++) {
        const frac = (i + 0.5) / 18;
        const ry = horizonY + 8 + frac * (h - horizonY - 12);
        const rx = ((i * 197 + t * (14 + (i % 4) * 5)) % (w + 160)) - 80;
        ctx.fillRect(rx, ry, 36 + (i % 5) * 18, 1.2);
      }

      // 8. Foreground Pine Forest Shoreline Silhouettes
      ctx.fillStyle = rgbStr(mixRgb(pal.m3, [4, 7, 14], 0.65));
      for (const p of this.pines) {
        const baseX = p.x * w + px * 1.35;
        const baseY = horizonY + h * 0.04 + (p.x < 0.5 ? (0.35 - p.x) * 65 : (p.x - 0.65) * 65);
        for (let tier = 0; tier < p.tiers; tier++) {
          const tf = tier / p.tiers;
          const tw = p.w * (1 - tf * 0.55);
          const ty = baseY - p.h * tf * 0.62;
          const tipY = ty - p.h * (0.45 - tf * 0.05);
          ctx.beginPath();
          ctx.moveTo(baseX, tipY);
          ctx.lineTo(baseX - tw, ty);
          ctx.lineTo(baseX + tw, ty);
          ctx.closePath();
          ctx.fill();
        }
      }

      // 9. Gentle Fireflies at Dusk & Night
      if (nightFactor > 0.25) {
        for (const f of this.fireflies) {
          f.x += f.vx * dt;
          f.y += Math.sin(t * 1.3 + f.phase) * 0.004 * dt;
          if (f.x < 0) f.x = 1;
          if (f.x > 1) f.x = 0;
          const pulse = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(t * 2.4 + f.phase), 2);
          const fx = f.x * w + px * 1.2;
          const fy = f.y * h;
          const glow = ctx.createRadialGradient(fx, fy, 0.5, fx, fy, 8);
          glow.addColorStop(0, `rgba(253, 224, 71, ${(pulse * nightFactor * 0.85).toFixed(3)})`);
          glow.addColorStop(1, "rgba(253, 224, 71, 0)");
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(fx, fy, 8, 0, TAU);
          ctx.fill();
        }
      }

      return { isLightTheme: pal.light > 0.62 };
    }
  }

  /* =========================================================================
   * 2. WORLD SUNRISE & SUNSET — Accurate Natural Earth 110m + Moving Satellites & Clouds
   * ========================================================================= */
  const WORLD_CITIES_DETAILED = [
    { name: "New York", lon: -74.01, lat: 40.71 },
    { name: "Los Angeles", lon: -118.24, lat: 34.05 },
    { name: "Chicago", lon: -87.63, lat: 41.88 },
    { name: "Toronto", lon: -79.38, lat: 43.65 },
    { name: "Mexico City", lon: -99.13, lat: 19.43 },
    { name: "São Paulo", lon: -46.63, lat: -23.55 },
    { name: "Buenos Aires", lon: -58.38, lat: -34.6 },
    { name: "London", lon: -0.13, lat: 51.51 },
    { name: "Paris", lon: 2.35, lat: 48.86 },
    { name: "Berlin", lon: 13.41, lat: 52.52 },
    { name: "Madrid", lon: -3.7, lat: 40.42 },
    { name: "Rome", lon: 12.5, lat: 41.9 },
    { name: "Istanbul", lon: 28.98, lat: 41.01 },
    { name: "Cairo", lon: 31.24, lat: 30.04 },
    { name: "Lagos", lon: 3.38, lat: 6.52 },
    { name: "Johannesburg", lon: 28.05, lat: -26.2 },
    { name: "Moscow", lon: 37.62, lat: 55.75 },
    { name: "Dubai", lon: 55.27, lat: 25.2 },
    { name: "Mumbai", lon: 72.88, lat: 19.08 },
    { name: "Delhi", lon: 77.21, lat: 28.61 },
    { name: "Bangkok", lon: 100.5, lat: 13.76 },
    { name: "Singapore", lon: 103.82, lat: 1.35 },
    { name: "Hong Kong", lon: 114.17, lat: 22.32 },
    { name: "Beijing", lon: 116.41, lat: 39.9 },
    { name: "Seoul", lon: 126.98, lat: 37.57 },
    { name: "Tokyo", lon: 139.69, lat: 35.68 },
    { name: "Sydney", lon: 151.21, lat: -33.87 },
    { name: "Auckland", lon: 174.76, lat: -36.85 },
  ];

  class WorldSunRenderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      const r = seededRandom(77);
      this.cloudWisps = Array.from({ length: 18 }, () => ({
        lon: -180 + r() * 360,
        lat: -58 + r() * 116,
        rx: 28 + r() * 58,
        ry: 8 + r() * 18,
        speed: 1.2 + r() * 2.4, // deg/sec
        alpha: 0.04 + r() * 0.06,
      }));
      this.satPhase = r() * TAU;
    }

    draw(t, dt, info) {
      const { w, h, dpr } = resizeCanvas(this.canvas);
      const ctx = this.ctx;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const now = info.now || new Date();
      const startOfYear = Date.UTC(now.getUTCFullYear(), 0, 0);
      const dayOfYear = Math.floor((now.getTime() - startOfYear) / 86400000);
      const declRad =
        ((-23.44 * Math.PI) / 180) *
        Math.cos(((2 * Math.PI) / 365) * (dayOfYear + 10));
      const utcHours =
        now.getUTCHours() + now.getUTCMinutes() / 60 + now.getUTCSeconds() / 3600;
      let subsolarLon = (12 - utcHours) * 15;
      while (subsolarLon > 180) subsolarLon -= 360;
      while (subsolarLon < -180) subsolarLon += 360;
      const subsolarLat = (declRad * 180) / Math.PI;

      // Keep the map's true 2:1 shape: scale it to cover the viewport, centre it on the
      // selected location, and wrap it horizontally so no edge ever shows.
      const mapW = Math.max(w, h * 2);
      const mapH = mapW / 2;
      const coords = getCoordsForTimezone(info.primaryTz);
      const lonToX = (lon) => ((lon + 180) / 360) * mapW;
      const latToY = (lat) => ((90 - lat) / 180) * mapH;
      const offsetY = clamp(h / 2 - latToY(coords.lat), h - mapH, 0);
      const centredX = w / 2 - lonToX(coords.lon);
      const offsetX = (((centredX % mapW) + mapW) % mapW) - mapW;

      // 1. Deep Oceanic Bathymetry Gradient
      const oceanGrad = ctx.createLinearGradient(0, 0, 0, h);
      oceanGrad.addColorStop(0, "#071b33");
      oceanGrad.addColorStop(0.5, "#0f3a63");
      oceanGrad.addColorStop(1, "#07192f");
      ctx.fillStyle = oceanGrad;
      ctx.fillRect(0, 0, w, h);

      for (const c of this.cloudWisps) {
        c.lon += c.speed * dt;
        if (c.lon > 195) c.lon = -195;
      }

      for (let copyX = offsetX; copyX < w; copyX += mapW) {
        ctx.save();
        ctx.translate(copyX, offsetY);
        this.drawWorld(ctx, t, { mapW, mapH, lonToX, latToY, declRad, subsolarLon, subsolarLat });
        ctx.restore();
      }

      // 8. Active Primary Timezone Location Pulse Beacon + City Tag (viewport space)
      let locX = offsetX + lonToX(coords.lon);
      if (locX < 0) locX += mapW;
      const locY = offsetY + latToY(coords.lat);
      const ringProgress = (t * 0.55) % 1;
      ctx.strokeStyle = `rgba(56, 189, 248, ${(1 - ringProgress) * 0.85})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(locX, locY, 4 + ringProgress * 22, 0, TAU);
      ctx.stroke();

      ctx.fillStyle = "#38bdf8";
      ctx.beginPath();
      ctx.arc(locX, locY, 3.6, 0, TAU);
      ctx.fill();

      ctx.save();
      ctx.font = "600 10px 'Inter', sans-serif";
      const labelText = coords.city.toUpperCase();
      const labelW = ctx.measureText(labelText).width;
      const lx = locX + 10 + labelW > w - 12 ? locX - labelW - 14 : locX + 10;
      const ly = Math.max(18, Math.min(h - 16, locY + 3));
      ctx.fillStyle = "rgba(8, 15, 32, 0.58)";
      ctx.beginPath();
      ctx.roundRect(lx - 5, ly - 10, labelW + 10, 15, 7);
      ctx.fill();
      ctx.fillStyle = "rgba(224, 242, 254, 0.9)";
      ctx.fillText(labelText, lx, ly);
      ctx.restore();

      return { isLightTheme: false };
    }

    /** Land outlines as one cached path per map size (Natural Earth 110m). */
    getLandPath(mapW, lonToX, latToY) {
      if (this.landPath && this.landPathW === mapW) return this.landPath;
      const path = new Path2D();
      for (const ring of window.WORLD_LAND_POLYGONS || []) {
        for (let i = 0; i < ring.length; i++) {
          const x = lonToX(ring[i][0]);
          const y = latToY(ring[i][1]);
          if (i === 0) path.moveTo(x, y);
          else path.lineTo(x, y);
        }
        path.closePath();
      }
      this.landPath = path;
      this.landPathW = mapW;
      return path;
    }

    /** One full copy of the world, drawn in map space (0..mapW × 0..mapH). */
    drawWorld(ctx, t, { mapW, mapH, lonToX, latToY, declRad, subsolarLon, subsolarLat }) {
      const w = mapW;
      const h = mapH;

      // Subtle latitude / longitude graticule
      ctx.strokeStyle = "rgba(186, 230, 253, 0.06)";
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

      // 2. Accurate Natural Earth 110m Landmasses
      const landPath = this.getLandPath(mapW, lonToX, latToY);
      ctx.fillStyle = "rgba(148, 210, 189, 0.24)";
      ctx.strokeStyle = "rgba(186, 230, 253, 0.42)";
      ctx.lineWidth = 0.9;
      ctx.lineJoin = "round";
      ctx.fill(landPath);
      ctx.stroke(landPath);

      // 3. Drifting Atmospheric Weather / Cloud Wisps
      for (const c of this.cloudWisps) {
        const cx = lonToX(c.lon);
        const cy = latToY(c.lat);
        const cg = ctx.createRadialGradient(cx, cy, 2, cx, cy, c.rx);
        cg.addColorStop(0, `rgba(255, 255, 255, ${c.alpha})`);
        cg.addColorStop(1, "rgba(255, 255, 255, 0)");
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.ellipse(cx, cy, c.rx, c.ry, 0, 0, TAU);
        ctx.fill();
      }

      // 4. Solar Terminator Curve & Night Hemisphere Shadow
      const tanDecl = Math.tan(declRad);
      const safeTanDecl = Math.abs(tanDecl) < 0.0005 ? 0.0005 : tanDecl;
      const terminatorPts = [];
      for (let i = 0; i <= 180; i++) {
        const lon = -180 + i * 2;
        const ha = ((lon - subsolarLon) * Math.PI) / 180;
        const lat = (Math.atan(-Math.cos(ha) / safeTanDecl) * 180) / Math.PI;
        terminatorPts.push([lonToX(lon), latToY(lat)]);
      }

      const nightIsSouth = declRad >= 0;
      ctx.save();
      ctx.beginPath();
      terminatorPts.forEach(([x, y], idx) => {
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.lineTo(w, nightIsSouth ? h : 0);
      ctx.lineTo(0, nightIsSouth ? h : 0);
      ctx.closePath();
      ctx.fillStyle = "rgba(3, 8, 22, 0.72)";
      ctx.fill();

      // Atmospheric sunrise/sunset multi-band twilight scatter along terminator
      const drawTerminatorStroke = (color, width) => {
        ctx.beginPath();
        terminatorPts.forEach(([x, y], idx) => {
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.stroke();
      };

      drawTerminatorStroke("rgba(124, 58, 237, 0.16)", 34);
      drawTerminatorStroke("rgba(249, 115, 22, 0.28)", 16);
      drawTerminatorStroke("rgba(253, 224, 71, 0.48)", 3);
      ctx.restore();

      // 5. Subsolar Sun Marker
      const sunX = lonToX(subsolarLon);
      const sunY = latToY(subsolarLat);
      const sunGlow = ctx.createRadialGradient(sunX, sunY, 3, sunX, sunY, 72);
      sunGlow.addColorStop(0, "rgba(254, 249, 195, 0.96)");
      sunGlow.addColorStop(0.22, "rgba(251, 191, 36, 0.45)");
      sunGlow.addColorStop(1, "rgba(251, 191, 36, 0)");
      ctx.fillStyle = sunGlow;
      ctx.beginPath();
      ctx.arc(sunX, sunY, 72, 0, TAU);
      ctx.fill();

      // 6. Animated Orbiting ISS-style Satellite Arc
      const orbitLon = (((t * 7.5 + this.satPhase * 57) % 360) + 360) % 360 - 180;
      const orbitLat = Math.sin(((orbitLon + 60) * Math.PI) / 180) * 51.6;
      const sx = lonToX(orbitLon);
      const sy = latToY(orbitLat);
      ctx.strokeStyle = "rgba(125, 211, 252, 0.22)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let k = 0; k <= 24; k++) {
        const backLon = orbitLon - k * 1.4;
        if (backLon < -180) break;
        const backLat = Math.sin(((backLon + 60) * Math.PI) / 180) * 51.6;
        const bx = lonToX(backLon);
        const by = latToY(backLat);
        if (k === 0) ctx.moveTo(bx, by);
        else ctx.lineTo(bx, by);
      }
      ctx.stroke();

      ctx.fillStyle = "#e0f2fe";
      ctx.beginPath();
      ctx.arc(sx, sy, 2.4, 0, TAU);
      ctx.fill();

      // 7. Twinkling City Lights on the Night Side
      WORLD_CITIES_DETAILED.forEach(({ lon, lat }, idx) => {
        const latRad = (lat * Math.PI) / 180;
        const haRad = ((lon - subsolarLon) * Math.PI) / 180;
        const sinElev =
          Math.sin(latRad) * Math.sin(declRad) +
          Math.cos(latRad) * Math.cos(declRad) * Math.cos(haRad);
        if (sinElev < 0.05) {
          const cx = lonToX(lon);
          const cy = latToY(lat);
          const pulse = 0.72 + 0.28 * Math.sin(t * 2.1 + idx * 1.7);
          const glow = ctx.createRadialGradient(cx, cy, 0.5, cx, cy, 9);
          glow.addColorStop(0, `rgba(254, 240, 138, ${0.9 * pulse})`);
          glow.addColorStop(0.5, `rgba(251, 146, 60, ${0.32 * pulse})`);
          glow.addColorStop(1, "rgba(251, 146, 60, 0)");
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(cx, cy, 9, 0, TAU);
          ctx.fill();
        }
      });
    }
  }

  /* =========================================================================
   * 3. AURORA — Location-Aware (Latitude/Hemisphere/Local Time) 60fps Curtains
   * ========================================================================= */
  class AuroraRenderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      const r = seededRandom(314);
      this.stars = Array.from({ length: 160 }, () => ({
        x: r(),
        y: r() * 0.68,
        size: 0.5 + r() * 1.6,
        phase: r() * TAU,
        speed: 0.7 + r() * 2.0,
      }));
      this.snow = Array.from({ length: 48 }, () => ({
        x: r(),
        y: r(),
        r: 0.8 + r() * 1.8,
        vy: 0.015 + r() * 0.025,
        vx: -0.006 + r() * 0.014,
        phase: r() * TAU,
      }));
    }

    draw(t, dt, info) {
      const { w, h, dpr } = resizeCanvas(this.canvas);
      const ctx = this.ctx;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const coords = getCoordsForTimezone(info.primaryTz);
      const absLat = Math.abs(coords.lat);
      const isSouth = coords.lat < 0;
      const hourFloat = info.hours + info.minutes / 60;
      // Local twilight/night modulation based on selected timezone hour
      const distFromMidnight = Math.min(hourFloat, 24 - hourFloat);
      const isDaytime = hourFloat >= 8 && hourFloat <= 16.5;
      const twilightMix = isDaytime ? 0.35 : clamp(1 - distFromMidnight / 9, 0.1, 1);
      // Higher geomagnetic latitude = taller, richer curtains
      const latBoost = clamp((absLat - 10) / 45, 0.35, 1.15);

      const horizonY = h * 0.76;
      const px = pointer.x * 18;
      const py = pointer.y * 8;

      // 1. Location-reactive Sky Gradient (Borealis emerald-indigo vs Australis rose-midnight)
      const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
      if (isSouth) {
        sky.addColorStop(0, isDaytime ? "#131c3d" : "#050714");
        sky.addColorStop(0.58, isDaytime ? "#2a2757" : "#121330");
        sky.addColorStop(1, isDaytime ? "#47356e" : "#1d2445");
      } else {
        sky.addColorStop(0, isDaytime ? "#0b223d" : "#030914");
        sky.addColorStop(0.58, isDaytime ? "#173c5e" : "#081c2e");
        sky.addColorStop(1, isDaytime ? "#255873" : "#0e2f42");
      }
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, horizonY + 2);

      // 2. Twinkling Stars
      for (const s of this.stars) {
        const alpha = (0.35 + 0.65 * Math.sin(t * s.speed + s.phase)) * (isDaytime ? 0.4 : 0.92);
        ctx.fillStyle = `rgba(235, 248, 255, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(s.x * w + px * 0.2, s.y * h + py * 0.15, s.size, 0, TAU);
        ctx.fill();
      }

      // 3. Pleated Vertical Aurora Curtains (3 layered waving bands)
      // Location shifts curtain tilt, vertical reach, and Borealis vs Australis spectral palette
      const palettes = isSouth
        ? [
            { base: [45, 212, 191], mid: [192, 132, 252], top: [251, 113, 133] },
            { base: [52, 211, 153], mid: [232, 121, 249], top: [244, 63, 94] },
            { base: [56, 189, 248], mid: [168, 85, 247], top: [236, 72, 153] },
          ]
        : [
            { base: [52, 211, 153], mid: [34, 211, 238], top: [139, 92, 246] },
            { base: [16, 185, 129], mid: [45, 212, 191], top: [168, 85, 247] },
            { base: [74, 222, 128], mid: [56, 189, 248], top: [236, 72, 153] },
          ];

      const lonSeed = (coords.lon / 180) * Math.PI;
      ctx.save();
      ctx.globalCompositeOperation = "screen";

      palettes.forEach((pal, bandIdx) => {
        const rays = 84;
        const stepX = (w + 160) / rays;
        const baseBandY =
          h * (0.48 - latBoost * 0.12 + bandIdx * 0.055) + py * (0.35 + bandIdx * 0.15);
        const curtainH = h * (0.28 + latBoost * 0.17) * (1 - bandIdx * 0.12);

        for (let i = 0; i < rays; i++) {
          const u = i / rays;
          const x = -80 + i * stepX + px * (0.4 + bandIdx * 0.25);
          const wave =
            Math.sin(u * 5.2 + t * (0.32 + bandIdx * 0.08) + lonSeed + bandIdx * 2.1) * 44 +
            Math.cos(u * 10.5 - t * 0.45 + bandIdx) * 22;
          const yBottom = baseBandY + wave;
          const rayH =
            curtainH *
            (0.68 + 0.32 * Math.sin(u * 13 + t * 0.9 + bandIdx * 1.4));
          const yTop = yBottom - rayH;

          const intensity =
            (0.08 + 0.14 * Math.pow(0.5 + 0.5 * Math.sin(u * 9 - t * 0.7 + lonSeed), 2)) *
            twilightMix *
            (0.65 + latBoost * 0.45);

          const grad = ctx.createLinearGradient(x, yBottom, x, yTop);
          grad.addColorStop(0, "rgba(0,0,0,0)");
          grad.addColorStop(0.18, rgbStr(pal.base, intensity * 1.35));
          grad.addColorStop(0.55, rgbStr(pal.mid, intensity));
          grad.addColorStop(0.88, rgbStr(pal.top, intensity * 0.65));
          grad.addColorStop(1, "rgba(0,0,0,0)");

          ctx.fillStyle = grad;
          ctx.fillRect(x - stepX * 0.85, yTop, stepX * 1.9, rayH);
        }
      });
      ctx.restore();

      // 4. Location-specific Mountain / Fjord Silhouette Horizon
      ctx.beginPath();
      ctx.moveTo(0, horizonY);
      const peaks = 36;
      for (let i = 0; i <= peaks; i++) {
        const u = i / peaks;
        const x = u * w + px * 0.7;
        const peakAmp = absLat > 35 ? 110 : 62;
        const y =
          horizonY -
          Math.abs(Math.sin(u * Math.PI * 3.5 + lonSeed)) * peakAmp * 0.65 -
          Math.abs(Math.cos(u * Math.PI * 8.2 + lonSeed * 1.7)) * peakAmp * 0.35;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w + 40, horizonY + 10);
      ctx.lineTo(0, horizonY + 10);
      ctx.closePath();
      ctx.fillStyle = "#040a14";
      ctx.fill();

      // 5. Glacial Lake Water + Shimmering Aurora Reflection
      const lakeGrad = ctx.createLinearGradient(0, horizonY, 0, h);
      lakeGrad.addColorStop(0, isSouth ? "#141430" : "#071f2e");
      lakeGrad.addColorStop(1, "#03070e");
      ctx.fillStyle = lakeGrad;
      ctx.fillRect(0, horizonY, w, h - horizonY);

      const reflColor = isSouth ? [192, 132, 252] : [52, 211, 153];
      for (let rIdx = 0; rIdx < 20; rIdx++) {
        const frac = rIdx / 20;
        const ry = horizonY + 6 + frac * (h - horizonY - 8);
        const rx =
          w * (0.25 + 0.5 * (0.5 + 0.5 * Math.sin(t * 0.4 + rIdx * 0.8 + lonSeed)));
        const rw = 80 + Math.sin(t * 1.2 + rIdx) * 45 + frac * 110;
        ctx.fillStyle = rgbStr(reflColor, (1 - frac) * 0.14 * twilightMix);
        ctx.fillRect(rx - rw / 2, ry, rw, 2 + frac * 2.5);
      }

      // 6. Drifting Arctic Ice / Snow Sparkles
      ctx.fillStyle = "rgba(224, 242, 254, 0.42)";
      for (const p of this.snow) {
        p.y += p.vy * dt;
        p.x += (p.vx + Math.sin(t + p.phase) * 0.008) * dt;
        if (p.y > 1) {
          p.y = -0.02;
          p.x = Math.random();
        }
        if (p.x < 0) p.x = 1;
        if (p.x > 1) p.x = 0;
        ctx.beginPath();
        ctx.arc(p.x * w, p.y * h, p.r, 0, TAU);
        ctx.fill();
      }

      return {
        isLightTheme: false,
        badge: `${coords.city} · ${Math.abs(coords.lat).toFixed(1)}°${isSouth ? "S" : "N"} · ${isSouth ? "Aurora Australis" : "Aurora Borealis"}`,
      };
    }
  }

  /* =========================================================================
   * 4. COSMIC SKY — Location-Aware Real Sidereal Constellations & Moving Space
   * ========================================================================= */
  // Real bright constellations with approximate J2000 (RA hours, Dec deg, mag)
  const CONSTELLATIONS = [
    {
      name: "Orion",
      stars: [
        [5.92, 7.4, 0.5],  // Betelgeuse
        [5.42, 6.3, 1.6],  // Bellatrix
        [5.53, -0.3, 2.2], // Mintaka
        [5.6, -1.2, 1.7],  // Alnilam
        [5.68, -1.9, 1.8], // Alnitak
        [5.24, -8.2, 0.1], // Rigel
        [5.8, -9.7, 2.1],  // Saiph
      ],
      lines: [[0, 1], [0, 4], [1, 2], [2, 3], [3, 4], [2, 5], [4, 6], [5, 6]],
    },
    {
      name: "Ursa Major",
      stars: [
        [11.06, 61.7, 1.8], // Dubhe
        [11.03, 56.4, 2.4], // Merak
        [11.9, 53.7, 2.4],  // Phecda
        [12.26, 57.0, 3.3], // Megrez
        [12.9, 55.9, 1.8],  // Alioth
        [13.4, 54.9, 2.2],  // Mizar
        [13.79, 49.3, 1.9], // Alkaid
      ],
      lines: [[0, 1], [1, 2], [2, 3], [3, 0], [3, 4], [4, 5], [5, 6]],
    },
    {
      name: "Cassiopeia",
      stars: [
        [0.15, 59.1, 2.3],
        [0.67, 56.5, 2.2],
        [0.95, 60.7, 2.4],
        [1.43, 60.2, 2.7],
        [1.91, 63.7, 3.4],
      ],
      lines: [[0, 1], [1, 2], [2, 3], [3, 4]],
    },
    {
      name: "Crux",
      stars: [
        [12.44, -63.1, 0.8], // Acrux
        [12.52, -57.1, 1.6], // Gacrux
        [12.8, -59.7, 1.3],  // Mimosa
        [12.25, -58.7, 2.8], // Imai
      ],
      lines: [[0, 1], [2, 3]],
    },
    {
      name: "Scorpius",
      stars: [
        [16.0, -22.6, 2.3],
        [16.49, -26.4, 1.0], // Antares
        [16.84, -34.3, 2.3],
        [17.2, -43.2, 1.9],
        [17.56, -37.1, 1.6],
      ],
      lines: [[0, 1], [1, 2], [2, 3], [3, 4]],
    },
    {
      name: "Cygnus",
      stars: [
        [20.69, 45.3, 1.3], // Deneb
        [20.37, 40.3, 2.2], // Sadr
        [19.51, 27.9, 3.1], // Albireo
        [19.75, 45.1, 2.9],
        [20.77, 33.9, 2.5],
      ],
      lines: [[0, 1], [1, 2], [3, 1], [1, 4]],
    },
    {
      name: "Carina",
      stars: [
        [6.4, -52.7, -0.7],  // Canopus
        [8.38, -59.5, 1.9],  // Avior
        [9.22, -69.7, 1.7],  // Miaplacidus
        [9.28, -59.3, 2.2],  // Aspidiske
        [10.71, -64.4, 2.7], // Theta Carinae
      ],
      lines: [[0, 1], [1, 3], [3, 2], [2, 4]],
    },
    {
      name: "Centaurus",
      stars: [
        [14.66, -60.8, 0.0], // Alpha Centauri
        [14.06, -60.4, 0.6], // Hadar
        [14.11, -36.4, 2.1], // Menkent
        [13.66, -53.5, 2.3], // Epsilon Centauri
        [12.69, -48.9, 2.2], // Gamma Centauri
      ],
      lines: [[0, 1], [1, 3], [3, 4], [3, 2]],
    },
    {
      name: "Leo",
      stars: [
        [10.14, 11.97, 1.4], // Regulus
        [10.33, 19.84, 2.0], // Algieba
        [11.24, 20.52, 2.6], // Zosma
        [11.82, 14.57, 2.1], // Denebola
        [11.24, 15.43, 3.3], // Chertan
      ],
      lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 0]],
    },
  ];

  const SPECTRAL_COLORS = [
    [186, 220, 255],
    [235, 244, 255],
    [255, 250, 232],
    [255, 222, 173],
    [255, 196, 154],
  ];

  class CosmicRenderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      const r = seededRandom(9001);

      // Background celestial-sphere stars in (RA hours, Dec deg) so they rotate with location!
      this.skyStars = Array.from({ length: 340 }, () => ({
        ra: r() * 24,
        dec: (Math.asin(r() * 2 - 1) * 180) / Math.PI,
        size: 0.55 + Math.pow(r(), 2.2) * 2.1,
        color: SPECTRAL_COLORS[Math.floor(r() * SPECTRAL_COLORS.length)],
        phase: r() * TAU,
        speed: 0.8 + r() * 2.2,
      }));

      // Floating stardust motes for continuous motion
      this.motes = Array.from({ length: 36 }, () => ({
        x: r(),
        y: r(),
        vx: (r() - 0.5) * 0.012,
        vy: -0.004 - r() * 0.008,
        r: 0.8 + r() * 1.8,
        phase: r() * TAU,
      }));

      this.meteors = [];
      this.nextMeteor = 3.5;
    }

    computeLSTHours(now, lonDeg) {
      // Julian date from Unix ms
      const jd = now.getTime() / 86400000 + 2440587.5;
      const d = jd - 2451545.0;
      const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
      const lst = (gmst + lonDeg / 15 + 48) % 24;
      return lst;
    }

    projectStar(raHours, decDeg, lstHours, latDeg, w, h) {
      const ha = ((lstHours - raHours) * 15 * Math.PI) / 180;
      const dec = (decDeg * Math.PI) / 180;
      const lat = (latDeg * Math.PI) / 180;

      const sinAlt =
        Math.sin(dec) * Math.sin(lat) +
        Math.cos(dec) * Math.cos(lat) * Math.cos(ha);
      if (sinAlt < -0.05) return null;

      const alt = Math.asin(clamp(sinAlt, -1, 1));
      const cosAlt = Math.max(0.0001, Math.cos(alt));
      const sinAz = (-Math.cos(dec) * Math.sin(ha)) / cosAlt;
      const cosAz =
        (Math.sin(dec) - Math.sin(alt) * Math.sin(lat)) / (cosAlt * Math.max(0.0001, Math.cos(lat)));
      const az = Math.atan2(sinAz, cosAz);

      // Smooth wide-field sky dome projection filling viewport
      const zenithDist = (Math.PI / 2 - alt) / (Math.PI / 2);
      const radius = Math.hypot(w, h) * 0.56 * zenithDist;
      return {
        x: w * 0.5 + Math.sin(az) * radius,
        y: h * 0.5 - Math.cos(az) * radius,
        alt,
      };
    }

    draw(t, dt, info) {
      const { w, h, dpr } = resizeCanvas(this.canvas);
      const ctx = this.ctx;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const now = info.now || new Date();
      const coords = getCoordsForTimezone(info.primaryTz);
      const lst = this.computeLSTHours(now, coords.lon);
      const px = pointer.x * 22;
      const py = pointer.y * 14;

      // 1. Deep Space Void Gradient
      const bg = ctx.createRadialGradient(w * 0.5, h * 0.45, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.85);
      bg.addColorStop(0, "#120e2b");
      bg.addColorStop(0.55, "#070614");
      bg.addColorStop(1, "#020208");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // 2. Location-rotated Milky Way Galactic Band & Nebulae
      const mwAngle = ((lst / 24) * Math.PI + (coords.lat * Math.PI) / 180) * 0.65;
      ctx.save();
      ctx.translate(w * 0.5 + px * 0.35, h * 0.5 + py * 0.35);
      ctx.rotate(mwAngle);
      const mwGrad = ctx.createLinearGradient(0, -h * 0.36, 0, h * 0.36);
      mwGrad.addColorStop(0, "rgba(79, 70, 229, 0)");
      mwGrad.addColorStop(0.35, "rgba(124, 58, 237, 0.12)");
      mwGrad.addColorStop(0.5, "rgba(56, 189, 248, 0.16)");
      mwGrad.addColorStop(0.65, "rgba(236, 72, 153, 0.11)");
      mwGrad.addColorStop(1, "rgba(79, 70, 229, 0)");
      ctx.fillStyle = mwGrad;
      ctx.fillRect(-w, -h * 0.36, w * 2, h * 0.72);
      ctx.restore();

      // 3. Real Celestial-Sphere Stars Projected for Observer (Lat, LST)
      for (const s of this.skyStars) {
        const pt = this.projectStar(s.ra, s.dec, lst, coords.lat, w, h);
        if (!pt) continue;
        const x = pt.x + px * 0.4;
        const y = pt.y + py * 0.4;
        if (x < -10 || x > w + 10 || y < -10 || y > h + 10) continue;
        const horizonFade = clamp((pt.alt + 0.05) * 4);
        const twinkle = 0.5 + 0.5 * Math.sin(t * s.speed + s.phase);
        ctx.fillStyle = rgbStr(s.color, horizonFade * twinkle * 0.92);
        ctx.beginPath();
        ctx.arc(x, y, s.size, 0, TAU);
        ctx.fill();
      }

      // 4. Real Recognizable Constellations Visible at This Location & Time
      const visibleConstellations = [];
      const dockSafeY = h * 0.82;
      ctx.save();
      for (const con of CONSTELLATIONS) {
        const pts = con.stars.map(([ra, dec, mag]) => {
          const p = this.projectStar(ra, dec, lst, coords.lat, w, h);
          if (!p) return null;
          const x = p.x + px * 0.45;
          const y = p.y + py * 0.45;
          if (x < 12 || x > w - 12 || y < 12 || y > dockSafeY) return null;
          return { x, y, alt: p.alt, mag };
        });

        const visibleCount = pts.filter(Boolean).length;
        if (visibleCount >= 3) {
          visibleConstellations.push(con.name);
        }

        // Subtle ethereal constellation lines
        ctx.strokeStyle = "rgba(186, 230, 253, 0.22)";
        ctx.lineWidth = 1;
        for (const [i, j] of con.lines) {
          const a = pts[i];
          const b = pts[j];
          if (!a || !b) continue;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }

        // Bright constellation stars with soft glow
        for (const p of pts) {
          if (!p) continue;
          const r = clamp(3.2 - p.mag * 0.55, 1.3, 3.2);
          const g = ctx.createRadialGradient(p.x, p.y, 0.4, p.x, p.y, r * 4);
          g.addColorStop(0, "rgba(255,255,255,0.95)");
          g.addColorStop(0.4, "rgba(186,230,253,0.38)");
          g.addColorStop(1, "rgba(186,230,253,0)");
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r * 4, 0, TAU);
          ctx.fill();
        }
      }
      ctx.restore();

      // 5. Realistic Shaded Ringed Planet (with atmospheric rim & tilted rings)
      const planetX = w * 0.8 + px * 1.1;
      const planetY = h * 0.25 + py * 0.9 + Math.sin(t * 0.35) * 6;
      const pr = Math.min(w, h) * 0.062;

      ctx.save();
      ctx.translate(planetX, planetY);
      ctx.rotate(-0.34);

      // Back half of ring system
      ctx.beginPath();
      ctx.ellipse(0, 0, pr * 2.3, pr * 0.52, 0, Math.PI, TAU);
      ctx.strokeStyle = "rgba(226, 200, 255, 0.25)";
      ctx.lineWidth = pr * 0.22;
      ctx.stroke();

      // Planet sphere with realistic sunlit crescent & atmospheric glow
      const pGlow = ctx.createRadialGradient(-pr * 0.35, -pr * 0.35, pr * 0.2, 0, 0, pr * 1.5);
      pGlow.addColorStop(0, "rgba(167, 139, 250, 0.28)");
      pGlow.addColorStop(1, "rgba(167, 139, 250, 0)");
      ctx.fillStyle = pGlow;
      ctx.beginPath();
      ctx.arc(0, 0, pr * 1.5, 0, TAU);
      ctx.fill();

      const sphereGrad = ctx.createRadialGradient(-pr * 0.42, -pr * 0.4, pr * 0.12, 0, 0, pr);
      sphereGrad.addColorStop(0, "#ede9fe");
      sphereGrad.addColorStop(0.32, "#a78bfa");
      sphereGrad.addColorStop(0.7, "#3b237a");
      sphereGrad.addColorStop(1, "#0b071e");
      ctx.fillStyle = sphereGrad;
      ctx.beginPath();
      ctx.arc(0, 0, pr, 0, TAU);
      ctx.fill();

      // Front half of translucent banded rings
      ctx.beginPath();
      ctx.ellipse(0, 0, pr * 2.3, pr * 0.52, 0, 0, Math.PI);
      ctx.strokeStyle = "rgba(233, 213, 255, 0.45)";
      ctx.lineWidth = pr * 0.18;
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(0, 0, pr * 1.88, pr * 0.42, 0, 0, Math.PI);
      ctx.strokeStyle = "rgba(196, 181, 253, 0.32)";
      ctx.lineWidth = pr * 0.08;
      ctx.stroke();
      ctx.restore();

      // 6. Drifting Stardust Motes
      for (const m of this.motes) {
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        if (m.y < -0.02) m.y = 1.02;
        if (m.x < -0.02) m.x = 1.02;
        if (m.x > 1.02) m.x = -0.02;
        const a = 0.25 + 0.35 * Math.sin(t * 1.8 + m.phase);
        ctx.fillStyle = `rgba(196, 181, 253, ${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(m.x * w, m.y * h, m.r, 0, TAU);
        ctx.fill();
      }

      // 7. Periodic Shooting Stars
      this.nextMeteor -= dt;
      if (this.nextMeteor <= 0) {
        this.meteors.push({
          x: (0.15 + Math.random() * 0.75) * w,
          y: (0.05 + Math.random() * 0.35) * h,
          vx: -460 - Math.random() * 260,
          vy: 180 + Math.random() * 140,
          age: 0,
          life: 0.65 + Math.random() * 0.3,
        });
        this.nextMeteor = 4.5 + Math.random() * 6;
      }

      for (let i = this.meteors.length - 1; i >= 0; i--) {
        const m = this.meteors[i];
        m.age += dt;
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        if (m.age >= m.life) {
          this.meteors.splice(i, 1);
          continue;
        }
        const fade = Math.sin((m.age / m.life) * Math.PI);
        const grad = ctx.createLinearGradient(m.x, m.y, m.x - m.vx * 0.2, m.y - m.vy * 0.2);
        grad.addColorStop(0, `rgba(255,255,255,${fade})`);
        grad.addColorStop(1, "rgba(186,230,253,0)");
        ctx.strokeStyle = grad;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(m.x, m.y);
        ctx.lineTo(m.x - m.vx * 0.2, m.y - m.vy * 0.2);
        ctx.stroke();
      }

      const lstH = Math.floor(lst).toString().padStart(2, "0");
      const lstM = Math.floor((lst % 1) * 60).toString().padStart(2, "0");
      const conSuffix = visibleConstellations.length
        ? ` · ${visibleConstellations.slice(0, 3).join(", ")}`
        : "";
      return {
        isLightTheme: false,
        badge: `${coords.city} · ${Math.abs(coords.lat).toFixed(1)}°${coords.lat < 0 ? "S" : "N"} · LST ${lstH}:${lstM}${conSuffix}`,
      };
    }
  }

  /* =========================================================================
   * 5. ZEN OCEAN CONTROLLER — Exact StableBar Lighthouse Hill + Interactiveness
   * ========================================================================= */
  class ZenOceanController {
    constructor(host) {
      this.host = host;
      this.scene = null;
      this.overrideMode = "auto"; // "auto" | "day" | "night"
      this.lastDusk = -1;
      this.boundListeners = false;
      this.swipe = null;
    }

    computeAutoDusk(hours, minutes) {
      const h = hours + minutes / 60;
      if (h >= 8 && h <= 16.5) return 0; // Crisp day
      if (h > 16.5 && h < 20.5) return clamp((h - 16.5) / 4); // Smooth sunset -> night
      if (h >= 5 && h < 8) return clamp(1 - (h - 5) / 3); // Smooth dawn -> day
      return 1; // Deep night
    }

    computeTopInset() {
      const pills = document.querySelectorAll(".top-controls .control-pill");
      let maxBottom = 68;
      pills.forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && r.bottom > maxBottom) {
          maxBottom = r.bottom;
        }
      });
      const extraClearance = window.innerWidth < 700 ? 44 : 58;
      return Math.round(maxBottom + extraClearance);
    }

    syncTopControlsCollision() {
      if (!this.scene || typeof this.scene.setBar !== "function") return;
      if (typeof this.scene.setTopInset === "function") {
        this.scene.setTopInset(this.computeTopInset());
      }
      const pills = document.querySelectorAll(".top-controls .control-pill");
      const keyNames = ["clock", "meeting", "battery"];
      this.barElements = new Map();
      const items = [];
      pills.forEach((el, idx) => {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          const key = keyNames[idx] || `pill-${idx}`;
          this.barElements.set(key, el);
          items.push({ key, x0: r.left, x1: r.right, y: r.bottom });
        }
      });
      this.scene.setBar(items);
    }

    mount(hours, minutes) {
      if (this.scene) return;
      if (!window.Hill || !window.Hill.Scene) return;

      const initialDusk = this.getDesiredDusk(hours, minutes);
      this.lastDusk = initialDusk;
      this.scene = new window.Hill.Scene(this.host, {
        topInset: this.computeTopInset(),
        dusk: initialDusk,
      });

      this.scene.onFrame = (s) => {
        const sky = s.sky && s.sky();
        if (sky) {
          document.body.classList.toggle("theme-light", hexLuminance(sky) > 0.28);
        }
      };

      this.scene.onBar = (event, key, info) => {
        const el = this.barElements && this.barElements.get(key);
        if (!el) return;
        if (event === "bump") {
          el.animate(
            [
              { transform: "translateY(0)" },
              { transform: "translateY(-5px)" },
              { transform: "translateY(0)" },
            ],
            { duration: 280, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
          );
        } else if (event === "nudge" && info && typeof info.dx === "number") {
          el.style.transform = `translateX(${info.dx}px)`;
        } else if (event === "release") {
          el.style.transform = "";
        }
      };

      this.syncTopControlsCollision();
      this.bindGlobalEvents();
    }

    clearManualOverride() {
      this.overrideMode = null;
    }

    unmount() {
      if (this.barElements) {
        this.barElements.forEach((el) => {
          el.style.transform = "";
        });
      }
      if (this.scene) {
        this.scene.destroy();
        this.scene = null;
      }
      this.lastDusk = -1;
    }

    getDesiredDusk(hours, minutes) {
      if (this.overrideMode === "day") return 0;
      if (this.overrideMode === "night") return 1;
      return this.computeAutoDusk(hours, minutes);
    }

    update(hours, minutes) {
      if (!this.scene) this.mount(hours, minutes);
      if (!this.scene) return;
      const target = this.getDesiredDusk(hours, minutes);
      if (Math.abs(target - this.lastDusk) > 0.01) {
        this.lastDusk = target;
        this.scene.setDusk(target, 0.85);
      }
      const sky = this.scene.sky && this.scene.sky();
      if (sky) {
        document.body.classList.toggle("theme-light", hexLuminance(sky) > 0.28);
      }
    }

    toggleDayNight(hours, minutes) {
      if (!this.scene) this.mount(hours, minutes);
      const currentDusk = this.getDesiredDusk(hours, minutes);
      this.overrideMode = currentDusk >= 0.5 ? "day" : "night";
      const nextDusk = this.overrideMode === "night" ? 1 : 0;
      this.lastDusk = nextDusk;
      if (this.scene) {
        this.scene.setDusk(nextDusk, 0.75);
      }
      return this.overrideMode;
    }

    dropSheep() {
      if (this.scene) this.scene.surprise("sheep");
    }

    dropDuck() {
      if (this.scene) this.scene.surprise("duck");
    }

    playBall() {
      if (this.scene) {
        this.syncTopControlsCollision();
        this.scene.play();
      }
    }

    isInteractiveUI(target) {
      return Boolean(
        target &&
          target.closest &&
          target.closest(
            "a, button, input, select, label, .control-pill, .color-dock, .glass-card, .glass-list-card, .world-card, .settings-popover, .world-tz-picker, .alert-banner, .zen-interactive-bar"
          )
      );
    }

    bindGlobalEvents() {
      if (this.boundListeners) return;
      this.boundListeners = true;

      window.addEventListener(
        "pointermove",
        (e) => {
          if (this.scene) this.scene.pointer(e.clientX, e.clientY, e.pointerType);
        },
        { passive: true }
      );
      window.addEventListener(
        "pointerdown",
        (e) => {
          if (this.scene) this.scene.pointer(e.clientX, e.clientY, e.pointerType);
        },
        { passive: true }
      );
      window.addEventListener(
        "pointerup",
        (e) => {
          if (this.scene && e.pointerType !== "mouse") this.scene.release();
        },
        { passive: true }
      );
      window.addEventListener("pointercancel", () => {
        if (this.scene) this.scene.release();
      });
      document.documentElement.addEventListener("mouseleave", () => {
        if (this.scene) this.scene.release();
      });
      window.addEventListener("blur", () => {
        if (this.scene) this.scene.release();
      });
      window.addEventListener("resize", () => {
        this.syncTopControlsCollision();
      });

      // Click anywhere on the hill or sea to drop animals / splashes just like stablebar.app
      document.addEventListener("click", (e) => {
        if (!this.scene || e.detail === 0) return;
        if (this.isInteractiveUI(e.target)) return;
        if (String(window.getSelection ? window.getSelection() : "")) return;
        this.scene.tap(e.clientX, e.clientY);
      });
    }
  }

  /* =========================================================================
   * UNIFIED SCENE MANAGER (Single 60fps Loop, Zero Wasted CPU on Inactive Scenes)
   * ========================================================================= */
  class ScenicManager {
    constructor(initialTheme = null) {
      this.activeTheme = initialTheme;
      this.getInfo = () => ({ hours: 12, minutes: 0, seconds: 0, primaryTz: "local", now: new Date() });
      this.renderers = {
        "day-night": new DayNightRenderer(document.getElementById("dayNightCanvas")),
        "world-sun": new WorldSunRenderer(document.getElementById("worldSunCanvas")),
        aurora: new AuroraRenderer(document.getElementById("auroraCanvas")),
        cosmic: new CosmicRenderer(document.getElementById("cosmicCanvas")),
      };
      this.zenOcean = new ZenOceanController(document.getElementById("zenOceanHost"));
      this.rafId = 0;
      this.lastTime = 0;
      this.elapsed = 0;
      this.badgeEl = document.getElementById("sceneLocationBadge");
      this.zenBarEl = document.getElementById("zenInteractiveBar");

      this.loop = this.loop.bind(this);
      this.start();
    }

    setInfoProvider(fn) {
      this.getInfo = fn;
    }

    setTheme(theme) {
      const prev = this.activeTheme;
      this.activeTheme = theme || this.activeTheme;
      if (!this.activeTheme) return;

      const ambientLayer = document.getElementById("ambientLayer");
      if (ambientLayer) {
        ambientLayer.classList.toggle("hidden-bg", this.activeTheme !== "hex");
      }

      document.querySelectorAll("#scenicLayer .scene").forEach((el) => {
        el.classList.toggle("active", el.id === `scene-${this.activeTheme}`);
      });

      document.body.classList.toggle("scene-zen-ocean-active", this.activeTheme === "zen-ocean");
      document.body.classList.toggle("scene-hex-active", this.activeTheme === "hex");

      if (this.zenBarEl) {
        this.zenBarEl.classList.toggle("hidden", this.activeTheme !== "zen-ocean");
      }

      if (this.activeTheme !== "hex") {
        document.body.style.backgroundColor = "";
      }

      const info = this.getInfo();
      if (this.activeTheme === "zen-ocean") {
        this.zenOcean.mount(info.hours, info.minutes);
        this.zenOcean.update(info.hours, info.minutes);
        this.updateZenNightButton();
      } else if (prev === "zen-ocean") {
        this.zenOcean.unmount();
      }

      if (this.badgeEl && this.activeTheme !== "aurora" && this.activeTheme !== "cosmic") {
        this.badgeEl.classList.add("hidden");
      }
    }

    updateZenNightButton() {
      const btn = document.getElementById("zenToggleNightBtn");
      if (!btn) return;
      const info = this.getInfo();
      const isNight = this.zenOcean.getDesiredDusk(info.hours, info.minutes) >= 0.5;
      btn.classList.toggle("active-toggle", isNight);
      btn.setAttribute("aria-pressed", String(isNight));
      btn.textContent = isNight ? "Day" : "Night";
    }

    start() {
      if (this.rafId) return;
      this.lastTime = performance.now();
      this.rafId = requestAnimationFrame(this.loop);
    }

    loop(nowMs) {
      this.rafId = requestAnimationFrame(this.loop);
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastTime) / 1000));
      this.lastTime = nowMs;
      this.elapsed += dt;

      // Smooth pointer interpolation
      pointer.x += (pointer.tx - pointer.x) * Math.min(1, dt * 6);
      pointer.y += (pointer.ty - pointer.y) * Math.min(1, dt * 6);

      const info = this.getInfo();
      if (this.activeTheme === "zen-ocean") {
        this.zenOcean.update(info.hours, info.minutes);
        return;
      }

      const renderer = this.renderers[this.activeTheme];
      if (!renderer) return;

      const result = renderer.draw(this.elapsed, dt, info);
      if (result && typeof result.isLightTheme === "boolean") {
        document.body.classList.toggle("theme-light", result.isLightTheme);
      }
      if (this.badgeEl) {
        if (result && result.badge) {
          this.badgeEl.textContent = result.badge;
          this.badgeEl.classList.remove("hidden");
        } else {
          this.badgeEl.classList.add("hidden");
        }
      }
    }
  }

  window.HexClockScenes = { ScenicManager };
})();
