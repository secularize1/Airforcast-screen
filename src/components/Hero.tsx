import type { CSSProperties } from 'react';
import { AQI_LEVELS, levelOf, type AqiAssessment } from '../domain/aqi';
import type { Reading } from '../domain/types';
import { formatVisibility, visibility } from '../domain/visibility';
import { useTween } from '../hooks/useTween';

interface HeroProps {
  readonly assessment: AqiAssessment;
  readonly latest: Reading;
  /** PM2.5 近 1 小时的实测变化，数据不足时为 null。 */
  readonly pm25Change: number | null;
}

export function Hero({ assessment, latest, pm25Change }: HeroProps) {
  // 等级、色带和文案都跟随正在滚动的数字，保证画面上任何时刻都自洽
  const shownAqi = Math.round(useTween(assessment.aqi, 1200));
  const level = levelOf(shownAqi);
  const shownVisibility = useTween(visibility(latest.pm25, latest.humidity), 1200);

  return (
    <section className="hero" style={{ '--level': level.color } as CSSProperties} aria-live="polite">
      <h1 className="hero__caption">
        空气质量指数
        <small title={assessment.source === 'device' ? '直接取自设备写入 InfluxDB 的 aqi 字段' : '数据库中没有 aqi 字段，按 PM2.5 以同一标准计算'}>
          US AQI · PM2.5{assessment.source === 'computed' ? ' · 本地计算' : ''}
        </small>
      </h1>

      <div className="hero__reading">
        <span className="hero__number">{shownAqi}</span>
        <span className="hero__level">{level.name}</span>
      </div>

      <AqiScale aqi={shownAqi} />

      <p className="hero__health">{level.health}</p>
      <p className="hero__advice">{level.advice}</p>

      <dl className="hero__facts">
        <div>
          <dt title="由 PM2.5 与湿度按 Koschmieder 公式估算，仅作示意">估算能见度</dt>
          <dd>{formatVisibility(shownVisibility)}</dd>
        </div>
        {pm25Change !== null && (
          <div>
            <dt>较 1 小时前</dt>
            <dd>{describeChange(pm25Change)}</dd>
          </div>
        )}
      </dl>
    </section>
  );
}

/** 实测变化，不做外推。±3 μg/m³ 以内视为传感器正常波动。 */
function describeChange(change: number): string {
  const size = Math.round(Math.abs(change));
  if (size < 3) return 'PM2.5 基本持平';
  return `PM2.5 ${change > 0 ? '上升' : '下降'} ${size} μg/m³`;
}

/** US AQI 六级色带。各级等宽排列，指针在所处等级内按比例定位。 */
function AqiScale({ aqi }: { aqi: number }) {
  const index = AQI_LEVELS.findIndex((level) => aqi <= level.upper);
  const grade = index === -1 ? AQI_LEVELS.length - 1 : index;
  const lower = grade === 0 ? 0 : AQI_LEVELS[grade - 1].upper;
  const within = Math.min(1, Math.max(0, (aqi - lower) / (AQI_LEVELS[grade].upper - lower)));
  const position = ((grade + within) / AQI_LEVELS.length) * 100;

  return (
    <div className="scale" role="img" aria-label={`AQI ${aqi}，处于${AQI_LEVELS[grade].name}区间`}>
      <div className="scale__track">
        {AQI_LEVELS.map((level, i) => (
          <span
            key={level.grade}
            className="scale__band"
            data-active={i === grade}
            style={{ background: level.color }}
          />
        ))}
        <span className="scale__pointer" style={{ left: `${position}%` }} />
      </div>
      <div className="scale__labels">
        {AQI_LEVELS.map((level, i) => (
          <span key={level.grade} data-active={i === grade}>
            {level.short}
            <small>{level.upper === 500 ? '300+' : level.upper}</small>
          </span>
        ))}
      </div>
    </div>
  );
}
