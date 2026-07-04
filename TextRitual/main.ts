/* tslint:disable */
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { LitElement, css, html } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import './text-view';
import type { Band, EffectMode, TextRitualConfig } from './types';

const STORAGE_KEY = 'text-ritual-settings-v1';
const MIDI_MAP_KEY = 'text-ritual-midi-map-v1';

interface MidiMapping {
  path: string;
  type: 'cc' | 'pb' | 'note';
}

function defaultConfig(): TextRitualConfig {
  return {
    fftSmoothing: 0.7,
    sensitivity: { low: 1.5, mid: 1.5, high: 2.5 },
    thresholds: { low: 0.15, mid: 0.15, high: 0.15 },
    mode: 'ascii',
    text: 'TEXT\nRITUAL',
    font: 'mono',
    textScale: 1.0,
    hue: 190,
    trail: 0.35,
    scroll: {
      enabled: false,
      speed: 120,
      speedBand: 'none',
      speedAmount: 1.0,
    },
    ascii: {
      cell: 14,
      ramp: 'classic',
      colored: false,
      pulseBand: 'low',
      pulseAmount: 1.0,
      jitterBand: 'mid',
      jitterAmount: 0.8,
      scrambleBand: 'high',
      scrambleAmount: 1.0,
    },
    points: {
      density: 5,
      size: 2.5,
      depth: 0.8,
      rotateSpeed: 1.0,
      explodeBand: 'low',
      explodeAmount: 1.0,
      waveBand: 'mid',
      waveAmount: 1.0,
      swirlBand: 'high',
      swirlAmount: 0.8,
      sizeBand: 'low',
      sizeAmount: 0.5,
    },
    glitch: {
      sliceBand: 'mid',
      sliceAmount: 1.0,
      rgbBand: 'high',
      rgbAmount: 1.0,
      blockBand: 'low',
      blockAmount: 0.8,
      beatEnabled: true,
      beatBand: 'low',
      beatThreshold: 0.45,
    },
    wave: {
      axis: 'horizontal',
      freq: 1.5,
      speed: 1.5,
      ampBand: 'low',
      ampAmount: 1.0,
      chromaBand: 'high',
      chromaAmount: 0.8,
    },
    neon: {
      hueSpeed: 0.6,
      glowBand: 'low',
      glowAmount: 1.0,
      flickerBand: 'high',
      flickerAmount: 0.8,
      pulseBand: 'mid',
      pulseAmount: 0.8,
    },
  };
}

@customElement('text-ritual-app')
export class TextRitualApp extends LitElement {
  @state() isRecording = false;
  @state() status = 'Type text · Ignite Audio';
  @state() error = '';
  @state() showSettings = true;

  // MIDI state
  @state() lastMidiMsg = 'Ready for MIDI...';
  @state() midiDevices: { id: string; name: string }[] = [];
  @state() selectedMidiId = 'all';
  @state() learningParam: string | null = null;
  @state() midiMappings: Record<string, MidiMapping> = JSON.parse(localStorage.getItem(MIDI_MAP_KEY) || '{}');
  @state() midiPulse = false;

  private pendingMidiUpdate = false;
  private saveTimeout: any = null;
  private monitorRaf = 0;

  @state() config: TextRitualConfig = this.loadSavedConfig();

  private loadSavedConfig(): TextRitualConfig {
    const base = defaultConfig();
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return base;
    try {
      const p = JSON.parse(saved);
      return {
        ...base,
        ...p,
        sensitivity: { ...base.sensitivity, ...(p.sensitivity || {}) },
        thresholds: { ...base.thresholds, ...(p.thresholds || {}) },
        scroll: { ...base.scroll, ...(p.scroll || {}) },
        ascii: { ...base.ascii, ...(p.ascii || {}) },
        points: { ...base.points, ...(p.points || {}) },
        glitch: { ...base.glitch, ...(p.glitch || {}) },
        wave: { ...base.wave, ...(p.wave || {}) },
        neon: { ...base.neon, ...(p.neon || {}) },
      };
    } catch (e) {
      return base;
    }
  }

  private audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
  @state() audioNode = this.audioContext.createGain();
  private mediaStream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;

