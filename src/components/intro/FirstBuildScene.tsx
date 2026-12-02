"use client";

/**
 * THE FIRST BUILD — the intro's WebGL stage.
 *
 * A plotter pen drafts the FI monogram on a blueprint dial, the drawing is
 * extruded and machined into graphite, broken into an exploded assembly, swept
 * by an energy pulse that sends every part home, and finally settles at the exact
 * pixel position and scale of the homepage's monogram so the hand-off is a
 * match cut. Every frame is a pure function of the shared clock in ./timeline.
 */

import { Canvas, useFrame } from "@react-three/fiber";
import { Environment, Lightformer } from "@react-three/drei";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { BEVEL, DEPTH, DOT, F_OUTLINE, GLYPH_H, I_OUTLINE, OFFSET, buildFragments, buildMonogram } from "@/components/three/monogram";
import { PULSE_X, T, buildGlyphPx, ease, explodeOffset, rebuildWindow, span } from "./timeline";

/** Where the homepage's monogram sits, in viewport pixels (h = glyph height). */
/**
 * The hero monogram's box in viewport pixels: its centre, its size (the hero
 * canvas is square) and `h`, the glyph height of the flat SVG mark drawn in it.
 */
export type IntroTarget = { cx: number; cy: number; size: number; h: number } | null;

type Props = {
  lite: boolean;
  targetRef: RefObject<IntroTarget>;
  /** DOM readout that follows the pen (coordinates in drawing millimetres). */
  penRef: RefObject<HTMLDivElement | null>;
  freezeAt?: number;
  onReady: () => void;
};

const LIME = new THREE.Color("#c8f135");
const PAPER = new THREE.Color("#efece4");
/**
 * The hero's camera (FIScene): the intro shoots with the very same lens, and
 * steers a virtual square frame with setViewOffset — centred on the screen while
 * building, then onto the hero canvas — so the hand-off is pixel-exact.
 */
const HERO_Z = 10.5;
const HERO_FOV = 38;
const HERO_VIEW = 2 * HERO_Z * Math.tan(THREE.MathUtils.degToRad(HERO_FOV / 2));
/** The hero rig's resting pose and its smaller scale on narrow canvases. */
const HERO_POSE = { x: 0.12, y: -0.35 } as const;
const heroScale = (canvas: number) => (canvas < 520 ? 0.95 : 1);
const FRONT = DEPTH / 2 + BEVEL.thickness;
const lerp = THREE.MathUtils.lerp;
const TMP = new THREE.Vector3();

/* ───────────────────────── drafting geometry ───────────────────────── */

const v2 = (x: number, y: number) => new THREE.Vector2(x, y);

function resample(src: THREE.Vector2[], step = 0.025) {
  const out = [src[0].clone()];
  for (let k = 1; k < src.length; k++) {
    const a = src[k - 1];
    const b = src[k];
    const n = Math.max(1, Math.ceil(a.distanceTo(b) / step));
    for (let j = 1; j <= n; j++) out.push(a.clone().lerp(b, j / n));
  }
  return out;
}

const glyphPath = (pts: [number, number][]) => resample([...pts, pts[0]].map(([x, y]) => v2(x + OFFSET.x, y + OFFSET.y)));

function arc(cx: number, cy: number, rx: number, ry: number, rot: number, n: number, start = Math.PI / 2, dir = -1) {
  const pts: THREE.Vector2[] = [];
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  for (let k = 0; k <= n; k++) {
    const a = start + dir * (k / n) * Math.PI * 2;
    const x = Math.cos(a) * rx;
    const y = Math.sin(a) * ry;
    pts.push(v2(cx + x * c - y * s, cy + x * s + y * c));
  }
  return pts;
}

type Seg = { line: number; pts: THREE.Vector2[]; cum: number[]; len: number };

