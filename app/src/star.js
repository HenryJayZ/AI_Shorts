import * as THREE from 'three';
import {
  clamp, smoothstep, easeInCubic, springStep, mulberry32, particleRand,
  roundedRectShape, geminiStarShape,
} from './utils.js';
import { canvasTexture, makeAppTileCanvas } from './textures.js';

const STAR_R = 0.82;
const TAU = Math.PI * 2;

const TILE_LAYOUT = [
  { p: [-0.70, 0.20, 0.16], r: 0.10, phase: 0.0, rnd: -1 },
  { p: [0.70, 0.30, -0.03], r: -0.12, phase: 1.3, rnd: 1 },
  { p: [-0.72, -0.34, 0.05], r: -0.08, phase: 2.1, rnd: -1 },
  { p: [0.72, -0.36, 0.14], r: 0.13, phase: 3.2, rnd: 1 },
  { p: [0.00, 0.68, -0.10], r: 0.035, phase: 4.4, rnd: 1 },
];

const STAR_VERT = /* glsl */ `
  varying vec3 vPos;
  varying vec3 vObjN;
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    vPos = position;
    vObjN = normal;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

const STAR_FRAG = /* glsl */ `
  precision highp float;
  varying vec3 vPos;
  varying vec3 vN;
  varying vec3 vV;
  uniform float uTime;
  uniform float uEnergy;
  uniform float uOpacity;
  uniform float uShift;
  varying vec3 vObjN;

  void main() {
    float ndv = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
    float fres = pow(1.0 - ndv, 2.15);
    vec2 p = vPos.xy / ${STAR_R.toFixed(3)};
    float r = clamp(length(p), 0.0, 1.25);
    float ang = atan(p.y, p.x);
    float t = uTime;

    vec3 deep = vec3(0.006, 0.018, 0.160);
    vec3 blue = vec3(0.026, 0.132, 0.740);
    vec3 violet = vec3(0.200, 0.070, 0.620);
    vec3 col = mix(deep, blue, smoothstep(0.02, 0.70, r));
    col = mix(col, violet, smoothstep(0.42, 1.04, r) * 0.58);

    // luminous inner core hugging the astroid centre (saturated, never white)
    float core = exp(-r * r * 4.8);
    col += vec3(0.080, 0.250, 0.740) * core * (0.56 + 0.26 * uEnergy);

    // flowing electric veins across the face
    float n = sin(p.x * 8.4 + sin(p.y * 6.0 + t * 0.72) * 1.45 + t * 0.58)
            * sin(p.y * 7.3 + sin(p.x * 5.2 - t * 0.48) * 1.25 + 0.7);
    float vein = smoothstep(0.40, 0.92, 0.5 + 0.5 * n);
    col += vec3(0.095, 0.365, 0.900) * vein * (0.22 + 0.32 * uEnergy) * (0.42 + 0.58 * (1.0 - r));

    // prismatic sweep moving slowly across the crystal face
    float prism = 0.5 + 0.5 * sin(ang * 2.0 + r * 4.4 + t * 0.36 + uShift);
    col = mix(col, mix(vec3(0.050, 0.300, 0.860), vec3(0.720, 0.100, 0.560), prism), 0.22 * prism * smoothstep(0.08, 0.9, r));

    // iridescent fresnel rim: electric blue -> magenta -> warm gold glints
    float rimMix = smoothstep(-0.20, 0.80, p.y * 0.78 + sin(ang + t * 0.24) * 0.36);
    vec3 rimCol = mix(vec3(0.075, 0.310, 1.060), vec3(0.940, 0.105, 0.640), rimMix);
    float goldMask = smoothstep(0.50, 1.0, p.x * 0.64 + p.y * 0.54 + 0.26 * sin(t * 0.34 + uShift));
    rimCol = mix(rimCol, vec3(1.080, 0.600, 0.190), goldMask * 0.60);
    col += rimCol * (pow(fres, 1.04) * 1.08 + fres * 0.16) * (0.86 + 0.24 * uEnergy);

    // crisp beveled edge: catches every facet of the extruded crystal rim
    float bevel = smoothstep(0.055, 0.26, 1.0 - abs(normalize(vObjN).z));
    vec3 bevelCol = mix(vec3(0.20, 0.62, 1.24), rimCol, 0.52);
    col += bevelCol * bevel * (0.42 + 0.34 * uEnergy);

    // fine crystalline energy lines across the flat face
    float facetLine = smoothstep(0.90, 1.0, 0.5 + 0.5 * sin((p.x + p.y * 0.62) * 10.0 + t * 0.24 + sin(p.x * 4.0 + 0.7) * 1.15));
    col += vec3(0.08, 0.30, 0.80) * facetLine * 0.16 * smoothstep(1.0, 0.2, r);

    // tight white-hot bevel sparkle (kept thin so it never turns into a white blob)
    col += vec3(0.72, 0.86, 1.05) * pow(fres, 4.2) * 0.50;

    gl_FragColor = vec4(col * uOpacity, 1.0);
  }
