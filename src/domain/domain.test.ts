import { describe, expect, it } from 'vitest';
import { assessAqi, iaqiPM10, iaqiPM25, levelOf } from './aqi';
import { adviseAll, type AdviceInput } from './advice';
import { apparentTemperature, dewPoint, mugginess, nearSaturation } from './climate';
import {
  barometerOutlook,
  describeTendency,
  pressureLevel,
  pressureTendency,
  seaLevelPressure,
  toHectopascal,
} from './pressure';
import { MINUTE } from './types';
import { formatVisibility, MAX_VISIBILITY_M, visibility } from './visibility';

describe('能见度估算', () => {
  it('随 PM2.5 与湿度升高而降低', () => {
    expect(visibility(75, null)).toBeLessThan(visibility(35, null));
    expect(visibility(75, 80)).toBeLessThan(visibility(75, 30));
  });

  it('量级合理：干净空气封顶，重污染只有数公里以内', () => {
    expect(visibility(2, null)).toBe(MAX_VISIBILITY_M);
    // b = 15 + 5 × 150 = 765 Mm⁻¹ → 3.912 / 765e-6 ≈ 5.1 km
    expect(visibility(150, null)).toBeCloseTo(5114, -1);
    expect(visibility(250, 70)).toBeLessThan(2000);
  });

  it('格式化', () => {
    expect(formatVisibility(MAX_VISIBILITY_M)).toBe('50 km 以上');
    expect(formatVisibility(5114)).toBe('约 5.1 km');
    expect(formatVisibility(820)).toBe('约 800 m');
  });
});

describe('AQI（美国 EPA，与设备写入的 aqi 字段同一口径）', () => {
  it('与设备在 InfluxDB 中写入的实测样本一致', () => {
    // [PM2.5, 设备写入的 aqi]，取自 air_quality 中的真实记录
    const samples: [number, number][] = [[9, 38], [12, 50], [16, 59], [17, 61], [18, 63], [20, 68], [21, 70], [22, 72], [23, 74]];
    for (const [pm25, aqi] of samples) expect(iaqiPM25(pm25)).toBe(aqi);
  });

  it('断点与截断规则', () => {
    expect(iaqiPM25(12.0)).toBe(50);
    expect(iaqiPM25(12.09)).toBe(50); // 先截断到 0.1
    expect(iaqiPM25(35.4)).toBe(100);
    expect(iaqiPM25(55.5)).toBe(151);
    expect(iaqiPM10(54)).toBe(50);
    expect(iaqiPM10(154)).toBe(100);
  });

  it('处理边界与异常输入', () => {
    expect(iaqiPM25(0)).toBe(0);
    expect(iaqiPM25(-3)).toBe(0);
    expect(iaqiPM25(Number.NaN)).toBe(0);
    expect(iaqiPM25(900)).toBe(500);
  });
});

describe('AQI 评价', () => {
  it('优先使用设备写入的 aqi 字段', () => {
    const result = assessAqi({ pm25: 20, aqi: 71.6 });
    expect(result).toMatchObject({ aqi: 72, source: 'device' });
    expect(result.level.name).toBe('中等');
  });

  it('没有 aqi 字段时按 PM2.5 补算，PM10 不参与', () => {
    expect(assessAqi({ pm25: 21, aqi: null })).toMatchObject({ aqi: 70, source: 'computed' });
  });

  it('等级边界含上限', () => {
    expect(levelOf(50).name).toBe('良好');
    expect(levelOf(101).name).toBe('对敏感人群不健康');
    expect(levelOf(301).name).toBe('危险');
  });
});

