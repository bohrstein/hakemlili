'use client';

import { useEffect, useRef, useState } from 'react';
import { sameJson } from '@hakemli/core';

/** The same object for as long as its content stays the same: the desk starts over when its form or tasks change. */
export function useStable<T>(value: T): T {
  const kept = useRef(value);
  if (!sameJson(kept.current, value)) kept.current = value;
  return kept.current;
}

/** The value as it was a moment after it last changed: what the database is asked about while a person types. */
export function useSettled<T>(value: T, ms = 300): T {
  const stable = useStable(value);
  const [settled, setSettled] = useState(stable);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(stable), ms);
    return () => clearTimeout(timer);
  }, [stable, ms]);
  return settled;
}