`;

const HALO_FRAG = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform float uTime;
  uniform float uEnergy;
  uniform float uOpacity;

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float d = length(p);
    float ang = atan(p.y, p.x);
    float core = exp(-d * d * 10.0) * 0.32;
    float haze = exp(-d * 3.6) * 0.20;
    float lobe4 = pow(abs(cos(2.0 * ang + 0.08 * sin(uTime * 0.2))), 14.0);
    float lobe4b = pow(abs(sin(2.0 * ang + 0.08 * sin(uTime * 0.2))), 14.0);
    float ray = (lobe4 * 0.20 + lobe4b * 0.07) * exp(-d * 2.8);
    vec3 c1 = vec3(0.075, 0.300, 0.960);
    vec3 c2 = vec3(0.210, 0.100, 0.860);
    vec3 c3 = vec3(0.820, 0.100, 0.540);
    vec3 c = mix(c1, c2, smoothstep(0.0, 0.48, d));
    c = mix(c, c3, smoothstep(0.44, 0.98, d));
    float pulse = 0.52 + 0.34 * uEnergy + 0.05 * sin(uTime * 1.25 - d * 7.0) * exp(-d * 2.0);
    float i = (core + haze + ray) * pulse;
    i *= smoothstep(1.0, 0.66, d);
    gl_FragColor = vec4(c * i * uOpacity, 1.0);
  }
`;

const ORBIT_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uEnergy;
  uniform float uOpacity;
  uniform float uPointScale;
  attribute float aRadius;
  attribute float aAngle;
  attribute float aY;
  attribute float aSpeed;
  attribute float aSize;
  attribute float aPhase;
  attribute vec3 aColor;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float ang = aAngle + uTime * aSpeed;
    float rad = aRadius * (1.0 + 0.055 * sin(uTime * 0.9 + aPhase));
    vec3 p = vec3(cos(ang) * rad, aY + 0.10 * sin(uTime * 0.7 + aPhase * 1.7), sin(ang) * rad * 0.72);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float tw = 0.52 + 0.48 * sin(uTime * 2.1 + aPhase * 6.0);
    vAlpha = uOpacity * (0.35 + 0.65 * tw) * (0.62 + 0.38 * uEnergy);
    vColor = aColor;
    gl_PointSize = aSize * uPointScale / max(1.0, -mv.z);
  }
`;

const SOFT_POINT_FRAG = /* glsl */ `
  precision highp float;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = smoothstep(1.0, 0.0, d);
    a = a * a * (3.0 - 2.0 * a);
    gl_FragColor = vec4(vColor * a * vAlpha * 1.5, 1.0);
  }
`;

const BURST_VERT = /* glsl */ `
  uniform float uSince;
  uniform float uPointScale;
  attribute vec2 aDir;
  attribute float aDist;
  attribute float aSpeed;
  attribute float aSize;
  attribute float aDelay;
  attribute float aPhase;
  attribute vec3 aColor;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float s = max(uSince - aDelay, 0.0);
    float travel = aSpeed * (1.0 - exp(-s * 2.15));
    float d = aDist + travel;
    float z = sin(aPhase * 3.1 + s * 2.0) * 0.22;
    vec3 p = vec3(aDir * d, z + 0.04);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float fade = exp(-s * 1.55) * smoothstep(0.0, 0.035, s);
    vAlpha = fade;
    vColor = aColor;
    gl_PointSize = aSize * uPointScale / max(1.0, -mv.z) * (1.0 / (1.0 + s * 0.75));
  }
