import { useEffect, useMemo, useRef } from 'react';
import { Hero } from './components/Hero';
import { Notice } from './components/Notice';
import { PressurePanel } from './components/PressurePanel';
import { Readings } from './components/Readings';
import { SkyScene } from './components/SkyScene';
import { Stage } from './components/Stage';
import { TipsPanel } from './components/TipsPanel';
import { TopBar } from './components/TopBar';
import { TrendChart } from './components/TrendChart';
import { WeekHeatmap } from './components/WeekHeatmap';
import { site } from './data/config';
import { useAirStream } from './data/useAirStream';
import { adviseAll } from './domain/advice';
import { assessAqi } from './domain/aqi';
import { todayRange } from './domain/climate';
import { analyzePressure } from './domain/pressure';
import { HOUR, type Reading } from './domain/types';
import { useIdleCursor } from './hooks/useIdleCursor';

/** 提示面板最多显示几条。 */
const MAX_TIPS = 3;

export default function App() {
  const stream = useAirStream();
  const { recent, week, latest, dataTime: now } = stream;

  const assessment = useMemo(() => (latest ? assessAqi(latest) : null), [latest]);
  const pm25Change = useMemo(() => changeOver(recent, (r) => r.pm25, HOUR), [recent]);
  const today = useMemo(() => todayRange([...week, ...recent], now), [week, recent, now]);
  const pressure = useMemo(() => analyzePressure(recent, week, site.altitude), [recent, week]);
  const tips = useMemo(
    () =>
      latest && assessment
        ? adviseAll(
            { assessment, latest, pm25Change, today, tendency: pressure?.tendency ?? null, pressureLevel: pressure?.level ?? null },
            MAX_TIPS,
          )
        : [],
    [latest, assessment, pm25Change, today, pressure],
  );

  useShortcuts({ f: toggleFullscreen });
  useIdleCursor();

  return (
    <>
      <SkyScene aqi={assessment?.aqi ?? 0} pm25={latest?.pm25 ?? 0} humidity={latest?.humidity ?? null} />
      <Stage>
        <div className="layout">
          <TopBar
            now={stream.clock}
            feed={stream.feed}
            feedNote={stream.feedNote}
            updatedAt={latest?.time ?? null}
            accent={assessment?.level.color ?? '#fff'}
          />
          {latest && assessment ? (
            <>
              <Hero assessment={assessment} latest={latest} pm25Change={pm25Change} />
              <Readings latest={latest} recent={recent} today={today} />
              <TrendChart recent={recent} now={now} />
              <PressurePanel analysis={pressure} now={now} />
              <WeekHeatmap week={week} now={now} />
              <TipsPanel tips={tips} />
            </>
          ) : (
            <Notice problem={stream.problem} />
          )}
        </div>
      </Stage>
    </>
  );
}

/**
 * 最新值与约 span 之前的值之差（各取 3 个点平均以削弱噪声）。
 * 数据覆盖不到 span 的 80% 时返回 null。
 */
function changeOver(series: readonly Reading[], pick: (r: Reading) => number, span: number): number | null {
  const last = series.at(-1);
  if (!last || series.length < 6) return null;
  const target = last.time - span;
  const index = series.findIndex((r) => r.time >= target);
  if (index < 0 || last.time - series[index].time < span * 0.8) return null;
  const mean = (rows: readonly Reading[]) => rows.reduce((sum, r) => sum + pick(r), 0) / rows.length;
  return mean(series.slice(-3)) - mean(series.slice(index, index + 3));
}

function toggleFullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen();
}

/** 单键快捷键。监听只注册一次，通过 ref 始终调用最新的回调。 */
function useShortcuts(bindings: Record<string, () => void>) {
  const latest = useRef(bindings);
  latest.current = bindings;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
      latest.current[event.key.toLowerCase()]?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