/** The pen's route: travel (pen up) → F → travel → I → travel → dot. */
function plotPlan() {
  const dotC = v2(DOT.x + OFFSET.x, DOT.y + OFFSET.y);
  const paths = [glyphPath(F_OUTLINE), glyphPath(I_OUTLINE), arc(dotC.x, dotC.y, DOT.r, DOT.r, 0, 48)];
  const segs: Seg[] = [];
  const mk = (line: number, pts: THREE.Vector2[], weight: number): Seg => {
    const cum = [0];
    for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + pts[k].distanceTo(pts[k - 1]) * weight);
    return { line, pts, cum, len: cum[cum.length - 1] };
  };
  let pen = v2(0, 0);
  paths.forEach((p, i) => {
    segs.push(mk(-1, resample([pen, p[0]], 0.05), 0.5)); // pen-up moves are quicker
    segs.push(mk(i, p, 1));
    pen = p[p.length - 1];
  });
  return { paths, segs, total: segs.reduce((a, s) => a + s.len, 0) };
}

function lineFrom(pts: THREE.Vector2[], z: number, mat: THREE.LineBasicMaterial) {
  const geo = new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(p.x, p.y, z)));
  geo.setDrawRange(0, 0);
  return new THREE.Line(geo, mat);
}

function segmentsFrom(pairs: number[], mat: THREE.LineBasicMaterial) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pairs, 3));
  return new THREE.LineSegments(geo, mat);
}

function radialTexture(stops: [number, string][]) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  stops.forEach(([o, col]) => g.addColorStop(o, col));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* ───────────────────────── the build ───────────────────────── */

