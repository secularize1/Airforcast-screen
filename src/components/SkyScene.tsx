import { useEffect, useRef, useState } from 'react';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';
import { AirScene, type AirState } from '../scene/AirScene';
import { SkyCanvas } from './SkyCanvas';

/**
 * 三维城市天际线背景。浏览器不支持 WebGL 或显卡上下文丢失时，退回 2D 版本的天空。
 */
export function SkyScene(state: AirState) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<AirScene | null>(null);
  const [failed, setFailed] = useState(false);
  const reducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    if (failed) return;
    let scene: AirScene;
    try {
      scene = new AirScene(canvasRef.current!, { reducedMotion });
    } catch {
      setFailed(true);
      return;
    }
    scene.onLost = () => setFailed(true);
    sceneRef.current = scene;
    scene.start();
    return () => {
      scene.dispose();
      sceneRef.current = null;
    };
  }, [failed, reducedMotion]);

  const { aqi, pm25, humidity } = state;
  useEffect(() => {
    sceneRef.current?.update({ aqi, pm25, humidity });
  }, [aqi, pm25, humidity, failed, reducedMotion]);

  if (failed) return <SkyCanvas aqi={aqi} pm25={pm25} />;
  return <canvas ref={canvasRef} className="sky" aria-hidden="true" />;
}
