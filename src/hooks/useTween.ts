import { useEffect, useRef, useState } from 'react';
import { usePrefersReducedMotion } from './usePrefersReducedMotion';

const easeOutCubic = (k: number) => 1 - (1 - k) ** 3;

/** 数字从旧值平滑过渡到新值；用户偏好减少动效时直接跳到目标值。 */
export function useTween(target: number, durationMs = 900): number {
  const [value, setValue] = useState(target);
  const current = useRef(target);
  const reducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    if (reducedMotion) {
      current.current = target;
      setValue(target);
      return;
    }

    const from = current.current;
    const start = performance.now();
    let frame = 0;

    const step = (now: number) => {
      const k = Math.min(1, (now - start) / durationMs);
      current.current = from + (target - from) * easeOutCubic(k);
      setValue(current.current);
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, durationMs, reducedMotion]);

  return value;
}