function Build({ lite, clockRef, targetRef, penRef }: { lite: boolean; clockRef: RefObject<number>; targetRef: RefObject<IntroTarget>; penRef: Props["penRef"] }) {
  const kit = useMemo(() => {
    const { geo, edges, dot } = buildMonogram(lite ? 2 : 4);
    const frags = buildFragments(lite ? 1 : 2);
    const clip = new THREE.Plane(new THREE.Vector3(0, -1, 0), -100);

    const solidMat = lite
      ? new THREE.MeshStandardMaterial({ color: "#3b3b36", metalness: 0.6, roughness: 0.36, envMapIntensity: 1.25 })
      : new THREE.MeshPhysicalMaterial({ color: "#3b3b36", metalness: 0.6, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.18, envMapIntensity: 1.25 });
    solidMat.emissive = LIME.clone();
    solidMat.emissiveIntensity = 0;
    const fragMats = frags.map(() => solidMat.clone());
    solidMat.clippingPlanes = [clip];
    const edgeMat = new THREE.LineBasicMaterial({ color: LIME, transparent: true, opacity: 0, depthWrite: false });
    const ghostMat = new THREE.LineBasicMaterial({ color: PAPER, transparent: true, opacity: 0, depthWrite: false });
    const fragEdgeMats = frags.map(() => edgeMat.clone());

    // pen-plotted outline
    const plan = plotPlan();
    const inkMat = new THREE.LineBasicMaterial({ color: LIME, transparent: true, opacity: 1, depthWrite: false, toneMapped: false });
    const inkLines = plan.paths.map((p) => lineFrom(p, FRONT, inkMat));

    // construction drawing — the same dial, orbits and crosshair as the homepage's flat mark
    const conMat = new THREE.LineBasicMaterial({ color: PAPER, transparent: true, opacity: 0.13, depthWrite: false });
    const tickMat = new THREE.LineBasicMaterial({ color: PAPER, transparent: true, opacity: 0.2, depthWrite: false });
    const dial = lineFrom(arc(0, 0, 5, 5, 0, 160), 0, conMat);
    const orbitA = lineFrom(arc(0, 0, 3.4, 1.1, 0.314, 120, Math.PI, 1), 0, conMat);
    const orbitB = lineFrom(arc(0, 0, 4.2, 1.5, -0.419, 120, 0, 1), 0, conMat);
    const tickPairs: number[] = [];
    for (let k = 0; k < 60; k++) {
      const a = Math.PI / 2 - (k / 60) * Math.PI * 2;
      const l = k % 5 === 0 ? 0.3 : 0.12;
      tickPairs.push(Math.cos(a) * 5, Math.sin(a) * 5, 0, Math.cos(a) * (5 - l), Math.sin(a) * (5 - l), 0);
    }
    const ticks = segmentsFrom(tickPairs, tickMat);
    ticks.geometry.setDrawRange(0, 0);
    const stubs = segmentsFrom([-5.8, 0, 0, -4.4, 0, 0, 4.4, 0, 0, 5.8, 0, 0, 0, -5.8, 0, 0, -4.4, 0, 0, 4.4, 0, 0, 5.8, 0], conMat);
    stubs.geometry.setDrawRange(0, 0);

    // CAD guides that track the pen
    const guideMat = new THREE.LineBasicMaterial({ color: PAPER, transparent: true, opacity: 0, depthWrite: false });
    const guides = segmentsFrom([-60, 0, 0, 60, 0, 0, 0, -60, 0, 0, 60, 0], guideMat);

    // pulse sheet outline (unit square in the YZ plane)
    const sheetEdgeMat = new THREE.LineBasicMaterial({ color: LIME, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
    const sheetEdge = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, -0.5, -0.5), new THREE.Vector3(0, 0.5, -0.5), new THREE.Vector3(0, 0.5, 0.5), new THREE.Vector3(0, -0.5, 0.5)]),
      sheetEdgeMat,
    );

    const glow = radialTexture([[0, "rgba(200,241,53,0.95)"], [0.25, "rgba(200,241,53,0.35)"], [1, "rgba(200,241,53,0)"]]);
    const offsets = frags.map((f, i) => explodeOffset(i, f.centroid.x, f.centroid.y));
    const dotOffset = explodeOffset(8, dot.x, dot.y);
    const windows = frags.map((f) => rebuildWindow(f.centroid.x));
    const dotWindow = rebuildWindow(dot.x);
    const rebuilt = Math.max(dotWindow[1], ...windows.map((w) => w[1]));

    return {
      geo, edges, dot, frags, clip, solidMat, fragMats, edgeMat, ghostMat, fragEdgeMats, plan, inkMat, inkLines,
      conMat, tickMat, dial, orbitA, orbitB, ticks, stubs, guideMat, guides, sheetEdgeMat, sheetEdge, glow,
      offsets, dotOffset, windows, dotWindow, rebuilt,
    };
  }, [lite]);

  useEffect(
    () => () => {
      const k = kit;
      [k.geo, k.edges, ...k.frags.flatMap((f) => [f.geo, f.edges])].forEach((g) => g.dispose());
      [...k.inkLines, k.dial, k.orbitA, k.orbitB, k.ticks, k.stubs, k.guides, k.sheetEdge].forEach((o) => o.geometry.dispose());
      [k.solidMat, ...k.fragMats, k.edgeMat, k.ghostMat, ...k.fragEdgeMats, k.inkMat, k.conMat, k.tickMat, k.guideMat, k.sheetEdgeMat].forEach((m) => m.dispose());
      k.glow.dispose();
    },
    [kit],
  );

  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const solid = useRef<THREE.Group>(null);
  const fragRefs = useRef<(THREE.Group | null)[]>([]);
  const dotRef = useRef<THREE.Group>(null);
  const halo = useRef<THREE.Mesh>(null);
  const pen = useRef<THREE.Group>(null);
  const scan = useRef<THREE.Group>(null);
  const sheet = useRef<THREE.Group>(null);
  const sheetMat = useRef<THREE.MeshBasicMaterial>(null);
  const pulseLight = useRef<THREE.PointLight>(null);
  const sweepLight = useRef<THREE.PointLight>(null);
  const scanMats = useRef<(THREE.MeshBasicMaterial | null)[]>([]);
  const penMats = useRef<(THREE.MeshBasicMaterial | null)[]>([]);
  // three objects are mutated every frame; hand them to the frame loop through a ref
  const live = useRef(kit);
  useEffect(() => {
    live.current = kit;
  }, [kit]);

  useFrame(({ size, camera }) => {
    const kit = live.current;
    const t = clockRef.current;
    const g = root.current;
    if (!g || !body.current || !solid.current) return;
    const travel = ease.inOutQuart(span(t, T.travel, T.travelEnd));
    const { width: W, height: H } = size;

    /* framing: a virtual square frame of the hero's lens — centre stage while
       building, then exactly over the hero canvas, where its own scene takes over */
    const tg = targetRef.current;
    const buildFrame = buildGlyphPx(W, H) / (GLYPH_H / HERO_VIEW);
    const end = tg ?? { cx: W / 2, cy: H / 2, size: buildFrame * 0.7 };
    const frame = lerp(buildFrame, end.size, travel);
    const fx = lerp(W / 2, end.cx, travel);
    const fy = lerp(H / 2, end.cy, travel);
    const cam = camera as THREE.PerspectiveCamera;
    cam.aspect = 1;
    cam.setViewOffset(frame, frame, frame / 2 - fx, frame / 2 - fy, W, H);
    cam.updateProjectionMatrix();

    const sc = lerp(1, tg ? heroScale(tg.size) : 1, travel);
    g.position.set(0, 0, 0);
    g.scale.setScalar(sc);
    const turn = ease.inOutCubic(span(t, T.extrude, T.extrudeEnd + 0.1));
    const drift = ease.inOutCubic(span(t, T.extrudeEnd, T.travel)) * 0.18;
    g.rotation.set(lerp(0.22 * turn, HERO_POSE.x, travel), lerp(-0.62 * turn - drift, HERO_POSE.y, travel), 0);

    /* 01 draft: the pen plots the outline while the dial is drawn around it */
    const d = ease.inOutCubic(span(t, T.draw, T.drawEnd)) * kit.plan.total;
    let acc = 0;
    let px = 0;
    let py = 0;
    for (const seg of kit.plan.segs) {
      const local = d - acc;
      let count = 0;
      if (local >= seg.len) {
        count = seg.pts.length;
        const last = seg.pts[seg.pts.length - 1];
        px = last.x;
        py = last.y;
      } else if (local > 0) {
        let k = 1;
        while (k < seg.cum.length - 1 && seg.cum[k] < local) k++;
        const f = (local - seg.cum[k - 1]) / (seg.cum[k] - seg.cum[k - 1] || 1);
        px = lerp(seg.pts[k - 1].x, seg.pts[k].x, f);
        py = lerp(seg.pts[k - 1].y, seg.pts[k].y, f);
        count = k;
      }
      if (seg.line >= 0) kit.inkLines[seg.line].geometry.setDrawRange(0, count);
      acc += seg.len;
      if (local < seg.len) break;
    }
    kit.inkMat.opacity = 1 - span(t, T.solid + 0.1, T.solidEnd + 0.25);

    const dial = ease.inOutCubic(span(t, 0.02, 0.9));
    kit.dial.geometry.setDrawRange(0, Math.ceil(dial * 161));
    kit.ticks.geometry.setDrawRange(0, Math.floor(span(t, 0.08, 0.95) * 60) * 2);
    kit.orbitA.geometry.setDrawRange(0, Math.ceil(ease.inOutCubic(span(t, 0.3, 1.0)) * 121));
    kit.orbitB.geometry.setDrawRange(0, Math.ceil(ease.inOutCubic(span(t, 0.4, 1.1)) * 121));
    kit.stubs.geometry.setDrawRange(0, Math.floor(span(t, 0.2, 0.7) * 4) * 2);
    // dim the construction while the part is the subject, restore it for the hand-off
    const focus = span(t, T.extrude, T.extrude + 0.3) * (1 - span(t, T.travel, T.travelEnd));
    kit.conMat.opacity = (0.13 - focus * 0.06) * (1 - travel);
    kit.tickMat.opacity = (0.2 - focus * 0.08) * (1 - travel);
    kit.ghostMat.opacity = 0.1 * travel; // the hero's exploded-drawing ghost

    const penOn = span(t, 0, 0.08) * (1 - span(t, T.drawEnd, T.drawEnd + 0.15));
    if (pen.current) {
      pen.current.position.set(px, py, FRONT * 0.01);
      pen.current.visible = penOn > 0.01;
      const blink = t < T.draw ? 0.75 + 0.25 * Math.sin(t * 30) : 1;
      penMats.current.forEach((m) => m && (m.opacity = penOn * blink));
    }
    kit.guides.position.set(px, py, 0);
    kit.guideMat.opacity = 0.1 * penOn;

    /* 02 build: extrude the drawing, then machine graphite in under a scan line */
    body.current.scale.z = Math.max(0.002, ease.inOutCubic(span(t, T.extrude, T.extrudeEnd)));
    const edgeIn = span(t, T.extrude - 0.08, T.extrude + 0.22);
    const settle = span(t, T.solidEnd, T.solidEnd + 0.4);
    kit.edgeMat.opacity = edgeIn * (0.95 - 0.6 * settle); // rests at the hero's 0.35

    const machining = ease.inOutCubic(span(t, T.solid, T.solidEnd));
    const half = 2.4 * sc;
    const clipY = g.position.y + lerp(-half, half, machining);
    kit.clip.constant = machining >= 1 ? 100 : clipY;
    const broken = t >= T.explode && t < kit.rebuilt;
    solid.current.visible = t >= T.solid && !broken;

    if (scan.current) {
      const s = Math.sin(Math.PI * span(t, T.solid - 0.04, T.solidEnd + 0.04));
      scan.current.visible = s > 0.001;
      scan.current.position.set(g.position.x, clipY, 2);
      scan.current.scale.setScalar(sc);
      scanMats.current.forEach((m, i) => m && (m.opacity = s * (i === 0 ? 1 : 0.55)));
    }

    /* the I's node ignites */
    const ign = span(t, T.dot, T.dot + 0.32);
    if (dotRef.current) dotRef.current.scale.setScalar(Math.max(0.0001, ease.outBack(ign, 2.2)));
    if (halo.current) {
      const m = halo.current.material as THREE.MeshBasicMaterial;
      const k = t > T.dot ? ((t - T.dot) * 1.1) % 1 : 0;
      halo.current.scale.setScalar(1 + k * 2.2);
      m.opacity = t > T.dot ? (1 - k) * 0.35 : 0;
    }

    /* 03 break · 04 learn: exploded assembly, a pulse sends each part home */
    const pulseX = lerp(PULSE_X[0], PULSE_X[1], span(t, T.pulse, T.pulseEnd));
    const pulseEnv = Math.sin(Math.PI * span(t, T.pulse - 0.05, T.pulseEnd + 0.07));
    const part = (i: number, w: readonly [number, number]) => {
      const out = ease.outExpo(span(t, T.explode + i * 0.014, T.explodeEnd));
      const home = ease.inOutQuart(span(t, w[0], w[1]));
      return out * (1 - home);
    };
    kit.frags.forEach((f, i) => {
      const grp = fragRefs.current[i];
      if (!grp) return;
      grp.visible = broken;
      if (!broken) return;
      const o = kit.offsets[i];
      const a = part(i, kit.windows[i]);
      grp.position.set(o.x * a, o.y * a, o.z * a);
      grp.rotation.set(o.rx * a, 0, o.rz * a);
      const hit = pulseEnv * Math.exp(-(((f.centroid.x + o.x * a - pulseX) / 0.45) ** 2));
      const land = Math.sin(Math.PI * span(t, kit.windows[i][1] - 0.05, kit.windows[i][1] + 0.18));
      kit.fragMats[i].emissiveIntensity = hit * 0.85 + land * 0.3;
      kit.fragEdgeMats[i].opacity = 0.55 + 0.45 * Math.max(hit, land);
    });
    if (dotRef.current) {
      const o = kit.dotOffset;
      const a = broken ? part(8, kit.dotWindow) : 0;
      dotRef.current.position.set(kit.dot.x + o.x * a, kit.dot.y + o.y * a, o.z * a);
    }
    if (sheet.current && sheetMat.current) {
      sheet.current.visible = pulseEnv > 0.001;
      sheet.current.position.x = pulseX;
      sheetMat.current.opacity = 0.055 * pulseEnv;
      kit.sheetEdgeMat.opacity = 0.85 * pulseEnv;
    }
    if (pulseLight.current) {
      pulseLight.current.position.set(pulseX, 0, 1.2);
      pulseLight.current.intensity = 9 * pulseEnv;
    }
    // a final, quiet flash along the reassembled edges
    const sealed = Math.sin(Math.PI * span(t, kit.rebuilt - 0.02, kit.rebuilt + 0.3));
    kit.solidMat.emissiveIntensity = sealed * 0.12;
    if (t >= kit.rebuilt) kit.edgeMat.opacity = Math.max(kit.edgeMat.opacity, 0.35 + sealed * 0.5);

    /* 05 ship: the DOM light sweep crosses the frame; this light rides with it */
    if (sweepLight.current) {
      const k = span(t, T.sweep, T.sweepEnd);
      const px = lerp(-60, W + 60, ease.inOutCubic(k)); // rides with the DOM sweep
      sweepLight.current.position.set(((px - fx) * HERO_VIEW) / frame, 0.6, 3);
      sweepLight.current.intensity = 26 * Math.sin(Math.PI * k);
    }

    /* pen readout in the DOM */
    const el = penRef.current;
    if (el) {
      g.updateMatrixWorld();
      const tmp = TMP.set(px, py, 0).applyMatrix4(g.matrixWorld).project(camera);
      el.style.transform = `translate3d(${((tmp.x + 1) / 2) * W}px, ${((1 - tmp.y) / 2) * H}px, 0)`;
      el.style.opacity = String(span(t, T.draw, T.draw + 0.1) * (1 - span(t, T.drawEnd - 0.05, T.drawEnd + 0.1)));
      el.textContent = `X ${((px - OFFSET.x) * 10).toFixed(2).padStart(5, "0")}  Y ${((py - OFFSET.y) * 10).toFixed(2).padStart(5, "0")}`;
    }
  });

  return (
    <>
      <group ref={root}>
        {/* construction drawing (flat, never extruded) */}
        <primitive object={kit.dial} />
        <primitive object={kit.ticks} />
        <primitive object={kit.orbitA} />
        <primitive object={kit.orbitB} />
        <primitive object={kit.stubs} />
        <primitive object={kit.guides} />
        <lineSegments geometry={kit.edges} material={kit.ghostMat} position={[0.22, -0.18, -1.1]} />

        <group ref={body}>
          <group ref={solid} visible={false}>
            <mesh geometry={kit.geo} material={kit.solidMat} />
          </group>
          <lineSegments geometry={kit.edges} material={kit.edgeMat} />
          {kit.frags.map((f, i) => (
            <group key={i} ref={(el) => void (fragRefs.current[i] = el)} visible={false}>
              <mesh geometry={f.geo} material={kit.fragMats[i]} />
              <lineSegments geometry={f.edges} material={kit.fragEdgeMats[i]} />
            </group>
          ))}
          {kit.inkLines.map((l, i) => (
            <primitive key={i} object={l} />
          ))}
        </group>

        <group ref={dotRef} position={kit.dot} scale={0.0001}>
          <mesh>
            <sphereGeometry args={[0.3, lite ? 20 : 32, lite ? 20 : 32]} />
            <meshStandardMaterial color={LIME} emissive={LIME} emissiveIntensity={0.55} />
          </mesh>
        </group>
        <mesh ref={halo} position={kit.dot}>
          <ringGeometry args={[0.36, 0.38, 48]} />
          <meshBasicMaterial color={LIME} transparent opacity={0} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>

        {/* the plotter pen */}
        <group ref={pen} visible={false}>
          <mesh>
            <circleGeometry args={[0.045, 20]} />
            <meshBasicMaterial ref={(m) => void (penMats.current[0] = m)} color="#f6ffd9" transparent toneMapped={false} depthTest={false} />
          </mesh>
          <mesh scale={0.95}>
            <planeGeometry />
            <meshBasicMaterial ref={(m) => void (penMats.current[1] = m)} map={kit.glow} transparent blending={THREE.AdditiveBlending} depthWrite={false} depthTest={false} toneMapped={false} />
          </mesh>
        </group>

        {/* the pulse: a sheet of light sliding through the exploded assembly */}
        <group ref={sheet} visible={false} scale={[1, 5.2, 3.4]}>
          <mesh rotation-y={Math.PI / 2}>
            <planeGeometry />
            <meshBasicMaterial ref={sheetMat} color={LIME} transparent opacity={0} side={THREE.DoubleSide} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
          </mesh>
          <primitive object={kit.sheetEdge} />
        </group>
        <pointLight ref={pulseLight} color={LIME} intensity={0} distance={5} decay={1.6} />
      </group>

      {/* the machining scan line (world space, drawn over the part) */}
      <group ref={scan} visible={false}>
        <mesh scale={[5.4, 0.014, 1]} renderOrder={10}>
          <planeGeometry />
          <meshBasicMaterial ref={(m) => void (scanMats.current[0] = m)} color="#f6ffd9" transparent depthTest={false} depthWrite={false} toneMapped={false} />
        </mesh>
        <mesh scale={[6.2, 0.7, 1]} renderOrder={9}>
          <planeGeometry />
          <meshBasicMaterial ref={(m) => void (scanMats.current[1] = m)} map={kit.glow} transparent blending={THREE.AdditiveBlending} depthTest={false} depthWrite={false} toneMapped={false} />
        </mesh>
      </group>
      <pointLight ref={sweepLight} color="#e9ffb0" intensity={0} distance={9} decay={1.4} />
    </>
  );
}

