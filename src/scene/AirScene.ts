import * as THREE from 'three';
import { extinction } from '../domain/visibility';
import { skyPalette } from '../theme/tokens';
import {
  BUILDING_FRAGMENT,
  BUILDING_VERTEX,
  GROUND_FRAGMENT,
  GROUND_VERTEX,
  PARTICLE_FRAGMENT,
  PARTICLE_VERTEX,
  SKY_FRAGMENT,
  SKY_VERTEX,
} from './shaders';
import { generateSkyline } from './skyline';

export interface AirState {
  readonly aqi: number;
  readonly pm25: number;
  readonly humidity: number | null;
}

/** 镜头：低机位长焦，压缩纵深，让远处的楼群层层叠叠。 */
const FOV = 30;
const EYE_HEIGHT = 30;
const PITCH = THREE.MathUtils.degToRad(1.6);
/** 太阳在画面上的位置（UV），落在主数字与右侧面板之间的空当里。 */
const SUN_X = 0.535;
const SUN_ABOVE_HORIZON = 0.075;

const MAX_PARTICLES = 8000;
const PARTICLE_SPAN = { x: 260, y: 160, near: 3, far: 450 };

/** 空气最通透时的消光系数，用来把“通透度”归一化到 0–1。 */
const CLEAREST = extinction(0, null);
const INTRO_SECONDS = 3.2;
/** 开场时额外叠加的浓雾，随后散去。 */
const INTRO_EXTINCTION = 0.004;

const particleCountFor = (pm25: number) => Math.min(MAX_PARTICLES, Math.round(220 + pm25 * 22));

const toColor = ([r, g, b]: readonly number[]) => new THREE.Color(r / 255, g / 255, b / 255);

interface Options {
  readonly reducedMotion: boolean;
}

/**
 * 背景三维场景：夕阳下的城市天际线，能见度由实时 PM2.5 决定。
 * 所有数据驱动的量都在渲染循环里平滑追赶目标值，数据跳变时画面不会突变。
 */