  static styles = css`
    :host { font-family: 'Segoe UI', Tahoma, sans-serif; }

    #status {
      position: absolute; bottom: 20px; right: 20px; z-index: 10;
      color: rgba(255,255,255,0.6); font-size: 11px; text-transform: uppercase;
      background: rgba(0,0,0,0.3); padding: 4px 8px; border-radius: 4px;
      backdrop-filter: blur(2px); font-family: monospace; letter-spacing: 1px;
    }

    .settings-btn {
      position: absolute; top: 20px; right: 20px; z-index: 20;
      background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2);
      color: rgba(255,255,255,0.7); cursor: pointer; padding: 10px; border-radius: 8px;
      backdrop-filter: blur(10px); transition: 0.2s;
    }
    .settings-btn:hover { background: rgba(255,255,255,0.2); color: white; }
    .settings-btn svg { width: 30px; height: 30px; fill: currentColor; }

    .settings-panel {
      position: absolute; top: 0; right: 0; bottom: 0; width: 370px;
      background: rgba(8,10,16,0.96); backdrop-filter: blur(35px); z-index: 30;
      padding: 20px; transform: translateX(100%);
      transition: transform 0.3s cubic-bezier(0.4,0,0.2,1);
      overflow-y: auto; color: #ddd; border-left: 1px solid rgba(255,255,255,0.1);
    }
    .settings-panel.open { transform: translateX(0); }

    .panel-header {
      display: flex; justify-content: space-between; align-items: center;
      margin-bottom: 18px; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 10px;
    }
    .panel-header h2 { margin: 0; font-size: 1.1rem; font-weight: 500; color: white; }
    .icon-btn { background: none; border: none; color: #aaa; cursor: pointer; padding: 5px; border-radius: 4px; font-size: 1.2rem; line-height: 1; }
    .icon-btn:hover { color: white; background: rgba(255,255,255,0.1); }

    .monitor-container { background: #000; border: 1px solid #333; margin-bottom: 15px; border-radius: 4px; height: 70px; position: relative; overflow: hidden; }
    #monitorCanvas { width: 100%; height: 100%; display: block; }

    .setting-group { margin-bottom: 22px; }
    .group-title {
      text-transform: uppercase; font-size: 0.7rem; color: #22d3ee;
      margin-bottom: 12px; display: block; font-weight: bold;
      border-left: 3px solid #22d3ee; padding-left: 8px;
    }

    .control-row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; font-size: 0.85rem; gap: 8px; }
    .control-row label { flex: 1; color: #bbb; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

    input[type="range"] { width: 100px; accent-color: #22d3ee; }
    input[type="checkbox"] { accent-color: #22d3ee; }
    select { background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); color: white; padding: 4px 6px; border-radius: 4px; width: 110px; font-size: 0.8rem; }
    select.small { width: 84px; }

    textarea {
      width: 100%; box-sizing: border-box; background: rgba(255,255,255,0.06);
      border: 1px solid rgba(255,255,255,0.2); border-radius: 6px; color: white;
      font-family: monospace; font-size: 0.95rem; padding: 8px; resize: vertical;
      min-height: 54px;
    }
    textarea:focus { outline: 1px solid #22d3ee; }

    .midi-learn-btn {
      width: 18px; height: 18px; border-radius: 50%; border: 1px solid rgba(255,255,255,0.2);
      background: rgba(255,255,255,0.05); color: #888; font-size: 10px; display: flex;
      align-items: center; justify-content: center; cursor: pointer; transition: 0.2s; flex-shrink: 0;
    }
    .midi-learn-btn:hover { background: rgba(255,255,255,0.15); color: white; }
    .midi-learn-btn.active { background: #22d3ee; color: #001; border-color: #67e8f9; box-shadow: 0 0 8px #22d3ee; animation: pulse 1s infinite; }
    .midi-learn-btn.mapped { border-color: #10b981; color: #10b981; }

    @keyframes pulse { 0% { opacity: 1; } 50% { opacity: 0.5; } 100% { opacity: 1; } }

    .midi-log { font-family: monospace; font-size: 0.7rem; color: #10b981; background: rgba(16,185,129,0.1); padding: 6px 10px; border-radius: 4px; margin-top: 8px; display: block; border: 1px solid rgba(16,185,129,0.2); min-height: 28px; }
    .midi-log.learning { color: #f59e0b; background: rgba(245,158,11,0.1); border-color: #f59e0b; font-weight: bold; animation: pulse 1s infinite; }
    .midi-log.pulse { background: rgba(255,255,255,0.3); color: #fff; }

    .mapping-table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 0.65rem; color: #999; }
    .mapping-table th { text-align: left; padding: 4px; border-bottom: 1px solid #333; color: #bbb; }
    .mapping-table td { padding: 4px; border-bottom: 1px solid #222; }
    .del-map { cursor: pointer; color: #ef4444; border: none; background: none; font-size: 0.75rem; padding: 2px 4px; }

    .device-select { width: 100% !important; margin-top: 8px; font-size: 0.7rem; }

    .action-row { gap: 8px; justify-content: flex-start !important; flex-wrap: wrap; }
    .action-btn { background: rgba(255,255,255,0.05); color: white; padding: 8px 12px; border-radius: 6px; cursor: pointer; border: 1px solid rgba(255,255,255,0.1); transition: 0.2s; font-size: 0.75rem; }
    .action-btn:hover { background: rgba(255,255,255,0.15); }
    .action-btn.active { border-color: #22d3ee; color: #22d3ee; }
    .action-btn.small { padding: 4px 8px; font-size: 0.65rem; }

    .mode-toggle { display: grid; grid-template-columns: repeat(5, 1fr); gap: 0; margin-bottom: 8px; border: 1px solid rgba(255,255,255,0.15); border-radius: 6px; overflow: hidden; }
    .mode-toggle button { background: transparent; color: #aaa; border: none; padding: 8px 2px; cursor: pointer; font-size: 0.7rem; }
    .mode-toggle button.active { background: #22d3ee; color: #001018; font-weight: 600; }

    .empty-hint { font-size: 0.72rem; color: #777; line-height: 1.4; }
  `;

