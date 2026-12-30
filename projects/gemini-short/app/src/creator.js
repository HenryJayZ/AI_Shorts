import * as THREE from 'three';
import { clamp, smoothstep, roundedRectShape, easeOutBack } from './utils.js';
import { canvasTexture, makePillLabelCanvas } from './textures.js';
import { makeNanoImageCanvas, createNanoOverlay } from './textures-nano.js';

export const CREATOR_CENTERS = {
  nano: new THREE.Vector3(-3.10, 0.20, 0.20),
  omni: new THREE.Vector3(0.35, 0.10, 2.20),
  lyria: new THREE.Vector3(3.35, 0.15, 0.20),
};

const TAU = Math.PI * 2;
const LABEL_GEO = new THREE.PlaneGeometry(2.24, 0.28);

const JEWEL_VERT = /* glsl */ `
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vPos;
  void main() {
    vPos = position;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

const JEWEL_FRAG = /* glsl */ `
  precision highp float;
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vPos;
  uniform vec3 uLow;
  uniform vec3 uBase;
  uniform vec3 uHigh;
  void main() {
    vec3 n = normalize(vN);
    vec3 v = normalize(vV);
    float ndv = clamp(dot(n, v), 0.0, 1.0);
    float fres = pow(1.0 - ndv, 2.2);
    float spec1 = pow(max(dot(n, normalize(vec3(0.32, 0.62, 0.72))), 0.0), 26.0);
    float spec2 = pow(max(dot(n, normalize(vec3(-0.46, -0.38, 0.80))), 0.0), 8.0);
    vec3 col = uLow + uBase * (0.34 + 0.66 * (0.5 + 0.5 * n.y));
    col += uBase * 0.42 * fres;
    col += uHigh * (spec1 * 1.8 + spec2 * 0.42);
    gl_FragColor = vec4(col, 1.0);
  }
