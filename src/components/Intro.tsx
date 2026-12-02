"use client";

import dynamic from "next/dynamic";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { site } from "@/content/site";
import { useIntro } from "@/lib/intro";
import { DIAL_TO_GLYPH, PHASES, T } from "@/components/intro/timeline";
import { BlueprintMark } from "@/components/intro/BlueprintMark";
import type { IntroTarget } from "@/components/intro/FirstBuildScene";

// three + r3f: its own chunk, client only, fetched only when the intro will play.
const FirstBuildScene = dynamic(() => import("@/components/intro/FirstBuildScene"), { ssr: false });

const KEY = "fi-intro-seen";
const ROLE = ["Software Engineer", "CS Major @ FAST", "DevOps Enthusiast"];
const NAME = site.name.toUpperCase().split(" ");
const EXPO = [0.16, 1, 0.3, 1] as const;
const CUBIC = [0.65, 0, 0.35, 1] as const;
const QUART = [0.76, 0, 0.24, 1] as const;
/** If the 3D chunk hasn't drawn a frame by now, the SVG build plays instead. */
const SCENE_TIMEOUT = 2500;
/** Reduced motion: the finished drawing, held just long enough to read. */
const STILL_HOLD = 1.6;

type Mode = "pending" | "cinema" | "fallback" | "reduced";
type Layout = {
  w: number;
  h: number;
  split: boolean;
  target: NonNullable<IntroTarget>;
  /** Stacked (phone) layout: where the name block starts and its type size, both in px. */
  stack: { top: number; name: number } | null;
};

/**
 * Where the intro's mark comes to rest: exactly on the homepage hero's monogram
 * when it is on screen and clear of the name, otherwise a sensible spot.
 */
function measure(): Layout {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const split = w >= 1024 || (w > h && h < 600);
  const el = document.querySelector<HTMLElement>("[data-intro-anchor]");
  let target: IntroTarget = null;
  if (el && el.offsetWidth > 0) {
    const r = el.getBoundingClientRect();
    // the flat mark is drawn at 78% of the anchor; its glyph spans 34 of 120 units
    const t = { cx: r.left + r.width / 2, cy: r.top + r.height / 2, h: (el.offsetWidth * 0.78 * 34) / 120 };
    const clear = split ? t.cx > w * 0.55 : t.cy + t.h * 1.1 < h * 0.58;
    if (clear && t.cy > 0 && t.cy < h) target = t;
  }
  target ??= split ? { cx: w * 0.75, cy: h / 2, h: Math.min(0.3 * h, 0.2 * w) } : { cx: w / 2, cy: h * 0.3, h: Math.min(0.2 * h, 0.4 * w) };
  return { w, h, split, target, stack: split ? null : stackUnder(target, w, h) };
}

/**
 * On a phone the name sits right under the mark, as the hero's copy sits under
 * its visual: just below the dial, sized so it never reaches the Skip button.
 */
function stackUnder(t: NonNullable<IntroTarget>, w: number, h: number) {
  const name = Math.min(0.125 * w, 56);
  const block = name * 0.86 * 2 + 88; // two name lines + rule, role and tagline
  const floor = h - 76; // above the Skip button and the home indicator
  const underDial = t.cy + t.h * DIAL_TO_GLYPH + 18;
  const top = Math.max(Math.min(underDial, floor - block), t.cy + t.h * 0.62);
  return { top, name };
}

/**
 * THE FIRST BUILD: a plotter pen drafts the FI mark on a blueprint, it is built
 * into graphite, broken into an exploded assembly, rebuilt by a pulse, and a light
 * sweep reveals the name as the mark settles into its place on the homepage.
 * Once per session · skippable · reduced motion gets the finished drawing ·
 * no WebGL (or a slow 3D chunk) gets the same build in SVG.
 */