  firstUpdated() {
    this.initMidi();
    this.startMonitor();
  }

  /* ----------------------------- MIDI ----------------------------- */

  private initMidi = async () => {
    if (!navigator.requestMIDIAccess) {
      this.lastMidiMsg = 'MIDI not supported in this browser.';
      return;
    }
    try {
      this.lastMidiMsg = 'Requesting MIDI access...';
      const access = await navigator.requestMIDIAccess({ sysex: true });
      const updateDevicesList = () => {
        const devs: { id: string; name: string }[] = [];
        access.inputs.forEach((input) => devs.push({ id: input.id, name: input.name || 'Unknown Device' }));
        this.midiDevices = devs;
        if (!this.learningParam) this.lastMidiMsg = devs.length > 0 ? `Ready. ${devs.length} devices.` : 'No devices found.';
        (this as any).requestUpdate();
      };
      const setupInput = (input: any) => {
        input.onmidimessage = (msg: any) => {
          const deviceId = msg.target?.id || msg.srcElement?.id;
          if (this.selectedMidiId !== 'all' && deviceId !== this.selectedMidiId) return;
          this.handleMidiMessage(msg);
        };
      };
      access.inputs.forEach(setupInput);
      updateDevicesList();
      access.onstatechange = (e: any) => {
        if (e.port.type === 'input') {
          if (e.port.state === 'connected') setupInput(e.port);
          updateDevicesList();
        }
      };
    } catch (err) {
      this.lastMidiMsg = 'MIDI Access Denied or busy.';
    }
  };

  private handleMidiMessage = (msg: any) => {
    const [status, data1, data2] = msg.data;
    if (status >= 0xf0) return;
    const channel = status & 0x0f;
    const msgType = status & 0xf0;
    if (msgType === 0xe0) this.processMidiEvent(`pb-${channel}`, (data2 << 7) | data1, 'pb');
    else if (msgType === 0xb0) this.processMidiEvent(`cc-${channel}-${data1}`, data2, 'cc');
    else if (msgType === 0x90 && data2 > 0) this.processMidiEvent(`note-${channel}-${data1}`, data2, 'note');
  };

