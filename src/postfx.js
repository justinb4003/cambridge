// Photorealistic Modern Rendering Pipeline:
// - Procedural HDR-style Cambridge street/sky equirectangular reflection probe (PMREM)
// - Real-time Ground-Truth Ambient Occlusion (GTAOPass) for deep contact shadows in corners & under cars
// - ACES Filmic tone mapping
// - Selective UnrealBloomPass for headlights, emergency strobes, streetlamps & sun glints
// - Photographic filmic grading, realistic contrast, subtle vignette & micro film grain
import * as T from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

const CinematicGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uContrast: { value: 1.12 },
    uSaturation: { value: 0.94 }, // slightly restrained realistic film saturation (removes cartoon look!)
    uWarmth: { value: 0.03 },
    uVignette: { value: 0.28 },
    uGrain: { value: 0.022 },
    uTime: { value: 0.0 },
    uTintShadows: { value: new T.Color(0x0c192b) },
    uTintHighlights: { value: new T.Color(0xfff2e0) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uWarmth;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uTime;
    uniform vec3 uTintShadows;
    uniform vec3 uTintHighlights;
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec2 centered = vUv - 0.5;
      float r2 = dot(centered, centered);

      vec3 col = max(texture2D(tDiffuse, vUv).rgb, 0.0);

      // Toe lift & filmic contrast S-curve (gives rich deep blacks without crushing shadows)
      col = pow(col, vec3(1.04));
      col = (col - 0.48) * uContrast + 0.48;
      col = max(col, 0.0);

      // Photographic restrained saturation
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, uSaturation);

      // Subtle cool-shadow / warm-highlight film split-tone
      float shadowMask = smoothstep(0.42, 0.0, luma);
      float highMask = smoothstep(0.55, 1.0, luma);
      col = mix(col, col * (0.84 + uTintShadows * 0.45), shadowMask * 0.34);
      col = mix(col, col * (0.86 + uTintHighlights * 0.25), highMask * 0.28);

      col.r *= 1.0 + uWarmth * 0.45;
      col.b *= 1.0 - uWarmth * 0.38;

      // Subtle optical lens vignette
      float vig = 1.0 - r2 * uVignette * 1.65;
      col *= clamp(vig, 0.58, 1.0);

      // Ultra-subtle film sensor grain to break up flat digital surfaces
      float grain = (hash12(vUv * 1200.0 + fract(uTime * 17.3)) - 0.5) * uGrain;
      col = clamp(col + grain, 0.0, 1.0);

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export function createStreetEnvMap(renderer, lightId = "day") {
  const cv = document.createElement("canvas");
  cv.width = 512;
  cv.height = 256;
  const c = cv.getContext("2d");

  const presets = {
    day: {
      skyTop: "#1c58a8",
      skyMid: "#7db3e8",
      horizon: "#efe8dc",
      ground: "#2c3138",
      sun: "#fff6dc",
      sunX: 380,
      sunY: 56,
      bldg: ["#5f534b", "#7a685b", "#4e5863", "#8a7868"],
      winLit: "#cce3f8",
    },
    golden: {
      skyTop: "#1c366b",
      skyMid: "#bd6d4b",
      horizon: "#f4bd7a",
      ground: "#2a2321",
      sun: "#ffc468",
      sunX: 110,
      sunY: 96,
      bldg: ["#4a3934", "#66493e", "#393a46", "#785745"],
      winLit: "#ffc478",
    },
    morning: {
      skyTop: "#2861a8",
      skyMid: "#9ac6ec",
      horizon: "#f2dec0",
      ground: "#32363d",
      sun: "#ffe0a3",
      sunX: 410,
      sunY: 78,
      bldg: ["#665850", "#827063", "#58626d", "#94806f"],
      winLit: "#ffeac2",
    },
    springAfterRain: {
      skyTop: "#3c6ca6",
      skyMid: "#afc7de",
      horizon: "#dfe5e8",
      ground: "#262c33",
      sun: "#f5ebd8",
      sunX: 360,
      sunY: 66,
      bldg: ["#545458", "#6d6560", "#47535e", "#7d7770"],
      winLit: "#cadbeb",
    },
    blueHourEmber: {
      skyTop: "#09132c",
      skyMid: "#243963",
      horizon: "#a86950",
      ground: "#12161f",
      sun: "#f09b5c",
      sunX: 90,
      sunY: 112,
      bldg: ["#1a1f2c", "#252736", "#151c29", "#2c2836"],
      winLit: "#ffcb70",
    },
    rain: {
      skyTop: "#141f34",
      skyMid: "#475469",
      horizon: "#7e8696",
      ground: "#191c22",
      sun: "#adb9cc",
      sunX: 140,
      sunY: 85,
      bldg: ["#232830", "#2f343c", "#1e242d", "#383c44"],
      winLit: "#ffc97a",
    },
  };

  const p = presets[lightId] || presets.day;
  const grad = c.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, p.skyTop);
  grad.addColorStop(0.36, p.skyMid);
  grad.addColorStop(0.495, p.horizon);
  grad.addColorStop(0.515, p.ground);
  grad.addColorStop(1.0, "#14171c");
  c.fillStyle = grad;
  c.fillRect(0, 0, 512, 256);

  const sunGrad = c.createRadialGradient(p.sunX, p.sunY, 2, p.sunX, p.sunY, 64);
  sunGrad.addColorStop(0, "#ffffff");
  sunGrad.addColorStop(0.2, p.sun);
  sunGrad.addColorStop(1, "rgba(255,255,255,0)");
  c.fillStyle = sunGrad;
  c.fillRect(p.sunX - 66, p.sunY - 66, 132, 132);

  let x = 0;
  let idx = 0;
  while (x < 512) {
    const w = 18 + ((idx * 19) % 34);
    const h = 16 + ((idx * 29) % 44);
    c.fillStyle = p.bldg[idx % p.bldg.length];
    c.fillRect(x, 128 - h, w - 2, h);
    c.fillStyle = p.winLit;
    for (let wy = 128 - h + 4; wy < 124; wy += 7) {
      for (let wx = x + 3; wx < x + w - 5; wx += 6) {
        if ((wx + wy + idx) % 3 !== 0) c.fillRect(wx, wy, 3, 4);
      }
    }
    x += w;
    idx++;
  }

  const equirect = new T.CanvasTexture(cv);
  equirect.mapping = T.EquirectangularReflectionMapping;
  equirect.colorSpace = T.SRGBColorSpace;

  const pmrem = new T.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const rt = pmrem.fromEquirectangular(equirect);
  equirect.dispose();
  pmrem.dispose();
  return rt;
}

