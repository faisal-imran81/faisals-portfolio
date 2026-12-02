"use client";

import dynamic from "next/dynamic";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { site } from "@/content/site";
import { useIntro } from "@/lib/intro";
import { PHASES, T } from "@/components/intro/timeline";
import { BlueprintMark } from "@/components/intro/BlueprintMark";
import type { IntroTarget } from "@/components/intro/FirstBuildScene";

// three + r3f: its own chunk, client only, fetched only when the intro will play.
const FirstBuildScene = dynamic(() => import("@/components/intro/FirstBuildScene"), { ssr: false });

const KEY = "fi-intro-seen";
const ROLE = ["Software Engineer", "CS Major @ FAST", "DevOps Enthusiast"];
const [FIRST, ...REST] = site.name.split(" ");
const LAST = REST.join(" ");
const EXPO = [0.16, 1, 0.3, 1] as const;
const CUBIC = [0.65, 0, 0.35, 1] as const;
const QUART = [0.76, 0, 0.24, 1] as const;
/** If the 3D chunk hasn't drawn a frame by now, the SVG build plays instead. */
const SCENE_TIMEOUT = 2500;
/** Reduced motion: the finished drawing, held just long enough to read. */
const STILL_HOLD = 1.6;
/** The longest the overlay waits for the hero's own 3D before dissolving anyway. */
const HERO_WAIT = 1.5;
/** Room kept clear at the bottom for the tagline + Skip row. */
const FOOTER = 76;

type Mode = "pending" | "cinema" | "fallback" | "reduced";
type Layout = {
  w: number;
  h: number;
  split: boolean;
  target: NonNullable<IntroTarget>;
  /** The mark lands on the hero's real monogram (not a stand-in spot). */
  anchored: boolean;
  /** Where the name block starts and its type size, in px. */
  text: { top: number; name: number };
};

/**
 * Where everything comes to rest: the mark exactly on the hero monogram's box,
 * and the name on the line where the hero's own copy begins, so the dissolve
 * swaps one composition for its twin.
 */
function measure(): Layout {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const split = w >= 1024 || (w > h && h < 600);

  const el = document.querySelector<HTMLElement>("[data-intro-anchor]");
  let target: IntroTarget = null;
  if (el && el.offsetWidth > 0) {
    const r = el.getBoundingClientRect();
    const size = el.offsetWidth; // untransformed (the hero scales it in from 0.96)
    // the flat SVG mark is drawn at 78% of the box; its glyph spans 34 of 120 units
    const t = { cx: r.left + r.width / 2, cy: r.top + r.height / 2, size, h: (size * 0.78 * 34) / 120 };
    const clear = split ? t.cx > w * 0.55 : t.cy + size * 0.25 < h * 0.62;
    if (clear && t.cy > 0 && t.cy < h) target = t;
  }
  const anchored = !!target;
  if (!target) {
    const size = split ? Math.min(0.62 * h, 0.4 * w) : Math.min(0.45 * h, 0.85 * w);
    target = split ? { cx: w * 0.74, cy: h / 2, size, h: size * 0.221 } : { cx: w / 2, cy: h * 0.32, size, h: size * 0.221 };
  }

  // one line of name + rule + role line
  const name = split ? Math.min(0.062 * w, 0.12 * h, 104) : Math.min(0.12 * w, 54);
  const block = name + (split ? 64 : 48);
  const heroCopy = document.getElementById("hero-title")?.getBoundingClientRect().top;
  const floor = h - FOOTER - 12;
  let top = heroCopy ?? (h - block) / 2;
  top = Math.min(top, floor - block);
  if (!split) top = Math.max(top, target.cy + target.size * 0.27); // never over the mark
  return { w, h, split, target, anchored, text: { top: Math.max(top, 24), name } };
}

/**
 * THE FIRST BUILD: a plotter pen drafts the FI mark on a blueprint, it is built
 * into graphite, broken into an exploded assembly, rebuilt by a pulse, and the
 * mark settles exactly onto the hero's own 3D monogram, which takes over in place.
 * The tagline underneath is the progress: build → break → learn → ship.
 * Once per session · skippable · reduced motion gets the finished frame ·
 * no WebGL (or a slow 3D chunk) gets the same build in SVG.
 */
