import * as THREE from "three";

/**
 * The FI monogram as data: one source of truth for the hero scene, the intro
 * and the flat SVG mark. Glyph coordinates are y-up, origin at the F's foot;
 * 1 unit = 10 units of the SVG drawing in MonogramFallback.
 */

export const DEPTH = 0.55;
export const BEVEL = { thickness: 0.045, size: 0.035 };
/** Translation that centres the glyph on the origin. */
export const OFFSET = { x: -1.685, y: -1.7 } as const;
/** Glyph bounding height (F is 3.4 tall), used to map world ↔ pixels. */
export const GLYPH_H = 3.4;

/** F, drawn as a single outline so bevels read as one machined part. */
export const F_OUTLINE: [number, number][] = [
  [0, 0], [0.62, 0], [0.62, 1.45], [1.75, 1.45], [1.75, 2.05],
  [0.62, 2.05], [0.62, 2.8], [2.25, 2.8], [2.25, 3.4], [0, 3.4],
];
/** I, a shorter stem; its "dot" is a live node rendered separately. */
export const I_OUTLINE: [number, number][] = [[2.75, 0], [3.37, 0], [3.37, 2.5], [2.75, 2.5]];
export const DOT = { x: 3.06, y: 3.06, r: 0.3 } as const;

/**
 * The same glyph cut into machined parts (x0, y0, x1, y1). Together they tile
 * F + I exactly, so an exploded assembly closes back into the original mark.
 */
export const FRAGMENTS: [number, number, number, number][] = [
  [0, 0, 0.62, 1.45], // F stem, lower
  [0, 1.45, 0.62, 2.8], // F stem, middle
  [0, 2.8, 0.62, 3.4], // F stem, cap
  [0.62, 1.45, 1.75, 2.05], // F middle arm
  [0.62, 2.8, 1.45, 3.4], // F top arm, inner
  [1.45, 2.8, 2.25, 3.4], // F top arm, outer
  [2.75, 0, 3.37, 1.25], // I, lower
  [2.75, 1.25, 3.37, 2.5], // I, upper
];

function shapeOf(points: [number, number][]) {
  const s = new THREE.Shape();
  points.forEach(([x, y], k) => (k === 0 ? s.moveTo(x, y) : s.lineTo(x, y)));
  s.closePath();
  return s;
}

function extrude(shapes: THREE.Shape[], bevelSegments: number) {
  const geo = new THREE.ExtrudeGeometry(shapes, {
    depth: DEPTH,
    bevelEnabled: true,
    bevelThickness: BEVEL.thickness,
    bevelSize: BEVEL.size,
    bevelSegments,
    curveSegments: 1,
  });
  geo.translate(OFFSET.x, OFFSET.y, -DEPTH / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Solid extruded F + I, its crease edges, and the I's dot position (all centred). */
export function buildMonogram(bevelSegments = 4) {
  const geo = extrude([shapeOf(F_OUTLINE), shapeOf(I_OUTLINE)], bevelSegments);
  const edges = new THREE.EdgesGeometry(geo, 25);
  return { geo, edges, dot: new THREE.Vector3(DOT.x + OFFSET.x, DOT.y + OFFSET.y, 0) };
}

/** One extruded part per FRAGMENTS entry, each with its centroid (centred coords). */
export function buildFragments(bevelSegments = 2) {
  return FRAGMENTS.map(([x0, y0, x1, y1]) => {
    const geo = extrude([shapeOf([[x0, y0], [x1, y0], [x1, y1], [x0, y1]])], bevelSegments);
    const edges = new THREE.EdgesGeometry(geo, 25);
    const centroid = new THREE.Vector2((x0 + x1) / 2 + OFFSET.x, (y0 + y1) / 2 + OFFSET.y);
    return { geo, edges, centroid };
  });
}
