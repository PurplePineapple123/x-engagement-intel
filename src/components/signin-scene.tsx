"use client";

import { useEffect, useRef } from "react";

/**
 * A small animated pixel-art scene for the sign-in page: a lighthouse on a cliff at dusk,
 * sweeping its beam over lanterns on the water (the "signals" in your replies). Drawn at
 * low resolution on a canvas and scaled up with crisp pixels; no image assets.
 */

const W = 180;
const H = 270;
const HORIZON = Math.round(H * 0.56);

type RGB = [number, number, number];
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

const SKY = ["#15163a", "#1f2150", "#2f2c66", "#4a3a7c", "#6d4a88", "#965a8c", "#c06f86", "#e48d7c", "#f5b07e", "#fbd194"].map(hex);
const SEA = ["#f0a27f", "#9a5f86", "#5b437a", "#3a3266", "#272552", "#1a1a3d", "#121230"].map(hex);
const FAR = hex("#7a5288");
const MID = hex("#553e74");
const NEAR = hex("#3a2c58");
const CLIFF = ["#2c2240", "#231b36", "#1b152b"].map(hex);
const GRASS = ["#3d4a47", "#2f3a3c", "#4f5d4f"].map(hex);
const RIM = hex("#9a6f8f");
const TOWER = hex("#eadfcb");
const TOWER_SHADE = hex("#b9a9a6");
const STRIPE = hex("#a8435a");
const STRIPE_SHADE = hex("#7e3247");
const LAMP = hex("#ffe7a3");
const BEAM = hex("#ffeab8");
const SUN = hex("#ffe6a8");

const BAYER = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
].map((r) => r.map((v) => (v + 0.5) / 16));

function rand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Pick between two neighbouring palette entries with ordered dithering. */
function dither(pal: RGB[], t: number, x: number, y: number): RGB {
  const f = Math.max(0, Math.min(pal.length - 1.0001, t * (pal.length - 1)));
  const i = Math.floor(f);
  return f - i > BAYER[y & 3][x & 3] ? pal[i + 1] : pal[i];
}

const ridge = (x: number, base: number, amp: number, seed: number) =>
  base - amp * (0.55 * Math.sin(x * 0.045 + seed) + 0.3 * Math.sin(x * 0.11 + seed * 2.3) + 0.15 * Math.sin(x * 0.27 + seed * 0.7));

/** Cliff top edge (y) for a column, or Infinity where there is no cliff. */
function cliffTop(x: number) {
  if (x > 78) return Infinity;
  const plateau = HORIZON - 26;
  if (x < 46) return plateau + Math.round(1.5 * Math.sin(x * 0.4));
  const t = (x - 46) / 32;
  return Math.round(plateau + t * t * (H - plateau) * 0.9 + Math.sin(x * 0.7) * 1.5);
}

const LIGHT = { x: 26, y: HORIZON - 26 - 44 };
const SUN_X = 128;

