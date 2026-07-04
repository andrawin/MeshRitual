/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** Audio frequency band a parameter can be wired to. */
export type Band = 'none' | 'low' | 'mid' | 'high';

/** The five text-effect engines. */
export type EffectMode = 'ascii' | 'points' | 'glitch' | 'wave' | 'neon';

/** Character ramps available in ASCII mode. */
export type AsciiRamp = 'classic' | 'blocks' | 'binary' | 'glyph';

/** Font family choices for the source text. */
export type FontChoice = 'mono' | 'sans' | 'serif' | 'wide';

/** ASCII mode: text becomes a grid of density-mapped characters. */
export interface AsciiSetting {
  /** Grid cell size in CSS pixels. */
  cell: number;
  ramp: AsciiRamp;
  /** Rainbow the characters instead of using the scene hue. */
  colored: boolean;
  pulseBand: Band;
  pulseAmount: number;
  jitterBand: Band;
  jitterAmount: number;
  scrambleBand: Band;
  scrambleAmount: number;
}

/** Point-cloud mode: text pixels become a rotating 3D particle field. */
export interface PointsSetting {
  /** Sample gap in CSS pixels — lower is denser. */
  density: number;
  size: number;
  depth: number;
  rotateSpeed: number;
  explodeBand: Band;
  explodeAmount: number;
  waveBand: Band;
  waveAmount: number;
  swirlBand: Band;
  swirlAmount: number;
  sizeBand: Band;
  sizeAmount: number;
}

/** Glitch mode: slice displacement, RGB split, block corruption. */
export interface GlitchSetting {
  sliceBand: Band;
  sliceAmount: number;
  rgbBand: Band;
  rgbAmount: number;
  blockBand: Band;
  blockAmount: number;
  /** Rising edge of beatBand past beatThreshold fires a glitch burst. */
  beatEnabled: boolean;
  beatBand: Band;
  beatThreshold: number;
}

/** Wave mode: liquid strip displacement with chromatic fringing. */
export interface WaveSetting {
  axis: 'horizontal' | 'vertical';
  freq: number;
  speed: number;
  ampBand: Band;
  ampAmount: number;
  chromaBand: Band;
  chromaAmount: number;
}

/** Neon mode: glowing sign with hue drift, flicker, and pulse ghost. */
export interface NeonSetting {
  hueSpeed: number;
  glowBand: Band;
  glowAmount: number;
  flickerBand: Band;
  flickerAmount: number;
  pulseBand: Band;
  pulseAmount: number;
}

/** Marquee mode: text scrolls as one wide line, in every effect. */
export interface ScrollSetting {
  enabled: boolean;
  /** Base speed in CSS pixels per second. */
  speed: number;
  /** Audio boost: speed multiplies up to 3x on this band. */
  speedBand: Band;
  speedAmount: number;
}

export interface TextRitualConfig {
  fftSmoothing: number;
  sensitivity: { low: number; mid: number; high: number };
  thresholds: { low: number; mid: number; high: number };
  mode: EffectMode;
  text: string;
  font: FontChoice;
  textScale: number;
  /** Base hue (degrees) shared by all effects. */
  hue: number;
  /** 0 = hard clear each frame, towards 1 = long motion trails. */
  trail: number;
  scroll: ScrollSetting;
  ascii: AsciiSetting;
  points: PointsSetting;
  glitch: GlitchSetting;
  wave: WaveSetting;
  neon: NeonSetting;
}

/** Live audio band readout (post-sensitivity raw + post-gate values). */
export interface Bands {
  low: number;
  mid: number;
  high: number;
  rawLow: number;
  rawMid: number;
  rawHigh: number;
}