`;

function jewelMaterial({ low, base, high }) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uLow: { value: new THREE.Vector3(...low) },
      uBase: { value: new THREE.Vector3(...base) },
      uHigh: { value: new THREE.Vector3(...high) },
    },
    vertexShader: JEWEL_VERT, fragmentShader: JEWEL_FRAG,
  });
}

function makeLabel(text, accentA, accentB, maxAniso, y, z = 0.16) {
  const tex = canvasTexture(makePillLabelCanvas(text, accentA, accentB), { anisotropy: maxAniso });
  const mesh = new THREE.Mesh(LABEL_GEO, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
  mesh.position.set(0, y, z);
  mesh.renderOrder = 20;
  return mesh;
}

function makeGlowPlane(w, h, colA, colB, intensity = 1.0) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uColA: { value: new THREE.Color(...colA) }, uColB: { value: new THREE.Color(...colB) },
      uTime: { value: 0 }, uEnergy: { value: 0.3 }, uIntensity: { value: intensity },
    },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec2 vUv;
      uniform vec3 uColA;
      uniform vec3 uColB;
      uniform float uTime;
      uniform float uEnergy;
      uniform float uIntensity;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float d = length(p);
        float g = exp(-d * d * 2.5) * 0.62 + exp(-d * 2.3) * 0.22;
        float sweep = 0.5 + 0.5 * sin(p.x * 2.4 + p.y * 1.7 + uTime * 0.5);
        vec3 c = mix(uColA, uColB, sweep);
        float pulse = 0.48 + 0.16 * sin(uTime * 1.25) + 0.30 * uEnergy;
        g *= smoothstep(1.0, 0.68, d) * pulse * uIntensity;
        gl_FragColor = vec4(c * g, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.renderOrder = 0;
  return { mesh, mat };
}

/* ==================================================================================== */
/*  NANO BANANA — floating prism image frame                                            */
/* ==================================================================================== */
function createNano(maxAniso) {
  const group = new THREE.Group();
  group.name = 'nanoBanana';

  const halo = makeGlowPlane(3.0, 3.0, [0.85, 0.32, 0.12], [0.80, 0.13, 0.52], 0.66);
  halo.mesh.position.z = -0.34;
  group.add(halo.mesh);

  const rig = new THREE.Group();
  group.add(rig);

  // glass / prismatic frame body
  const frameMat = new THREE.ShaderMaterial({
    uniforms: {
      uA: { value: new THREE.Vector3(0.92, 0.52, 0.17) },
      uB: { value: new THREE.Vector3(0.82, 0.18, 0.68) },
      uC: { value: new THREE.Vector3(0.16, 0.45, 1.02) },
      uTime: { value: 0 },
    },
    vertexShader: JEWEL_VERT,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec3 vN;
      varying vec3 vV;
      varying vec3 vPos;
      uniform vec3 uA;
      uniform vec3 uB;
      uniform vec3 uC;
      uniform float uTime;
      void main() {
        float ndv = abs(dot(normalize(vN), normalize(vV)));
        float fres = pow(1.0 - clamp(ndv, 0.0, 1.0), 2.05);
        float sw = 0.5 + 0.5 * sin(vPos.x * 2.1 - vPos.y * 1.7 + uTime * 0.34);
        vec3 rim = mix(uA, uB, sw);
        rim = mix(rim, uC, smoothstep(0.45, 0.95, 0.5 + 0.5 * sin(vPos.x * 2.7 + vPos.y * 2.35 + 1.1)));
        float facet = 0.5 + 0.5 * sin(vPos.x * 34.0 + vPos.y * 22.0 + vPos.z * 55.0);
        vec3 col = vec3(0.014, 0.020, 0.062) + rim * (fres * 2.05 + 0.26 + 0.05 * facet);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const frameShape = roundedRectShape(1.66, 1.66, 0.18, 10);
  const frameGeo = new THREE.ExtrudeGeometry(frameShape, {
    depth: 0.085, steps: 1, bevelEnabled: true, bevelThickness: 0.028, bevelSize: 0.028, bevelSegments: 4, curveSegments: 10,
  });
  frameGeo.center();
  const frame = new THREE.Mesh(frameGeo, frameMat);
  rig.add(frame);

  // generated style still
  const imgTex = canvasTexture(makeNanoImageCanvas(), { anisotropy: maxAniso });
  const imgMat = new THREE.MeshBasicMaterial({ map: imgTex });
  const imgMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.465, 1.465), imgMat);
  imgMesh.position.z = 0.079;
  rig.add(imgMesh);

  // animated sheen/sparkle overlay
  const overlay = createNanoOverlay();
  const overMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.465, 1.465), new THREE.MeshBasicMaterial({
    map: overlay.texture, transparent: true, depthWrite: false,
  }));
  overMesh.position.z = 0.083;
  overMesh.renderOrder = 4;
  rig.add(overMesh);

  // thin inner bezel highlight around the picture
  const bezelMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.95, 0.72, 0.38), transparent: true, opacity: 0.45,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.742, 0.0045, 5, 4, TAU), bezelMat);
  // (torus with 4 segments is diamond-ish; replaced by rectangle frame lines below)
  bezel.visible = false;
  rig.add(bezel);
  const edgeMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.05, 0.72, 0.34), transparent: true, opacity: 0.42,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const edgeGeos = [
    [1.48, 0.010, 0, 0.742, 0.087], [1.48, 0.010, 0, -0.742, 0.087],
    [0.010, 1.48, 0.742, 0, 0.087], [0.010, 1.48, -0.742, 0, 0.087],
  ];
  for (const [w, h, x, y, z] of edgeGeos) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.008), edgeMat);
    m.position.set(x, y, z);
    rig.add(m);
  }

  // orbiting prism shards
  const prismMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: JEWEL_VERT,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec3 vN;
      varying vec3 vV;
      varying vec3 vPos;
      uniform float uTime;
      void main() {
        vec3 n = normalize(vN);
        vec3 v = normalize(vV);
        float ndv = clamp(dot(n, v), 0.0, 1.0);
        float fres = pow(1.0 - ndv, 1.8);
        float band = 0.5 + 0.5 * sin(vPos.y * 9.0 + vPos.x * 6.0 + uTime * 1.3);
        vec3 a = vec3(0.10, 0.40, 0.95);
        vec3 b = vec3(0.86, 0.18, 0.62);
        vec3 c = vec3(0.98, 0.64, 0.22);
        vec3 col = mix(a, b, smoothstep(0.1, 0.8, band));
        col = mix(col, c, smoothstep(0.55, 1.0, 0.5 + 0.5 * sin(uTime * 0.8 + vPos.x * 5.0)));
        col = col * (0.42 + 0.82 * fres) + vec3(0.75, 0.82, 0.95) * pow(max(dot(n, normalize(vec3(0.4, 0.55, 0.73))), 0.0), 24.0) * 0.75;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const shardGeo = new THREE.OctahedronGeometry(0.12, 0);
  shardGeo.scale(0.54, 1.12, 0.54);
  const shards = [];
  const shardBase = [
    { ang: 0.0, col: 0 }, { ang: Math.PI / 2, col: 1 }, { ang: Math.PI, col: 2 }, { ang: Math.PI * 1.5, col: 3 },
  ];
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(shardGeo, prismMat);
    m.renderOrder = 6;
    rig.add(m);
    shards.push({ mesh: m, ...shardBase[i] });
  }

  group.add(makeLabel('NANO BANANA  ·  IMAGE GENERATION', '#ffd27a', '#ff6fcf', maxAniso, -1.165, 0.16));

  return { group, rig, halo, frameMat, prismMat, overlay, shards, edgeMat };
}

/* ==================================================================================== */
/*  OMNI — stylized cinema shutter + audio rings                                        */
/* ==================================================================================== */
function createOmni(maxAniso) {
  const group = new THREE.Group();
  group.name = 'omni';

  const halo = makeGlowPlane(3.0, 3.0, [0.18, 0.26, 0.85], [0.75, 0.12, 0.52], 0.34);
  halo.mesh.position.z = -0.38;
  group.add(halo.mesh);

  const rig = new THREE.Group();
  group.add(rig);

  // lens glow disc
  const lensMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uEnergy: { value: 0.3 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec2 vUv;
      uniform float uTime;
      uniform float uEnergy;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float d = length(p);
        float ang = atan(p.y, p.x);
        vec3 c = mix(vec3(0.88, 0.80, 0.72), vec3(0.10, 0.32, 0.96), smoothstep(0.0, 0.35, d));
        c = mix(c, vec3(0.24, 0.10, 0.78), smoothstep(0.30, 0.66, d));
        c = mix(c, vec3(0.74, 0.10, 0.56), smoothstep(0.62, 0.98, d));
        float swirl = 0.5 + 0.5 * sin(ang * 3.0 - uTime * 1.7 + d * 7.5);
        c += vec3(0.06, 0.18, 0.45) * swirl * 0.38 * smoothstep(0.95, 0.2, d);
        c *= (0.82 + 0.28 * uEnergy);
        gl_FragColor = vec4(c, 1.0);
      }
    `,
  });
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.40, 64), lensMat);
  lens.position.z = 0.056;
  rig.add(lens);

  // 8 blade iris diaphragm
  const bladesGroup = new THREE.Group();
  bladesGroup.position.z = 0.088;
  rig.add(bladesGroup);
  const bladeMat = jewelMaterial({
    low: [0.004, 0.007, 0.026], base: [0.052, 0.082, 0.285], high: [0.20, 0.34, 0.76],
  });
  const bladeShape = new THREE.Shape();
  {
    const rIn = 0.31, rOut = 0.795, half = 0.405;
    const a0 = -half, a1 = half;
    bladeShape.moveTo(Math.cos(a0) * rIn, Math.sin(a0) * rIn);
    bladeShape.absarc(0, 0, rOut, a0, a1, false);
    bladeShape.lineTo(Math.cos(a1) * rIn, Math.sin(a1) * rIn);
    bladeShape.absarc(0, 0, rIn, a1, a0, true);
  }
  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
    depth: 0.032, steps: 1, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.010, bevelSegments: 2, curveSegments: 26,
  });
  bladeGeo.translate(0, 0, -0.016);
  const blades = [];
  for (let k = 0; k < 8; k++) {
    const b = new THREE.Mesh(bladeGeo, bladeMat);
    b.rotation.z = k * TAU / 8;
    // tip every blade slightly out of plane for dimensional shutter stacking
    b.position.z = (k % 2) * 0.006;
    bladesGroup.add(b);
    blades.push(b);
  }
  // spinning gold pin-dot on each blade
  const pinMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.15, 0.72, 0.25) });
  const pinGeo = new THREE.SphereGeometry(0.017, 12, 10);
  for (let k = 0; k < 8; k++) {
    const pin = new THREE.Mesh(pinGeo, pinMat);
    pin.position.set(Math.cos(k * TAU / 8 + 0.2) * 0.61, Math.sin(k * TAU / 8 + 0.2) * 0.61, 0.04);
    bladesGroup.add(pin);
  }

  // gold outer rim
  const goldMat = jewelMaterial({
    low: [0.022, 0.013, 0.005], base: [0.52, 0.30, 0.095], high: [1.12, 0.82, 0.40],
  });
  const goldRim = new THREE.Mesh(new THREE.TorusGeometry(0.835, 0.068, 20, 120), goldMat);
  goldRim.position.z = 0.10;
  rig.add(goldRim);
  const rimGlowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.16, 0.42, 1.45), transparent: true, opacity: 0.72,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const rimGlow = new THREE.Mesh(new THREE.TorusGeometry(0.918, 0.008, 6, 140), rimGlowMat);
  rimGlow.position.z = 0.10;
  rig.add(rimGlow);

  // small hardware nubs around the gold rim
  const nubMat = jewelMaterial({ low: [0.015, 0.010, 0.005], base: [0.42, 0.26, 0.09], high: [0.95, 0.72, 0.36] });
  for (let k = 0; k < 12; k++) {
    const a = k * TAU / 12 + 0.12;
    const nub = new THREE.Mesh(new THREE.BoxGeometry(0.040, 0.072, 0.070), nubMat);
    nub.position.set(Math.cos(a) * 0.906, Math.sin(a) * 0.906, 0.10);
    nub.rotation.z = a + Math.PI / 2;
    rig.add(nub);
  }

  // play triangle, floating over the lens
  const triShape = new THREE.Shape();
  triShape.moveTo(-0.105, 0.155);
  triShape.lineTo(0.185, 0.0);
  triShape.lineTo(-0.105, -0.155);
  triShape.quadraticCurveTo(-0.15, 0.0, -0.105, 0.155);
  const triGeo = new THREE.ExtrudeGeometry(triShape, {
    depth: 0.032, steps: 1, bevelEnabled: true, bevelThickness: 0.014, bevelSize: 0.014, bevelSegments: 3, curveSegments: 8,
  });
  triGeo.center();
  const triMat = jewelMaterial({ low: [0.10, 0.085, 0.05], base: [0.82, 0.68, 0.42], high: [1.42, 1.18, 0.82] });
  const playTri = new THREE.Mesh(triGeo, triMat);
  playTri.position.set(0.025, 0.0, 0.165);
  rig.add(playTri);

  // audio rings radiating out
  const ringDefs = [
    { r: 0.862, tube: 0.010, col: [0.16, 0.42, 1.65], op: 0.62, rot: [0.12, 0.22, 0.0], ph: 0.0 },
    { r: 0.922, tube: 0.007, col: [1.50, 0.24, 0.94], op: 0.50, rot: [-0.20, -0.16, 0.4], ph: 1.2 },
    { r: 0.982, tube: 0.0055, col: [1.45, 0.90, 0.30], op: 0.40, rot: [0.26, 0.30, 0.9], ph: 2.4 },
  ];
  const audioRings = ringDefs.map((d) => {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(...d.col), transparent: true, opacity: d.op,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const m = new THREE.Mesh(new THREE.TorusGeometry(d.r, d.tube, 6, 140), mat);
    m.rotation.set(d.rot[0], d.rot[1], d.rot[2]);
    m.position.z = 0.06;
    rig.add(m);
    return { mesh: m, mat, ...d };
  });

  group.add(makeLabel('OMNI  ·  VIDEO + SYNCED AUDIO', '#6ec8ff', '#ff6bd6', maxAniso, -1.115, 0.16));

  return { group, rig, halo, lensMat, bladesGroup, blades, goldRim, rimGlow, rimGlowMat, playTri, audioRings };
}

