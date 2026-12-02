"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

type IntroState = {
  /** The homepage may play its entrance. */
  done: boolean;
  finish: () => void;
  /**
   * The intro's 3D mark lands exactly on the hero's 3D monogram, so the hero
   * should mount its scene already at rest (no swing-in) to take over in place.
   */
  seamless: boolean;
  setSeamless: (v: boolean) => void;
  /** The hero's 3D scene has drawn its first frame. */
  heroReady: boolean;
  markHeroReady: () => void;
};

const IntroContext = createContext<IntroState>({
  done: true,
  finish: () => {},
  seamless: false,
  setSeamless: () => {},
  heroReady: false,
  markHeroReady: () => {},
});

export function IntroProvider({ children }: { children: ReactNode }) {
  const [done, setDone] = useState(false);
  const [seamless, setSeamless] = useState(false);
  const [heroReady, setHeroReady] = useState(false);
  const finish = useCallback(() => setDone(true), []);
  const markHeroReady = useCallback(() => setHeroReady(true), []);
  const value = useMemo(
    () => ({ done, finish, seamless, setSeamless, heroReady, markHeroReady }),
    [done, finish, seamless, heroReady, markHeroReady],
  );
  return <IntroContext.Provider value={value}>{children}</IntroContext.Provider>;
}

export const useIntro = () => useContext(IntroContext);
