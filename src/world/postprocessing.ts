import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

const CinematicAtmosphereShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSunScreenPos: { value: new THREE.Vector2(0.5, 0.5) },
    uSunColor: { value: new THREE.Color('#ffd394') },
    uSunRayStrength: { value: 0.0 },
    uSpeedNorm: { value: 0.0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec2 uSunScreenPos;
    uniform vec3 uSunColor;
    uniform float uSunRayStrength;
    uniform float uSpeedNorm;
    varying vec2 vUv;

    const int GOD_RAY_SAMPLES = 16;

    void main() {
      vec2 uv = vUv;
      vec2 centerVec = uv - 0.5;
      float edgeDist = length(centerVec);

      // Subtle aerodynamic chromatic pull during high-speed dragon dives
      float chroma = uSpeedNorm * 0.0045 * smoothstep(0.18, 0.72, edgeDist);
      vec4 baseSample = texture2D(tDiffuse, uv);
      vec3 col = baseSample.rgb;
      if (chroma > 0.0001) {
        col.r = texture2D(tDiffuse, uv - centerVec * chroma).r;
        col.b = texture2D(tDiffuse, uv + centerVec * chroma).b;
      }

      // Radial Screen-Space God Rays (Light Shafts)
      if (uSunRayStrength > 0.005) {
        vec2 deltaUv = (uv - uSunScreenPos) * (0.68 / float(GOD_RAY_SAMPLES));
        vec2 sampleUv = uv;
        float illuminationDecay = 1.0;
        vec3 rayAccum = vec3(0.0);

        for (int i = 0; i < GOD_RAY_SAMPLES; i++) {
          sampleUv -= deltaUv;
          vec3 sCol = texture2D(tDiffuse, clamp(sampleUv, 0.0, 1.0)).rgb;
          float luma = dot(sCol, vec3(0.2126, 0.7152, 0.0722));
          float brightMask = smoothstep(0.62, 1.25, luma);
          rayAccum += sCol * brightMask * illuminationDecay;
          illuminationDecay *= 0.91;
        }
        col += rayAccum * (uSunRayStrength / float(GOD_RAY_SAMPLES)) * uSunColor * 0.85;
      }

      // Gentle optical vignette
      float vig = smoothstep(0.42, 0.98, edgeDist);
      col *= (1.0 - vig * 0.16);

      gl_FragColor = vec4(col, baseSample.a);
    }
  `,
};

const _sunWorldPos = new THREE.Vector3();
const _camForward = new THREE.Vector3();

export class CinematicPostProcessing {
  private readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  private readonly bloomPass: UnrealBloomPass;
  private readonly atmospherePass: ShaderPass;
  private readonly outputPass: OutputPass;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
  ) {
    const safeW = Math.max(1, Math.floor(width));
    const safeH = Math.max(1, Math.floor(height));
    this.composer = new EffectComposer(renderer);
    this.composer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.composer.setSize(safeW, safeH);

    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(safeW / 2)), Math.max(1, Math.floor(safeH / 2))),
      0.34,
      0.45,
      0.88,
    );
    this.composer.addPass(this.bloomPass);

    this.atmospherePass = new ShaderPass(CinematicAtmosphereShader);
    this.composer.addPass(this.atmospherePass);

    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);
  }

  public updateUniforms(
    camera: THREE.PerspectiveCamera,
    sunDir: THREE.Vector3,
    sunIntensity: number,
    sunsetFactor: number,
    flightSpeedNorm: number,
  ): void {
    _sunWorldPos.copy(camera.position).addScaledVector(sunDir, 500);
    _sunWorldPos.project(camera);

    camera.getWorldDirection(_camForward);
    const sunAlign = THREE.MathUtils.clamp(_camForward.dot(sunDir), 0, 1);

    const sx = THREE.MathUtils.clamp((_sunWorldPos.x + 1) * 0.5, -0.5, 1.5);
    const sy = THREE.MathUtils.clamp((_sunWorldPos.y + 1) * 0.5, -0.5, 1.5);

    const uniforms = this.atmospherePass.uniforms;
    uniforms.uSunScreenPos.value.set(sx, sy);

    const inFront = _sunWorldPos.z < 1.0 ? 1 : 0;
    const offscreenFade = THREE.MathUtils.clamp(
      1.35 - Math.hypot(sx - 0.5, sy - 0.5) * 1.15,
      0,
      1,
    );
    uniforms.uSunRayStrength.value =
      inFront * sunIntensity * Math.pow(sunAlign, 1.8) * offscreenFade * (0.48 + sunsetFactor * 0.45);

    (uniforms.uSunColor.value as THREE.Color)
      .set('#ffe4b5')
      .lerp(new THREE.Color('#ff8f4f'), sunsetFactor * 0.8);

    uniforms.uSpeedNorm.value = flightSpeedNorm;
  }

  public render(): void {
    this.composer.render();
  }

  public resize(width: number, height: number): void {
    const safeW = Math.max(1, Math.floor(width));
    const safeH = Math.max(1, Math.floor(height));
    this.composer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.composer.setSize(safeW, safeH);
  }

  public dispose(): void {
    this.renderPass.dispose();
    this.bloomPass.dispose();
    this.atmospherePass.dispose();
    this.outputPass.dispose();
    this.composer.dispose();
  }
}
