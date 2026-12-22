import { useEffect } from 'react';

/** 大屏常驻显示：鼠标静止几秒后隐藏光标，移动时再出现。 */
export function useIdleCursor(delayMs = 3000) {
  useEffect(() => {
    let timer = 0;
    const show = () => {
      document.body.classList.remove('cursor-idle');
      window.clearTimeout(timer);
      timer = window.setTimeout(() => document.body.classList.add('cursor-idle'), delayMs);
    };
    show();
    window.addEventListener('mousemove', show);
    return () => {
      window.removeEventListener('mousemove', show);
      window.clearTimeout(timer);
      document.body.classList.remove('cursor-idle');
    };
  }, [delayMs]);
}