export function SigninScene({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const img = ctx.createImageData(W, H);
    const px = img.data;
    const put = (x: number, y: number, c: RGB, a = 1) => {
      if (x < 0 || y < 0 || x >= W || y >= H) return;
      const o = (y * W + x) * 4;
      px[o] = px[o] + (c[0] - px[o]) * a;
      px[o + 1] = px[o + 1] + (c[1] - px[o + 1]) * a;
      px[o + 2] = px[o + 2] + (c[2] - px[o + 2]) * a;
      px[o + 3] = 255;
    };

    const r = rand(7);
    const stars = Array.from({ length: 46 }, () => ({ x: Math.floor(r() * W), y: Math.floor(r() * HORIZON * 0.55), p: r() * 6.28, b: r() }));
    const lanterns = Array.from({ length: 16 }, (_, i) => {
      const depth = 0.08 + r() * 0.9; // 0 = horizon, 1 = bottom
      return { x: 70 + r() * (W - 76), y: HORIZON + 3 + depth * depth * (H - HORIZON - 10), d: depth, p: r() * 6.28, key: i % 4 === 0 };
    });
    const flowers = Array.from({ length: 40 }, () => ({ x: Math.floor(r() * 44), dy: Math.floor(r() * 6), c: r() < 0.5 ? hex("#e7a7c0") : r() < 0.5 ? hex("#f3d58a") : hex("#c9b6f0") }));

    // Static layers are drawn once into a base buffer.
    const base = new Uint8ClampedArray(W * H * 4);
    const paintBase = () => {
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          let c: RGB;
          if (y < HORIZON) {
            // Sky, warmer near the sun.
            const glow = Math.max(0, 1 - Math.hypot(x - SUN_X, (y - HORIZON) * 1.4) / 90) * 0.18;
            c = dither(SKY, Math.pow(y / HORIZON, 1.25) + glow, x, y);
            const far = ridge(x, HORIZON - 4, 9, 1.7);
            const mid = ridge(x + 40, HORIZON - 1, 5, 4.1);
            if (y > far) c = FAR;
            if (y > mid && x > 60) c = MID;
            const sd = Math.hypot(x - SUN_X, (y - (HORIZON - 3)) * 1.1);
            if (sd < 9 && y < far) c = sd < 7 ? SUN : dither([c, SUN], 0.5, x, y);
          } else {
            const t = (y - HORIZON) / (H - HORIZON);
            c = dither(SEA, 0.12 + Math.pow(t, 0.8) * 0.88, x, y);
            if (y < HORIZON + 2 && x > 60) c = NEAR;
          }
          // Cliff and grass.
          const top = cliffTop(x);
          if (y >= top) {
            const depth = y - top;
            c = depth < 2 ? GRASS[(x + y) % 3 === 0 ? 2 : 0] : depth < 5 ? dither([GRASS[1], CLIFF[0]], (depth - 2) / 3, x, y) : dither(CLIFF, Math.min(1, depth / 60), x, y);
            if (depth >= 2 && x === Math.floor(top / 3) % 7) c = CLIFF[2];
            if (depth < 1 && x > 40) c = RIM;
          }
          const o = (y * W + x) * 4;
          base[o] = c[0];
          base[o + 1] = c[1];
          base[o + 2] = c[2];
          base[o + 3] = 255;
        }
      }
      // Wildflowers on the plateau.
      for (const f of flowers) {
        const y = cliffTop(f.x) + 1 + f.dy;
        const o = (y * W + f.x) * 4;
        base[o] = f.c[0];
        base[o + 1] = f.c[1];
        base[o + 2] = f.c[2];
      }
    };
    paintBase();

    const drawTower = (lit: number) => {
      const bottom = HORIZON - 26;
      const height = bottom - LIGHT.y;
      for (let y = LIGHT.y + 6; y < bottom; y++) {
        const t = (y - LIGHT.y) / height;
        const half = Math.round(2.5 + t * 2.5);
        const band = Math.floor((y - LIGHT.y) / 7) % 2 === 1;
        for (let x = LIGHT.x - half; x <= LIGHT.x + half; x++) {
          const shade = x > LIGHT.x + half - 2;
          put(x, y, band ? (shade ? STRIPE_SHADE : STRIPE) : shade ? TOWER_SHADE : TOWER);
        }
      }
      // Gallery and lantern room.
      for (let x = LIGHT.x - 4; x <= LIGHT.x + 4; x++) put(x, LIGHT.y + 5, hex("#2a2238"));
      for (let y = LIGHT.y; y < LIGHT.y + 5; y++) for (let x = LIGHT.x - 2; x <= LIGHT.x + 2; x++) put(x, y, dither([hex("#f3c36f"), LAMP], lit, x, y));
      for (let x = LIGHT.x - 3; x <= LIGHT.x + 3; x++) put(x, LIGHT.y - 1, hex("#2a2238"));
      for (let x = LIGHT.x - 2; x <= LIGHT.x + 2; x++) put(x, LIGHT.y - 2, hex("#2a2238"));
      put(LIGHT.x, LIGHT.y - 3, hex("#2a2238"));
      // Little keeper's house.
      const hy = HORIZON - 26;
      for (let y = hy - 6; y < hy; y++) for (let x = LIGHT.x + 6; x < LIGHT.x + 15; x++) put(x, y, x > LIGHT.x + 12 ? TOWER_SHADE : TOWER);
      for (let i = 0; i < 4; i++) for (let x = LIGHT.x + 5 + i; x < LIGHT.x + 16 - i; x++) put(x, hy - 7 - i, STRIPE_SHADE);
      put(LIGHT.x + 9, hy - 3, LAMP);
      put(LIGHT.x + 9, hy - 4, LAMP);
    };

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let last = 0;

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (now - last < 1000 / 14) return; // a steady, slightly steppy pixel-art cadence
      last = now;
      const t = reduce ? 4 : now / 1000;
      px.set(base);

      // Twinkling stars.
      for (const s of stars) {
        const tw = 0.5 + 0.5 * Math.sin(t * (0.8 + s.b) + s.p);
        if (tw > 0.35) put(s.x, s.y, hex("#fff4dc"), 0.25 + 0.6 * tw * (1 - s.y / (HORIZON * 0.6)));
      }

      // Sun reflection and moving wave glints.
      for (let y = HORIZON + 1; y < H; y++) {
        const d = (y - HORIZON) / (H - HORIZON);
        const w = 3 + d * 26;
        const wob = Math.sin(y * 0.9 + t * 2) * 2;
        for (let x = Math.floor(SUN_X - w); x <= SUN_X + w; x++) {
          const k = Math.sin(x * 0.55 + y * 1.7 + t * 3.1);
          if (k > 0.55 + d * 0.35 && (y + Math.floor(t * 3)) % 2 === 0) put(x + Math.round(wob), y, d < 0.3 ? SUN : hex("#f2a882"), 0.85 - d * 0.5);
        }
        if (y % 3 === 0) {
          const off = Math.floor((t * 6 + y * 13) % W);
          for (let i = 0; i < 2 + d * 4; i++) put((off + i * 37) % W, y, hex("#7b6aa8"), 0.5);
        }
      }

      // Sweeping beam: angle 0 points right, swinging out over the water.
      const ang = 0.38 + 0.3 * Math.sin(t * 0.55);
      const spread = 0.13;
      const reach = 175;
      for (let y = LIGHT.y - 30; y < H; y++) {
        for (let x = LIGHT.x; x < W; x++) {
          const dx = x - LIGHT.x;
          const dy = y - (LIGHT.y + 2);
          const dist = Math.hypot(dx, dy);
          if (dist < 3 || dist > reach) continue;
          const a = Math.atan2(dy, dx);
          const off = Math.abs(a - ang);
          if (off > spread) continue;
          const edge = 1 - off / spread;
          const fall = 1 - dist / reach;
          const alpha = Math.pow(edge, 0.7) * Math.pow(fall, 0.8) * 0.7;
          if (alpha > BAYER[y & 3][x & 3] * 0.45) put(x, y, BEAM, Math.min(0.6, alpha + 0.15));
        }
      }

      // Lanterns: glowing points on the water; the beam makes them flare.
      for (const l of lanterns) {
        const bob = Math.round(Math.sin(t * 1.6 + l.p) * (0.5 + l.d));
        const x = Math.round(l.x);
        const y = Math.round(l.y) + bob;
        const a = Math.atan2(y - (LIGHT.y + 2), x - LIGHT.x);
        const hit = Math.max(0, 1 - Math.abs(a - ang) / 0.14);
        const size = l.d > 0.55 ? 2 : 1;
        const core = hit > 0.2 || l.key ? hex("#fff7e0") : hex("#ffcf7a");
        const halo = 3 + Math.round(size * 1.5 + hit * 4);
        for (let yy = -halo; yy <= halo; yy++)
          for (let xx = -halo; xx <= halo; xx++) {
            const dd = Math.hypot(xx, yy * 1.3) / halo;
            if (dd < 1) put(x + xx, y + yy, hex("#ffb866"), (1 - dd) * (0.3 + hit * 0.45));
          }
        for (let yy = 0; yy < size; yy++) for (let xx = 0; xx < size; xx++) put(x + xx, y - yy, core);
        // Hull and a short reflection.
        if (l.d > 0.3) for (let xx = -size; xx <= size; xx++) put(x + xx, y + 1, hex("#1a1630"));
        put(x, y + 2, hex("#ffcf7a"), 0.35);
      }

      drawTower(0.6 + 0.4 * Math.sin(t * 2));
      ctx.putImageData(img, 0, 0);
      if (reduce) cancelAnimationFrame(raf);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  return <canvas ref={ref} width={W} height={H} aria-hidden className={className} style={{ imageRendering: "pixelated" }} />;
}
