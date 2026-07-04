/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import type { TextRaster } from './text-raster';
import type { Band, Bands, TextRitualConfig } from './types';

/** Mutable per-view state the effects share across frames. */
export interface FxState {
  /** Point-cloud accumulated rotation (swirl adds to it). */
  rot: number;
  /** Glitch burst envelope, 1 on beat then decays. */
  glitchEnv: number;
  /** Previous beat-band value for rising-edge detection. */
  prevBeat: number;
  /** Marquee scroll offset in device pixels. */
  scrollX: number;
}

/** Canvas-sized text sources the buffer effects draw from (frame-composed when scrolling). */
export interface FxSrc {
  c: HTMLCanvasElement;
  r: HTMLCanvasElement;
  g: HTMLCanvasElement;
  b: HTMLCanvasElement;
}

/** Everything an effect gets for one frame. */
export interface FxContext {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  dpr: number;
  t: number;
  dt: number;
  bands: Bands;
  cfg: TextRitualConfig;
  raster: TextRaster;
  src: FxSrc;
  /** Canvas-sized scratch canvas (neon hue tinting). */
  work: HTMLCanvasElement;
  state: FxState;
  /** Marquee wrap width in device px; 0 when not scrolling. */
  scrollW: number;
}

export const bandVal = (bands: Bands, band: Band, amount: number) =>
  band === 'none' ? 0 : (bands as any)[band] * amount;

const frac = (n: number) => n - Math.floor(n);
/** Cheap deterministic hash in [0, 1) — stable per (index, tick). */
const hash = (n: number) => frac(Math.sin(n * 127.1) * 43758.5453);

/** Maps a raster x-coordinate through the marquee scroll (identity when off). */
function makeWrap(fx: FxContext): (x: number) => number {
  if (!fx.scrollW) return (x) => x;
  const W = fx.scrollW;
  const sx = fx.state.scrollX;
  return (x) => {
    let v = (x - sx + W / 2) % W;
    if (v < 0) v += W;
    return v - W / 2;
  };
}

/* ----------------------------- ASCII ----------------------------- */

const RAMPS: Record<string, string> = {
  classic: ' .:-=+*#%@',
  blocks: ' ░▒▓█',
  binary: ' .:01',
  glyph: ' ・ヲァィゥエカキクケコサシスセソタチツネハヒホマミ',
};

