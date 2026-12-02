"use client";

/**
 * THE FIRST BUILD without WebGL: the same five beats on the same clock, drawn in
 * SVG on top of the homepage's flat FI mark (MonogramFallback), so the hand-off
 * lands on an identical drawing. `still` renders the finished drawing only
 * (reduced motion).
 */

import { motion, type Transition } from "motion/react";
import { DOT, FRAGMENTS, F_OUTLINE, I_OUTLINE, OFFSET } from "@/components/three/monogram";
import { PULSE_X, T, buildGlyphPx, explodeOffset, rebuildWindow } from "./timeline";
import type { IntroTarget } from "./FirstBuildScene";

const LIME = "#c8f135";
const QUART = [0.76, 0, 0.24, 1] as const;
const CUBIC = [0.65, 0, 0.35, 1] as const;
const toPath = (pts: [number, number][]) => `M${pts.map(([x, y]) => `${x} ${y}`).join("L")}Z`;

/** A transition that plays keyframes at absolute times on the intro clock. */
function at(times: number[], ease: Transition["ease"] = "linear"): Transition {
  const start = times[0];
  const dur = Math.max(0.001, times[times.length - 1] - start);
  return { delay: start, duration: dur, times: times.map((x) => (x - start) / dur), ease };
}

export function BlueprintMark({ go, still, target, viewport }: { go: boolean; still: boolean; target: IntroTarget; viewport: { w: number; h: number } }) {
  // final box: exactly where (and how big) the homepage draws its flat mark
  const buildPx = buildGlyphPx(viewport.w, viewport.h);
  const glyph = target?.h ?? buildPx * 0.7;
  const box = (glyph * 120) / 34;
  const cx = target?.cx ?? viewport.w / 2;
  const cy = target?.cy ?? viewport.h / 2;
  const from = { x: viewport.w / 2 - cx, y: viewport.h / 2 - cy, scale: buildPx / glyph };

  const play = go && !still;
  const anim = <A,>(a: A) => (still ? undefined : go ? a : undefined);
  const drawSpan = T.drawEnd - T.draw;
  const rebuilt = Math.max(...FRAGMENTS.map(([x0, , x1]) => rebuildWindow((x0 + x1) / 2 + OFFSET.x)[1]), rebuildWindow(DOT.x + OFFSET.x)[1]);

  return (
    <motion.div
      className="pointer-events-none absolute"
      style={{ left: cx - box / 2, top: cy - box / 2, width: box, height: box }}
      initial={still ? false : from}
      animate={anim({ x: 0, y: 0, scale: 1 })}
      transition={{ delay: T.travel, duration: T.travelEnd - T.travel, ease: QUART }}
      aria-hidden
    >
      <svg viewBox="-60 -60 120 120" className="h-full w-full overflow-visible">
        {/* construction: dial, orbits, crosshair */}
        <g fill="none" stroke="rgb(239 236 228 / 0.12)" strokeWidth="0.25">
          <motion.circle r="50" initial={still ? false : { pathLength: 0 }} animate={anim({ pathLength: 1 })} transition={at([0.02, 0.9], CUBIC)} transform="rotate(-90)" />
          <motion.ellipse rx="34" ry="11" transform="rotate(-18)" initial={still ? false : { pathLength: 0 }} animate={anim({ pathLength: 1 })} transition={at([0.3, 1.0], CUBIC)} />
          <motion.ellipse rx="42" ry="15" transform="rotate(24)" initial={still ? false : { pathLength: 0 }} animate={anim({ pathLength: 1 })} transition={at([0.4, 1.1], CUBIC)} />
          <motion.path d="M-58 0h14M44 0h14M0 -58v14M0 44v14" initial={still ? false : { opacity: 0 }} animate={anim({ opacity: 1 })} transition={at([0.2, 0.7])} />
        </g>
        {Array.from({ length: 60 }).map((_, k) => {
          const a = (k / 60) * Math.PI * 2;
          const l = k % 5 === 0 ? 3 : 1.2;
          return (
            <motion.line
              key={k}
              x1={Math.cos(a) * 50}
              y1={Math.sin(a) * 50}
              x2={Math.cos(a) * (50 - l)}
              y2={Math.sin(a) * (50 - l)}
              stroke="rgb(239 236 228 / 0.18)"
              strokeWidth="0.25"
              initial={still ? false : { opacity: 0 }}
              animate={anim({ opacity: 1 })}
              transition={{ delay: 0.08 + (((k + 45) % 60) / 60) * 0.85, duration: 0.05 }}
            />
          );
        })}

        {/* the glyph, in y-up glyph units (1 unit = 10 drawing units) */}
        <g transform="translate(-16.85 17) scale(10 -10)">
          <defs>
            <clipPath id="fb-machined" clipPathUnits="userSpaceOnUse">
              <motion.rect x="-3" y="-4" width="10" initial={{ height: still ? 20 : 3.9 }} animate={anim({ height: [3.9, 7.7, 20] })} transition={at([T.solid, T.solidEnd, T.solidEnd + 0.01], CUBIC)} />
            </clipPath>
            <linearGradient id="fb-graphite" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="3.4" y2="3.4">
              <stop offset="0" stopColor="#1d1d1b" />
              <stop offset="0.55" stopColor="#161615" />
              <stop offset="1" stopColor="#24241f" />
            </linearGradient>
          </defs>

          <g clipPath="url(#fb-machined)">
            {FRAGMENTS.map(([x0, y0, x1, y1], i) => {
              const o = explodeOffset(i, (x0 + x1) / 2 + OFFSET.x, (y0 + y1) / 2 + OFFSET.y);
              const [r0, r1] = rebuildWindow((x0 + x1) / 2 + OFFSET.x);
              return (
                <motion.g
                  key={i}
                  stroke={LIME}
                  strokeWidth={0.02}
                  initial={{ x: 0, y: 0, strokeOpacity: 0 }}
                  animate={anim({ x: [0, 0, o.x, o.x, 0], y: [0, 0, o.y, o.y, 0], strokeOpacity: [0, 0, 0.9, 0.9, 0] })}
                  transition={at([0, T.explode, T.explodeEnd, r0, r1 + 0.1], QUART)}
                >
                  <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} fill="url(#fb-graphite)" />
                </motion.g>
              );
            })}
          </g>

          {/* pen-plotted outline, which settles into the mark's lime keyline */}
          {[F_OUTLINE, I_OUTLINE].map((pts, i) => (
            <motion.path
              key={i}
              d={toPath(pts)}
              fill="none"
              stroke={LIME}
              strokeLinejoin="miter"
              initial={still ? { strokeOpacity: 0.55, strokeWidth: 0.02 } : { pathLength: 0, strokeOpacity: 1, strokeWidth: 0.03 }}
              animate={anim({ pathLength: 1, strokeOpacity: [1, 1, 0, 0, 0.55], strokeWidth: 0.02 })}
              transition={{
                pathLength: at(i === 0 ? [T.draw, T.draw + drawSpan * 0.62] : [T.draw + drawSpan * 0.66, T.draw + drawSpan * 0.9], CUBIC),
                strokeOpacity: at([0, T.explode - 0.02, T.explode, rebuilt, rebuilt + 0.25]),
                strokeWidth: at([T.solid, T.solidEnd]),
              }}
            />
          ))}

          {/* the I's node */}
          {(() => {
            const o = explodeOffset(8, DOT.x + OFFSET.x, DOT.y + OFFSET.y);
            const [r0, r1] = rebuildWindow(DOT.x + OFFSET.x);
            return (
              <motion.g initial={{ x: 0, y: 0 }} animate={anim({ x: [0, 0, o.x, o.x, 0], y: [0, 0, o.y, o.y, 0] })} transition={at([0, T.explode, T.explodeEnd, r0, r1], QUART)}>
                <motion.circle
                  cx={DOT.x}
                  cy={DOT.y}
                  r={DOT.r}
                  fill={LIME}
                  style={{ transformBox: "fill-box", transformOrigin: "center" }}
                  initial={still ? false : { scale: 0 }}
                  animate={anim({ scale: 1 })}
                  transition={{ delay: T.dot, type: "spring", stiffness: 520, damping: 16 }}
                />
              </motion.g>
            );
          })()}

          {/* machining scan line and the learning pulse */}
          {play && (
            <>
              <motion.g initial={{ y: -0.1, opacity: 0 }} animate={{ y: 3.6, opacity: [0, 1, 1, 0] }} transition={{ y: at([T.solid, T.solidEnd], CUBIC), opacity: at([T.solid, T.solid + 0.08, T.solidEnd - 0.06, T.solidEnd]) }}>
                <rect x={-0.4} y={0} width={4.2} height={0.025} fill="#f6ffd9" />
              </motion.g>
              <motion.g
                initial={{ x: PULSE_X[0] - OFFSET.x, opacity: 0 }}
                animate={{ x: PULSE_X[1] - OFFSET.x, opacity: [0, 1, 1, 0] }}
                transition={{ x: at([T.pulse, T.pulseEnd]), opacity: at([T.pulse - 0.04, T.pulse + 0.03, T.pulseEnd - 0.03, T.pulseEnd + 0.04]) }}
              >
                <rect x={0} y={-1} width={0.03} height={5.4} fill={LIME} />
              </motion.g>
            </>
          )}
        </g>
      </svg>
    </motion.div>
  );
}