  private processMidiEvent = (id: string, value: number, type: 'cc' | 'pb' | 'note') => {
    this.midiPulse = true;
    setTimeout(() => { this.midiPulse = false; (this as any).requestUpdate(); }, 80);
    if (this.learningParam) {
      this.midiMappings = { ...this.midiMappings, [id]: { path: this.learningParam, type } };
      localStorage.setItem(MIDI_MAP_KEY, JSON.stringify(this.midiMappings));
      this.lastMidiMsg = `BOUND: ${id.toUpperCase()} to ${this.learningParam.split('.').pop()}`;
      this.learningParam = null;
    } else {
      const mapping = this.midiMappings[id];
      if (mapping) {
        const normalized = type === 'pb' ? value / 16383 : value / 127;
        this.lastMidiMsg = `${id.toUpperCase()} [${Math.round(normalized * 100)}%]`;
        this.applyNormalizedValue(mapping.path, normalized);
      } else {
        this.lastMidiMsg = `${id.toUpperCase()} value: ${value} (Unmapped)`;
      }
    }
    (this as any).requestUpdate();
  };

  private getParamRange = (path: string) => {
    const rangeMap: Record<string, { min: number; max: number }> = {
      'sensitivity.low': { min: 0, max: 5 },
      'sensitivity.mid': { min: 0, max: 5 },
      'sensitivity.high': { min: 0, max: 10 },
      fftSmoothing: { min: 0, max: 0.95 },
      textScale: { min: 0.2, max: 2 },
      hue: { min: 0, max: 360 },
      trail: { min: 0, max: 0.95 },
      'ascii.cell': { min: 6, max: 36 },
      'points.density': { min: 2, max: 12 },
      'points.size': { min: 1, max: 10 },
      'points.depth': { min: 0, max: 2 },
      'points.rotateSpeed': { min: 0, max: 5 },
      'scroll.speed': { min: 10, max: 600 },
      'wave.freq': { min: 0.2, max: 5 },
      'wave.speed': { min: 0, max: 5 },
      'neon.hueSpeed': { min: 0, max: 5 },
      'glitch.beatThreshold': { min: 0.05, max: 1 },
    };
    if (rangeMap[path]) return rangeMap[path];
    if (path.endsWith('.amount') || path.endsWith('Amount')) return { min: 0, max: 3 };
    if (path.includes('thresholds')) return { min: 0, max: 1 };
    return { min: 0, max: 1 };
  };

  private applyNormalizedValue = (path: string, norm: number) => {
    const range = this.getParamRange(path);
    let scaled = range.min + norm * (range.max - range.min);
    if (path === 'ascii.cell' || path === 'points.density') scaled = Math.round(scaled);
    const keys = path.split('.');
    let ref: any = this.config;
    for (let i = 0; i < keys.length - 1; i++) {
      if (!ref[keys[i]]) ref[keys[i]] = {};
      ref = ref[keys[i]];
    }
    if (ref[keys[keys.length - 1]] !== scaled) {
      ref[keys[keys.length - 1]] = scaled;
      if (!this.pendingMidiUpdate) {
        this.pendingMidiUpdate = true;
        requestAnimationFrame(() => {
          this.config = { ...this.config };
          this.pendingMidiUpdate = false;
          clearTimeout(this.saveTimeout);
          this.saveTimeout = setTimeout(() => this.persist(), 1500);
        });
      }
    }
  };

  private toggleMidiLearn = (path: string) => {
    this.learningParam = this.learningParam === path ? null : path;
    this.lastMidiMsg = this.learningParam ? 'LEARN: Move slider/knob...' : 'Learn mode off.';
    (this as any).requestUpdate();
  };

  private deleteMapping = (id: string) => {
    const m = { ...this.midiMappings };
    delete m[id];
    this.midiMappings = m;
    localStorage.setItem(MIDI_MAP_KEY, JSON.stringify(this.midiMappings));
    (this as any).requestUpdate();
  };

  private isMapped(path: string) {
    return Object.values(this.midiMappings).some((m) => m.path === path);
  }

  /* --------------------------- Audio ----------------------------- */

