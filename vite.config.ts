import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd());

  return {
    // 构建为单个 HTML 文件，答辩时双击即可打开，不依赖本地服务器
    plugins: [react(), viteSingleFile()],
    server: {
      open: true,
      // 开发模式下把 /influx 转发到 InfluxDB Cloud，避开浏览器跨域限制
      proxy: env.VITE_INFLUX_URL
        ? {
            '/influx': {
              target: env.VITE_INFLUX_URL,
              changeOrigin: true,
              rewrite: (path) => path.replace(/^\/influx/, ''),
            },
          }
        : undefined,
    },
  };
});
