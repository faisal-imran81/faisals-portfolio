/**
 * THE FIRST BUILD — one clock drives the whole opener (seconds from the first
 * rendered frame). The WebGL scene, the SVG fallback and the DOM layers all read
 * from here, so the pen, the pulse, the light sweep and the name stay locked.
 *
 * The five beats perform the tagline: draft it, build it, break it, learn from
 * it, ship it.
 */
export const T = {
  draw: 0.12, // pen leaves the origin and plots the outline
  drawEnd: 0.95,
  extrude: 0.72, // the flat drawing turns and gains depth
  extrudeEnd: 1.38,
  solid: 0.98, // graphite is machined in under a scan line
  solidEnd: 1.46,
  dot: 1.34, // the I's node ignites
  explode: 1.56, // exploded assembly
  explodeEnd: 1.86,
  pulse: 1.84, // energy pulse runs through the parts…
  pulseEnd: 2.16,
  rebuildDur: 0.28, // …and each part snaps home as the pulse passes it
  travel: 2.46, // the mark settles into its place on the homepage
  travelEnd: 3.06,
  sweep: 2.5, // light sweep crosses the screen and reveals the name
  sweepEnd: 2.92,
  exit: 3.78, // overlay dissolves into the homepage
  exitDur: 0.7,
} as const;

export const PHASES = [
  { at: 0, label: "Draft" },
  { at: T.extrude, label: "Build" },
  { at: T.explode, label: "Break" },
  { at: T.pulse, label: "Learn" },
  { at: T.sweep, label: "Ship" },
] as const;

/** Pulse x-range in glyph space (centred units), shared by scene and fallback. */
export const PULSE_X = [-2.4, 2.4] as const;

/**
 * Glyph height (px) while the mark is being built. Bound by width too, so on a
 * phone the whole blueprint dial (≈2.9× the glyph) still frames the screen.
 */
export const buildGlyphPx = (w: number, h: number) => Math.min(0.36 * h, 0.36 * w);
/** The construction dial's radius relative to the glyph height (50 vs 34 drawing units). */
export const DIAL_TO_GLYPH = 50 / 34;

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const span = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
export const ease = {
  inOutCubic: (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
  inOutQuart: (x: number) => (x < 0.5 ? 8 * x ** 4 : 1 - Math.pow(-2 * x + 2, 4) / 2),
  outExpo: (x: number) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x)),
  outBack: (x: number, s = 1.4) => 1 + (s + 1) * Math.pow(x - 1, 3) + s * Math.pow(x - 1, 2),
};

/** When the pulse front reaches glyph-space x, and when that part is home again. */
export function rebuildWindow(x: number) {
  const k = (x - PULSE_X[0]) / (PULSE_X[1] - PULSE_X[0]);
  const start = T.pulse + clamp01(k) * (T.pulseEnd - T.pulse) + 0.03;
  return [start, start + T.rebuildDur] as const;
}

/** Deterministic exploded-view offset for part `i` at centroid (cx, cy). */
export function explodeOffset(i: number, cx: number, cy: number) {
  const len = Math.hypot(cx, cy) || 1;
  return {
    x: (cx / len) * 0.85 + (cx > 0 ? 0.25 : -0.25),
    y: (cy / len) * 0.75,
    z: [0.9, -0.7, 1.4, 0.35, -1.1, 0.8, -0.45, 1.15, 0.6][i % 9],
    rz: [0.1, -0.08, 0.14, -0.12, 0.06, -0.16, 0.09, -0.07, 0.12][i % 9],
    rx: [-0.18, 0.12, 0.2, -0.1, 0.16, -0.22, 0.1, -0.14, 0.2][i % 9],
  };
}