  private startRecording = async () => {
    if (this.isRecording) return;
    try {
      this.status = 'Initializing mic...';
      if (this.audioContext.state === 'suspended') await this.audioContext.resume();
      this.mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        video: false,
      });
      this.sourceNode = this.audioContext.createMediaStreamSource(this.mediaStream);
      this.sourceNode.connect(this.audioNode);
      this.isRecording = true;
      this.error = '';
      this.status = 'Reactive';
    } catch (err: any) {
      this.error = `Microphone error: ${err.message}`;
      this.stopRecording();
    }
  };

  private stopRecording = () => {
    this.isRecording = false;
    if (this.sourceNode) { this.sourceNode.disconnect(); this.sourceNode = null; }
    if (this.mediaStream) { this.mediaStream.getTracks().forEach((t) => t.stop()); this.mediaStream = null; }
    this.status = 'Audio paused';
  };

  private startMonitor = () => {
    const draw = () => {
      this.monitorRaf = requestAnimationFrame(draw);
      if (!this.showSettings) return;
      const view = this.shadowRoot?.querySelector('text-ritual-view') as any;
      const canvas = this.shadowRoot?.querySelector('#monitorCanvas') as HTMLCanvasElement;
      if (!view || !canvas) return;
      const ctx = canvas.getContext('2d');
      const data = view.getBandData?.();
      if (!ctx || !data) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const bands = [
        { val: data.rawLow, threshold: this.config.thresholds.low, col: '#3b82f6', label: 'LOW' },
        { val: data.rawMid, threshold: this.config.thresholds.mid, col: '#10b981', label: 'MID' },
        { val: data.rawHigh, threshold: this.config.thresholds.high, col: '#ef4444', label: 'HIGH' },
      ];
      const w = canvas.width / 3;
      bands.forEach((b, i) => {
        const h = Math.min(1, b.val) * canvas.height;
        ctx.fillStyle = b.col + '66';
        ctx.fillRect(i * w, canvas.height - h, w - 2, h);
        const thY = (1 - b.threshold) * canvas.height;
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 2]);
        ctx.beginPath();
        ctx.moveTo(i * w, thY);
        ctx.lineTo((i + 1) * w - 2, thY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = b.val > b.threshold ? '#fff' : '#ffffff44';
        ctx.font = 'bold 10px monospace';
        ctx.fillText(b.label, i * w + 5, 14);
      });
    };
    draw();
  };

  /* --------------------------- Config ---------------------------- */

  private persist = () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(this.config));
  };

  private updateConfig = (key: string, value: any) => {
    const keys = key.split('.');
    let ref: any = this.config;
    for (let i = 0; i < keys.length - 1; i++) {
      ref[keys[i]] = { ...ref[keys[i]] };
      ref = ref[keys[i]];
    }
    ref[keys[keys.length - 1]] = value;
    this.config = { ...this.config };
    this.persist();
  };

  /* ----------------------------- UI ------------------------------ */

  private renderSlider = (label: string, path: string, min: number, max: number, step: number) => {
    const value = path.split('.').reduce((o, i) => o[i], this.config as any);
    return html`
      <div class="control-row">
        <label>${label}</label>
        <button class="midi-learn-btn ${this.learningParam === path ? 'active' : ''} ${this.isMapped(path) ? 'mapped' : ''}"
          @click=${() => this.toggleMidiLearn(path)}>●</button>
        <input type="range" min=${min} max=${max} step=${step} .value=${String(value)}
          @input=${(e: any) => this.updateConfig(path, parseFloat(e.target.value))} />
      </div>
    `;
  };

  private renderBandSelect = (path: string, value: Band) => html`
    <select class="small" .value=${value} @change=${(e: any) => this.updateConfig(path, e.target.value)}>
      <option value="none">None</option>
      <option value="low">Low</option>
      <option value="mid">Mid</option>
      <option value="high">High</option>
    </select>
  `;

  /** A "Label [band] / amount-slider" pair for `${base}Band` + `${base}Amount`. */
  private renderBandAmount = (label: string, base: string) => {
    const band = `${base}Band`.split('.').reduce((o, i) => o[i], this.config as any) as Band;
    return html`
      <div class="control-row"><label>${label}</label>
        ${this.renderBandSelect(`${base}Band`, band)}
      </div>
      ${this.renderSlider(`${label} Amt`, `${base}Amount`, 0, 3, 0.05)}
    `;
  };

  private renderAsciiControls() {
    const a = this.config.ascii;
    return html`
      ${this.renderSlider('Cell Size', 'ascii.cell', 6, 36, 1)}
      <div class="control-row"><label>Charset</label>
        <select class="small" .value=${a.ramp} @change=${(e: any) => this.updateConfig('ascii.ramp', e.target.value)}>
          <option value="classic">Classic</option>
          <option value="blocks">Blocks</option>
          <option value="binary">Binary</option>
          <option value="glyph">Glyph</option>
        </select>
      </div>
      <div class="control-row"><label>Rainbow color</label>
        <input type="checkbox" ?checked=${a.colored} @change=${(e: any) => this.updateConfig('ascii.colored', e.target.checked)} />
      </div>
      ${this.renderBandAmount('Pulse', 'ascii.pulse')}
      ${this.renderBandAmount('Jitter', 'ascii.jitter')}
      ${this.renderBandAmount('Scramble', 'ascii.scramble')}
    `;
  }

  private renderPointsControls() {
    return html`
      ${this.renderSlider('Point Gap', 'points.density', 2, 12, 1)}
      ${this.renderSlider('Point Size', 'points.size', 1, 10, 0.5)}
      ${this.renderSlider('Depth', 'points.depth', 0, 2, 0.05)}
      ${this.renderSlider('Rotate Speed', 'points.rotateSpeed', 0, 5, 0.1)}
      ${this.renderBandAmount('Explode', 'points.explode')}
      ${this.renderBandAmount('Wave', 'points.wave')}
      ${this.renderBandAmount('Swirl', 'points.swirl')}
      ${this.renderBandAmount('Size Pulse', 'points.size')}
    `;
  }

  private renderGlitchControls() {
    const g = this.config.glitch;
    return html`
      ${this.renderBandAmount('Slices', 'glitch.slice')}
      ${this.renderBandAmount('RGB Split', 'glitch.rgb')}
      ${this.renderBandAmount('Blocks', 'glitch.block')}
      <div style="margin-top:14px;border-top:1px solid rgba(255,255,255,0.08);padding-top:12px;">
        <div class="control-row"><label><strong>Beat burst</strong></label>
          <input type="checkbox" ?checked=${g.beatEnabled} @change=${(e: any) => this.updateConfig('glitch.beatEnabled', e.target.checked)} />
          ${this.renderBandSelect('glitch.beatBand', g.beatBand)}
        </div>
        ${this.renderSlider('Beat Sensitivity', 'glitch.beatThreshold', 0.05, 1, 0.01)}
      </div>
    `;
  }

  private renderWaveControls() {
    const w = this.config.wave;
    return html`
      <div class="control-row"><label>Axis</label>
        <select class="small" .value=${w.axis} @change=${(e: any) => this.updateConfig('wave.axis', e.target.value)}>
          <option value="horizontal">Rows</option>
          <option value="vertical">Columns</option>
        </select>
      </div>
      ${this.renderSlider('Frequency', 'wave.freq', 0.2, 5, 0.05)}
      ${this.renderSlider('Speed', 'wave.speed', 0, 5, 0.05)}
      ${this.renderBandAmount('Amplitude', 'wave.amp')}
      ${this.renderBandAmount('Chroma', 'wave.chroma')}
    `;
  }

  private renderNeonControls() {
    return html`
      ${this.renderSlider('Hue Drift', 'neon.hueSpeed', 0, 5, 0.05)}
      ${this.renderBandAmount('Glow', 'neon.glow')}
      ${this.renderBandAmount('Flicker', 'neon.flicker')}
      ${this.renderBandAmount('Pulse', 'neon.pulse')}
    `;
  }

  private renderModeControls() {
    switch (this.config.mode) {
      case 'ascii': return this.renderAsciiControls();
      case 'points': return this.renderPointsControls();
      case 'glitch': return this.renderGlitchControls();
      case 'wave': return this.renderWaveControls();
      case 'neon': return this.renderNeonControls();
    }
  }

  private renderSettings() {
    const modes: { id: EffectMode; label: string }[] = [
      { id: 'ascii', label: 'ASCII' },
      { id: 'points', label: 'Points' },
      { id: 'glitch', label: 'Glitch' },
      { id: 'wave', label: 'Wave' },
      { id: 'neon', label: 'Neon' },
    ];
    const titles: Record<EffectMode, string> = {
      ascii: 'ASCII · Character Grid',
      points: 'Point Cloud · 3D Particles',
      glitch: 'Glitch · Signal Corruption',
      wave: 'Wave · Liquid Distortion',
      neon: 'Neon · Sign Glow',
    };
    return html`
      <div class="settings-panel ${this.showSettings ? 'open' : ''}">
        <div class="panel-header">
          <h2>Text Ritual</h2>
          <button class="icon-btn" @click=${() => (this.showSettings = false)}>&times;</button>
        </div>

        <div class="monitor-container"><canvas id="monitorCanvas" width="300" height="70"></canvas></div>

        <!-- TEXT -->
        <div class="setting-group">
          <span class="group-title">Text</span>
          <textarea rows="2" .value=${this.config.text} placeholder="Type something..."
            @input=${(e: any) => this.updateConfig('text', e.target.value)}></textarea>
          <div class="control-row" style="margin-top:10px;"><label>Font</label>
            <select class="small" .value=${this.config.font} @change=${(e: any) => this.updateConfig('font', e.target.value)}>
              <option value="mono">Mono</option>
              <option value="sans">Sans</option>
              <option value="serif">Serif</option>
              <option value="wide">Wide</option>
            </select>
          </div>
          ${this.renderSlider('Size', 'textScale', 0.2, 2, 0.05)}
          <div class="control-row"><label>Scroll (ticker)</label>
            <input type="checkbox" ?checked=${this.config.scroll.enabled}
              @change=${(e: any) => this.updateConfig('scroll.enabled', e.target.checked)} />
          </div>
          ${this.config.scroll.enabled
            ? html`
                ${this.renderSlider('Scroll Speed', 'scroll.speed', 10, 600, 5)}
                ${this.renderBandAmount('Speed Boost', 'scroll.speed')}
              `
            : ''}
        </div>

        <!-- MODE -->
        <div class="setting-group">
          <span class="group-title">Effect Mode</span>
          <div class="mode-toggle">
            ${modes.map((m) => html`
              <button class=${this.config.mode === m.id ? 'active' : ''}
                @click=${() => this.updateConfig('mode', m.id)}>${m.label}</button>
            `)}
          </div>
        </div>

        <!-- ACTIVE EFFECT -->
        <div class="setting-group">
          <span class="group-title">${titles[this.config.mode]}</span>
          ${this.config.text.trim().length === 0
            ? html`<div class="empty-hint">Type some text above — every effect reads it live. Wire each behaviour to Low / Mid / High.</div>`
            : this.renderModeControls()}
        </div>

        <!-- SCENE -->
        <div class="setting-group">
          <span class="group-title">Scene</span>
          ${this.renderSlider('Base Hue', 'hue', 0, 360, 1)}
          ${this.renderSlider('Trails', 'trail', 0, 0.95, 0.05)}
        </div>

        <!-- RESPONSE -->
        <div class="setting-group">
          <span class="group-title">Response Profile</span>
          ${this.renderSlider('FFT Smoothing', 'fftSmoothing', 0, 0.95, 0.05)}
          ${this.renderSlider('Low Gain', 'sensitivity.low', 0, 5, 0.1)}
          ${this.renderSlider('Mid Gain', 'sensitivity.mid', 0, 5, 0.1)}
          ${this.renderSlider('High Gain', 'sensitivity.high', 0, 10, 0.1)}
        </div>

        <!-- GATES -->
        <div class="setting-group">
          <span class="group-title">Noise Gates</span>
          ${this.renderSlider('Low Gate', 'thresholds.low', 0, 1, 0.01)}
          ${this.renderSlider('Mid Gate', 'thresholds.mid', 0, 1, 0.01)}
          ${this.renderSlider('High Gate', 'thresholds.high', 0, 1, 0.01)}
        </div>

        <!-- MIDI -->
        <div class="setting-group">
          <span class="group-title">MIDI Bridge</span>
          <div class="midi-log ${this.midiPulse ? 'pulse' : ''} ${this.learningParam ? 'learning' : ''}">
            ${this.learningParam ? 'LEARNING...' : this.lastMidiMsg}
          </div>
          <select class="device-select" @change=${(e: any) => (this.selectedMidiId = e.target.value)} .value=${this.selectedMidiId}>
            <option value="all">Listen to All Devices</option>
            ${this.midiDevices.map((d) => html`<option value=${d.id}>Only: ${d.name}</option>`)}
          </select>
          ${Object.keys(this.midiMappings).length > 0
            ? html`<table class="mapping-table">
                <thead><tr><th>ID</th><th>Target</th><th></th></tr></thead>
                <tbody>
                  ${Object.entries(this.midiMappings).map(
                    ([id, map]) => html`<tr>
                      <td>${id.toUpperCase()}</td>
                      <td>${map.path.split('.').slice(-2).join('.')}</td>
                      <td style="text-align:right;"><button class="del-map" @click=${() => this.deleteMapping(id)}>🗑️</button></td>
                    </tr>`,
                  )}
                </tbody>
              </table>`
            : ''}
          <div class="control-row action-row" style="margin-top:10px;">
            <button class="action-btn small" @click=${this.initMidi}>Hardware Scan</button>
            <button class="action-btn small" @click=${() => { this.midiMappings = {}; localStorage.removeItem(MIDI_MAP_KEY); (this as any).requestUpdate(); }}>Clear Mappings</button>
          </div>
        </div>

        <!-- SYSTEM -->
        <div class="setting-group">
          <span class="group-title">System</span>
          <div class="control-row action-row">
            <button class="action-btn ${this.isRecording ? 'active' : ''}" @click=${this.isRecording ? this.stopRecording : this.startRecording}>
              ${this.isRecording ? 'Kill Audio' : 'Ignite Audio'}
            </button>
          </div>
        </div>
      </div>
    `;
  }

  render() {
    return html`
      <div>
        <button class="settings-btn" @click=${() => (this.showSettings = !this.showSettings)}>
          <svg viewBox="0 0 24 24"><path d="M19.14,12.94c0.04-0.3,0.06-0.61,0.06-0.94c0-0.32-0.02-0.64-0.07-0.94l2.03-1.58c0.18-0.14,0.23-0.41,0.12-0.61 l-1.92-3.32c-0.12-0.22-0.37-0.29-0.59-0.22l-2.39,0.96c-0.5-0.38-1.03-0.7-1.62-0.94L14.4,2.81c-0.04-0.24-0.24-0.41-0.48-0.41 h-3.84c-0.24,0-0.43,0.17-0.47,0.41L9.25,5.35C8.66,5.59,8.12,5.92,7.63,6.29L5.24,5.33c-0.22-0.08-0.47,0-0.59,0.22L2.74,8.87 C2.62,9.08,2.66,9.34,2.86,9.48l2.03,1.58C4.84,11.36,4.8,11.69,4.8,12s0.02,0.64,0.07,0.94l-2.03,1.58 c-0.18,0.14-0.23,0.41-0.12,0.61l1.92,3.32c0.12,0.22,0.37,0.29,0.59,0.22l2.39-0.96c0.5,0.38,1.03,0.7,1.62,0.94l0.36,2.54 c0.05,0.24,0.24,0.41,0.48,0.41h3.84c0.24,0,0.44-0.17,0.47-0.41l0.36-2.54c0.59-0.24,1.13-0.56,1.62-0.94l2.39,0.96 c0.22,0.08,0.47,0,0.59-0.22l1.92-3.32c0.12-0.22,0.07-0.47-0.12-0.61L19.14,12.94z M12,15.6c-1.98,0-3.6-1.62-3.6-3.6 s1.62-3.6,3.6-3.6s3.6,1.62,3.6,3.6S13.98,15.6,12,15.6z" /></svg>
        </button>
        ${this.renderSettings()}
        <div id="status">${this.error || this.status}</div>
        <text-ritual-view
          .config=${this.config}
          .inputNode=${this.audioNode}></text-ritual-view>
      </div>
    `;
  }
}