export function Intro() {
  const { finish, setSeamless, heroReady } = useIntro();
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
  const seamlessRef = useRef(false);
  const heroReadyRef = useRef(false);

  useEffect(() => {
    heroReadyRef.current = heroReady;
  }, [heroReady]);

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
      const dissolve = () => {
        setLeaving(true);
        later(() => setOpen(false), 0.45);
      };
      if (seamlessRef.current) {
        // the hero's scene mounts under the overlay, already at rest, while the mark travels to it…
        later(handOff, T.travel);
        // …and the overlay only lets go once that scene is drawing (or after a short grace period)
        later(() => {
          const deadline = performance.now() + HERO_WAIT * 1000;
          const check = () => (heroReadyRef.current || performance.now() > deadline ? dissolve() : later(check, 0.06));
          check();
        }, T.exit - 0.45);
      } else {
        later(handOff, T.exit - 0.4);
        later(dissolve, T.exit - 0.45);
      }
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

    const unseam = () => {
      seamlessRef.current = false;
      setSeamless(false);
    };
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
      seamlessRef.current = l.anchored && freeze === undefined;
      setSeamless(seamlessRef.current);
      later(() => {
        if (ready.current) return;
        ready.current = true;
        unseam();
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
  // the tagline is the progress: Draft and Build both light "build", then one word per beat
  const word = still ? site.tagline.length - 1 : phase < 0 ? -1 : Math.max(0, phase - 1);
  const instant = { duration: 0 };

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
          <div ref={penRef} className="pointer-events-none absolute left-0 top-0 whitespace-pre pl-3.5 pt-3 font-mono text-[0.625rem] tracking-[0.08em] text-paper-dim opacity-0" aria-hidden />

          {/* ── the name, revealed by the light sweep, on the line where the hero's copy begins ── */}
          <motion.div
            className="pointer-events-none absolute inset-0"
            initial={{ clipPath: "inset(0 100% 0 0)" }}
            animate={
              still
                ? { clipPath: "inset(0 0% 0 0)", opacity: [0, 1] } // reduced motion: no wipe, a plain fade
                : go
                  ? { clipPath: "inset(0 0% 0 0)", opacity: leaving ? 0 : 1, y: leaving ? -12 : 0 }
                  : undefined
            }
            transition={{
              clipPath: still ? instant : { delay: T.sweep, duration: T.sweepEnd - T.sweep, ease: CUBIC },
              opacity: leaving ? { duration: 0.4, ease: EXPO } : { duration: 0.35 },
              y: { duration: 0.5, ease: EXPO },
            }}
            aria-hidden
          >
            {layout && (
              <div className="container-x absolute inset-x-0" style={{ top: layout.text.top }}>
                <div className={split ? "max-w-[50%]" : ""}>
                  <motion.p
                    className="whitespace-nowrap font-semibold leading-[0.95] tracking-[-0.045em]"
                    style={{ fontSize: layout.text.name }}
                    initial={{ color: "#d9f77a" }}
                    animate={go ? { color: "#efece4" } : undefined}
                    transition={still ? instant : { delay: T.sweep + 0.18, duration: 0.7, ease: EXPO }}
                  >
                    {FIRST}{" "}
                    <span className="font-serif font-normal italic tracking-[-0.02em]">{LAST}</span>
                  </motion.p>
                  <motion.div
                    className={`${split ? "mt-6" : "mt-4"} h-px w-full max-w-[34rem] origin-left bg-line-strong`}
                    initial={{ scaleX: 0 }}
                    animate={go ? { scaleX: 1 } : undefined}
                    transition={still ? instant : { delay: T.sweep + 0.1, duration: 0.8, ease: EXPO }}
                  />
                  <p
                    className={`${split ? "mt-5" : "mt-3"} flex flex-wrap items-center gap-x-1.5 gap-y-1 whitespace-nowrap font-mono text-[clamp(0.55rem,2.45vw,0.6875rem)] uppercase tracking-[0.04em] text-paper-dim sm:gap-x-2.5 sm:text-xs sm:tracking-[0.14em]`}
                  >
                    {ROLE.map((r, i) => (
                      <span key={r} className="flex items-center gap-1.5 sm:gap-2.5">
                        {i > 0 && <span className="text-acid">|</span>}
                        {r}
                      </span>
                    ))}
                  </p>
                </div>
              </div>
            )}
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

          {/* ── the motto is the progress bar: each word lights as the mark lives it ── */}
          <div className="absolute inset-x-0 bottom-[max(1rem,env(safe-area-inset-bottom))] z-10 flex items-center justify-between gap-4 px-[var(--gutter)]">
            <motion.p
              className="intro-fade-in flex items-baseline gap-x-1.5 whitespace-nowrap text-[0.75rem] font-medium tracking-[0.08em] sm:gap-x-2 sm:text-sm"
              animate={{ opacity: leaving ? 0 : 1 }}
              transition={{ duration: 0.4, ease: EXPO }}
              aria-label={site.tagline.join(", ")}
            >
              {site.tagline.map((w, i) => (
                <span key={w} className="flex items-baseline gap-1.5 sm:gap-2" aria-hidden>
                  {i > 0 && <span className={`transition-colors duration-300 ${i <= word ? "text-mute" : "text-mute-2/60"}`}>→</span>}
                  <span className={`transition-colors duration-300 ${i === word ? "text-acid" : i < word ? "text-paper" : "text-mute-2"}`}>
                    {w.toUpperCase()}
                    {i === site.tagline.length - 1 && "."}
                  </span>
                </span>
              ))}
            </motion.p>
            <button
              type="button"
              onClick={close}
              aria-label="Skip intro"
              className="group flex shrink-0 items-center gap-2 rounded-full border border-line-strong bg-ink/60 px-4 py-2.5 font-mono text-[0.6875rem] uppercase tracking-[0.14em] text-paper-dim backdrop-blur transition-colors hover:border-acid hover:text-paper"
            >
              Skip<span className="hidden sm:inline"> intro</span>
              <span className="text-acid transition-transform group-hover:translate-x-0.5" aria-hidden>
                →
              </span>
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