/* ==================================================================================== */
/*  LYRIA 3 — reactive 3D frequency bars + waveforms                                    */
/* ==================================================================================== */
function createLyria(maxAniso) {
  const group = new THREE.Group();
  group.name = 'lyria3';

  const halo = makeGlowPlane(3.0, 3.0, [0.34, 0.18, 0.85], [0.90, 0.15, 0.52], 0.42);
  halo.mesh.position.z = -0.42;
  group.add(halo.mesh);

  const rig = new THREE.Group();
  group.add(rig);

  // circular portal ring behind the equalizer
  const ringMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.14, 0.40, 1.50), transparent: true, opacity: 0.55,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const portal = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.0065, 6, 160), ringMat);
  portal.position.set(0, 0.04, -0.30);
  rig.add(portal);
  const ringMat2 = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.40, 0.16, 0.88), transparent: true, opacity: 0.40,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const portal2 = new THREE.Mesh(new THREE.TorusGeometry(0.86, 0.0045, 6, 140, Math.PI * 1.28), ringMat2);
  portal2.position.set(0, 0.04, -0.24);
  rig.add(portal2);

  // waveform ribbons behind the bars
  const ribbonDefs = [
    { y: 0.34, colA: [0.07, 0.28, 0.90], colB: [0.28, 0.10, 0.92], ph: 0.0, op: 0.62 },
    { y: 0.09, colA: [0.28, 0.10, 0.92], colB: [0.94, 0.08, 0.50], ph: 1.8, op: 0.52 },
    { y: -0.17, colA: [0.94, 0.08, 0.50], colB: [0.98, 0.58, 0.14], ph: 3.4, op: 0.40 },
  ];
  const ribbonGeo = new THREE.PlaneGeometry(1.92, 0.5);
  const ribbons = ribbonDefs.map((d) => {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uColA: { value: new THREE.Vector3(...d.colA) }, uColB: { value: new THREE.Vector3(...d.colB) },
        uPhase: { value: d.ph }, uTime: { value: 0 }, uEnergy: { value: 0.3 }, uOpacity: { value: d.op },
      },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vUv;
        uniform vec3 uColA;
        uniform vec3 uColB;
        uniform float uPhase;
        uniform float uTime;
        uniform float uEnergy;
        uniform float uOpacity;
        void main() {
          float x = (vUv.x * 2.0 - 1.0) * 1.92;
          float y = (vUv.y * 2.0 - 1.0) * 0.5;
          float amp = 0.78 + 0.34 * uEnergy;
          float wy = 0.145 * amp * sin(x * 5.3 + uTime * 2.5 + uPhase)
                   + 0.070 * amp * sin(x * 10.8 - uTime * 3.2 + uPhase * 2.0)
                   + 0.028 * sin(x * 19.0 + uTime * 4.5 + uPhase);
          float line = exp(-pow((y - wy) / 0.032, 2.0));
          float line2 = exp(-pow((y - wy * 0.58 - 0.035) / 0.018, 2.0)) * 0.42;
          float endFade = smoothstep(1.0, 0.86, abs(vUv.x * 2.0 - 1.0));
          vec3 c = mix(uColA, uColB, 0.5 + 0.5 * sin(x * 1.9 + uPhase * 1.3 + uTime * 0.4));
          float i = (line + line2) * uOpacity * endFade * (0.74 + 0.45 * uEnergy);
          gl_FragColor = vec4(c * i, 1.0);
        }
      `,
    });
    const m = new THREE.Mesh(ribbonGeo, mat);
    m.position.set(0, d.y, -0.19);
    m.renderOrder = 1;
    rig.add(m);
    return { mesh: m, mat, ...d };
  });

  // ground glass plinth
  const plinthMat = jewelMaterial({ low: [0.004, 0.008, 0.026], base: [0.032, 0.068, 0.21], high: [0.16, 0.30, 0.66] });
  const plinthGeo = new THREE.ExtrudeGeometry(roundedRectShape(2.02, 0.10, 0.05, 8), {
    depth: 0.24, steps: 1, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 3, curveSegments: 8,
  });
  plinthGeo.center();
  const plinth = new THREE.Mesh(plinthGeo, plinthMat);
  plinth.position.set(0, -0.665, 0.0);
  rig.add(plinth);
  const plinthGlowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.14, 0.34, 0.92), transparent: true, opacity: 0.64,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const plinthGlow = new THREE.Mesh(new THREE.BoxGeometry(2.03, 0.013, 0.05), plinthGlowMat);
  plinthGlow.position.set(0, -0.612, 0.138);
  rig.add(plinthGlow);

  // 24 equalizer bars
  const NBARS = 24;
  const barGeo = new THREE.BoxGeometry(0.060, 1, 0.060);
  {
    // faceted vertex shading baked into the box so bars read as glossy 3D pillars
    const nA = barGeo.attributes.normal;
    const cols = new Float32Array(nA.count * 3);
    for (let i = 0; i < nA.count; i++) {
      const nx = nA.getX(i), ny = nA.getY(i), nz = nA.getZ(i);
      let sh;
      if (nz > 0.5) sh = 1.0; else if (nz < -0.5) sh = 0.34;
      else if (ny > 0.5) sh = 0.84; else if (ny < -0.5) sh = 0.22;
      else sh = 0.58 + 0.12 * nx;
      cols[i * 3] = sh; cols[i * 3 + 1] = sh * 0.96; cols[i * 3 + 2] = sh * 1.03;
    }
    barGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  }
  const stops = [
    [0.00, new THREE.Color(0.035, 0.22, 0.82)],
    [0.24, new THREE.Color(0.07, 0.13, 0.95)],
    [0.46, new THREE.Color(0.27, 0.08, 0.80)],
    [0.66, new THREE.Color(0.82, 0.06, 0.43)],
    [0.84, new THREE.Color(0.94, 0.20, 0.22)],
    [1.00, new THREE.Color(1.05, 0.52, 0.12)],
  ];
  function barColor(u) {
    let a = stops[0], b = stops[stops.length - 1];
    for (let i = 0; i < stops.length - 1; i++) {
      if (u >= stops[i][0] && u <= stops[i + 1][0]) { a = stops[i]; b = stops[i + 1]; break; }
    }
    const k = (u - a[0]) / Math.max(1e-6, b[0] - a[0]);
    return new THREE.Color(a[1].r + (b[1].r - a[1].r) * k, a[1].g + (b[1].g - a[1].g) * k, a[1].b + (b[1].b - a[1].b) * k);
  }
  const baseY = -0.60;
  const bars = [];
  for (let i = 0; i < NBARS; i++) {
    const u = i / (NBARS - 1);
    const mat = new THREE.MeshBasicMaterial({ color: barColor(u), vertexColors: true });
    const m = new THREE.Mesh(barGeo, mat);
    m.position.set((u - 0.5) * 1.775, baseY, 0.03 * Math.sin(u * Math.PI));
    m.renderOrder = 3;
    rig.add(m);
    // glossy top cap bead for a jewel-like finish
    const capMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(mat.color.r * 1.10 + 0.05, mat.color.g * 1.10 + 0.05, mat.color.b * 1.10 + 0.05),
    });
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.030, 10, 8), capMat);
    cap.scale.set(1.0, 0.6, 1.0);
    rig.add(cap);
    bars.push({ mesh: m, cap, baseX: m.position.x, z: m.position.z, u });
  }

  // floating gem "notes"
  const gems = [
    { col: [0.70, 1.35, 2.75], ph: 0.2, x: -0.58, y: 0.50, z: 0.20, s: 0.052 },
    { col: [2.50, 0.42, 1.55], ph: 2.1, x: 0.52, y: 0.62, z: 0.18, s: 0.048 },
    { col: [2.50, 1.50, 0.52], ph: 4.0, x: 0.02, y: 0.48, z: 0.24, s: 0.043 },
  ].map((d) => {
    const m = new THREE.Mesh(
      new THREE.OctahedronGeometry(d.s, 0),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(...d.col), transparent: true, opacity: 0.95 }),
    );
    rig.add(m);
    return { mesh: m, ...d };
  });

  group.add(makeLabel('LYRIA 3  ·  MUSIC GENERATION', '#b18cff', '#ff6bcb', maxAniso, -1.115, 0.16));

  return { group, rig, halo, ribbons, bars, gems, portal, portal2, ringMat, ringMat2, baseY };
}

/* ==================================================================================== */
export function createCreatorStack(timeline, maxAniso = 8) {
  const group = new THREE.Group();
  group.name = 'creatorStack';
  const B = timeline.beats;
  const acts = timeline.acts;

  const nano = createNano(maxAniso);
  const omni = createOmni(maxAniso);
  const lyria = createLyria(maxAniso);
  nano.group.position.copy(CREATOR_CENTERS.nano);
  omni.group.position.copy(CREATOR_CENTERS.omni);
  lyria.group.position.copy(CREATOR_CENTERS.lyria);
  group.add(nano.group, omni.group, lyria.group);

  const windows = {
    nano: [acts[2].start - 0.02, B.omniHero + 0.18],
    omni: [B.omniHero - 0.20, B.lyriaHero + 0.18],
    lyria: [B.lyriaHero - 0.20, B.act4Hero + 0.10],
  };

  // warm the Nano overlay texture
  nano.overlay.draw(B.nanoHero + 0.3);

  function update(t, energy, slow = 0.5) {
    // ---------------- Nano Banana ----------------
    {
      const [w0, w1] = windows.nano;
      const vis = t >= w0 && t <= w1;
      nano.group.visible = vis;
      if (vis) {
        const local = t - B.nanoHero;
        const enter = easeOutBack(clamp((t - w0) / 0.55), 1.2);
        nano.rig.scale.setScalar(0.86 + 0.14 * clamp(enter, 0, 1.06));
        nano.rig.position.y = 0.035 * Math.sin(t * 1.25 + 0.4);
        nano.rig.rotation.set(
          0.045 * Math.sin(t * 0.62 + 0.5),
          -0.065 + 0.085 * Math.sin(t * 0.55 + 0.2),
          0.018 * Math.sin(t * 0.48 + 0.7) - 0.015,
        );
        nano.frameMat.uniforms.uTime.value = t;
        nano.prismMat.uniforms.uTime.value = t;
        nano.halo.mat.uniforms.uTime.value = t;
        nano.halo.mat.uniforms.uEnergy.value = energy;
        nano.overlay.draw(t);
        nano.edgeMat.opacity = 0.36 + 0.16 * Math.sin(t * 1.6) + 0.15 * energy;
        for (let i = 0; i < 4; i++) {
          const sh = nano.shards[i];
          const ang = sh.ang + 0.105 * Math.sin(t * 0.92 + i * 1.6);
          const rad = 0.905 + 0.028 * Math.sin(t * 1.3 + i * 2.1);
          sh.mesh.position.set(Math.cos(ang) * rad, Math.sin(ang) * rad, 0.135 + 0.06 * Math.sin(t * 0.9 + i * 1.3));
          // long axis tangent to the frame so the shard never crosses the image
          sh.mesh.rotation.set(0.30 * Math.sin(t * 0.8 + i), 0.42 * Math.sin(t * 0.67 + i * 1.9), ang + Math.PI / 2 + 0.14 * Math.sin(t * 1.1 + i));
          sh.mesh.scale.setScalar(0.92 + 0.10 * Math.sin(t * 1.7 + i * 1.4));
        }
        void local;
      }
    }

    // ---------------- Omni ----------------
    {
      const [w0, w1] = windows.omni;
      const vis = t >= w0 && t <= w1;
      omni.group.visible = vis;
      if (vis) {
        const enter = easeOutBack(clamp((t - w0) / 0.42), 1.2);
        omni.rig.scale.setScalar(0.88 + 0.12 * clamp(enter, 0, 1.06));
        omni.rig.position.y = 0.028 * Math.sin(t * 1.3 + 1.1);
        omni.rig.rotation.set(
          0.055 * Math.sin(t * 0.7 + 0.2),
          -0.045 + 0.09 * Math.sin(t * 0.52 + 1.3),
          0.045 * Math.sin(t * 0.45 + 0.2) + 0.02,
        );
        omni.lensMat.uniforms.uTime.value = t;
        omni.lensMat.uniforms.uEnergy.value = energy;
        omni.halo.mat.uniforms.uTime.value = t;
        omni.halo.mat.uniforms.uEnergy.value = energy;
        // iris twist and breathe
        const open = 0.5 + 0.5 * Math.sin(t * 1.55 - 0.4);
        omni.bladesGroup.rotation.z = 0.045 * t + 0.08 * Math.sin(t * 0.9);
        omni.bladesGroup.scale.setScalar(1.0 + 0.045 * open + 0.025 * energy);
        omni.goldRim.rotation.z = 0.015 * t;
        omni.rimGlow.rotation.z = -0.05 * t;
        omni.rimGlowMat.opacity = 0.42 + 0.20 * open + 0.16 * energy;
        const triS = 1.0 + 0.065 * Math.sin(t * 2.3 + 0.2) + 0.07 * energy;
        omni.playTri.scale.setScalar(triS);
        omni.playTri.position.z = 0.165 + 0.018 * Math.sin(t * 1.8);
        omni.playTri.position.x = 0.025 + 0.012 * Math.sin(t * 1.2);
        // audio rings pulse at different phases
        for (let k = 0; k < omni.audioRings.length; k++) {
          const r = omni.audioRings[k];
          const s = 1.0 + 0.028 * Math.sin(t * 2.3 - k * 0.95) + 0.060 * energy;
          r.mesh.scale.setScalar(s);
          r.mesh.rotation.z = r.rot[2] + t * (0.10 + 0.06 * k) * (k % 2 === 0 ? 1 : -1);
          r.mesh.rotation.x = r.rot[0] + 0.09 * Math.sin(t * 0.8 + k * 1.5);
          r.mesh.rotation.y = r.rot[1] + 0.09 * Math.sin(t * 0.7 + k * 2.1);
          r.mat.opacity = clamp(r.op * (0.82 + 0.25 * Math.sin(t * 1.7 + k * 1.3) + 0.30 * energy), 0, 1);
        }
      }
    }

    // ---------------- Lyria 3 ----------------
    {
      const [w0, w1] = windows.lyria;
      const vis = t >= w0 && t <= w1;
      lyria.group.visible = vis;
      if (vis) {
        const baseY = lyria.baseY;
        const enter = easeOutBack(clamp((t - w0) / 0.42), 1.2);
        lyria.rig.scale.setScalar(0.88 + 0.12 * clamp(enter, 0, 1.06));
        lyria.rig.position.y = 0.03 * Math.sin(t * 1.4 + 2.0) - 0.02;
        lyria.rig.rotation.set(
          0.035 * Math.sin(t * 0.6 + 0.9),
          -0.040 + 0.10 * Math.sin(t * 0.54 + 0.4),
          0.012 * Math.sin(t * 0.48 + 0.9),
        );
        lyria.halo.mat.uniforms.uTime.value = t;
        lyria.halo.mat.uniforms.uEnergy.value = energy;
        for (const rb of lyria.ribbons) {
          rb.mat.uniforms.uTime.value = t;
          rb.mat.uniforms.uEnergy.value = energy;
        }
        lyria.portal.rotation.z = 0.05 * t;
        lyria.portal2.rotation.z = -0.09 * t;
        lyria.portal.scale.setScalar(1.0 + 0.02 * Math.sin(t * 1.5) + 0.035 * energy);
        lyria.ringMat.opacity = 0.44 + 0.20 * Math.sin(t * 1.2) + 0.22 * energy;
        lyria.ringMat2.opacity = 0.34 + 0.16 * Math.sin(t * 1.05 + 1.2) + 0.2 * energy;
        // bars
        for (let i = 0; i < lyria.bars.length; i++) {
          const b = lyria.bars[i];
          const x = b.baseX;
          const centerW = 0.68 + 0.32 * Math.cos(clamp(x / 0.9, -1, 1) * 1.15);
          const fastOsc = Math.abs(Math.sin(t * 4.7 + i * 0.58)) * (0.55 + 0.45 * Math.pow(Math.sin(t * 2.15 + i * 0.37 + 0.6), 2));
          const ripple = 0.5 + 0.5 * Math.sin(t * 6.1 - i * 0.82 + 1.0);
          const spec = clamp(0.18 + 0.52 * energy + 0.34 * fastOsc + 0.15 * ripple * energy, 0.08, 1.15);
          const h = 0.105 + 0.98 * spec * centerW * (0.74 + 0.36 * slow);
          b.mesh.scale.y = h;
          b.mesh.position.y = baseY + h / 2;
          b.mesh.position.z = b.z + 0.02 * Math.sin(t * 2.2 + i * 0.6);
          b.mesh.rotation.z = 0.03 * Math.sin(t * 1.9 + i * 0.5);
          b.cap.position.set(b.baseX, baseY + h + 0.006, b.mesh.position.z);
          const capS = 0.95 + 0.15 * spec;
          b.cap.scale.set(capS, capS * 0.62, capS);
        }
        // gem notes
        for (const gm of lyria.gems) {
          const d = gm;
          gm.mesh.position.set(
            d.x + 0.10 * Math.sin(t * 0.8 + d.ph),
            d.y + 0.12 * Math.sin(t * 1.25 + d.ph * 1.7),
            d.z + 0.08 * Math.sin(t * 0.7 + d.ph),
          );
          gm.mesh.rotation.set(t * 1.1 + d.ph, t * 0.85 + d.ph * 2.0, 0.3);
          gm.mesh.scale.setScalar(0.85 + 0.25 * Math.sin(t * 2.4 + d.ph * 2.4));
        }
      }
    }
  }

  return { group, update, nano, omni, lyria, windows };
}