`;

const SHOCK_FRAG = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform float uT;
  uniform float uMaxR;
  void main() {
    vec2 p = (vUv - 0.5) * 2.0 * uMaxR;
    float d = length(p);
    float t = clamp(uT / 0.66, 0.0, 1.0);
    float ease = 1.0 - pow(1.0 - t, 3.0);
    float rad = mix(0.30, 1.96, ease);
    float width = mix(0.072, 0.017, t);
    float ring = exp(-pow((d - rad) / width, 2.0));
    float ring2 = exp(-pow((d - rad * 0.84) / (width * 0.68), 2.0)) * 0.38;
    float fade = (1.0 - smoothstep(0.42, 1.0, t)) * smoothstep(0.0, 0.03, uT);
    float ang = atan(p.y, p.x);
    vec3 c = mix(vec3(0.10, 0.40, 1.18), vec3(0.96, 0.18, 0.72), 0.5 + 0.5 * sin(ang * 3.0 + uT * 9.0));
    c = mix(c, vec3(1.08, 0.64, 0.24), 0.25 + 0.25 * sin(ang * 2.0 - 1.2));
    gl_FragColor = vec4(c * (ring + ring2) * fade * 0.94, 1.0);
  }
`;

function makeOrbitPoints() {
  const N = 360;
  const rnd = particleRand(4242);
  const pos = new Float32Array(N * 3);
  const aRadius = new Float32Array(N), aAngle = new Float32Array(N), aY = new Float32Array(N);
  const aSpeed = new Float32Array(N), aSize = new Float32Array(N), aPhase = new Float32Array(N);
  const aColor = new Float32Array(N * 3);
  const cBlue = new THREE.Color('#4c9cff'), cCyan = new THREE.Color('#8fe6ff');
  const cViolet = new THREE.Color('#8d6bff'), cMag = new THREE.Color('#ff62cf'), cGold = new THREE.Color('#ffc56b');
  for (let i = 0; i < N; i++) {
    aRadius[i] = rnd.range(1.04, 2.75) * (rnd.next() > 0.72 ? 1.12 : 1.0);
    aAngle[i] = rnd.range(0, TAU);
    aY[i] = rnd.sym(0.95) * (0.45 + 0.55 * rnd.next());
    const speedBase = rnd.range(0.10, 0.34);
    aSpeed[i] = (rnd.next() > 0.16 ? 1 : -1) * speedBase;
    aSize[i] = rnd.range(0.70, 2.45) * (rnd.next() > 0.88 ? 1.55 : 1.0);
    aPhase[i] = rnd.range(0, TAU);
    const pick = rnd.next();
    let c;
    if (pick < 0.46) c = cBlue.clone().lerp(cCyan, rnd.next());
    else if (pick < 0.72) c = cViolet.clone().lerp(cBlue, rnd.next() * 0.5);
    else if (pick < 0.90) c = cMag.clone().lerp(cViolet, rnd.next() * 0.6);
    else c = cGold.clone().lerp(new THREE.Color('#fff0d0'), rnd.next() * 0.4);
    const boost = rnd.range(0.8, 1.7);
    aColor[i * 3] = c.r * boost; aColor[i * 3 + 1] = c.g * boost; aColor[i * 3 + 2] = c.b * boost;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aRadius', new THREE.BufferAttribute(aRadius, 1));
  geo.setAttribute('aAngle', new THREE.BufferAttribute(aAngle, 1));
  geo.setAttribute('aY', new THREE.BufferAttribute(aY, 1));
  geo.setAttribute('aSpeed', new THREE.BufferAttribute(aSpeed, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(aSize, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(aPhase, 1));
  geo.setAttribute('aColor', new THREE.BufferAttribute(aColor, 3));
  return geo;
}

function makeBurstPoints() {
  const N = 260;
  const rnd = particleRand(8181);
  const pos = new Float32Array(N * 3);
  const aDir = new Float32Array(N * 2), aDist = new Float32Array(N), aSpeed = new Float32Array(N);
  const aSize = new Float32Array(N), aDelay = new Float32Array(N), aPhase = new Float32Array(N);
  const aColor = new Float32Array(N * 3);
  const palette = [
    new THREE.Color('#7fd0ff'), new THREE.Color('#ffffff'), new THREE.Color('#ff6bd6'),
    new THREE.Color('#9d8cff'), new THREE.Color('#ffd080'), new THREE.Color('#4b9bff'),
  ];
  for (let i = 0; i < N; i++) {
    const a = rnd.range(0, TAU);
    aDir[i * 2] = Math.cos(a); aDir[i * 2 + 1] = Math.sin(a);
    aDist[i] = rnd.range(0.38, 0.70);
    aSpeed[i] = rnd.range(1.05, 2.95) * (rnd.next() > 0.8 ? 1.25 : 1.0);
    aSize[i] = rnd.range(1.3, 4.2) * (rnd.next() > 0.86 ? 1.5 : 1.0);
    aDelay[i] = rnd.range(0.0, 0.055);
    aPhase[i] = rnd.range(0, TAU);
    const c = palette[Math.floor(rnd.next() * palette.length)];
    const b = rnd.range(1.0, 2.2);
    aColor[i * 3] = c.r * b; aColor[i * 3 + 1] = c.g * b; aColor[i * 3 + 2] = c.b * b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aDir', new THREE.BufferAttribute(aDir, 2));
  geo.setAttribute('aDist', new THREE.BufferAttribute(aDist, 1));
  geo.setAttribute('aSpeed', new THREE.BufferAttribute(aSpeed, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(aSize, 1));
  geo.setAttribute('aDelay', new THREE.BufferAttribute(aDelay, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(aPhase, 1));
  geo.setAttribute('aColor', new THREE.BufferAttribute(aColor, 3));
  return geo;
}

export function createHeroStar(timeline, maxAniso = 8) {
  const B = timeline.beats;
  const group = new THREE.Group();
  group.name = 'heroStar';

  // ---------------- main star crystal ----------------
  const spin = new THREE.Group();
  group.add(spin);
  const starShape = geminiStarShape(STAR_R, 200);
  const starGeo = new THREE.ExtrudeGeometry(starShape, {
    depth: 0.15, steps: 1, bevelEnabled: true, bevelThickness: 0.10, bevelSize: 0.052, bevelSegments: 5, curveSegments: 1,
  });
  starGeo.center();
  starGeo.computeVertexNormals();
  const starUniforms = {
    uTime: { value: 0 }, uEnergy: { value: 0.4 }, uOpacity: { value: 1 }, uShift: { value: 0 },
  };
  const starMat = new THREE.ShaderMaterial({
    uniforms: starUniforms, vertexShader: STAR_VERT, fragmentShader: STAR_FRAG,
  });
  const starMesh = new THREE.Mesh(starGeo, starMat);
  spin.add(starMesh);

  // faint secondary astroid core layered just in front for extra facet depth
  const innerGeo = new THREE.ExtrudeGeometry(geminiStarShape(STAR_R * 0.60, 150), {
    depth: 0.06, steps: 1, bevelEnabled: true, bevelThickness: 0.045, bevelSize: 0.022, bevelSegments: 3, curveSegments: 1,
  });
  innerGeo.center();
  const innerMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.07, 0.22, 0.70), transparent: true, opacity: 0.10,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide,
  });
  const innerMesh = new THREE.Mesh(innerGeo, innerMat);
  innerMesh.position.z = 0.105;
  spin.add(innerMesh);

  // ---------------- halo billboard ----------------
  const haloUniforms = { uTime: { value: 0 }, uEnergy: { value: 0.4 }, uOpacity: { value: 1 } };
  const haloMat = new THREE.ShaderMaterial({
    uniforms: haloUniforms, depthWrite: false, depthTest: true, transparent: true, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: HALO_FRAG,
  });
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(4.7, 4.7), haloMat);
  halo.position.z = -0.40;
  halo.renderOrder = 1;
  group.add(halo);

  // ---------------- 3D orbit rings ----------------
  const ringMats = [];
  function addTorus(radius, tube, color, opacity, rot) {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color[0], color[1], color[2]), transparent: true, opacity,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const m = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 6, 160), mat);
    m.rotation.set(rot[0], rot[1], rot[2]);
    group.add(m);
    ringMats.push({ mesh: m, mat, baseOpacity: opacity });
    return m;
  }
  const ringA = addTorus(1.15, 0.0048, [0.16, 0.42, 1.65], 0.60, [1.15, 0.28, 0.25]);
  const ringB = addTorus(1.30, 0.0038, [1.50, 0.26, 0.95], 0.44, [1.28, -0.38, -0.30]);
  const ringC = addTorus(0.955, 0.0038, [0.32, 0.62, 1.55], 0.50, [0.12, 0.06, 0.0]);

  // ---------------- orbiting micro particles ----------------
  const orbitUniforms = {
    uTime: { value: 0 }, uEnergy: { value: 0.4 }, uOpacity: { value: 1 }, uPointScale: { value: 19.0 },
  };
  const orbitPoints = new THREE.Points(makeOrbitPoints(), new THREE.ShaderMaterial({
    uniforms: orbitUniforms, vertexShader: ORBIT_VERT, fragmentShader: SOFT_POINT_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  orbitPoints.frustumCulled = false;
  group.add(orbitPoints);

  // ---------------- burst particles ----------------
  const burstUniforms = { uSince: { value: -1 }, uPointScale: { value: 24.0 } };
  const burstPoints = new THREE.Points(makeBurstPoints(), new THREE.ShaderMaterial({
    uniforms: burstUniforms, vertexShader: BURST_VERT, fragmentShader: SOFT_POINT_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  burstPoints.frustumCulled = false;
  group.add(burstPoints);

  // ---------------- crisp shockwave ring ----------------
  const shockUniforms = { uT: { value: -1 }, uMaxR: { value: 2.7 } };
  const shockMat = new THREE.ShaderMaterial({
    uniforms: shockUniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: SHOCK_FRAG,
  });
  const shockwave = new THREE.Mesh(new THREE.PlaneGeometry(2.7 * 2, 2.7 * 2), shockMat);
  shockwave.position.z = 0.32;
  shockwave.renderOrder = 5;
  group.add(shockwave);

  // ---------------- 5 app tiles (hook) ----------------
  const tilesGroup = new THREE.Group();
  group.add(tilesGroup);
  const tileShape = roundedRectShape(0.58, 0.58, 0.145, 8);
  const tileGeo = new THREE.ExtrudeGeometry(tileShape, {
    depth: 0.052, steps: 1, bevelEnabled: true, bevelThickness: 0.024, bevelSize: 0.024, bevelSegments: 2, curveSegments: 8,
  });
  tileGeo.center();
  const tileBodyMat = new THREE.MeshBasicMaterial({ color: 0x0a1234 });
  const tilePlaneGeo = new THREE.PlaneGeometry(0.552, 0.552);
  const tileObjs = [];
  for (let i = 0; i < 5; i++) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(tileGeo, tileBodyMat);
    g.add(body);
    const tex = canvasTexture(makeAppTileCanvas(i), { anisotropy: maxAniso });
    const plane = new THREE.Mesh(tilePlaneGeo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    plane.position.z = 0.062;
    g.add(plane);
    tilesGroup.add(g);
    tileObjs.push(g);
  }

  // ---------------- Act 4 orbiting gem stones ----------------
  const gems = new THREE.Group();
  group.add(gems);
  const gemDefs = [
    { color: [0.55, 1.25, 2.8], r: 0.975, phase: 0.2, yAmp: 0.22, speed: 0.62, size: 0.052 },
    { color: [2.5, 0.36, 1.5], r: 0.925, phase: 2.35, yAmp: 0.27, speed: -0.50, size: 0.045 },
    { color: [2.5, 1.45, 0.50], r: 1.02, phase: 4.4, yAmp: 0.18, speed: 0.44, size: 0.040 },
  ];
  const gemObjs = gemDefs.map((d) => {
    const m = new THREE.Mesh(
      new THREE.OctahedronGeometry(d.size, 0),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(d.color[0], d.color[1], d.color[2]), transparent: true, opacity: 0.95 }),
    );
    gems.add(m);
    return { mesh: m, ...d };
  });

  // ============================================================ update
  function update(t, energy) {
    const sinceBurst = t - B.hookBurst;
    const sinceHero = t - B.act4Hero;
    const isAct4 = t > timeline.acts[3].start - 0.2;

    // --- app tiles assembly (only before / around the burst)
    tilesGroup.visible = t < B.hookBurst + 0.03;
    if (tilesGroup.visible) {
      const asmStart = B.hookAssembleStart;
      const fp = clamp((t - asmStart) / (B.hookBurst - asmStart - 0.015));
      for (let i = 0; i < 5; i++) {
        const cfg = TILE_LAYOUT[i];
        const g = tileObjs[i];
        const appear = springStep(t + 0.55 - i * 0.045, 15.0, 5.6);
        const scaleIn = clamp(0.15 + 0.85 * appear, 0, 1.14);
        const fpi = clamp((fp - i * 0.028) / (1 - 0.028 * 4));
        const k = Math.pow(fpi, 2.35);
        // swirl inward: rotate base offset while shrinking
        const swirl = k * (2.15 + i * 0.22) * (i === 4 ? -1 : cfg.rnd);
        const bx = cfg.p[0], by = cfg.p[1];
        const cs = Math.cos(swirl), sn = Math.sin(swirl);
        const rx = bx * cs - by * sn;
        const ry = bx * sn + by * cs;
        const shrink = Math.pow(1 - k, 1.25);
        const bob = 0.022 * Math.sin(t * 1.7 + cfg.phase) * shrink;
        g.position.set(rx * shrink, ry * shrink + bob + 0.03 * Math.sin(Math.PI * k), cfg.p[2] * (1 - k) + 0.1 * k);
        g.rotation.set(
          -0.10 + 0.12 * Math.sin(t * 0.8 + cfg.phase) + k * 1.5 * cfg.rnd,
          0.16 * Math.sin(t * 0.7 + cfg.phase * 1.6) + k * 1.9 * cfg.rnd,
          cfg.r + 0.045 * Math.sin(t * 1.1 + cfg.phase) + k * 2.4 * cfg.rnd,
        );
        g.scale.setScalar(Math.max(0.0001, scaleIn * Math.pow(1 - k, 0.9)));
      }
    }

    // --- star scale / spring settle
    let starScale;
    if (sinceBurst < 0) {
      const grow = smoothstep(B.hookAssembleStart, B.hookBurst, t);
      starScale = 0.16 + 0.26 * grow + 0.03 * grow * Math.sin(t * 22.0);
    } else {
      const spring = 0.60 + 0.40 * springStep(sinceBurst, 12.6, 6.4);
      const breathe = 1 + 0.014 * Math.sin(t * 1.45) + 0.020 * energy;
      let s = spring * breathe;
      if (isAct4 && sinceHero > 0) {
        s *= 1 + 0.055 * Math.exp(-sinceHero * 4.6) * Math.sin(sinceHero * 12.5);
      }
      starScale = s;
    }
    spin.scale.setScalar(starScale);
    spin.position.z = 0.02 * Math.sin(t * 0.9);

    // --- star spin (subtle 3D turn; smooth & periodic enough for the loop settle)
    const preSpin = sinceBurst < 0 ? (1 - smoothstep(0, B.hookBurst, t)) * 0.9 : 0;
    spin.rotation.y = Math.sin(t * 0.56) * 0.155 + Math.sin(t * 0.23 + 1.0) * 0.055 + preSpin;
    spin.rotation.x = Math.sin(t * 0.44 + 0.4) * 0.075;
    spin.rotation.z = Math.sin(t * 0.36) * 0.04;
    starMesh.rotation.z = 0.0;

    // --- shader uniforms
    starUniforms.uTime.value = t;
    starUniforms.uEnergy.value = energy;
    starUniforms.uShift.value = isAct4 ? 0.8 : 0.0;
    haloUniforms.uTime.value = t;
    haloUniforms.uEnergy.value = energy;
    orbitUniforms.uTime.value = t;
    orbitUniforms.uEnergy.value = energy;

    const preHalo = sinceBurst < 0 ? 0.045 + 0.16 * smoothstep(B.hookAssembleStart, B.hookBurst, t) : 0;
    const haloGrow = sinceBurst < 0 ? 0.88 + 0.12 * smoothstep(B.hookAssembleStart, B.hookBurst, t) : 0.86 + 0.14 * smoothstep(0, 0.35, sinceBurst);
    const haloPulse = 1 + 0.050 * Math.sin(t * 1.05) + 0.070 * energy;
    haloUniforms.uOpacity.value = (sinceBurst < 0 ? preHalo : 0.64) * (0.86 + 0.16 * energy);
    halo.scale.setScalar(haloGrow * haloPulse);
    halo.rotation.z = 0.04 * Math.sin(t * 0.17);

    // rings bloom in as the tiles collapse, stay quiet before that
    ringA.rotation.z = 0.25 + t * 0.07;
    ringB.rotation.z = -0.35 - t * 0.055;
    ringC.rotation.z = 0.0 + Math.sin(t * 0.4) * 0.04;
    const preRing = sinceBurst < 0 ? 0.42 * smoothstep(B.hookAssembleStart + 0.15, B.hookBurst, t) : 1;
    ringA.scale.setScalar(1 + 0.020 * Math.sin(t * 1.3) + 0.035 * energy);
    ringB.scale.setScalar(1 + 0.024 * Math.sin(t * 1.1 + 1.7) + 0.045 * energy);
    ringC.scale.setScalar(1 + 0.016 * Math.sin(t * 1.8 + 0.4) + 0.04 * energy);
    for (const r of ringMats) {
      const target = r.baseOpacity * preRing * (0.88 + 0.25 * energy);
      r.mat.opacity = clamp(target, 0, 1);
    }

    // orbit micro particles
    const orbitVis = sinceBurst > -0.12 || t > timeline.acts[3].start - 0.2;
    orbitPoints.visible = orbitVis;
    orbitUniforms.uOpacity.value = sinceBurst < 0 ? smoothstep(-0.12, 0.35, sinceBurst) : smoothstep(-0.05, 0.45, sinceBurst);

    // burst particles: fire at hook burst and at Act 4 hero reveal
    let burstSince = -1;
    if (t >= B.hookBurst && t < B.hookBurst + 1.55) burstSince = t - B.hookBurst;
    if (t >= B.act4Hero - 0.02 && t < B.act4Hero + 1.55) burstSince = t - (B.act4Hero - 0.02);
    burstUniforms.uSince.value = burstSince;
    burstPoints.visible = burstSince >= 0;

    // shockwave rings
    let shockT = -1;
    if (t >= B.hookBurst && t < B.hookBurst + 0.70) shockT = t - B.hookBurst;
    if (t >= B.act4Hero - 0.02 && t < B.act4Hero + 0.70) shockT = t - (B.act4Hero - 0.02);
    shockUniforms.uT.value = Math.max(shockT, -1);
    shockwave.visible = shockT >= 0;

    // act 4 orbiting gems + inner mesh visibility
    gems.visible = isAct4;
    if (isAct4) {
      for (const g of gemObjs) {
        const ang = g.phase + t * g.speed;
        g.mesh.position.set(
          Math.cos(ang) * g.r,
          Math.sin(ang * 1.0 + g.phase * 1.7) * g.yAmp + 0.07 * Math.sin(t * 0.8 + g.phase),
          Math.sin(ang) * g.r * 0.52,
        );
        g.mesh.rotation.set(t * 0.8 + g.phase, t * 0.65 + g.phase * 2.0, 0);
        const tw = 0.72 + 0.28 * Math.sin(t * 2.0 + g.phase * 3.0);
        g.mesh.scale.setScalar(0.85 + 0.25 * tw);
      }
    }
    innerMat.opacity = (sinceBurst < 0 ? 0.04 : 0.07 + 0.045 * energy) * (0.8 + 0.2 * Math.sin(t * 1.7));
    starUniforms.uOpacity.value = 1.0;
  }

  return { group, update, starMesh, tilesGroup, halo, spin };
}