export function Intro() {
  const { finish } = useIntro();
  const [mode, setMode] = useState<Mode>("pending");
  const [open, setOpen] = useState(true);
  const [go, setGo] = useState(false);
  const [quick, setQuick] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [phase, setPhase] = useState(-1);
  const [lite, setLite] = useState(false);
  const [freezeAt, setFreezeAt] = useState<number>();
  const [layout, setLayout] = useState<Layout | null>(null);
  const targetRef = useRef<IntroTarget>(null);
  const penRef = useRef<HTMLDivElement>(null);
  const timers = useRef<number[]>([]);
  const ready = useRef(false);
  const seenRef = useRef<boolean | null>(null);
  const finished = useRef(false);

  const later = (fn: () => void, s: number) => timers.current.push(window.setTimeout(fn, Math.max(0, s * 1000)));

  /** Hand over to the homepage (idempotent). */
  const handOff = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    finish();
  }, [finish]);

  const close = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setQuick(true);
    setOpen(false);
    handOff();
  }, [handOff]);

  const run = useCallback(
    (hold: boolean) => {
      setGo(true);
      PHASES.forEach((p, i) => later(() => setPhase(i), p.at));
      if (hold) return;
      later(() => setLeaving(true), T.exit - 0.45);
      // the hero starts fading in under the overlay, so the dissolve lands on a live page
      later(handOff, T.exit - 0.4);
      later(() => setOpen(false), T.exit);
    },
    [handOff],
  );

  useEffect(() => {
    const dev = process.env.NODE_ENV === "development";
    const params = new URLSearchParams(window.location.search);
    const freeze = dev && params.has("introT") ? Number(params.get("introT")) : undefined;
    // Read + mark once per mount (StrictMode re-runs effects; the second pass must not count as "seen").
    if (seenRef.current === null) {
      let seen = false;
      try {
        seen = sessionStorage.getItem(KEY) === "1";
        sessionStorage.setItem(KEY, "1");
      } catch {
        /* storage unavailable — just play */
      }
      seenRef.current = seen;
    }
    let seen = seenRef.current;
    if (dev && (params.has("intro") || freeze !== undefined)) seen = false;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let webgl = false;
    try {
      const c = document.createElement("canvas");
      webgl = !!(c.getContext("webgl2") || c.getContext("webgl"));
    } catch {
      webgl = false;
    }

    /* eslint-disable react-hooks/set-state-in-effect -- one-time client capability probe */
    if (seen) {
      setOpen(false);
      handOff();
      return;
    }
    // the page always opens at the hero; the mark is aimed at it
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";
    window.scrollTo({ top: 0, behavior: "instant" });
    const l = measure();
    targetRef.current = l.target;
    setLayout(l);

    if (reduce) {
      setMode("reduced");
      setGo(true);
      later(() => {
        setQuick(true);
        setOpen(false);
        handOff();
      }, STILL_HOLD);
    } else if (webgl && !params.has("noWebGL")) {
      setMode("cinema");
      setLite(window.matchMedia("(max-width: 767px), (pointer: coarse)").matches);
      setFreezeAt(freeze);
      later(() => {
        if (ready.current) return;
        ready.current = true;
        setMode("fallback");
        run(false);
      }, SCENE_TIMEOUT / 1000);
    } else {
      setMode("fallback");
      run(false);
    }
    /* eslint-enable react-hooks/set-state-in-effect */

    const onResize = () => {
      const next = measure();
      targetRef.current = next.target;
      setLayout(next);
    };
    window.addEventListener("resize", onResize);
    const t = timers.current;
    return () => {
      t.forEach(clearTimeout);
      window.removeEventListener("resize", onResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onSceneReady = useCallback(() => {
    if (ready.current) return;
    ready.current = true;
    run(freezeAt !== undefined);
  }, [run, freezeAt]);

  // Lock scroll + allow Escape to skip while the intro is on screen.
  useEffect(() => {
    if (!open || mode === "pending") return;
    const html = document.documentElement;
    const prev = html.style.overflow;
    html.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => {
      html.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, mode, close]);

  const still = mode === "reduced";
  const play = go && !still;
  const split = layout?.split ?? false;
  const stack = layout?.stack ?? null;
  const fromSweep = (extra: number) => T.sweep + extra;

  return (
    <AnimatePresence custom={quick}>
      {open && (
        <motion.div
          key="intro"
          className={`intro-overlay fixed inset-0 z-[80] overflow-hidden bg-ink ${mode === "pending" ? "intro-failsafe" : ""}`}
          custom={quick}
          variants={{
            exit: (q: boolean) => ({ opacity: 0, transition: q ? { duration: 0.25 } : { duration: T.exitDur, ease: [0.4, 0, 0.2, 1] } }),
          }}
          initial={{ opacity: 1 }}
          exit="exit"
        >
          {/* ── the drawing board ── */}
          <motion.div
            className="intro-fade-in pointer-events-none absolute inset-0 blueprint-grid [mask-image:radial-gradient(ellipse_at_center,black_15%,transparent_72%)]"
            initial={false}
            animate={play ? { opacity: 0 } : undefined}
            transition={{ delay: T.travel, duration: T.travelEnd - T.travel, ease: QUART }}
            aria-hidden
          />
          {/* the hero's own backdrop fades in under the mark, so the dissolve has nothing to change */}
          <motion.div
            className="pointer-events-none absolute inset-0"
            initial={{ opacity: still ? 1 : 0 }}
            animate={play ? { opacity: 1 } : undefined}
            transition={{ delay: T.travel, duration: T.travelEnd - T.travel, ease: QUART }}
            aria-hidden
          >
            <div className="absolute inset-0 blueprint-grid [mask-image:linear-gradient(to_bottom,black,transparent_92%)]" />
            <div className="absolute right-[-10%] top-[10%] h-[60vmax] w-[60vmax] rounded-full bg-[radial-gradient(circle,rgb(200_241_53/0.07),transparent_60%)]" />
          </motion.div>

          {/* the origin point the pen starts from, held while the 3D chunk loads */}
          {!go && mode !== "reduced" && (
            <div className="intro-fade-in pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" aria-hidden>
              <span className="intro-origin block size-1.5 rounded-full bg-[#f6ffd9] shadow-[0_0_14px_3px_rgb(200_241_53/0.7)]" />
            </div>
          )}

          {/* ── the mark ── */}
          {mode === "cinema" && (
            <div className="absolute inset-0" aria-hidden>
              <FirstBuildScene lite={lite} targetRef={targetRef} penRef={penRef} freezeAt={freezeAt} onReady={onSceneReady} />
            </div>
          )}
          {(mode === "fallback" || mode === "reduced") && layout && (
            <BlueprintMark go={go} still={still} target={layout.target} viewport={{ w: layout.w, h: layout.h }} />
          )}

          {/* ── the name, revealed by the light sweep ── */}
          <motion.div
            className="pointer-events-none absolute inset-0"
            initial={{ clipPath: "inset(0 100% 0 0)" }}
            animate={
              still
                ? { clipPath: "inset(0 0% 0 0)", opacity: [0, 1] } // reduced motion: no wipe, a plain fade
                : go
                  ? { clipPath: "inset(0 0% 0 0)", opacity: leaving ? 0 : 1, y: leaving ? -14 : 0 }
                  : undefined
            }
            transition={{
              clipPath: still ? { duration: 0 } : { delay: T.sweep, duration: T.sweepEnd - T.sweep, ease: CUBIC },
              opacity: leaving ? { duration: 0.4, ease: EXPO } : { duration: 0.35 },
              y: { duration: 0.5, ease: EXPO },
            }}
            aria-hidden
          >
            <div className={`absolute inset-x-0 flex flex-col ${split ? "inset-y-0 justify-center" : ""}`} style={stack ? { top: stack.top } : undefined}>
              <div className="container-x grid grid-cols-12 gap-x-8">
                <div className={split ? "col-span-6" : "col-span-12"}>
                  <div className={`mb-5 items-center gap-3 label-mono ${stack ? "hidden" : "flex"}`}>
                    <span className="size-1.5 rounded-full bg-acid" />
                    <span>{site.initials} / Portfolio / 2026</span>
                  </div>
                  <motion.p
                    className={`font-semibold leading-[0.86] tracking-[-0.045em] ${split ? "text-[clamp(3rem,min(8vw,15vh),8.5rem)]" : ""}`}
                    style={stack ? { fontSize: stack.name } : undefined}
                    initial={{ color: still ? "#efece4" : "#d9f77a" }}
                    animate={go ? { color: "#efece4" } : undefined}
                    transition={still ? { duration: 0 } : { delay: fromSweep(0.18), duration: 0.7, ease: EXPO }}
                  >
                    {NAME.map((word) => (
                      <span key={word} className="block">
                        {word}
                      </span>
                    ))}
                  </motion.p>
                  <motion.div
                    className={`${stack ? "mt-4" : "mt-6"} h-px w-full max-w-[36rem] origin-left bg-line-strong`}
                    initial={{ scaleX: still ? 1 : 0 }}
                    animate={go ? { scaleX: 1 } : undefined}
                    transition={still ? { duration: 0 } : { delay: fromSweep(0.1), duration: 0.8, ease: EXPO }}
                  />
                  <p className={`${stack ? "mt-3" : "mt-5"} flex flex-wrap items-center gap-x-1.5 gap-y-1 whitespace-nowrap font-mono text-[clamp(0.55rem,2.45vw,0.6875rem)] uppercase tracking-[0.04em] text-paper-dim sm:gap-x-2.5 sm:text-xs sm:tracking-[0.14em]`}>
                    {ROLE.map((r, i) => (
                      <span key={r} className="flex items-center gap-1.5 sm:gap-2.5">
                        {i > 0 && <span className="text-acid">|</span>}
                        {r}
                      </span>
                    ))}
                  </p>
                  <p className={`${stack ? "mt-3" : "mt-4"} flex flex-wrap items-baseline gap-x-2 overflow-hidden text-sm font-medium tracking-[0.08em] sm:text-base`}>
                    {site.tagline.map((word, i) => (
                      <motion.span
                        key={word}
                        className="flex items-baseline gap-2"
                        initial={{ y: still ? 0 : "110%" }}
                        animate={go ? { y: 0 } : undefined}
                        transition={still ? { duration: 0 } : { delay: fromSweep(0.22 + i * 0.09), duration: 0.6, ease: EXPO }}
                      >
                        {i > 0 && <span className="text-mute-2">→</span>}
                        <span className={i === site.tagline.length - 1 ? "text-acid" : "text-paper"}>
                          {word.toUpperCase()}
                          {i === site.tagline.length - 1 && "."}
                        </span>
                      </motion.span>
                    ))}
                  </p>
                </div>
              </div>
            </div>
          </motion.div>

          {/* ── the light sweep ── */}
          {!still && (
            <motion.div
              className="pointer-events-none absolute inset-y-0 left-0 w-0"
              initial={{ x: "0vw", opacity: 0 }}
              animate={go ? { x: "100vw", opacity: [0, 1, 1, 0] } : undefined}
              transition={{ x: { delay: T.sweep, duration: T.sweepEnd - T.sweep, ease: CUBIC }, opacity: { delay: T.sweep, duration: T.sweepEnd - T.sweep, times: [0, 0.08, 0.86, 1] } }}
              aria-hidden
            >
              <div className="absolute inset-y-0 -left-[90px] w-[90px] bg-[linear-gradient(90deg,transparent,rgb(200_241_53/0.13))]" />
              <div className="absolute inset-y-0 -left-[1px] w-[2px] bg-[#f6ffd9] shadow-[0_0_22px_5px_rgb(200_241_53/0.6)]" />
            </motion.div>
          )}

          {/* ── drawing sheet furniture: sheet title, phase, title block, pen readout ── */}
          <motion.div
            className="pointer-events-none absolute inset-0 p-[var(--gutter)] pt-[max(1.25rem,env(safe-area-inset-top))]"
            initial={{ opacity: 1 }}
            animate={still ? { opacity: 0 } : play ? { opacity: 0 } : undefined}
            transition={still ? { duration: 0 } : { delay: T.sweep + 0.25, duration: 0.45 }}
            aria-hidden
          >
            <div className="intro-fade-in flex items-start justify-between gap-6 label-mono">
              <span>
                <span className="text-paper-dim">{site.initials}-001</span>
                <span className="hidden sm:inline"> — The first build</span>
              </span>
              <ol className="flex gap-4">
                {PHASES.map((p, i) => (
                  <li key={p.label} className={`transition-colors duration-200 ${i === phase ? "text-acid" : i < phase ? "hidden text-mute-2 sm:block" : "hidden sm:block"}`}>
                    <span className="mr-1.5 text-mute-2">0{i + 1}</span>
                    {p.label}
                  </li>
                ))}
              </ol>
            </div>
            <div className="intro-fade-in absolute bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-[var(--gutter)] hidden border border-line font-mono text-[0.625rem] uppercase tracking-[0.12em] text-mute sm:grid sm:grid-cols-[auto_auto]">
              <span className="border-b border-r border-line px-2.5 py-1.5">Dwg FI-001</span>
              <span className="border-b border-line px-2.5 py-1.5">Rev 2026</span>
              <span className="border-r border-line px-2.5 py-1.5">Drawn F. Imran</span>
              <span className="px-2.5 py-1.5">Scale 1:1</span>
            </div>
          </motion.div>
          <div ref={penRef} className="pointer-events-none absolute left-0 top-0 whitespace-pre pl-3.5 pt-3 font-mono text-[0.625rem] tracking-[0.08em] text-paper-dim opacity-0" aria-hidden />

          <button
            type="button"
            onClick={close}
            className="group absolute bottom-[max(1rem,env(safe-area-inset-bottom))] right-[var(--gutter)] z-10 flex items-center gap-2 rounded-full border border-line-strong bg-ink/60 px-4 py-2.5 font-mono text-[0.6875rem] uppercase tracking-[0.14em] text-paper-dim backdrop-blur transition-colors hover:border-acid hover:text-paper"
          >
            Skip intro
            <span className="text-acid transition-transform group-hover:translate-x-0.5" aria-hidden>
              →
            </span>
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