/* ───────────────────────── clock ───────────────────────── */

/**
 * Starts the shared clock once every shader the build will need (including the
 * still-hidden fragments and the clipped solid) is compiled, so no beat hitches
 * and the scene can't run ahead of the DOM layers it is choreographed with.
 */
function Director({ clockRef, freezeAt, onReady }: { clockRef: RefObject<number>; freezeAt?: number; onReady: () => void }) {
  const state = useRef<"idle" | "warming" | "armed" | "running">("idle");
  const start = useRef(0);
  useFrame(({ gl, scene, camera }) => {
    if (state.current === "idle") {
      state.current = "warming";
      gl.compileAsync(scene, camera)
        .catch(() => undefined)
        .then(() => (state.current = "armed"));
    } else if (state.current === "armed") {
      state.current = "running";
      start.current = performance.now();
      onReady();
    }
    clockRef.current = state.current === "running" ? (freezeAt ?? (performance.now() - start.current) / 1000) : 0;
  });
  return null;
}

/* ───────────────────────── canvas ───────────────────────── */

export default function FirstBuildScene({ lite, targetRef, penRef, freezeAt, onReady }: Props) {
  const clockRef = useRef(0);
  return (
    <Canvas
      dpr={lite ? [1, 1.5] : [1, 2]}
      camera={{ position: [0, 0, HERO_Z], fov: HERO_FOV, near: 0.1, far: 60 }}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.15;
        gl.localClippingEnabled = true;
      }}
      aria-hidden
    >
      {/* the homepage hero's lighting rig, so the graphite reads as the same object */}
      <ambientLight intensity={0.35} />
      <directionalLight position={[4, 6, 6]} intensity={1.8} />
      <directionalLight position={[-6, 2, 4]} intensity={0.5} color={PAPER} />
      <pointLight position={[-7, -4, -2]} intensity={10} color={LIME} distance={16} decay={2} />
      <Environment resolution={lite ? 64 : 256} frames={1}>
        <Lightformer form="rect" intensity={4} position={[0, 5, -6]} scale={[12, 1.2, 1]} />
        <Lightformer form="rect" intensity={2} position={[0, -4, 6]} rotation-x={Math.PI / 2} scale={[10, 2, 1]} />
        <Lightformer form="rect" intensity={1.6} position={[-6, 1, 2]} rotation-y={Math.PI / 2} scale={[8, 0.6, 1]} />
        <Lightformer form="rect" intensity={2.2} color="#c8f135" position={[6, -1, 1]} rotation-y={-Math.PI / 2} scale={[6, 0.25, 1]} />
        <Lightformer form="ring" intensity={1.2} position={[0, 0, 8]} scale={4} />
      </Environment>

      <Build lite={lite} clockRef={clockRef} targetRef={targetRef} penRef={penRef} />
      <Director clockRef={clockRef} freezeAt={freezeAt} onReady={onReady} />
    </Canvas>
  );
}
