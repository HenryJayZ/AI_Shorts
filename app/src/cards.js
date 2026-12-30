import * as THREE from 'three';
import { clamp, easeOutBack, smoothstep, roundedRectShape } from './utils.js';
import {
  canvasTexture, makeStaticCardCanvas, createCardOverlay, CARD_THEMES, CARD_W, CARD_H,
} from './textures.js';

export const CARD_CENTERS = [
  new THREE.Vector3(-2.65, 0.20, 0.60),
  new THREE.Vector3(1.75, -0.15, -0.55),
  new THREE.Vector3(-0.85, 0.25, 1.85),
];

const CARD_WORLD_W = 1.60;
const CARD_WORLD_H = 2.00;

const BODY_VERT = /* glsl */ `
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

const BODY_FRAG = /* glsl */ `
  precision highp float;
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vPos;
  uniform vec3 uTintA;
  uniform vec3 uTintB;
  uniform float uEnergy;
  void main() {
    float ndv = abs(dot(normalize(vN), normalize(vV)));
    float fres = pow(1.0 - clamp(ndv, 0.0, 1.0), 2.1);
    vec3 base = mix(vec3(0.010, 0.017, 0.055), vec3(0.036, 0.060, 0.160), smoothstep(-0.8, 0.9, vN.y * 0.7 + vN.x * 0.25));
    float sweep = 0.5 + 0.5 * sin(vN.x * 3.0 + vPos.y * 2.2 + 0.7);
    vec3 rim = mix(uTintA, uTintB, sweep);
    // fine brushed anisotropy on the rounded metal/glass edge
    float brush = 0.5 + 0.5 * sin(vPos.y * 150.0 + vPos.x * 38.0);
    vec3 col = base + rim * (fres * 1.75 + 0.12 + brush * 0.035) * (0.92 + 0.16 * uEnergy);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const GLOW_FRAG = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform vec3 uColA;
  uniform vec3 uColB;
  uniform float uEnergy;
  uniform float uTime;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float d = length(p * vec2(1.02, 0.88));
    float glow = exp(-d * d * 2.9);
    float halo = exp(-d * 2.4) * 0.16;
    float pulse = 0.34 + 0.09 * sin(uTime * 1.2) + 0.22 * uEnergy;
    vec3 c = mix(uColA, uColB, smoothstep(-0.6, 0.8, p.x * 0.6 + p.y * 0.5 + 0.5));
    float i = (glow + halo) * pulse;
    i *= smoothstep(1.0, 0.70, length(p));
    gl_FragColor = vec4(c * i, 1.0);
  }
