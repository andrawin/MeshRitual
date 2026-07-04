# Text Ritual

Type text and render it through five **audio-reactive** effect engines.
Built on the same audio + band-allocation backbone as MeshRitual /
FrameRitual / ShaderRitual: Low / Mid / High bands with sensitivity, noise
gates, FFT smoothing, a live band monitor, and **MIDI-learn** on every slider.

## The five engines

### 1. ASCII
The text is sampled into a character grid — each cell's glyph coverage picks a
character from a ramp (`Classic`, `Blocks`, `Binary`, or katakana `Glyph`).
Audio drives:
- **Pulse** — brightness + ramp density (denser characters on loud)
- **Jitter** — per-cell positional shake
- **Scramble** — cells "boil" into random characters

### 2. Point Cloud
Text pixels become a 3D particle field (each point gets a stable depth) that
auto-rotates with perspective projection and additive blending. Audio drives:
- **Explode** — radial burst from the centre (per-point variation)
- **Wave** — depth ripple across the field
- **Swirl** — rotation speed boost
- **Size Pulse** — point size

`Point Gap` controls density (soft-capped so huge screens stay smooth).

### 3. Glitch
Signal-corruption pass over the rasterized text:
- **Slices** — horizontal band displacement
- **RGB Split** — red/blue channel separation
- **Blocks** — random block corruption

Plus a **beat burst**: the rising edge of a chosen band past a threshold fires
a full-intensity glitch hit that decays over ~300 ms (like MeshRitual's
physics beat trigger).

### 4. Wave
Liquid distortion — the text is drawn in thin strips, each displaced by a
travelling sine. Choose row or column axis, frequency, and speed. Audio drives
**Amplitude** and **Chroma** (RGB fringing on the peaks).

### 5. Neon
The text becomes a neon sign: hue-drifting glow halo, white-hot core, tube
**Flicker** brown-outs on a band, **Glow** radius on another, and a **Pulse**
ghost that swells with the beat.

Global **Scene** controls: base hue and **Trails** (translucent clear for
motion smear — great with Points and Glitch).

## Scroll (ticker) mode

Turn on **Scroll (ticker)** in the Text group and the whole text — including
multi-line paragraphs — is laid out as one big single line that scrolls across
the screen as a marquee, in every effect. **Scroll Speed** sets the base rate
and **Speed Boost** wires an audio band into it (up to 3× on hits). This is
also the best way to display long text: in fit mode a many-line paragraph
must shrink to fit the screen (sampling density auto-adjusts to keep it
legible, but small is small); the ticker keeps the glyphs large.

## Architecture

| File | Responsibility |
| --- | --- |
| `analyser.ts` | Web Audio `AnalyserNode` FFT wrapper (shared with MeshRitual) |
| `audio-bands.ts` | Splits FFT into Low/Mid/High, sensitivity + noise gate (shared) |
| `text-raster.ts` | Rasterizes the text once: white buffer (fit block or wide scroll strip), RGB-tinted copies, point samples, ASCII cell coverage |
| `effects.ts` | The five per-frame effect renderers + shared FX state |
| `text-view.ts` | Fullscreen canvas: render loop, trails, raster cache, effect dispatch |
| `main.ts` | Lit UI: text input, mode toggle, per-effect band wiring, MIDI, metering |
| `types.ts` | Shared config types |

## How a band reaches the text

Each frame `text-view.ts` computes gated Low/Mid/High, then the active effect
resolves every behaviour as `value = band === 'none' ? 0 : bands[band] * amount`
— identical to how MeshRitual drives its parts. The raster (text bitmap,
points, ASCII cells) is only rebuilt when the text, font, size, density, or
resolution changes; per-frame work is pure drawing.

## Run locally

```bash
npm install
npm run dev
```

The dev server auto-opens a chromeless **app-mode window** (no URL or
bookmark bars — a clean visualizer surface) via Chrome/Chromium/Edge,
falling back to your default browser; it's also reachable at
**http://localhost:8891**. Open the gear → type your text → pick an effect →
**Ignite Audio** → play sound near the mic. Try `Glitch` with the beat burst
on Low, or `Points` with Trails up.

## Notes / extending

- Add a new effect by extending `EffectMode` in `types.ts`, writing a
  `draw*` function in `effects.ts`, and adding a case in
  `text-view.ts#renderLoop` plus a control group in `main.ts`.
- All sliders are MIDI-learnable; ranges live in `main.ts#getParamRange`.
