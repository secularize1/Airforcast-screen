import { useEffect, useMemo, useRef, useState } from 'react';
import { DAY, HOUR, MINUTE, type Reading } from '../domain/types';
import { readInfluxConfig } from './config';
import type { DataSource } from './DataSource';
import { InfluxSource, LOOKBACK_DAYS } from './InfluxSource';

export const RECENT_SPAN = 6 * HOUR;
export const RECENT_STEP = 2 * MINUTE;
const WEEK_SPAN = 7 * DAY;
const WEEK_STEP = HOUR;

const RECENT_POLL_MS = 10_000;
const WEEK_POLL_MS = 10 * MINUTE;

/** 最新一条数据超过这个时长，就认为设备已离线。 */
const STALE_AFTER_MS = 10 * MINUTE;

/**
 * connecting：首次读取中；live：数据正常更新；stale：设备已停止上传，显示的是历史记录；
 * offline：最近一次读取失败；unconfigured：没有填写 .env.local。
 */
export type Feed = 'connecting' | 'live' | 'stale' | 'offline' | 'unconfigured';

export type Problem =
  | { readonly kind: 'unconfigured' }
  | { readonly kind: 'error'; readonly message: string };

export interface AirStream {
  readonly recent: readonly Reading[];
  readonly week: readonly Reading[];
  readonly latest: Reading | null;
  readonly feed: Feed;
  /** 需要提醒用户的状态说明；一切正常时为空字符串。 */
  readonly feedNote: string;
  /** 还没拿到任何数据时，说明原因；正在首次加载时为 null。 */
  readonly problem: Problem | null;
  /** 图表的时间终点：实时为当前时间，设备离线时为最后一条数据的时间。 */
  readonly dataTime: number;
  /** 顶栏时钟。 */
  readonly clock: number;
}

const source: DataSource | null = (() => {
  const config = readInfluxConfig();
  return config ? new InfluxSource(config) : null;
})();

const messageOf = (error: unknown) =>
  error instanceof TypeError ? '网络请求失败，请检查网络连接与 InfluxDB 地址' :
  error instanceof Error ? error.message : String(error);

function formatMoment(time: number): string {
  const date = new Date(time);
  const hm = date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  const today = new Date().toDateString() === date.toDateString();
  return today ? hm : `${date.getMonth() + 1}月${date.getDate()}日 ${hm}`;
}

interface RecentWindow {
  readonly readings: Reading[];
  /** 窗口终点。null 表示终点就是现在；否则是设备最后一次上传的时间。 */
  readonly end: number | null;
}

/** 先读最近 6 小时；如果设备已经停止上传，就改为读取它离线前的 6 小时，而不是显示空白。 */
async function loadRecentWindow(source: DataSource): Promise<RecentWindow> {
  const now = Date.now();
  const readings = await source.range(now - RECENT_SPAN, now, RECENT_STEP);
  if (readings.length > 0) return { readings, end: null };

  const last = await source.latestTime();
  if (last === null) {
    throw new Error(`最近 ${LOOKBACK_DAYS} 天内没有任何数据，请确认设备在上传，以及 bucket、measurement 和字段名是否正确`);
  }
  return { readings: await source.range(last - RECENT_SPAN, last + 1, RECENT_STEP), end: last };
}

function usePolling(task: () => void, intervalMs: number) {
  const latestTask = useRef(task);
  latestTask.current = task;

  useEffect(() => {
    latestTask.current();
    const id = window.setInterval(() => latestTask.current(), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
}

export function useAirStream(): AirStream {
  const [recent, setRecent] = useState<Reading[]>([]);
  /** undefined 表示还不知道窗口终点。 */
  const [windowEnd, setWindowEnd] = useState<number | null | undefined>(undefined);
  const [week, setWeek] = useState<Reading[]>([]);
  const [problem, setProblem] = useState<Problem | null>(source ? null : { kind: 'unconfigured' });
  const [clock, setClock] = useState(Date.now);

  usePolling(() => setClock(Date.now()), 1000);

  // 读取失败时保留上一次成功的数据，只在顶栏提示，不清空画面
  usePolling(() => {
    if (!source) return;
    loadRecentWindow(source).then(
      ({ readings, end }) => {
        setRecent(readings);
        setWindowEnd(end);
        setProblem(null);
      },
      (error) => setProblem({ kind: 'error', message: messageOf(error) }),
    );
  }, RECENT_POLL_MS);

  // 7 天数据与主窗口对齐终点；终点变化或每 10 分钟刷新一次
  useEffect(() => {
    if (!source || windowEnd === undefined) return;
    const load = () => {
      const to = windowEnd ?? Date.now();
      source.range(to - WEEK_SPAN, to + 1, WEEK_STEP).then(setWeek, () => {
        /* 周数据失败不影响主画面，等下一轮重试 */
      });
    };
    load();
    const id = window.setInterval(load, WEEK_POLL_MS);
    return () => window.clearInterval(id);
  }, [windowEnd]);

  return useMemo(() => {
    const latest = recent.at(-1) ?? null;
    const dataTime = windowEnd ?? clock;

    // 没有数据时由主区域的提示负责解释，顶栏只给出状态
    let feed: Feed = 'live';
    let feedNote = '';
    if (problem?.kind === 'unconfigured') {
      feed = 'unconfigured';
    } else if (problem?.kind === 'error') {
      feed = 'offline';
      if (latest) feedNote = `${problem.message}。正在显示 ${formatMoment(latest.time)} 的数据，每 10 秒自动重试`;
    } else if (!latest) {
      feed = 'connecting';
    } else if (clock - latest.time > STALE_AFTER_MS) {
      feed = 'stale';
      feedNote = `设备最后一次上传在 ${formatMoment(latest.time)}，以下是当时的记录`;
    }

    return {
      recent,
      week,
      latest,
      feed,
      feedNote,
      problem: latest ? null : problem,
      dataTime,
      clock,
    };
  }, [recent, windowEnd, week, problem, clock]);
}
