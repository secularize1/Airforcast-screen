import type { Problem } from '../data/useAirStream';

/** 还没有任何数据可显示时占据主区域：说明发生了什么，以及下一步该做什么。 */
export function Notice({ problem }: { problem: Problem | null }) {
  if (problem === null) {
    return (
      <section className="notice" aria-live="polite">
        <h1>正在连接 InfluxDB</h1>
      </section>
    );
  }

  if (problem.kind === 'unconfigured') {
    return (
      <section className="notice">
        <h1>还没有连接数据源</h1>
        <p>
          在项目根目录新建 <code>.env.local</code>，参照 <code>.env.example</code> 填入 InfluxDB Cloud
          的地址、组织、token 和 bucket，然后重新运行 <code>npm run dev</code>。
        </p>
      </section>
    );
  }

  return (
    <section className="notice" aria-live="polite">
      <h1>无法读取 InfluxDB 数据</h1>
      <p className="notice__reason">{problem.message}</p>
      <p>
        检查 <code>.env.local</code> 中的地址、token、bucket 以及 measurement 和字段名。每 10 秒自动重试一次，修改配置后需要重新运行{' '}
        <code>npm run dev</code>。
      </p>
    </section>
  );
}
