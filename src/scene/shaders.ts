/**
 * 场景着色器。颜色直接以 sRGB 数值计算和输出，与页面 CSS 的取色保持一致。
 *
 * 三个物理意象：
 * 1. 大气透视：远处的楼按 exp(−b·d) 融进雾里，b 是能见度模型算出的消光系数；
 * 2. 夕阳：空气越浑浊，日面越暗越红、光晕越散，光束消失；
 * 3. 前向散射：靠近太阳方向的颗粒被照亮。
 */

const COMMON = /* glsl */ `
  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float noise1(float x) {
    float i = floor(x);
    float f = fract(x);
    return mix(hash12(vec2(i, 7.1)), hash12(vec2(i + 1.0, 7.1)), f * f * (3.0 - 2.0 * f));
  }

  /** 屏幕位置处的太阳光晕强度，供天空与雾色共用。 */
  float sunGlow(vec2 uv, vec2 sun, float aspect, float clarity) {
    float r = length((uv - sun) * vec2(aspect, 1.0));
    return exp(-r * mix(3.0, 7.0, clarity));
  }

  vec3 sunColor(float clarity) {
    return mix(vec3(1.0, 0.46, 0.26), vec3(1.0, 0.82, 0.6), clarity);
  }
`;

export const SKY_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 1.0, 1.0);
  }
`;

export const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uFog;
  uniform float uHaze;
  uniform float uClarity;
  uniform float uHorizonY;
  uniform float uAspect;
  uniform float uTime;
  uniform vec2 uSun;
  varying vec2 vUv;
  ${COMMON}

  void main() {
    float h = vUv.y - uHorizonY;
    float t = clamp(h / (1.0 - uHorizonY), 0.0, 1.0);
    vec3 color = mix(uHorizon, uZenith, pow(t, 0.55));

    // 地平线上方的霾层：越脏越厚
    float band = exp(-max(h, 0.0) * mix(16.0, 3.5, uHaze));
    color = mix(color, uFog, band * clamp(uHaze * 1.4, 0.0, 0.9));

    vec2 d = (vUv - uSun) * vec2(uAspect, 1.0);
    float r = length(d);
    vec3 sun = sunColor(uClarity);

    float disc = smoothstep(0.017, 0.013, r) * mix(0.08, 1.0, uClarity);
    float glow = sunGlow(vUv, uSun, uAspect, uClarity) * mix(0.28, 0.5, uClarity);
    float corona = exp(-r * 28.0) * 0.55 * uClarity;

    // 光束：随角度起伏的条纹，只在空气通透时出现
    float angle = atan(d.y, d.x);
    float rays = noise1(angle * 6.0 + uTime * 0.03) * noise1(angle * 11.0 - uTime * 0.02 + 3.0);
    rays = rays * exp(-r * 3.2) * uClarity * uClarity * 0.16 * smoothstep(-0.01, 0.04, h);

    color += sun * (disc + glow + corona + rays);

    // 抖动，消除大面积渐变的色带
    color += (hash12(gl_FragCoord.xy) - 0.5) / 255.0;
    gl_FragColor = vec4(color, 1.0);
  }
`;

const FOG = /* glsl */ `
  uniform vec3 uFog;
  uniform float uExtinction;
  uniform float uClarity;
  uniform float uAspect;
  uniform vec2 uSun;
  uniform vec2 uResolution;

  /** 大气透视：物体颜色按透射率混入雾色，雾在太阳方向被照亮。 */
  vec3 applyFog(vec3 color, float dist) {
    vec2 uv = gl_FragCoord.xy / uResolution;
    vec3 fog = uFog + sunColor(uClarity) * sunGlow(uv, uSun, uAspect, uClarity) * mix(0.35, 0.22, uClarity);
    return mix(fog, color, exp(-uExtinction * dist));
  }
`;

export const BUILDING_VERTEX = /* glsl */ `
  attribute vec3 aSize;
  attribute float aSeed;
  varying vec3 vLocal;
  varying vec3 vNormal;
  varying vec3 vView;
  varying float vSeed;

  void main() {
    vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vec4 view = viewMatrix * world;
    vLocal = (position + vec3(0.5, 0.0, 0.5)) * aSize;
    vNormal = normal;
    vView = view.xyz;
    vSeed = aSeed;
    gl_Position = projectionMatrix * view;
  }
`;

