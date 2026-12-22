/**
 * 只注册 Fraunces 的拉丁字符子集（数字与英文足够），把字体体积控制在 300 KB 以内。
 * 字体随页面打包，答辩现场断网也能正常显示。
 */
import upright from '@fontsource-variable/fraunces/files/fraunces-latin-full-normal.woff2?url';
import italic from '@fontsource-variable/fraunces/files/fraunces-latin-full-italic.woff2?url';

const FAMILY = 'Fraunces Variable';

for (const [url, style] of [[upright, 'normal'], [italic, 'italic']] as const) {
  const face = new FontFace(FAMILY, `url(${url}) format('woff2')`, { style, weight: '100 900', display: 'swap' });
  document.fonts.add(face);
  void face.load();
}
