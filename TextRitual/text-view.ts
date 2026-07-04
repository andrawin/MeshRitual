/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { LitElement, css, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { Analyser } from './analyser';
import { computeBands } from './audio-bands';
import {
  bandVal, drawAscii, drawGlitch, drawNeon, drawPoints, drawWave,
  type FxContext, type FxSrc, type FxState,
} from './effects';
import { buildRaster, type TextRaster } from './text-raster';
import type { Bands, TextRitualConfig } from './types';

/**
 * Fullscreen canvas that rasterizes the configured text once (per
 * text/font/size/resolution/scroll change) and re-renders it every frame
 * through the active effect, driven by the live audio bands.
 *
 * In scroll (marquee) mode the wide single-line raster is tiled into a
 * canvas-sized frame each frame for the buffer effects, while ASCII and
 * point-cloud wrap their sample coordinates directly.
 */
@customElement('text-ritual-view')
export class TextRitualView extends LitElement {
  private analyser: Analyser | null = null;
  private canvas!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D;
  private dpr = 1;

  private raster: TextRaster | null = null;
  private rasterKey = '';
  private state: FxState = { rot: 0, glitchEnv: 0, prevBeat: 0, scrollX: 0 };

  // Canvas-sized scratch surfaces (recreated on resize).
  private work!: HTMLCanvasElement;
  private frame!: HTMLCanvasElement;
  private frameR!: HTMLCanvasElement;
  private frameG!: HTMLCanvasElement;
  private frameB!: HTMLCanvasElement;

  private prevTime = performance.now();
  private t = 0;
  private lastBands: Bands = { low: 0, mid: 0, high: 0, rawLow: 0, rawMid: 0, rawHigh: 0 };

  @property({ type: Object }) config!: TextRitualConfig;

  @property()
  set inputNode(node: AudioNode) {
    this.analyser = new Analyser(node);
    if (this.config) this.analyser.smoothing = this.config.fftSmoothing;
  }

  static styles = css`
    canvas {
      width: 100% !important;
      height: 100% !important;
      position: absolute;
      inset: 0;
      display: block;
    }
  `;

  getBandData() {
    return this.lastBands;
  }

  protected firstUpdated() {
    this.canvas = this.shadowRoot!.querySelector('canvas')!;
    this.ctx = this.canvas.getContext('2d')!;
    this.resize();
    window.addEventListener('resize', () => this.resize());
    this.renderLoop();
  }

  updated(changed: Map<string, any>) {
    if (changed.has('config') && this.analyser && this.config) {
      this.analyser.smoothing = this.config.fftSmoothing;
    }
  }

  private mkScratch(w: number, h: number): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  private resize() {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(window.innerWidth * this.dpr));
    const h = Math.max(1, Math.round(window.innerHeight * this.dpr));
    this.canvas.width = w;
    this.canvas.height = h;
    this.work = this.mkScratch(w, h);
    this.frame = this.mkScratch(w, h);
    this.frameR = this.mkScratch(w, h);
    this.frameG = this.mkScratch(w, h);
    this.frameB = this.mkScratch(w, h);
  }

  /** Rebuild the text raster only when something it depends on changed. */
  private syncRaster() {
    const c = this.config;
    const key = [
      c.text, c.font, c.textScale, c.ascii.cell, c.points.density,
      c.scroll.enabled, this.canvas.width, this.canvas.height,
    ].join('');
    if (key === this.rasterKey) return;
    this.rasterKey = key;
    this.raster = buildRaster({
      text: c.text,
      font: c.font,
      scale: c.textScale,
      w: this.canvas.width,
      h: this.canvas.height,
      dpr: this.dpr,
      pointGap: c.points.density,
      cellSize: c.ascii.cell,
      scroll: c.scroll.enabled,
    });
    this.state.scrollX = 0;
  }

  /** Tile the wide scroll strip into a canvas-sized frame at the current offset. */
  private composeFrame(raster: TextRaster) {
    const w = this.canvas.width;
    const h = this.canvas.height;
    const fc = this.frame.getContext('2d')!;
    fc.globalCompositeOperation = 'source-over';
    fc.clearRect(0, 0, w, h);
    const W = raster.w;
    const y0 = (h - raster.h) / 2;
    let s = w / 2 - W / 2 - this.state.scrollX;
    s = ((s % W) + W) % W - W;
    for (let x = s; x < w; x += W) fc.drawImage(raster.buffer, x, y0);
  }

  private tintInto(dst: HTMLCanvasElement, color: string) {
    const c = dst.getContext('2d')!;
    c.globalCompositeOperation = 'copy';
    c.drawImage(this.frame, 0, 0);
    c.globalCompositeOperation = 'source-in';
    c.fillStyle = color;
    c.fillRect(0, 0, dst.width, dst.height);
  }

  private renderLoop = () => {
    requestAnimationFrame(this.renderLoop);
    if (!this.ctx || !this.config) return;

    const now = performance.now();
    const dt = Math.min(0.05, (now - this.prevTime) / 1000);
    this.prevTime = now;
    this.t += dt;

    if (this.analyser) {
      this.analyser.update();
      this.lastBands = computeBands(this.analyser.data, this.config.sensitivity, this.config.thresholds);
    }

    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;

    // Reset state, then clear — with trails, the clear is translucent.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    const trail = Math.min(0.95, Math.max(0, this.config.trail ?? 0));
    ctx.fillStyle = `rgba(5,6,10,${(1 - trail).toFixed(3)})`;
    ctx.fillRect(0, 0, w, h);

    this.syncRaster();
    const raster = this.raster;
    if (!raster || raster.empty) return;

    const mode = this.config.mode;
    let src: FxSrc = { c: raster.buffer, r: raster.tintR, g: raster.tintG, b: raster.tintB };
    let scrollW = 0;

    const sc = this.config.scroll;
    if (sc.enabled) {
      scrollW = raster.w;
      const speed = sc.speed * this.dpr * (1 + bandVal(this.lastBands, sc.speedBand, sc.speedAmount) * 2);
      this.state.scrollX = (this.state.scrollX + speed * dt) % scrollW;
      // Buffer effects read a canvas-sized frame with the strip tiled in.
      if (mode === 'glitch' || mode === 'wave' || mode === 'neon') {
        this.composeFrame(raster);
        if (mode !== 'neon') {
          this.tintInto(this.frameR, '#ff2033');
          this.tintInto(this.frameG, '#20ff55');
          this.tintInto(this.frameB, '#2050ff');
        }
        src = { c: this.frame, r: this.frameR, g: this.frameG, b: this.frameB };
      }
    }

    const fx: FxContext = {
      ctx, w, h,
      dpr: this.dpr,
      t: this.t,
      dt,
      bands: this.lastBands,
      cfg: this.config,
      raster,
      src,
      work: this.work,
      state: this.state,
      scrollW,
    };

    switch (mode) {
      case 'ascii': drawAscii(fx); break;
      case 'points': drawPoints(fx); break;
      case 'glitch': drawGlitch(fx); break;
      case 'wave': drawWave(fx); break;
      case 'neon': drawNeon(fx); break;
    }
  };

  protected render() {
    return html`<canvas></canvas>`;
  }
}
