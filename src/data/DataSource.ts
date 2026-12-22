import type { Reading } from '../domain/types';

/**
 * 所有数据源的统一接口。界面只依赖这个接口，
 * 因此将来换成 MQTT 或其他数据库都不需要改动组件。
 */
export interface DataSource {
  readonly name: string;
  /** 返回 [from, to] 区间内按 stepMs 聚合的读数，按时间升序；没有数据时返回空数组。 */
  range(from: number, to: number, stepMs: number): Promise<Reading[]>;
  /** 最近一条数据的时间；回溯范围内没有任何数据时返回 null。 */
  latestTime(): Promise<number | null>;
}
