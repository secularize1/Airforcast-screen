import type { CSSProperties } from 'react';
import { site } from '../data/config';
import type { Feed } from '../data/useAirStream';

interface TopBarProps {
  readonly now: number;
  readonly feed: Feed;
  readonly feedNote: string;
  /** 最新一条数据的时间，用于显示“多久前更新”。 */
  readonly updatedAt: number | null;
  readonly accent: string;
}

const FEED_LABEL: Record<Feed, string> = {
  connecting: '连接中',
  live: '实时数据',
  stale: '设备离线',
  offline: '连接中断',
  unconfigured: '未配置数据源',
};

/** “刚刚 / 3 分钟前”这类相对时间；数据聚合为 2 分钟一档，因此 2 分钟内都算刚刚。 */
function ago(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 2) return '刚刚更新';
  if (minutes < 60) return `${minutes} 分钟前更新`;
  return `${Math.floor(minutes / 60)} 小时前更新`;
}

export function TopBar({ now, feed, feedNote, updatedAt, accent }: TopBarProps) {
  const date = new Date(now);

  return (
    <header className="topbar" style={{ '--accent': accent } as CSSProperties}>
      <div className="topbar__brand">
        <span className="topbar__wordmark">AirForecast</span>
        <span className="topbar__site">{site.name}</span>
      </div>

      <div className="topbar__status">
        <span className="feed" data-feed={feed} title={feedNote || undefined}>
          <i aria-hidden="true" />
          {FEED_LABEL[feed]}
        </span>
        {feedNote ? (
          <span className="topbar__note">{feedNote}</span>
        ) : (
          feed === 'live' && updatedAt !== null && <span className="topbar__note">{ago(now - updatedAt)}</span>
        )}
      </div>

      <aside className="keys" aria-label="快捷键">
        <span><kbd>F</kbd>全屏</span>
      </aside>

      <time className="topbar__clock" dateTime={date.toISOString()}>
        <span>{date.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' })}</span>
        <strong>{date.toLocaleTimeString('zh-CN', { hour12: false })}</strong>
      </time>
    </header>
  );
}