describe('气压', () => {
  it('按量级识别 Pa、hPa、kPa', () => {
    expect(toHectopascal(101325)).toBeCloseTo(1013.25);
    expect(toHectopascal(1008.4)).toBe(1008.4);
    expect(toHectopascal(100.8)).toBeCloseTo(1008);
    expect(toHectopascal(0)).toBeNull();
    expect(toHectopascal(5)).toBeNull();
  });

  it('海平面订正：每升高约 8 米加约 1 hPa', () => {
    expect(seaLevelPressure(1000, 0, 15)).toBe(1000);
    const p0 = seaLevelPressure(1000, 50, 15);
    expect(p0 - 1000).toBeGreaterThan(5.5);
    expect(p0 - 1000).toBeLessThan(6.5);
    // 拉萨约 3650 m，本站气压约 650 hPa，订正后应回到 1000 hPa 量级
    expect(seaLevelPressure(650, 3650, 10)).toBeGreaterThan(990);
  });

  it('高低分级', () => {
    expect(pressureLevel(1035)).toBe('veryHigh');
    expect(pressureLevel(1013)).toBe('normal');
    expect(pressureLevel(990)).toBe('veryLow');
  });

  const series = (per3h: number, hours = 4, noise = 0) =>
    Array.from({ length: hours * 30 + 1 }, (_, i) => ({
      time: i * 2 * MINUTE,
      value: 1010 + (per3h / 3) * ((i * 2) / 60) + (i % 2 ? noise : -noise),
    }));

  it('3 小时倾向的方向与强度', () => {
    expect(pressureTendency(series(-2.4))).toMatchObject({ trend: 'falling', strength: 2, label: '下降' });
    expect(pressureTendency(series(4.2))).toMatchObject({ trend: 'rising', strength: 3 });
    expect(pressureTendency(series(0.2, 4, 0.15))).toMatchObject({ trend: 'steady', strength: 0 });
    expect(pressureTendency(series(-2.4))!.per3h).toBeCloseTo(-2.4, 1);
  });

  it('不足 1 小时不判断；1–3 小时按实际时长折算', () => {
    expect(pressureTendency(series(-3, 0.5 as number))).toBeNull();
    const short = pressureTendency(series(-3, 2))!;
    expect(short.hours).toBeCloseTo(2, 1);
    expect(short.per3h).toBeCloseTo(-3, 0);
  });

  it('气压计式天气倾向', () => {
    expect(barometerOutlook('normal', describeTendency(-4))!.tone).toBe('warn');
    expect(barometerOutlook('low', describeTendency(-2))!.headline).toBe('阴雨可能来临');
    expect(barometerOutlook('high', describeTendency(0))!.headline).toBe('晴好稳定');
    expect(barometerOutlook('normal', describeTendency(2))!.headline).toBe('天气趋于好转');
    expect(barometerOutlook(null, null)).toBeNull();
  });
});

describe('温湿度', () => {
  it('露点', () => {
    expect(dewPoint(20, 100)).toBeCloseTo(20, 1);
    expect(dewPoint(25, 50)).toBeCloseTo(13.9, 0);
    expect(dewPoint(-5, 80)).toBeLessThan(-5);
  });

  it('体感温度随湿度升高', () => {
    expect(apparentTemperature(30, 80)).toBeGreaterThan(apparentTemperature(30, 30));
    expect(apparentTemperature(30, 70)).toBeGreaterThan(33);
  });

  it('按露点描述闷湿程度', () => {
    expect(mugginess(30, 20).label).toBe('干燥');
    expect(mugginess(22, 40).label).toBe('干爽');
    expect(mugginess(24, 55).label).toBe('舒适');
    expect(mugginess(32, 70).label).toBe('非常闷热');
    expect(mugginess(5, 90).label).toBe('湿冷');
  });

  it('接近饱和', () => {
    expect(nearSaturation(10, 96)).toBe(true);
    expect(nearSaturation(10, 60)).toBe(false);
  });
});

describe('综合提示', () => {
  const base = {
    time: 0, pm1: 8, pm25: 10, pm10: 20, aqi: null as number | null, temperature: 20, humidity: 50, pressure: 1012,
  };
  const input = (over: Partial<typeof base> = {}, extra: Partial<AdviceInput> = {}): AdviceInput => {
    const latest = { ...base, ...over };
    return {
      assessment: assessAqi(latest), latest, pm25Change: null, today: null, tendency: null, pressureLevel: null,
      ...extra,
    };
  };

  it('空气好、天气平稳时给出正面提示', () => {
    expect(adviseAll(input())).toEqual([{ topic: '空气', tone: 'good', text: '空气清新，适合开窗通风和户外活动' }]);
  });

  it('警示排在最前，并限制条数', () => {
    const tips = adviseAll(
      input({ pm25: 180, temperature: -3, humidity: 92 }, { tendency: describeTendency(-4.5), pm25Change: 30 }),
      3,
    );
    expect(tips).toHaveLength(3);
    expect(tips[0].tone).toBe('warn');
    expect(tips.map((t) => t.topic)).toContain('气压');
  });

  it('高湿时提醒颗粒物读数可能偏高', () => {
    const tips = adviseAll(input({ pm25: 60, humidity: 90, temperature: 15 }), 10);
    expect(tips.some((t) => t.topic === '测量')).toBe(true);
  });
});
