import * as THREE from 'three';

/**
 * Volumetric nebula background.
 * A compact, low-resolution offscreen pass (30% resolution) keeps the fbm heavy
 * lifting cheap even on software WebGL, while a full-res quad composites it crisp
 * and smooth into the main scene before the composer's bloom/tonemap/dither chain.
 */
export function createBackground(renderer, W, H) {
  const BG_SCALE = 0.3;
  const bw = Math.ceil(W * BG_SCALE);
  const bh = Math.ceil(H * BG_SCALE);

  const target = new THREE.WebGLRenderTarget(bw, bh, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
    generateMipmaps: false,
  });
  target.texture.colorSpace = THREE.NoColorSpace;

  const uniforms = {
    uTime: { value: 0 },
    uEnergy: { value: 0 },
    uMood: { value: 0 },
    uColA: { value: new THREE.Vector3(0.06, 0.24, 1.0) },
    uColB: { value: new THREE.Vector3(0.22, 0.09, 1.0) },
    uColC: { value: new THREE.Vector3(1.0, 0.10, 0.55) },
    uColD: { value: new THREE.Vector3(1.0, 0.52, 0.18) },
  };

  const bgScene = new THREE.Scene();
  const bgCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const bgMat = new THREE.ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec2 vUv;
      uniform float uTime;
      uniform float uEnergy;
      uniform float uMood;
      uniform vec3 uColA;
      uniform vec3 uColB;
      uniform vec3 uColC;
      uniform vec3 uColD;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.512);
        return fract(p.x * p.y);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }
      float fbm4(vec2 p) {
        float s = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
        for (int i = 0; i < 4; i++) {
          s += a * vnoise(p);
          p = rot * p * 2.03 + vec2(11.7, 7.3);
          a *= 0.5;
        }
        return s;
      }

      void main() {
        vec2 uv = vUv;
        vec2 p = (uv - 0.5) * vec2(0.5625, 1.0) * 2.0;
        float t = uTime;

        // slow drift + per-act drift so the same nebula feels alive across acts
        vec2 drift = vec2(t * 0.017 + uMood * 0.07, -t * 0.011 - uMood * 0.025);
        vec2 q = vec2(p.x * 1.85, p.y * 1.22 + 0.05 * sin(t * 0.08 + uMood));

        vec2 w1 = vec2(
          fbm4(q * 1.05 + drift + vec2(0.0, 1.7)),
          fbm4(q * 1.05 + drift + vec2(4.2, 8.3))
        );
        vec2 w2 = vec2(
          fbm4(q * 1.10 + drift + vec2(9.2, 3.1) - w1 * 0.6),
          fbm4(q * 1.10 + drift + vec2(2.8, 6.6) + w1 * 0.4)
        );

        float n1 = fbm4(q * 1.45 + 1.55 * (w1 - 0.5) + drift * 1.2 + vec2(1.3, 4.7));
        float n2 = fbm4(q * 1.95 - 1.45 * (w2 - 0.5) - drift * 0.9 + vec2(7.1, 2.2));
        float n3 = fbm4(q * 0.78 + 0.90 * w1 + drift * 0.45 + vec2(3.7, 1.1));

        float cloudA = smoothstep(0.34, 0.80, n1);
        cloudA *= cloudA;
        float cloudB = smoothstep(0.40, 0.84, n2);
        cloudB *= cloudB;
        float cloudC = smoothstep(0.30, 0.86, n3);

        // large diagonal volumetric light shaft and a thin warm-gold edge
        float diag = uv.x * 0.86 + (1.0 - uv.y) * 0.58;
        float beam = exp(-pow((diag - 0.83) / 0.115, 2.0)) * (0.55 + 0.45 * cloudC);
        float beam2 = exp(-pow((diag - 0.98) / 0.045, 2.0)) * (0.35 + 0.65 * cloudA);

        // halo column around the safe-zone focal point (x=0.44, y=0.61 from bottom)
        vec2 cpos = vec2((uv.x - 0.445) * 0.5625, uv.y - 0.61);
        float cdist = length(cpos * vec2(0.85, 1.0));
        float haze = exp(-cdist * cdist * 8.5);
        float rose = exp(-pow(length(cpos - vec2(0.105, 0.05)) / 0.23, 2.0));
        float gold = exp(-pow(length(cpos - vec2(-0.105, -0.20)) / 0.20, 2.0));

        // obsidian base with a hint of midnight navy
        vec3 col = vec3(0.0006, 0.0009, 0.0036);

        // main volumetric clouds (linear scene values kept deep for an obsidian sky)
        col += uColA * cloudA * (0.044 + 0.118 * cloudC) * 0.92;
        col += uColB * cloudB * (0.015 + 0.052 * cloudC) * 0.74;
        col += uColA * beam * cloudC * 0.064;
        col += uColD * beam2 * cloudA * 0.034;

        // magenta rim around the right side and warm gold dust on cloud crests
        float rightMask = smoothstep(0.70, 1.02, uv.x) * (0.28 + 0.72 * cloudB);
        col += uColC * rightMask * 0.062;
        col += uColD * pow(clamp(cloudA * cloudB * 3.4, 0.0, 1.0), 1.8) * 0.055;

        // subject back-haze
        col += mix(uColA, uColB, 0.34) * haze * (0.034 + 0.046 * uEnergy + 0.010 * sin(t * 0.9));
        col += uColC * rose * 0.016;
        col += uColD * gold * 0.014;

        // gentle navy fill near frame edges
        col += vec3(0.0020, 0.0034, 0.0115) * smoothstep(1.15, 0.25, length(p));

        // dark voids keep the nebula from ever looking milky
        col *= 0.50 + 0.50 * smoothstep(0.22, 0.68, n3);

        // sparse procedural dust/stars
        vec2 sp = uv * vec2(86.0, 152.0);
        vec2 si = floor(sp);
        vec2 sf = fract(sp) - 0.5;
        float sr = hash21(si + vec2(3.1, 8.4));
        vec2 so = (vec2(hash21(si + 1.7), hash21(si + 9.1)) - 0.5) * 0.72;
        float sd = length(sf - so);
        float tw = 0.55 + 0.45 * sin(t * (0.7 + sr * 1.3) + sr * 61.0);
        col += vec3(0.44, 0.58, 0.95) * smoothstep(0.040, 0.0, sd) * step(0.955, sr) * tw * 0.58;
        vec2 sp2 = uv * vec2(43.0, 76.0) + vec2(4.7, 2.3);
        vec2 si2 = floor(sp2);
        vec2 sf2 = fract(sp2) - 0.5;
        float sr2 = hash21(si2 + vec2(9.7, 2.2));
        float sd2 = length(sf2 - (vec2(hash21(si2 + 5.1), hash21(si2 + 2.4)) - 0.5) * 0.6);
        col += mix(uColA, uColD, 0.35) * smoothstep(0.050, 0.0, sd2) * step(0.965, sr2) * (0.6 + 0.4 * tw) * 0.74;

        // soft dark floor so the base never looks milky
        col *= 1.0 - 0.42 * smoothstep(0.64, 1.0, uv.y);
        col = max(col, vec3(0.0006, 0.0009, 0.0034));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const bgQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bgMat);
  bgQuad.frustumCulled = false;
  bgScene.add(bgQuad);

  // Fullscreen quad in the main scene that samples the offscreen nebula target.
  const quadMat = new THREE.ShaderMaterial({
    uniforms: { tFrame: { value: target.texture } },
    depthTest: false,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 1.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec2 vUv;
      uniform sampler2D tFrame;
      void main() {
        gl_FragColor = vec4(texture2D(tFrame, vUv).rgb, 1.0);
      }
    `,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), quadMat);
  quad.frustumCulled = false;
  quad.renderOrder = -10000;
  quad.matrixAutoUpdate = false;

  function update(t, energy, palette, mood = 0) {
    uniforms.uTime.value = t;
    uniforms.uEnergy.value = energy;
    uniforms.uMood.value = mood;
    for (let i = 0; i < 3; i++) {
      uniforms.uColA.value.setComponent(i, palette.a[i]);
      uniforms.uColB.value.setComponent(i, palette.b[i]);
      uniforms.uColC.value.setComponent(i, palette.c[i]);
      uniforms.uColD.value.setComponent(i, palette.d[i]);
    }
  }

  function render() {
    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = true;
    renderer.setRenderTarget(target);
    renderer.clear(true, false, false);
    renderer.render(bgScene, bgCam);
    renderer.setRenderTarget(prevTarget);
    renderer.autoClear = prevAutoClear;
  }

  return { quad, update, render, target, uniforms };
}