export function createPostFX(renderer, scene, camera, isMobile) {
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.96;
  renderer.outputColorSpace = T.SRGBColorSpace;

  let enabled = true;
  let envRT = null;

  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  // Real-time Ground-Truth Ambient Occlusion (GTAO) — huge realism jump in building corners & under cars!
  let gtaoPass = null;
  if (!isMobile) {
    try {
      gtaoPass = new GTAOPass(scene, camera, window.innerWidth, window.innerHeight);
      gtaoPass.output = GTAOPass.OUTPUT.Default;
      gtaoPass.blendIntensity = 0.82;
      gtaoPass.updateGtaoMaterial({
        radius: 6.5, // ~6.5 ft AO radius catches curbs, porches, corners & vehicle undersides!
        distanceExponent: 1.6,
        thickness: 4.0,
        scale: 1.15,
        samples: 12,
        distanceFallOff: 0.9,
      });
      gtaoPass.updatePdMaterial({
        lumaPhi: 8,
        depthPhi: 2,
        normalPhi: 3,
        radius: 4,
        rings: 2,
        samples: 8,
      });
      composer.addPass(gtaoPass);
    } catch {
      gtaoPass = null;
    }
  }

  const bloomRes = new T.Vector2(
    Math.floor(window.innerWidth * (isMobile ? 0.5 : 0.75)),
    Math.floor(window.innerHeight * (isMobile ? 0.5 : 0.75)),
  );
  const bloomPass = new UnrealBloomPass(bloomRes, isMobile ? 0.22 : 0.28, 0.42, 0.92);
  composer.addPass(bloomPass);

  const gradePass = new ShaderPass(CinematicGradeShader);
  composer.addPass(gradePass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  function applyLightingProfile(lightId) {
    if (envRT) envRT.dispose();
    envRT = createStreetEnvMap(renderer, lightId);
    scene.environment = envRT.texture;
    scene.environmentIntensity = lightId === "blueHourEmber" || lightId === "rain" ? 1.1 : 0.88;

    const u = gradePass.uniforms;
    if (lightId === "golden") {
      renderer.toneMappingExposure = 0.98;
      bloomPass.strength = isMobile ? 0.28 : 0.36;
      bloomPass.threshold = 0.88;
      u.uContrast.value = 1.14;
      u.uSaturation.value = 0.96;
      u.uWarmth.value = 0.08;
      u.uVignette.value = 0.3;
      u.uTintShadows.value.setHex(0x16182c);
      u.uTintHighlights.value.setHex(0xffd79c);
    } else if (lightId === "blueHourEmber") {
      renderer.toneMappingExposure = 1.06;
      bloomPass.strength = isMobile ? 0.42 : 0.56;
      bloomPass.threshold = 0.74;
      u.uContrast.value = 1.15;
      u.uSaturation.value = 0.95;
      u.uWarmth.value = -0.05;
      u.uVignette.value = 0.36;
      u.uTintShadows.value.setHex(0x08152e);
      u.uTintHighlights.value.setHex(0xffbe82);
    } else if (lightId === "rain") {
      renderer.toneMappingExposure = 1.02;
      bloomPass.strength = isMobile ? 0.36 : 0.46;
      bloomPass.threshold = 0.78;
      u.uContrast.value = 1.13;
      u.uSaturation.value = 0.84;
      u.uWarmth.value = -0.06;
      u.uVignette.value = 0.34;
      u.uTintShadows.value.setHex(0x0b1726);
      u.uTintHighlights.value.setHex(0xc8d8ea);
    } else if (lightId === "morning") {
      renderer.toneMappingExposure = 0.95;
      bloomPass.strength = isMobile ? 0.22 : 0.3;
      bloomPass.threshold = 0.9;
      u.uContrast.value = 1.11;
      u.uSaturation.value = 0.94;
      u.uWarmth.value = 0.05;
      u.uVignette.value = 0.24;
      u.uTintShadows.value.setHex(0x122036);
      u.uTintHighlights.value.setHex(0xffedd0);
    } else {
      // Crisp realistic daylight (restrained natural contrast, zero cartoon pastel!)
      renderer.toneMappingExposure = 0.94;
      bloomPass.strength = isMobile ? 0.18 : 0.24;
      bloomPass.threshold = 0.94;
      u.uContrast.value = 1.12;
      u.uSaturation.value = 0.92;
      u.uWarmth.value = 0.02;
      u.uVignette.value = 0.24;
      u.uTintShadows.value.setHex(0x0d1d34);
      u.uTintHighlights.value.setHex(0xfff4e2);
    }
  }

  function resize(w, h) {
    composer.setSize(w, h);
    if (gtaoPass) gtaoPass.setSize(w, h);
    bloomPass.resolution.set(
      Math.floor(w * (isMobile ? 0.5 : 0.75)),
      Math.floor(h * (isMobile ? 0.5 : 0.75)),
    );
  }

  let elapsed = 0;
  function render(dt) {
    elapsed += dt;
    gradePass.uniforms.uTime.value = elapsed;
    if (enabled) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
  }

  function toggle() {
    enabled = !enabled;
    return enabled;
  }

  function dispose() {
    if (envRT) envRT.dispose();
    if (gtaoPass) gtaoPass.dispose();
    composer.dispose();
  }

  return {
    applyLightingProfile,
    resize,
    render,
    toggle,
    isEnabled: () => enabled,
    getEnvTexture: () => envRT?.texture ?? null,
    dispose,
  };
}