`;

export function createAct2Cards(timeline, maxAniso = 8) {
  const group = new THREE.Group();
  group.name = 'act2Cards';
  const B = timeline.beats;
  const acts = timeline.acts;
  const overlays = [];
  const cards = [];

  const bodyShape = roundedRectShape(CARD_WORLD_W + 0.02, CARD_WORLD_H + 0.02, 0.122, 10);
  const bodyGeo = new THREE.ExtrudeGeometry(bodyShape, {
    depth: 0.11, steps: 1, bevelEnabled: true, bevelThickness: 0.030, bevelSize: 0.026, bevelSegments: 4, curveSegments: 10,
  });
  bodyGeo.center();

  const slabShape = roundedRectShape(CARD_WORLD_W - 0.02, CARD_WORLD_H - 0.02, 0.12, 10);
  const slabGeo = new THREE.ExtrudeGeometry(slabShape, {
    depth: 0.035, steps: 1, bevelEnabled: true, bevelThickness: 0.014, bevelSize: 0.014, bevelSegments: 2, curveSegments: 10,
  });
  slabGeo.center();

  const frontGeo = new THREE.PlaneGeometry(CARD_WORLD_W, CARD_WORLD_H);
  const glowGeo = new THREE.PlaneGeometry(3.25, 3.75);

  for (let i = 0; i < 3; i++) {
    const th = CARD_THEMES[i];
    const g = new THREE.Group();
    g.name = `card_${i}`;
    g.position.copy(CARD_CENTERS[i]);

    const colA = new THREE.Color(th.a);
    const colB = new THREE.Color(th.c);

    // soft outer aura
    const glowMat = new THREE.ShaderMaterial({
      uniforms: {
        uColA: { value: colA }, uColB: { value: colB }, uEnergy: { value: 0.3 }, uTime: { value: 0 },
      },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `, fragmentShader: GLOW_FRAG,
    });
    const glow = new THREE.Mesh(glowGeo, glowMat);
    glow.position.z = -0.32;
    glow.renderOrder = 0;
    g.add(glow);

    // layered glass slabs behind the card (depth stack)
    const slabFar = new THREE.Mesh(slabGeo, new THREE.MeshBasicMaterial({
      color: new THREE.Color(colB.r * 0.9, colB.g * 0.9, colB.b * 0.9), transparent: true, opacity: 0.34,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    slabFar.position.set(-0.105, -0.105, -0.25);
    slabFar.rotation.z = -0.060;
    slabFar.renderOrder = 1;
    g.add(slabFar);
    const slabNear = new THREE.Mesh(slabGeo, new THREE.MeshBasicMaterial({
      color: new THREE.Color(colA.r * 0.85, colA.g * 0.85, colA.b * 0.85), transparent: true, opacity: 0.36,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    slabNear.position.set(0.075, -0.060, -0.15);
    slabNear.rotation.z = 0.042;
    slabNear.renderOrder = 2;
    g.add(slabNear);

    // card body
    const bodyMat = new THREE.ShaderMaterial({
      uniforms: { uTintA: { value: colA.clone().multiplyScalar(1.25) }, uTintB: { value: colB.clone().multiplyScalar(1.2) }, uEnergy: { value: 0.3 } },
      vertexShader: BODY_VERT, fragmentShader: BODY_FRAG,
    });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.renderOrder = 3;
    g.add(body);

    // static front art
    const staticCanvas = makeStaticCardCanvas(i);
    const staticTex = canvasTexture(staticCanvas, { anisotropy: maxAniso });
    const front = new THREE.Mesh(frontGeo, new THREE.MeshBasicMaterial({
      map: staticTex, transparent: true, depthWrite: false, color: new THREE.Color(0.82, 0.84, 0.88),
    }));
    front.position.z = 0.086;
    front.renderOrder = 4;
    g.add(front);

    // dynamic UI overlay
    const overlay = createCardOverlay(i, timeline);
    const over = new THREE.Mesh(frontGeo, new THREE.MeshBasicMaterial({
      map: overlay.texture, transparent: true, depthWrite: false, color: new THREE.Color(0.90, 0.90, 0.92),
    }));
    over.position.z = 0.090;
    over.renderOrder = 5;
    g.add(over);
    overlays.push(overlay);

    // floating prism accents near the corners for extra 3D depth
    const gemDefs = [
      { x: 0.86, y: 0.86, z: 0.22, s: 0.052, c: [colA.r * 1.8, colA.g * 1.8, colA.b * 1.8], ph: i * 1.7 + 0.3, sp: 1.7 },
      { x: -0.86, y: 0.82, z: 0.20, s: 0.042, c: [colB.r * 1.7, colB.g * 1.7, colB.b * 1.7], ph: i * 2.1 + 2.0, sp: 1.4 },
    ];
    const gems = gemDefs.map((d) => {
      const m = new THREE.Mesh(new THREE.OctahedronGeometry(d.s, 0), new THREE.MeshBasicMaterial({
        color: new THREE.Color(d.c[0], d.c[1], d.c[2]), transparent: true, opacity: 0.95,
      }));
      m.renderOrder = 6;
      g.add(m);
      return { mesh: m, ...d };
    });

    group.add(g);
    cards.push({ group: g, glow, glowMat, bodyMat, slabFar, slabNear, gems, overlay, theme: th });
  }

  const baseRots = [
    [0.020, -0.060, -0.010],
    [-0.018, -0.038, 0.012],
    [0.022, -0.052, -0.010],
  ];
  const windows = [
    [acts[1].start - 0.05, B.hero1 + 0.38],
    [B.hero1 - 0.62, B.hero2 + 0.38],
    [B.hero2 - 0.62, acts[2].start + 0.50],
  ];
  const heroTimes = [B.hero0, B.hero1, B.hero2];

  // warm the overlay textures once so every visible frame has valid content
  overlays.forEach((ov, i) => ov.draw(heroTimes[i], 0.3));

  function update(t, energy) {
    for (let i = 0; i < 3; i++) {
      const c = cards[i];
      const [w0, w1] = windows[i];
      const visible = t >= w0 && t <= w1;
      c.group.visible = visible;
      if (!visible) continue;

      const birth = smoothstep(w0, w0 + 0.34, t);
      const spring = easeOutBack(clamp((t - w0) / 0.44), 1.25);
      const enterScale = 0.88 + 0.12 * clamp(spring, 0, 1.06);
      const bob = 0.030 * Math.sin(t * 1.15 + i * 1.8);
      const centre = CARD_CENTERS[i];
      c.group.position.set(centre.x, centre.y + bob, centre.z);
      const [rx, ry, rz] = baseRots[i];
      const active = smoothstep(w0, heroTimes[i] + 0.12, t) * (1 - smoothstep(w1 - 0.25, w1, t));
      c.group.rotation.set(
        rx + 0.022 * Math.sin(t * 0.62 + i * 1.1),
        ry + 0.044 * Math.sin(t * 0.55 + i * 2.3) + 0.03 * Math.sin(t * 0.21 + i),
        rz + 0.010 * Math.sin(t * 0.50 + i * 0.8),
      );
      const sc = enterScale * (1 + 0.012 * energy + 0.010 * active * Math.sin(t * 1.6 + i));
      c.group.scale.setScalar(sc);

      c.glowMat.uniforms.uEnergy.value = energy;
      c.glowMat.uniforms.uTime.value = t;
      c.bodyMat.uniforms.uEnergy.value = energy;
      c.overlay.draw(t, energy);

      // slab parallax
      c.slabFar.position.x = -0.105 + 0.020 * Math.sin(t * 0.75 + i);
      c.slabFar.position.y = -0.105 + 0.024 * Math.sin(t * 0.9 + i * 1.4 + 0.8);
      c.slabNear.position.x = 0.075 + 0.018 * Math.sin(t * 0.82 + i * 2.0 + 1.2);
      c.slabNear.position.y = -0.060 + 0.020 * Math.sin(t * 0.7 + i);
      c.slabFar.material.opacity = 0.28 + 0.08 * Math.sin(t * 1.3 + i) + 0.06 * energy;
      c.slabNear.material.opacity = 0.30 + 0.08 * Math.sin(t * 1.1 + i + 0.7) + 0.06 * energy;

      for (const gm of c.gems) {
        const d = gm;
        gm.mesh.position.set(
          d.x + 0.018 * Math.sin(t * 0.9 + d.ph),
          d.y + 0.035 * Math.sin(t * 1.25 + d.ph * 1.3) + 0.02 * Math.sin(t * 0.5 + i),
          d.z + 0.05 * Math.sin(t * 0.8 + d.ph),
        );
        gm.mesh.rotation.set(t * d.sp * 0.9 + d.ph, t * d.sp * 0.7 + d.ph * 2.0, t * 0.4 + d.ph);
        gm.mesh.scale.setScalar(0.85 + 0.22 * Math.sin(t * 2.2 + d.ph * 2.0));
      }

      // fade-in during birth (scale only — geometry remains crisp)
      void birth;
      void CARD_W;
      void CARD_H;
    }
  }

  return { group, update, cards };
}
