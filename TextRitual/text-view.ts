/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { LitElement, css, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { Analyser } from './analyser';
import { computeBands } from './audio-bands';
import { drawAscii, drawGlitch, drawNeon, drawPoints, drawWave, type FxContext, type FxState } from './effects';
import { buildRaster, type TextRaster } from './text-raster';
import type { Bands, TextRitualConfig } from './types';

/**
 * Fullscreen canvas that rasterizes the configured text once (per
 * text/font/size/resolution change) and re-renders it every frame through
 * the active effect, driven by the live audio bands.
 */
@customElement('text-ritual-view')
export class TextRitualView extends LitElement {
  private analyser: Analyser | null = null;
  private canvas!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D;
  private dpr = 1;

  private raster: TextRaster | null = null;
  private rasterKey = '';
  private state: FxState = { rot: 0, glitchEnv: 0, prevBeat: 0 };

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

  private resize() {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.max(1, Math.round(window.innerWidth * this.dpr));
    this.canvas.height = Math.max(1, Math.round(window.innerHeight * this.dpr));
  }

  /** Rebuild the text raster only when something it depends on changed. */
  private syncRaster() {
    const c = this.config;
    const key = [
      c.text, c.font, c.textScale, c.ascii.cell, c.points.density,
      this.canvas.width, this.canvas.height,
    ].join('');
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
    });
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
    if (!this.raster || this.raster.empty) return;

    const fx: FxContext = {
      ctx, w, h,
      dpr: this.dpr,
      t: this.t,
      dt,
      bands: this.lastBands,
      cfg: this.config,
      raster: this.raster,
      state: this.state,
    };

    switch (this.config.mode) {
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