export function drawAscii(fx: FxContext) {
  const { ctx, cfg, raster, bands, t } = fx;
  const a = cfg.ascii;
  const pulse = bandVal(bands, a.pulseBand, a.pulseAmount);
  const jit = bandVal(bands, a.jitterBand, a.jitterAmount);
  const scr = bandVal(bands, a.scrambleBand, a.scrambleAmount);
  const ramp = RAMPS[a.ramp] || RAMPS.classic;
  const n = ramp.length;
  const cell = raster.cellPx;
  const wrap = makeWrap(fx);

  ctx.font = `bold ${cell}px "Courier New", ui-monospace, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // "Boil" tick: scramble/jitter re-roll ~9 times a second, not every frame.
  const tick = Math.floor(t * 9);
  const cx = fx.w / 2;
  const cy = fx.h / 2;

  for (let i = 0; i < raster.cells.length; i++) {
    const c = raster.cells[i];
    const bx = wrap(c.x);
    if (Math.abs(bx) > cx + cell * 2) continue;

    let idx = Math.min(n - 1, Math.round(c.cov * (n - 1) * (0.6 + pulse * 0.8)));
    if (scr > 0.02 && hash(i * 13.13 + tick * 7.77) < scr * 0.5) {
      idx = 1 + Math.floor(hash(i * 3.31 + tick * 3.1) * (n - 1));
    }
    if (idx <= 0) continue;

    const jx = (hash(i * 3.7 + tick * 11.3) - 0.5) * jit * cell * 0.9;
    const jy = (hash(i * 9.1 + tick * 5.9) - 0.5) * jit * cell * 0.9;
    const hue = a.colored ? (cfg.hue + c.cov * 90 + t * 20) % 360 : cfg.hue;
    const light = Math.min(88, 30 + c.cov * 45 + pulse * 25);
    ctx.fillStyle = `hsl(${hue | 0},${a.colored ? 90 : 70}%,${light | 0}%)`;
    ctx.fillText(ramp[idx], cx + bx + jx, cy + c.y + jy);
  }
}

/* -------------------------- Point cloud -------------------------- */

export function drawPoints(fx: FxContext) {
  const { ctx, cfg, raster, bands, state } = fx;
  const p = cfg.points;
  const explode = bandVal(bands, p.explodeBand, p.explodeAmount);
  const wave = bandVal(bands, p.waveBand, p.waveAmount);
  const swirl = bandVal(bands, p.swirlBand, p.swirlAmount);
  const sizeV = bandVal(bands, p.sizeBand, p.sizeAmount);
  const wrap = makeWrap(fx);

  state.rot += fx.dt * (p.rotateSpeed * 0.35 + swirl * 2.2);
  const cos = Math.cos(state.rot);
  const sin = Math.sin(state.rot);

  const minDim = Math.min(fx.w, fx.h);
  const depthPx = minDim * 0.22 * p.depth;
  const fov = minDim * 0.9;
  const size0 = p.size * fx.dpr;
  const cx = fx.w / 2;
  const cy = fx.h / 2;
  const cull = fx.w * 0.75;

  ctx.globalCompositeOperation = 'lighter';
  for (const pt of raster.points) {
    const bx = wrap(pt.x);
    if (Math.abs(bx) > cull) continue;

    const z0 = pt.z * depthPx;
    let x = bx * cos - z0 * sin;
    let z = bx * sin + z0 * cos;
    let y = pt.y;

    z += Math.sin(pt.x * 0.012 + fx.t * 2.5 + pt.phase * 6.283) * wave * depthPx * 1.2;
    const e = 1 + explode * (0.35 + pt.phase * 0.9);
    x *= e;
    y *= e;

    const s = fov / Math.max(fov * 0.25, fov + z);
    const size = Math.max(0.6, size0 * s * (1 + sizeV * 1.5));
    const hue = (cfg.hue + z * 0.12 + explode * 60 + 360) % 360;
    ctx.fillStyle = `hsla(${hue | 0},85%,${(50 + s * 14) | 0}%,0.8)`;
    ctx.fillRect(cx + x * s - size / 2, cy + y * s - size / 2, size, size);
  }
  ctx.globalCompositeOperation = 'source-over';
}

/* ---------------------------- Glitch ----------------------------- */

export function drawGlitch(fx: FxContext) {
  const { ctx, cfg, src, bands, state, w, h, dpr } = fx;
  const g = cfg.glitch;

  // Beat burst: rising edge of the trigger band past the threshold.
  if (g.beatEnabled && g.beatBand !== 'none') {
    const v = (bands as any)[g.beatBand] ?? 0;
    if (v > g.beatThreshold && state.prevBeat <= g.beatThreshold) state.glitchEnv = 1;
    state.prevBeat = v;
  }
  state.glitchEnv *= Math.exp(-3.2 * fx.dt);
  const env = state.glitchEnv < 0.01 ? 0 : state.glitchEnv;

  const slice = bandVal(bands, g.sliceBand, g.sliceAmount) + env * 1.2;
  const rgb = bandVal(bands, g.rgbBand, g.rgbAmount) + env;
  const block = bandVal(bands, g.blockBand, g.blockAmount) + env * 0.8;

  // Base pass: RGB channel split when hot, plain otherwise.
  const off = rgb * 14 * dpr;
  if (off > 0.6) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(src.r, -off, (Math.random() - 0.5) * env * 8 * dpr);
    ctx.drawImage(src.g, 0, 0);
    ctx.drawImage(src.b, off, (Math.random() - 0.5) * env * 8 * dpr);
    ctx.globalCompositeOperation = 'source-over';
  } else {
    ctx.drawImage(src.c, 0, 0);
  }

  // Horizontal slice displacement of the composed frame.
  const slices = Math.min(16, Math.floor(slice * 10));
  for (let i = 0; i < slices; i++) {
    const sy = Math.random() * h;
    const sh = Math.max(2, (0.015 + Math.random() * 0.07) * h);
    const dx = (Math.random() - 0.5) * slice * w * 0.12;
    ctx.drawImage(ctx.canvas, 0, sy, w, sh, dx, sy, w, sh);
  }

  // Block corruption: stamp random chunks of the text off-position.
  const blocks = Math.min(12, Math.floor(block * 8));
  for (let i = 0; i < blocks; i++) {
    const bw = (0.04 + Math.random() * 0.12) * w;
    const bh = (0.02 + Math.random() * 0.06) * h;
    const sx = Math.random() * (w - bw);
    const sy = Math.random() * (h - bh);
    const dx = sx + (Math.random() - 0.5) * block * w * 0.1;
    const dy = sy + (Math.random() - 0.5) * block * h * 0.06;
    ctx.drawImage(src.c, sx, sy, bw, bh, dx, dy, bw, bh);
  }

  // Scanline static while a burst is decaying.
  if (env > 0.2) {
    ctx.fillStyle = `rgba(255,255,255,${env * 0.09})`;
    for (let i = 0; i < 6; i++) {
      ctx.fillRect(0, Math.random() * h, w, Math.max(1, dpr));
    }
  }
}

/* ----------------------------- Wave ------------------------------ */

export function drawWave(fx: FxContext) {
  const { ctx, cfg, src, bands, w, h, dpr, t } = fx;
  const wv = cfg.wave;
  const amp = bandVal(bands, wv.ampBand, wv.ampAmount) * Math.min(w, h) * 0.08;
  const chroma = bandVal(bands, wv.chromaBand, wv.chromaAmount) * 10 * dpr;
  const strip = Math.max(2, Math.round(4 * dpr));
  const phase = t * wv.speed * 2.2;
  const split = chroma > 0.6;

  if (split) ctx.globalCompositeOperation = 'lighter';

  if (wv.axis === 'horizontal') {
    for (let y = 0; y < h; y += strip) {
      const dx = Math.sin((y / dpr) * 0.02 * wv.freq + phase) * amp;
      if (split) {
        ctx.drawImage(src.r, 0, y, w, strip, dx - chroma, y, w, strip);
        ctx.drawImage(src.g, 0, y, w, strip, dx, y, w, strip);
        ctx.drawImage(src.b, 0, y, w, strip, dx + chroma, y, w, strip);
      } else {
        ctx.drawImage(src.c, 0, y, w, strip, dx, y, w, strip);
      }
    }
  } else {
    for (let x = 0; x < w; x += strip) {
      const dy = Math.sin((x / dpr) * 0.02 * wv.freq + phase) * amp;
      if (split) {
        ctx.drawImage(src.r, x, 0, strip, h, x, dy - chroma, strip, h);
        ctx.drawImage(src.g, x, 0, strip, h, x, dy, strip, h);
        ctx.drawImage(src.b, x, 0, strip, h, x, dy + chroma, strip, h);
      } else {
        ctx.drawImage(src.c, x, 0, strip, h, x, dy, strip, h);
      }
    }
  }

  if (split) ctx.globalCompositeOperation = 'source-over';
}

/* ----------------------------- Neon ------------------------------ */

export function drawNeon(fx: FxContext) {
  const { ctx, cfg, src, bands, w, h, dpr, t } = fx;
  const nn = cfg.neon;
  const glow = bandVal(bands, nn.glowBand, nn.glowAmount);
  const flick = bandVal(bands, nn.flickerBand, nn.flickerAmount);
  const pulse = bandVal(bands, nn.pulseBand, nn.pulseAmount);
  const hue = (cfg.hue + t * nn.hueSpeed * 25) % 360;

  // Hue-tint the text into the scratch canvas.
  const wctx = fx.work.getContext('2d')!;
  wctx.globalCompositeOperation = 'copy';
  wctx.drawImage(src.c, 0, 0);
  wctx.globalCompositeOperation = 'source-in';
  wctx.fillStyle = `hsl(${hue | 0},100%,65%)`;
  wctx.fillRect(0, 0, w, h);

  // Tube flicker: ambient shimmer plus audio-driven brown-outs.
  let alpha = 0.85 + 0.15 * Math.sin(t * 7);
  if (flick > 0.02 && Math.random() < flick * 0.35) alpha *= 0.25 + Math.random() * 0.5;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.shadowColor = `hsl(${hue | 0},100%,60%)`;
  ctx.shadowBlur = (12 + glow * 70) * dpr;
  ctx.drawImage(fx.work, 0, 0);
  ctx.drawImage(fx.work, 0, 0); // stacked pass for a hotter halo

  if (pulse > 0.02) {
    const sc = 1 + pulse * 0.08;
    ctx.globalAlpha = alpha * 0.35;
    ctx.drawImage(fx.work, (w - w * sc) / 2, (h - h * sc) / 2, w * sc, h * sc);
  }

  // White-hot tube core on top.
  ctx.shadowBlur = 0;
  ctx.globalAlpha = Math.min(1, alpha + 0.1) * 0.9;
  ctx.drawImage(src.c, 0, 0);
  ctx.restore();
}
