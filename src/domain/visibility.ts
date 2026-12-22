/**
 * 由 PM2.5 估算大气水平能见度（经验模型，仅作示意）。
 *
 * 1. 消光系数 b = 瑞利散射与背景消光 + 质量消光效率 × PM2.5 × 吸湿增长因子
 * 2. Koschmieder 公式：能见度 V = 3.912 / b（对比度阈值 2%）
 *
 * 质量消光效率取细颗粒物常见量级 5 m²/g，吸湿增长 f(RH) = (1 − RH)^−0.5。
 * 实际值受颗粒成分、粒径分布等影响，误差可能较大。
 */

/** 瑞利散射与背景消光，单位 Mm⁻¹（每百万米）。 */
const BACKGROUND_EXTINCTION = 15;
/** PM2.5 质量消光效率，单位 m²/g，与 μg/m³ 相乘后即为 Mm⁻¹。 */
const MASS_EXTINCTION_EFFICIENCY = 5;
/** 对比度阈值 2% 时的 −ln(0.02)。 */
const KOSCHMIEDER = 3.912;

/** 显示上限：超过这个距离的能见度没有实际区分意义。 */
export const MAX_VISIBILITY_M = 50_000;

export function hygroscopicGrowth(humidity: number | null): number {
  if (humidity === null) return 1;
  const rh = Math.min(0.95, Math.max(0, humidity / 100));
  return 1 / Math.sqrt(1 - rh);
}

/** 消光系数，单位 m⁻¹。 */
export function extinction(pm25: number, humidity: number | null): number {
  const perMegameter = BACKGROUND_EXTINCTION + MASS_EXTINCTION_EFFICIENCY * Math.max(0, pm25) * hygroscopicGrowth(humidity);
  return perMegameter / 1e6;
}

/** 估算能见度，单位 m。 */
export function visibility(pm25: number, humidity: number | null): number {
  return Math.min(MAX_VISIBILITY_M, KOSCHMIEDER / extinction(pm25, humidity));
}

export function formatVisibility(meters: number): string {
  if (meters >= MAX_VISIBILITY_M) return `${MAX_VISIBILITY_M / 1000} km 以上`;
  if (meters >= 10_000) return `约 ${Math.round(meters / 1000)} km`;
  if (meters >= 1_000) return `约 ${(meters / 1000).toFixed(1)} km`;
  return `约 ${Math.round(meters / 50) * 50} m`;
}
