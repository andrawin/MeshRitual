/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import type { FontChoice } from './types';

/** One sampled text pixel, coordinates centred on the canvas origin. */
export interface TextPoint {
  x: number;
  y: number;
  /** Depth in [-1, 1], assigned at build time. */
  z: number;
  /** Stable per-point random in [0, 1) for variation. */
  phase: number;
}

/** One ASCII grid cell with its glyph coverage. */
export interface AsciiCell {
  x: number;
  y: number;
  /** 0..1 average alpha of the cell. */
  cov: number;
}

/**
 * Everything the effects need, rebuilt whenever the text, font, size,
 * canvas resolution, point density, or ASCII cell size changes.
 */
export interface TextRaster {
  /** Crisp white text on transparent, at full canvas resolution. */
  buffer: HTMLCanvasElement;
  /** Channel-tinted copies of the buffer for RGB split / chroma. */
  tintR: HTMLCanvasElement;
  tintG: HTMLCanvasElement;
  tintB: HTMLCanvasElement;
  /** Scratch canvas for per-frame tinting (neon hue). */
  work: HTMLCanvasElement;
  points: TextPoint[];
  cells: AsciiCell[];
  /** ASCII cell size in device pixels. */
  cellPx: number;
  w: number;
  h: number;
  empty: boolean;
}

const FAMILIES: Record<FontChoice, string> = {
  mono: '"Courier New", ui-monospace, Menlo, monospace',
  sans: '"Segoe UI", Helvetica, Arial, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  wide: 'Impact, "Arial Black", sans-serif',
};

/** Soft cap so dense text at high DPR cannot explode the point count. */
const MAX_POINTS = 22000;

function mkCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  return c;
}

function tinted(buffer: HTMLCanvasElement, color: string): HTMLCanvasElement {
  const c = mkCanvas(buffer.width, buffer.height);
  const ctx = c.getContext('2d')!;
  ctx.drawImage(buffer, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, c.width, c.height);
  return c;
}

export function buildRaster(opts: {
  text: string;
  font: FontChoice;
  scale: number;
  w: number;
  h: number;
  dpr: number;
  /** Point sample gap in CSS pixels. */
  pointGap: number;
  /** ASCII cell size in CSS pixels. */
  cellSize: number;
}): TextRaster {
  const { w, h, dpr } = opts;
  const buffer = mkCanvas(w, h);
  const ctx = buffer.getContext('2d', { willReadFrequently: true })!;

  const lines = (opts.text || '').split('\n');
  const hasText = lines.some((l) => l.trim().length > 0);
  const cellPx = Math.max(5, Math.round(opts.cellSize * dpr));

  if (!hasText) {
    return {
      buffer,
      tintR: buffer, tintG: buffer, tintB: buffer,
      work: mkCanvas(w, h),
      points: [], cells: [], cellPx, w, h, empty: true,
    };
  }

  // Fit the text block: measure at a probe size, scale to the canvas.
  const family = FAMILIES[opts.font] || FAMILIES.mono;
  const probe = 100;
  ctx.font = `900 ${probe}px ${family}`;
  let maxLineW = 1;
  for (const line of lines) maxLineW = Math.max(maxLineW, ctx.measureText(line || ' ').width);
  const lineH = probe * 1.15;
  const fit = Math.min((w * 0.88) / maxLineW, (h * 0.72) / (lines.length * lineH));
  const fontSize = Math.max(8, probe * fit * opts.scale);

  ctx.font = `900 ${fontSize}px ${family}`;
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lh = fontSize * 1.15;
  const y0 = h / 2 - ((lines.length - 1) * lh) / 2;
  lines.forEach((line, i) => ctx.fillText(line, w / 2, y0 + i * lh));

  const img = ctx.getImageData(0, 0, w, h).data;
  const alphaAt = (x: number, y: number) => img[(y * w + x) * 4 + 3];

  // Point cloud samples.
  const points: TextPoint[] = [];
  let gap = Math.max(2, Math.round(opts.pointGap * dpr));
  for (;;) {
    points.length = 0;
    for (let y = 0; y < h; y += gap) {
      for (let x = 0; x < w; x += gap) {
        if (alphaAt(x, y) > 100) {
          points.push({
            x: x - w / 2,
            y: y - h / 2,
            z: Math.random() * 2 - 1,
            phase: Math.random(),
          });
        }
      }
    }
    if (points.length <= MAX_POINTS || gap > 64) break;
    gap += 1;
  }

  // ASCII grid coverage.
  const cells: AsciiCell[] = [];
  const step = Math.max(1, cellPx >> 2);
  for (let cy = 0; cy < h; cy += cellPx) {
    for (let cx = 0; cx < w; cx += cellPx) {
      let sum = 0;
      let count = 0;
      for (let y = cy; y < Math.min(h, cy + cellPx); y += step) {
        for (let x = cx; x < Math.min(w, cx + cellPx); x += step) {
          sum += alphaAt(x, y);
          count++;
        }
      }
      const cov = count ? sum / (count * 255) : 0;
      if (cov > 0.04) {
        cells.push({
          x: cx + cellPx / 2 - w / 2,
          y: cy + cellPx / 2 - h / 2,
          cov: Math.min(1, cov * 1.2),
        });
      }
    }
  }

  return {
    buffer,
    tintR: tinted(buffer, '#ff2033'),
    tintG: tinted(buffer, '#20ff55'),
    tintB: tinted(buffer, '#2050ff'),
    work: mkCanvas(w, h),
    points,
    cells,
    cellPx,
    w,
    h,
    empty: false,
  };
}
