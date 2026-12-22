/**
 * 程序化生成的城市天际线：由近到远四层建筑（约 1.2、2.6、6、13 公里）。
 * 每层的距离是真实尺度（米），这样雾的衰减可以直接使用能见度模型算出的消光系数。
 */

export interface SkylineLayer {
  /** 该层最近一排建筑到观察者的距离，单位 m。 */
  readonly distance: number;
  /** 该层建筑分布的纵深。 */
  readonly depth: number;
  readonly count: number;
  readonly height: readonly [min: number, max: number];
  readonly width: readonly [min: number, max: number];
  /** 出现超高层地标的概率。 */
  readonly towerChance: number;
}

export const SKYLINE_LAYERS: readonly SkylineLayer[] = [
  { distance: 1200, depth: 500, count: 110, height: [25, 100], width: [28, 70], towerChance: 0.03 },
  { distance: 2600, depth: 1200, count: 200, height: [40, 190], width: [36, 100], towerChance: 0.06 },
  { distance: 6000, depth: 2500, count: 300, height: [60, 300], width: [60, 160], towerChance: 0.06 },
  { distance: 13000, depth: 5000, count: 360, height: [80, 420], width: [90, 240], towerChance: 0.05 },
];

export interface Building {
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly seed: number;
}

/** 固定种子的伪随机数（mulberry32），保证每次打开看到同一座城市。 */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @param halfFov 水平半视场角的正切值，用来让每层建筑刚好铺满画面并留出视差余量
 * @param keepClear 画面上需要留出空隙的水平位置（以视线方向为 0 的正切值），用于露出夕阳
 */
export function generateSkyline(halfFov: number, keepClear: number, seed = 20261201): Building[] {
  const rand = random(seed);
  const buildings: Building[] = [];

  for (const layer of SKYLINE_LAYERS) {
    const far = layer.distance + layer.depth;
    const halfSpan = far * halfFov * 1.3;

    for (let i = 0; i < layer.count; i++) {
      const z = -(layer.distance + rand() ** 1.4 * layer.depth);
      const x = (rand() * 2 - 1) * halfSpan;

      // 太阳附近的建筑压低高度，让夕阳从楼群缝隙里透出来
      const offCenter = Math.abs(x / -z - keepClear);
      const clearing = Math.min(1, offCenter / 0.06);

      const [hMin, hMax] = layer.height;
      const tower = rand() < layer.towerChance;
      const base = hMin + (hMax - hMin) * rand() ** 2.2;
      const height = (tower ? hMax * (1.3 + rand() * 0.6) : base) * (0.35 + 0.65 * clearing);

      const [wMin, wMax] = layer.width;
      const width = wMin + (wMax - wMin) * rand();
      buildings.push({
        x,
        z,
        width: tower ? width * 0.6 : width,
        depth: width * (0.6 + rand() * 0.8),
        height,
        seed: rand(),
      });
    }
  }
  return buildings;
}
