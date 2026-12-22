/**
 * 把各项读数综合成几条可以直接照着做的提示，像天气预报里的“生活指数”。
 * 每条规则只依赖测量值及其近期变化，不做外推。
 */

import type { AqiAssessment } from './aqi';
import { apparentTemperature, dewPoint, nearSaturation, type Range } from './climate';
import type { PressureLevel, Tendency, Tone } from './pressure';
import type { Reading } from './types';

export type Topic = '空气' | '气温' | '湿度' | '气压' | '测量';

export interface Tip {
  readonly topic: Topic;
  readonly tone: Tone;
  readonly text: string;
}

export interface AdviceInput {
  readonly assessment: AqiAssessment;
  readonly latest: Reading;
  /** PM2.5 近 1 小时的变化（μg/m³），数据不足时为 null。 */
  readonly pm25Change: number | null;
  readonly today: Range | null;
  readonly tendency: Tendency | null;
  readonly pressureLevel: PressureLevel | null;
}

const TONE_ORDER: Record<Tone, number> = { warn: 0, caution: 1, info: 2, good: 3 };

export function adviseAll(input: AdviceInput, limit = 4): Tip[] {
  const tips = [...airTips(input), ...climateTips(input), ...pressureTips(input)];
  // 稳定排序：同级别时保持规则的先后
  const sorted = tips
    .map((tip, i) => ({ tip, i }))
    .sort((a, b) => TONE_ORDER[a.tip.tone] - TONE_ORDER[b.tip.tone] || a.i - b.i)
    .map(({ tip }) => tip);

  if (sorted.length === 0) {
    return [{ topic: '空气', tone: 'good', text: '各项读数平稳，没有需要特别留意的情况' }];
  }
  return sorted.slice(0, limit);
}

function airTips({ assessment, latest, pm25Change }: AdviceInput): Tip[] {
  const tips: Tip[] = [];
  const { aqi } = assessment;

  if (aqi > 200) {
    tips.push({ topic: '空气', tone: 'warn', text: '空气非常不健康：尽量减少外出，外出佩戴 KN95 / N95 口罩，关闭门窗' });
  } else if (aqi > 150) {
    tips.push({ topic: '空气', tone: 'warn', text: '空气不健康：减少户外运动，外出建议佩戴防护口罩' });
  } else if (aqi > 100) {
    tips.push({ topic: '空气', tone: 'caution', text: '对敏感人群不健康：儿童、老人和心肺疾病患者避免长时间户外锻炼' });
  }

  if (pm25Change !== null && pm25Change >= 15) {
    tips.push({
      topic: '空气', tone: 'caution',
      text: `PM2.5 近 1 小时上升 ${Math.round(pm25Change)} μg/m³，污染可能正在聚集`,
    });
  } else if (pm25Change !== null && pm25Change <= -15 && aqi > 50) {
    tips.push({
      topic: '空气', tone: 'info',
      text: `PM2.5 近 1 小时下降 ${Math.round(-pm25Change)} μg/m³，空气正在好转`,
    });
  }

  // 光散射式颗粒物传感器在高湿下会把吸湿长大的颗粒算进去，读数偏高
  if (latest.humidity !== null && latest.humidity >= 85 && latest.pm25 > 35) {
    tips.push({
      topic: '测量', tone: 'info',
      text: `湿度 ${Math.round(latest.humidity)}%，颗粒物吸湿变大，光散射传感器的读数可能偏高`,
    });
  }

  if (aqi <= 50 && tips.length === 0) {
    tips.push({ topic: '空气', tone: 'good', text: '空气清新，适合开窗通风和户外活动' });
  }
  return tips;
}

function climateTips({ latest, today }: AdviceInput): Tip[] {
  const tips: Tip[] = [];
  const t = latest.temperature;
  const rh = latest.humidity;

  if (t !== null) {
    const feel = rh !== null ? apparentTemperature(t, rh) : t;
    if (t >= 35 || feel >= 38) {
      tips.push({ topic: '气温', tone: 'warn', text: `高温，体感约 ${Math.round(feel)}°C：避开午后暴晒，及时补水，谨防中暑` });
    } else if (feel >= 32) {
      tips.push({ topic: '气温', tone: 'caution', text: `体感约 ${Math.round(feel)}°C，较为炎热，户外活动注意防暑` });
    } else if (t <= -10) {
      tips.push({ topic: '气温', tone: 'warn', text: '严寒：外出注意防冻保暖，护好手脚和耳朵' });
    } else if (t <= 0) {
      tips.push({ topic: '气温', tone: 'caution', text: '气温在冰点以下，路面可能结冰，出行注意防滑' });
    } else if (t <= 5) {
      tips.push({ topic: '气温', tone: 'info', text: '天气寒冷，外出注意保暖' });
    }

    if (today && today.max - today.min >= 10) {
      tips.push({
        topic: '气温', tone: 'info',
        text: `今天温差已达 ${Math.round(today.max - today.min)}°C，早晚注意增减衣物`,
      });
    }
  }

  if (t !== null && rh !== null) {
    const td = dewPoint(t, rh);
    if (nearSaturation(t, rh)) {
      tips.push({
        topic: '湿度', tone: 'caution',
        text: t <= 0 ? '空气接近饱和且低于冰点，可能结霜或出现冻雾' : '空气接近饱和，容易起雾或结露，注意行车视线',
      });
    } else if (td >= 24) {
      tips.push({ topic: '湿度', tone: 'caution', text: `露点 ${Math.round(td)}°C，非常闷热潮湿，注意通风降温` });
    } else if (td >= 21 && t >= 26) {
      tips.push({ topic: '湿度', tone: 'info', text: `露点 ${Math.round(td)}°C，体感闷湿` });
    }
    if (rh < 30) {
      tips.push({ topic: '湿度', tone: 'info', text: `湿度仅 ${Math.round(rh)}%，空气干燥：多补水、注意保湿，易起静电` });
    }
  }
  return tips;
}

function pressureTips({ tendency, pressureLevel, assessment }: AdviceInput): Tip[] {
  const tips: Tip[] = [];
  if (tendency && tendency.trend === 'falling' && tendency.strength >= 2) {
    tips.push({
      topic: '气压', tone: tendency.strength >= 3 ? 'warn' : 'caution',
      text: `气压 3 小时${tendency.label} ${Math.abs(tendency.per3h).toFixed(1)} hPa，天气可能转差，外出可备雨具`,
    });
  } else if (tendency && tendency.trend === 'rising' && tendency.strength >= 3) {
    tips.push({ topic: '气压', tone: 'info', text: '气压快速回升，天气转好，但可能起风' });
  }
  if (tendency && tendency.strength >= 3) {
    tips.push({ topic: '气压', tone: 'info', text: '气压变化较快，关节不适、偏头痛的人可能更敏感' });
  }

  // 高压控制、气压平稳时大气层结稳定、风小，污染物不易扩散
  if ((pressureLevel === 'high' || pressureLevel === 'veryHigh') && tendency?.trend === 'steady' && assessment.aqi > 50) {
    tips.push({ topic: '气压', tone: 'info', text: '高压稳定、风力偏弱，污染物不易扩散，空气可能持续偏差' });
  }
  return tips;
}