export class AirScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 1, 60_000);

  private readonly shared = {
    uFog: { value: new THREE.Color() },
    uExtinction: { value: CLEAREST },
    uClarity: { value: 1 },
    uAspect: { value: 16 / 9 },
    uSun: { value: new THREE.Vector2(SUN_X, 0.5) },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uTime: { value: 0 },
  };
  private readonly skyUniforms = {
    ...this.shared,
    uZenith: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uHaze: { value: 0 },
    uHorizonY: { value: 0.5 },
  };
  private readonly particleUniforms = {
    uTime: this.shared.uTime,
    uAspect: this.shared.uAspect,
    uClarity: this.shared.uClarity,
    uScale: { value: 1 },
    uSunNdc: { value: new THREE.Vector2() },
    uSpan: { value: new THREE.Vector2(PARTICLE_SPAN.x, 0) },
    uColor: { value: new THREE.Color() },
    uOpacity: { value: 0 },
  };

  private particles!: THREE.Points;
  private target: AirState = { aqi: 0, pm25: 0, humidity: null };
  private shown = { aqi: 0, logExtinction: Math.log(CLEAREST), particles: 0 };
  private initialized = false;

  private pointer = new THREE.Vector2();
  private look = new THREE.Vector2();
  private frame = 0;
  private elapsed = 0;

  // 自适应画质：持续掉帧时先降分辨率，再减少颗粒
  private pixelRatio: number;
  private particleBudget = MAX_PARTICLES;
  private frameTimes: number[] = [];

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly options: Options,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.pixelRatio = Math.min(2, window.devicePixelRatio || 1);

    this.camera.rotation.order = 'YXZ';
    this.camera.position.set(0, EYE_HEIGHT, 0);

    this.buildSky();
    this.buildCity();
    this.buildParticles();
    this.resize();

    window.addEventListener('resize', this.resize);
    window.addEventListener('pointermove', this.onPointer);
    canvas.addEventListener('webglcontextlost', this.onContextLost);
  }

  /** WebGL 上下文丢失时回调，由外层切换到 2D 版本。 */
  onLost: (() => void) | null = null;

  update(state: AirState) {
    this.target = state;
    if (!this.initialized) {
      this.initialized = true;
      this.shown = {
        aqi: state.aqi,
        logExtinction: Math.log(extinction(state.pm25, state.humidity)),
        particles: particleCountFor(state.pm25),
      };
    }
  }

  start() {
    let last = performance.now();
    const loop = (now: number) => {
      this.render(Math.min(0.064, (now - last) / 1000));
      last = now;
      this.frame = requestAnimationFrame(loop);
    };
    this.frame = requestAnimationFrame(loop);
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    window.removeEventListener('resize', this.resize);
    window.removeEventListener('pointermove', this.onPointer);
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Points) {
        object.geometry.dispose();
        (object.material as THREE.Material).dispose();
      }
    });
    this.renderer.dispose();
  }

  // ---------- 场景搭建 ----------

  private buildSky() {
    const sky = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERTEX,
        fragmentShader: SKY_FRAGMENT,
        uniforms: this.skyUniforms,
        depthTest: false,
        depthWrite: false,
      }),
    );
    sky.frustumCulled = false;
    sky.renderOrder = -1;
    this.scene.add(sky);
  }

  private buildCity() {
    const halfFov = Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * (16 / 9);
    const sunDirection = (SUN_X * 2 - 1) * halfFov;
    const buildings = generateSkyline(halfFov, sunDirection);

    const geometry = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const sizes = new Float32Array(buildings.length * 3);
    const seeds = new Float32Array(buildings.length);
    const material = new THREE.ShaderMaterial({
      vertexShader: BUILDING_VERTEX,
      fragmentShader: BUILDING_FRAGMENT,
      uniforms: { ...this.shared, uBase: { value: new THREE.Color(0.035, 0.06, 0.1) }, uWindows: { value: 1 } },
    });

    const city = new THREE.InstancedMesh(geometry, material, buildings.length);
    const matrix = new THREE.Matrix4();
    buildings.forEach((b, i) => {
      matrix.makeScale(b.width, b.height, b.depth).setPosition(b.x, 0, b.z);
      city.setMatrixAt(i, matrix);
      sizes.set([b.width, b.height, b.depth], i * 3);
      seeds[i] = b.seed;
    });
    geometry.setAttribute('aSize', new THREE.InstancedBufferAttribute(sizes, 3));
    geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
    city.frustumCulled = false;
    this.scene.add(city);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(80_000, 40_000).rotateX(-Math.PI / 2).translate(0, 0, -20_000),
      new THREE.ShaderMaterial({
        vertexShader: GROUND_VERTEX,
        fragmentShader: GROUND_FRAGMENT,
        uniforms: { ...this.shared, uBase: material.uniforms.uBase },
      }),
    );
    this.scene.add(ground);
  }

  private buildParticles() {
    const positions = new Float32Array(MAX_PARTICLES * 3);
    const seeds = new Float32Array(MAX_PARTICLES);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const depth = PARTICLE_SPAN.near + Math.random() ** 2 * (PARTICLE_SPAN.far - PARTICLE_SPAN.near);
      positions.set(
        [(Math.random() * 2 - 1) * PARTICLE_SPAN.x, EYE_HEIGHT + (Math.random() - 0.4) * PARTICLE_SPAN.y, -depth],
        i * 3,
      );
      seeds[i] = Math.random();
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));

    this.particles = new THREE.Points(
      geometry,
      new THREE.ShaderMaterial({
        vertexShader: PARTICLE_VERTEX,
        fragmentShader: PARTICLE_FRAGMENT,
        uniforms: this.particleUniforms,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.particles.frustumCulled = false;
    this.scene.add(this.particles);
  }

  // ---------- 每帧 ----------

  private render(dt: number) {
    const { reducedMotion } = this.options;
    this.elapsed += dt;
    this.trackPerformance(dt);

    // 数据驱动的量：消光系数在对数空间里插值，避免污染消退时雾“瞬间”散开
    const ease = reducedMotion ? 1 : 1 - Math.exp(-dt * 1.4);
    const { aqi, pm25, humidity } = this.target;
    this.shown.aqi += (aqi - this.shown.aqi) * ease;
    this.shown.logExtinction += (Math.log(extinction(pm25, humidity)) - this.shown.logExtinction) * ease;
    this.shown.particles += (particleCountFor(pm25) - this.shown.particles) * ease;

    // 开场：浓雾在几秒内散开，露出城市
    const intro = reducedMotion ? 0 : (1 - Math.min(1, this.elapsed / INTRO_SECONDS)) ** 3;

    const b = Math.exp(this.shown.logExtinction);
    const clarity = Math.min(1, Math.exp(-(b - CLEAREST) * 4000)) * (1 - intro);
    const palette = skyPalette(this.shown.aqi);

    const s = this.shared;
    s.uTime.value = reducedMotion ? 0 : this.elapsed;
    s.uExtinction.value = b + INTRO_EXTINCTION * intro;
    s.uClarity.value = clarity;

    const horizon = toColor(palette.horizon);
    const haze = toColor(palette.haze);
    const hazeAmount = Math.min(1, palette.hazeAlpha * 1.6 + intro);
    s.uFog.value.copy(horizon).lerp(haze, Math.min(0.9, hazeAmount));
    this.skyUniforms.uZenith.value.copy(toColor(palette.zenith));
    this.skyUniforms.uHorizon.value.copy(horizon);
    this.skyUniforms.uHaze.value = hazeAmount;

    const p = this.particleUniforms;
    p.uColor.value.copy(toColor(palette.particle));
    p.uOpacity.value = 1 - intro;
    this.particles.geometry.setDrawRange(0, Math.min(this.particleBudget, Math.round(this.shown.particles)));

    // 镜头：缓慢漂移，并随鼠标产生轻微视差
    if (!reducedMotion) {
      this.look.lerp(this.pointer, 1 - Math.exp(-dt * 2));
      this.camera.rotation.y = Math.sin(this.elapsed * 0.04) * 0.012 - this.look.x * 0.025;
      this.camera.rotation.x = PITCH + this.look.y * 0.008;
    }

    this.renderer.render(this.scene, this.camera);
  }

  private resize = () => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.rotation.x = PITCH;
    this.camera.updateProjectionMatrix();

    const tanHalf = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const horizonY = 0.5 - Math.tan(PITCH) / tanHalf / 2;
    const sunY = horizonY + SUN_ABOVE_HORIZON;

    this.shared.uAspect.value = width / height;
    this.shared.uResolution.value.set(width * this.pixelRatio, height * this.pixelRatio);
    this.shared.uSun.value.set(SUN_X, sunY);
    this.skyUniforms.uHorizonY.value = horizonY;
    this.particleUniforms.uSunNdc.value.set(SUN_X * 2 - 1, sunY * 2 - 1);
    this.particleUniforms.uScale.value = (height * this.pixelRatio) / 1080;
  };

  private trackPerformance(dt: number) {
    if (this.elapsed < INTRO_SECONDS + 1) return;
    this.frameTimes.push(dt);
    if (this.frameTimes.length < 120) return;

    const average = this.frameTimes.reduce((sum, t) => sum + t, 0) / this.frameTimes.length;
    this.frameTimes = [];
    if (average < 1 / 45) return;

    if (this.pixelRatio > 1) {
      this.pixelRatio = Math.max(1, this.pixelRatio - 0.5);
      this.resize();
    } else if (this.particleBudget > 1500) {
      this.particleBudget = Math.round(this.particleBudget * 0.6);
    }
  }

  private onPointer = (event: PointerEvent) => {
    this.pointer.set((event.clientX / window.innerWidth) * 2 - 1, (event.clientY / window.innerHeight) * 2 - 1);
  };

  private onContextLost = (event: Event) => {
    event.preventDefault();
    this.onLost?.();
  };
}
