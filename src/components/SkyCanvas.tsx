import { useEffect, useRef } from 'react';
import { skyFor } from '../theme/tokens';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';

interface SkyCanvasProps {
  readonly aqi: number;
  readonly pm25: number;
}

interface Particle {
  x: number;
  y: number;
  /** 景深 0.15–1：越近越大、越亮、漂得越快。 */
  depth: number;
  radius: number;
  phase: number;
}

const MAX_PARTICLES = 1800;

/** PM2.5 浓度决定空中颗粒数量：干净时寥寥几粒微尘，重污染时密不透风。 */
const particleCountFor = (pm25: number) => Math.round(Math.min(MAX_PARTICLES, 50 + pm25 * 6.5));

function createParticles(): Particle[] {
  return Array.from({ length: MAX_PARTICLES }, () => {
    const depth = 0.15 + Math.random() ** 1.8 * 0.85;
    return {
      x: Math.random(),
      y: Math.random(),
      depth,
      radius: 0.6 + Math.random() * 1.6,
      phase: Math.random() * Math.PI * 2,
    };
  });
}

/**
 * 整个页面的背景：一片会随空气质量变浑浊的天空。
 * 所有变化在动画循环内平滑追赶目标值，数据跳变时天空不会突变。
 */
export function SkyCanvas({ aqi, pm25 }: SkyCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const target = useRef({ aqi, count: particleCountFor(pm25) });
  const reducedMotion = usePrefersReducedMotion();

  target.current = { aqi, count: particleCountFor(pm25) };

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;
    const particles = createParticles();
    const shown = { aqi: target.current.aqi, count: target.current.count };

    let width = 0;
    let height = 0;
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    let frame = 0;
    let last = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(64, now - last) / 1000;
      last = now;

      const ease = reducedMotion ? 1 : 1 - Math.exp(-dt * 1.6);
      shown.aqi += (target.current.aqi - shown.aqi) * ease;
      shown.count += (target.current.count - shown.count) * ease;

      const sky = skyFor(shown.aqi);

      const air = ctx.createLinearGradient(0, 0, 0, height);
      air.addColorStop(0, sky.zenith);
      air.addColorStop(1, sky.horizon);
      ctx.fillStyle = air;
      ctx.fillRect(0, 0, width, height);

      const haze = ctx.createLinearGradient(0, height * 0.25, 0, height);
      haze.addColorStop(0, 'rgba(0, 0, 0, 0)');
      haze.addColorStop(1, sky.haze);
      ctx.fillStyle = haze;
      ctx.fillRect(0, 0, width, height);

      const [r, g, b] = sky.particle;
      const wind = reducedMotion ? 0 : 0.012;
      const visible = Math.round(shown.count);
      const t = now / 1000;

      for (let i = 0; i < visible; i++) {
        const p = particles[i];
        p.x += wind * p.depth * dt;
        p.y += (reducedMotion ? 0 : Math.sin(t * 0.4 + p.phase) * 0.004 * p.depth) * dt;
        if (p.x > 1.02) p.x -= 1.04;

        const px = p.x * width;
        const py = p.y * height + Math.sin(t * 0.25 + p.phase) * 6 * p.depth;
        const size = p.radius * (0.4 + p.depth * 1.4);
        const alpha = 0.12 + p.depth * 0.55;

        // 近景颗粒加一圈柔光，制造景深
        if (p.depth > 0.7) {
          ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha * 0.12})`;
          ctx.beginPath();
          ctx.arc(px, py, size * 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha})`;
        ctx.beginPath();
        ctx.arc(px, py, size, 0, Math.PI * 2);
        ctx.fill();
      }

      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
    };
  }, [reducedMotion]);

  return <canvas ref={canvasRef} className="sky" aria-hidden="true" />;
}
