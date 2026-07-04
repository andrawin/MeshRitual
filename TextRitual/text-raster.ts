/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import type { FontChoice } from './types';

/** One sampled text pixel, coordinates centred on the buffer origin. */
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
 * canvas resolution, point density, ASCII cell size, or scroll mode changes.
 *
 * In fit mode the buffer is canvas-sized with the text block centred.
 * In scroll mode the buffer is one wide single-line strip the view tiles
 * across the screen as a marquee.
 */
export interface TextRaster {
  /** Crisp white text on transparent. */
  buffer: HTMLCanvasElement;
  /** Channel-tinted copies of the buffer (fit mode only; scroll mode tints per frame). */
  tintR: HTMLCanvasElement;
  tintG: HTMLCanvasElement;
  tintB: HTMLCanvasElement;
  points: TextPoint[];
  cells: AsciiCell[];
  /** ASCII cell size in device pixels. */
  cellPx: number;
  /** Buffer dimensions (device pixels). */
  w: number;
  h: number;
  scroll: boolean;
  empty: boolean;
}

const FAMILIES: Record<FontChoice, string> = {
  mono: '"Courier New", ui-monospace, Menlo, monospace',
  sans: '"Segoe UI", Helvetica, Arial, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  wide: 'Impact, "Arial Black", sans-serif',
};

/** Soft caps so dense text at high DPR cannot explode per-frame work. */
const MAX_POINTS = 22000;
const MAX_CELLS = 26000;
/** Widest scroll strip we allow before shrinking the font to compensate. */
const MAX_SCROLL_W = 16000;

function mkCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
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
  /** Marquee mode: lay the text out as one wide scrolling line. */
  scroll: boolean;
}): TextRaster {
  const { w, h, dpr } = opts;
  const lines = (opts.text || '').split('\n');
  const hasText = lines.some((l) => l.trim().length > 0);

  if (!hasText) {
    const buffer = mkCanvas(w, h);
    return {
      buffer,
      tintR: buffer, tintG: buffer, tintB: buffer,
      points: [], cells: [],
      cellPx: Math.max(5, Math.round(opts.cellSize * dpr)),
      w, h, scroll: opts.scroll, empty: true,
    };
  }

  const family = FAMILIES[opts.font] || FAMILIES.mono;
  let buffer: HTMLCanvasElement;
  let ctx: CanvasRenderingContext2D;
  let fontSize: number;

  if (opts.scroll) {
    // One wide single-line strip; multi-line input joins into a ticker.
    const content = lines.map((l) => l.trim()).filter(Boolean).join('   •   ');
    fontSize = Math.max(10, h * 0.2 * opts.scale);
    const probe = mkCanvas(1, 1).getContext('2d')!;
    probe.font = `900 ${fontSize}px ${family}`;
    let textW = probe.measureText(content).width;
    if (textW + fontSize * 2 > MAX_SCROLL_W) {
      const f = MAX_SCROLL_W / (textW + fontSize * 2);
      fontSize *= f;
      textW *= f;
    }
    buffer = mkCanvas(textW + fontSize * 2, fontSize * 1.6);
    ctx = buffer.getContext('2d', { willReadFrequently: true })!;
    ctx.font = `900 ${fontSize}px ${family}`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(content, buffer.width / 2, buffer.height / 2);
  } else {
    // Fit the whole block: measure at a probe size, scale to the canvas.
    buffer = mkCanvas(w, h);
    ctx = buffer.getContext('2d', { willReadFrequently: true })!;
    const probe = 100;
    ctx.font = `900 ${probe}px ${family}`;
    let maxLineW = 1;
    for (const line of lines) maxLineW = Math.max(maxLineW, ctx.measureText(line || ' ').width);
    const lineH = probe * 1.15;
    const fit = Math.min((w * 0.88) / maxLineW, (h * 0.72) / (lines.length * lineH));
    fontSize = Math.max(8, probe * fit * opts.scale);

    ctx.font = `900 ${fontSize}px ${family}`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lh = fontSize * 1.15;
    const y0 = h / 2 - ((lines.length - 1) * lh) / 2;
    lines.forEach((line, i) => ctx.fillText(line, w / 2, y0 + i * lh));
  }

  const bw = buffer.width;
  const bh = buffer.height;
  const img = ctx.getImageData(0, 0, bw, bh).data;
  const alphaAt = (x: number, y: number) => img[(y * bw + x) * 4 + 3];
  const fontCss = fontSize / dpr;

  // Point cloud samples. Clamp the gap so small multi-line text stays
  // legible (a glyph should span several samples), then grow it back if
  // the total count blows past the cap.
  const points: TextPoint[] = [];
  const gapCss = Math.min(opts.pointGap, Math.max(1.5, fontCss / 12));
  let gap = Math.max(2, Math.round(gapCss * dpr));
  for (;;) {
    points.length = 0;
    for (let y = 0; y < bh; y += gap) {
      for (let x = 0; x < bw; x += gap) {
        if (alphaAt(x, y) > 100) {
          points.push({
            x: x - bw / 2,
            y: y - bh / 2,
            z: Math.random() * 2 - 1,
            phase: Math.random(),
          });
        }
      }
    }
    if (points.length <= MAX_POINTS || gap > 64) break;
    gap += 1;
  }

  // ASCII grid coverage, with the same legibility clamp + count cap.
  const cellCss = Math.min(opts.cellSize, Math.max(4, fontCss / 6));
  let cellPx = Math.max(4, Math.round(cellCss * dpr));
  let cells: AsciiCell[] = [];
  for (;;) {
    cells = [];
    const step = Math.max(1, cellPx >> 2);
    for (let cy = 0; cy < bh; cy += cellPx) {
      for (let cx = 0; cx < bw; cx += cellPx) {
        let sum = 0;
        let count = 0;
        for (let y = cy; y < Math.min(bh, cy + cellPx); y += step) {
          for (let x = cx; x < Math.min(bw, cx + cellPx); x += step) {
            sum += alphaAt(x, y);
            count++;
          }
        }
        const cov = count ? sum / (count * 255) : 0;
        if (cov > 0.04) {
          cells.push({
            x: cx + cellPx / 2 - bw / 2,
            y: cy + cellPx / 2 - bh / 2,
            cov: Math.min(1, cov * 1.2),
          });
        }
      }
    }
    if (cells.length <= MAX_CELLS || cellPx > 128) break;
    cellPx = Math.round(cellPx * 1.3);
  }

  return {
    buffer,
    // Scroll mode tints the composed frame per frame instead.
    tintR: opts.scroll ? buffer : tinted(buffer, '#ff2033'),
    tintG: opts.scroll ? buffer : tinted(buffer, '#20ff55'),
    tintB: opts.scroll ? buffer : tinted(buffer, '#2050ff'),
    points,
    cells,
    cellPx,
    w: bw,
    h: bh,
    scroll: opts.scroll,
    empty: false,
  };
}