export const BUILDING_FRAGMENT = /* glsl */ `
  uniform vec3 uBase;
  uniform float uWindows;
  varying vec3 vLocal;
  varying vec3 vNormal;
  varying vec3 vView;
  varying float vSeed;
  ${COMMON}
  ${FOG}

  void main() {
    vec3 n = normalize(vNormal);
    bool side = abs(n.x) > 0.5;
    vec3 color = uBase * (n.y > 0.5 ? 1.35 : side ? 0.8 : 1.0);

    // 窗户：按楼面网格随机点亮，格子小于约半个像素时淡出以免闪烁
    if (abs(n.y) < 0.5) {
      vec2 cell = vec2((side ? vLocal.z : vLocal.x) / 3.4, vLocal.y / 3.6);
      vec2 id = floor(cell);
      vec2 f = fract(cell);
      float inside = step(0.2, f.x) * step(f.x, 0.8) * step(0.28, f.y) * step(f.y, 0.78);
      vec2 key = id + vec2(vSeed * 913.0, side ? 57.0 : 0.0);
      float on = step(0.74, hash12(key)) * step(1.0, id.y);
      float resolvable = 1.0 - smoothstep(0.35, 0.7, fwidth(cell.x));
      float warmth = hash12(key + 11.0);
      vec3 light = mix(vec3(1.0, 0.7, 0.4), vec3(0.82, 0.9, 1.0), step(0.85, warmth));
      color += light * inside * on * resolvable * (0.45 + 0.55 * hash12(key + 5.0)) * uWindows;
    }

    gl_FragColor = vec4(applyFog(color, length(vView)), 1.0);
  }
`;

// 距离必须逐像素计算：地面三角形跨越数十公里，逐顶点插值会让整片地面都“很远”
export const GROUND_VERTEX = /* glsl */ `
  varying vec3 vView;
  void main() {
    vec4 view = viewMatrix * modelMatrix * vec4(position, 1.0);
    vView = view.xyz;
    gl_Position = projectionMatrix * view;
  }
`;

export const GROUND_FRAGMENT = /* glsl */ `
  uniform vec3 uBase;
  varying vec3 vView;
  ${COMMON}
  ${FOG}

  void main() {
    gl_FragColor = vec4(applyFog(uBase * 0.7, length(vView)), 1.0);
  }
`;

export const PARTICLE_VERTEX = /* glsl */ `
  attribute float aSeed;
  uniform float uTime;
  uniform float uScale;
  uniform float uAspect;
  uniform float uClarity;
  uniform vec2 uSunNdc;
  uniform vec2 uSpan;
  varying float vAlpha;
  varying float vBlur;
  varying float vGlow;

  void main() {
    vec3 p = position;
    // 风：整体向右漂移，越近越快；纵向缓慢起伏
    p.x = mod(p.x + uTime * (1.5 + aSeed * 3.0) + uSpan.x, uSpan.x * 2.0) - uSpan.x;
    p.y += sin(uTime * 0.35 + aSeed * 40.0) * 1.5;

    vec4 view = viewMatrix * vec4(p, 1.0);
    float depth = -view.z;
    gl_Position = projectionMatrix * view;

    // 景深：很近的颗粒是失焦的大光斑，远处的是细尘
    vBlur = smoothstep(70.0, 8.0, depth);
    gl_PointSize = clamp(uScale * (0.5 + aSeed) * 420.0 / depth, 1.5, 110.0 * uScale);
    vAlpha = (0.22 + 0.55 * aSeed) * smoothstep(450.0, 160.0, depth) * smoothstep(2.0, 8.0, depth) * mix(1.0, 0.6, vBlur);

    vec2 ndc = gl_Position.xy / gl_Position.w;
    vGlow = exp(-length((ndc - uSunNdc) * vec2(uAspect, 1.0)) * 2.2) * uClarity;
  }
`;

export const PARTICLE_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vAlpha;
  varying float vBlur;
  varying float vGlow;
  ${COMMON}

  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    float edge = mix(0.12, 0.9, vBlur);
    float alpha = (1.0 - smoothstep(1.0 - edge, 1.0, r)) * vAlpha * uOpacity;
    if (alpha < 0.004) discard;
    vec3 color = uColor * 1.2 + sunColor(1.0) * vGlow * 0.9;
    gl_FragColor = vec4(color, alpha);
  }
`;
