/**
 * Cosmic Weave
 * Interactive generative particle system with hand tracking
 *
 * Made by AshtonSW
 * https://github.com/AshtonSW
 */
import * as THREE from "three";
import { Hands } from "@mediapipe/hands";
import { Camera } from "@mediapipe/camera_utils";

const app = document.getElementById("app");
const video = document.getElementById("video");
const debugEl = document.getElementById("debug");

// ---------------- Utils ----------------
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

// ---------------- Three.js Scene ----------------
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x000000, 0.03);

const camera3 = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.01, 120);
camera3.position.set(0, 0, 2.9);

const clock = new THREE.Clock();

// ---------------- Circle Sprite (Round Particles) ----------------
function makeCircleSprite() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d");

  ctx.clearRect(0, 0, 128, 128);
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0.0, "rgba(255,255,255,1)");
  g.addColorStop(0.26, "rgba(255,255,255,0.95)");
  g.addColorStop(1.0, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(c);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}
const circleTex = makeCircleSprite();
const ALPHA_TEST = 0.12;

// ---------------- Main Particle System ----------------
const N = 32000;
const planetRatio = 0.62;
const planetN = Math.floor(N * planetRatio);
const ringN = N - planetN;

const role = new Uint8Array(N);       // 0 = planet, 1 = ring
const pos = new Float32Array(N * 3);
const vel = new Float32Array(N * 3);
const seed = new Float32Array(N * 3); // stable per-particle randomness

let saturnTargets = new Float32Array(N * 3);

// Snapshot target to preserve the "tissue" structure after the explosion
let driftTargets = new Float32Array(N * 3);
let driftReady = false;

// ---------------- Debris System ----------------
const D = 14000;
const dPos = new Float32Array(D * 3);
const dVel = new Float32Array(D * 3);
let debrisLife = 0;

const debrisGeo = new THREE.BufferGeometry();
debrisGeo.setAttribute("position", new THREE.BufferAttribute(dPos, 3));

const debrisMat = new THREE.PointsMaterial({
  size: 0.012,
  map: circleTex,
  alphaTest: ALPHA_TEST,
  color: 0xffffff,
  transparent: true,
  opacity: 0.0,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
});
const debrisPoints = new THREE.Points(debrisGeo, debrisMat);
debrisPoints.renderOrder = 10;
scene.add(debrisPoints);

// ---------------- Saturn Target Builder ----------------
function sampleUnitSphereSurface() {
  const u = Math.random();
  const v = Math.random();
  const theta = 2 * Math.PI * u;
  const phi = Math.acos(2 * v - 1);
  const x = Math.sin(phi) * Math.cos(theta);
  const y = Math.sin(phi) * Math.sin(theta);
  const z = Math.cos(phi);
  return { x, y, z, phi, theta };
}

function buildSaturnTargets() {
  const out = new Float32Array(N * 3);

  // Planet body
  const bodyR = 0.92;
  for (let i = 0; i < planetN; i++) {
    role[i] = 0;
    const s = sampleUnitSphereSurface();
    const band = Math.sin(s.phi * 7.0) * 0.03 + (Math.random() - 0.5) * 0.02;
    const r = bodyR + band;
    out[i * 3 + 0] = s.x * r;
    out[i * 3 + 1] = s.y * r * 0.98;
    out[i * 3 + 2] = s.z * r;
  }
  
  // Ring disc with tilt + a subtle gap
  const inner = 1.18;
  const outer = 1.55;

  const tiltX = 0.38;
  const cx = Math.cos(tiltX);
  const sx = Math.sin(tiltX);

  for (let j = 0; j < ringN; j++) {
    const i = planetN + j;
    role[i] = 1;

    const angle = Math.random() * Math.PI * 2;
    let t = Math.random();
    let r = lerp(inner, outer, smoothstep(0, 1, t));

    const gapCenter = 1.36;
    const gapWidth = 0.04;
    if (Math.abs(r - gapCenter) < gapWidth && Math.random() < 0.75) {
      t = Math.random();
      r = lerp(inner, outer, smoothstep(0, 1, t));
    }

    const thickness = (Math.random() - 0.5) * 0.03 + Math.sin(angle * 3.0) * 0.005;

    const x = Math.cos(angle) * r;
    const y = thickness;
    const z = Math.sin(angle) * r;

    // Apply ring tilt
    const y2 = y * cx - z * sx;
    const z2 = y * sx + z * cx;

    out[i * 3 + 0] = x;
    out[i * 3 + 1] = y2;
    out[i * 3 + 2] = z2;
  }

  return out;
}

saturnTargets = buildSaturnTargets();

// Initialize positions / velocities / seeds
for (let i = 0; i < N; i++) {
  const k = i * 3;

  pos[k + 0] = saturnTargets[k + 0] + (Math.random() - 0.5) * 0.05;
  pos[k + 1] = saturnTargets[k + 1] + (Math.random() - 0.5) * 0.05;
  pos[k + 2] = saturnTargets[k + 2] + (Math.random() - 0.5) * 0.05;

  vel[k + 0] = (Math.random() - 0.5) * 0.0015;
  vel[k + 1] = (Math.random() - 0.5) * 0.0015;
  vel[k + 2] = (Math.random() - 0.5) * 0.0015;

  seed[k + 0] = Math.random();
  seed[k + 1] = Math.random();
  seed[k + 2] = Math.random();
}

const geometry = new THREE.BufferGeometry();
geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));

const material = new THREE.PointsMaterial({
  size: 0.0155,
  map: circleTex,
  alphaTest: ALPHA_TEST,
  color: 0xffffff,
  transparent: true,
  opacity: 0.98,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
});
const mainPoints = new THREE.Points(geometry, material);
mainPoints.renderOrder = 5;
scene.add(mainPoints);

// ---------------- Tissue Lines (Point-to-Point Weave) ----------------
// Connect only a subset of particles to preserve performance
const NODE_COUNT = 1600;               // number of "tissue" nodes
const LINKS_PER_NODE = 2;              // links per node
const LINK_COUNT = NODE_COUNT * LINKS_PER_NODE;

const nodes = new Uint32Array(NODE_COUNT);
for (let i = 0; i < NODE_COUNT; i++) nodes[i] = (Math.random() * N) | 0;

// Make it look "neighborly": connect i -> i+1 and i -> i+2 in the shuffled node list
const linkA = new Uint32Array(LINK_COUNT);
const linkB = new Uint32Array(LINK_COUNT);
let li = 0;
for (let i = 0; i < NODE_COUNT; i++) {
  const a = nodes[i];
  const b1 = nodes[(i + 1) % NODE_COUNT];
  const b2 = nodes[(i + 2) % NODE_COUNT];
  linkA[li] = a; linkB[li] = b1; li++;
  linkA[li] = a; linkB[li] = b2; li++;
}

const linePos = new Float32Array(LINK_COUNT * 2 * 3); // segment endpoints
const lineGeo = new THREE.BufferGeometry();
lineGeo.setAttribute("position", new THREE.BufferAttribute(linePos, 3));

const lineMat = new THREE.LineBasicMaterial({
  color: 0xffffff,
  transparent: true,
  opacity: 0.0,           // driven by phase
  blending: THREE.AdditiveBlending,
  depthWrite: false,
  depthTest: false,       // keep the weave visible (less occlusion)
});
const tissueLines = new THREE.LineSegments(lineGeo, lineMat);
tissueLines.frustumCulled = false;
tissueLines.renderOrder = 999;
scene.add(tissueLines);

// ---------------- Hand Tracking ----------------
let handActive = false;
let pinchLike = 0; // 0..1
let extendedCount = 0;
let isOpen = false;
let isFist = false;
let isVsign = false;

let openStableTime = 0;
let openTriggered = false;

let vStableTime = 0;
let vTriggered = false;

const handPoint = new THREE.Vector3(0, 0, 0);
const handPointTarget = new THREE.Vector3(0, 0, 0);

function toWorld(xNorm, yNorm, zNorm = 0) {
  const x = (0.5 - xNorm) * 2.0;
  const y = (0.5 - yNorm) * 2.0;
  const z = lerp(0.25, -0.65, clamp01(zNorm));
  return new THREE.Vector3(x * 1.45, y * 1.05, z);
}

function dist2(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

function dist3(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = (a.z ?? 0) - (b.z ?? 0);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function fingerExtended(lm, tip, mcp, wrist, bias = 0.06) {
  return dist3(lm[tip], wrist) > dist3(lm[mcp], wrist) + bias;
}

function estimatePinch(lm) {
  const a = lm[4];
  const b = lm[8];
  const d = dist2(a, b);
  return 1 - clamp01((d - 0.03) / (0.15 - 0.03));
}

const hands = new Hands({
  locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`,
});
hands.setOptions({
  maxNumHands: 1,
  modelComplexity: 1,
  minDetectionConfidence: 0.6,
  minTrackingConfidence: 0.6,
});

hands.onResults((results) => {
  const lm = results.multiHandLandmarks?.[0];
  if (!lm) {
    handActive = false;
    pinchLike = 0;
    extendedCount = 0;
    isOpen = false;
    isFist = false;
    isVsign = false;
    openStableTime = 0;
    openTriggered = false;
    vStableTime = 0;
    vTriggered = false;
    return;
  }

  handActive = true;

  // Palm center approximation (average of wrist + MCP joints)
  const ids = [0, 5, 9, 13, 17];
  let px = 0, py = 0, pz = 0;
  for (const id of ids) {
    px += lm[id].x;
    py += lm[id].y;
    pz += (lm[id].z ?? 0);
  }
  px /= ids.length;
  py /= ids.length;
  pz /= ids.length;

  handPointTarget.copy(toWorld(px, py, (pz ?? 0) * 2));

  const wrist = lm[0];
  const idx = fingerExtended(lm, 8, 5, wrist);
  const mid = fingerExtended(lm, 12, 9, wrist);
  const ring = fingerExtended(lm, 16, 13, wrist);
  const pinky = fingerExtended(lm, 20, 17, wrist);

  extendedCount = (idx ? 1 : 0) + (mid ? 1 : 0) + (ring ? 1 : 0) + (pinky ? 1 : 0);

  isOpen = extendedCount >= 3;
  isFist = extendedCount <= 1;
  isVsign = idx && mid && !ring && !pinky;

  pinchLike = estimatePinch(lm);
});

// Initialize camera
initCamera().catch((e) => {
  console.error(e);
  alert("Please allow camera access in your browser settings.");
});

// ---------------- State Machine ----------------
/**
 * 0: SATURN
 * 1: BIGBANG
 * 2: TISSUE (preserved structure)
 */
let phase = 0;
let phaseT = 0;
function setPhase(p) {
  phase = p;
  phaseT = 0;

  // On entering phase 2: snapshot current positions to "freeze" the weave
  if (p === 2) {
    driftTargets.set(pos);
    driftReady = true;
  }
}

let returnBoost = 0;
let bangTime = 0;
let bangStrength = 0;

// Feature toggle(s)
let warpMode = false;

// Zoom (pinch)
let camZ = camera3.position.z;
let camZTarget = camZ;

function spawnDebris(strength = 1) {
  debrisLife = 1;
  for (let i = 0; i < D; i++) {
    const k = i * 3;
    dPos[k + 0] = (Math.random() - 0.5) * 0.15;
    dPos[k + 1] = (Math.random() - 0.5) * 0.12;
    dPos[k + 2] = (Math.random() - 0.5) * 0.15;

    const u = Math.random() * Math.PI * 2;
    const v = Math.random() * Math.PI;
    const dx = Math.cos(u) * Math.sin(v);
    const dy = Math.sin(u) * Math.sin(v);
    const dz = Math.cos(v);

    const sp = (0.04 + Math.random() * 0.10) * strength;
    dVel[k + 0] = dx * sp;
    dVel[k + 1] = dy * sp * 0.7;
    dVel[k + 2] = dz * sp;
  }
  debrisGeo.attributes.position.needsUpdate = true;
}

function rotateSaturnTargets(dt) {
  const ang = dt * 0.23;
  const c = Math.cos(ang);
  const s = Math.sin(ang);

  const angR = dt * 0.35;
  const cR = Math.cos(angR);
  const sR = Math.sin(angR);

  for (let i = 0; i < N; i++) {
    const k = i * 3;
    const x0 = saturnTargets[k + 0];
    const z0 = saturnTargets[k + 2];

    // Rotate the planet and ring at slightly different speeds
    if (role[i] === 0) {
      saturnTargets[k + 0] = x0 * c - z0 * s;
      saturnTargets[k + 2] = x0 * s + z0 * c;
    } else {
      saturnTargets[k + 0] = x0 * cR - z0 * sR;
      saturnTargets[k + 2] = x0 * sR + z0 * cR;
    }
  }
}

// ---------------- Main Loop ----------------
function animate() {
  requestAnimationFrame(animate);
  const dt0 = Math.min(clock.getDelta(), 0.033);
  const time = clock.elapsedTime;

  const dt = warpMode ? dt0 * 0.85 : dt0;

  // Smooth the hand point for stable interactions
  handPoint.set(
    lerp(handPoint.x, handPointTarget.x, 0.22),
    lerp(handPoint.y, handPointTarget.y, 0.22),
    lerp(handPoint.z, handPointTarget.z, 0.22)
  );

  // ---- V-sign toggle ----
  if (handActive && isVsign) {
    vStableTime += dt;
    if (vStableTime > 0.25 && !vTriggered) {
      vTriggered = true;
      warpMode = !warpMode;
    }
  } else {
    vStableTime = 0;
    vTriggered = false;
  }

  // ---- Open palm -> BigBang ----
  if (handActive && isOpen) {
    openStableTime += dt;
    if (openStableTime > 0.2 && !openTriggered) {
      openTriggered = true;

      const pinchBoost = 1 + pinchLike * 2.2;
      bangStrength = 1.0 * pinchBoost;
      bangTime = 0.32;

      spawnDebris(1.0 * pinchBoost);
      setPhase(1);
    }
  } else {
    openStableTime = 0;
    openTriggered = false;
  }

  // Fist -> return to Saturn
  if (handActive && isFist) {
    setPhase(0);
    returnBoost = 0.9;
  }
  if (returnBoost > 0) returnBoost = Math.max(0, returnBoost - dt);

  phaseT += dt;

  // ---- Zoom (pinch) ----
  camZTarget = lerp(3.9, 2.1, pinchLike);
  camZ = lerp(camZ, camZTarget, 0.10);
  camera3.position.z = camZ;

  // Camera breathing
  camera3.position.x = Math.sin(time * 0.16) * 0.055;
  camera3.position.y = Math.cos(time * 0.12) * 0.04;
  camera3.lookAt(0, 0, 0);

  // Saturn rotates only in phase 0 (the tissue mode looks better when stable)
  if (phase === 0) rotateSaturnTargets(dt);

  // ---------------- Debris Update ----------------
  if (debrisLife > 0) {
    debrisLife = Math.max(0, debrisLife - dt * 0.16);

    // Never fully disappear: keep a faint afterglow
    debrisMat.opacity = 0.12 + 0.50 * debrisLife;

    const swirl = warpMode ? 0.015 : 0.008;
    for (let i = 0; i < D; i++) {
      const k = i * 3;
      const x = dPos[k + 0];
      const z = dPos[k + 2];

      dVel[k + 0] += -z * swirl * dt;
      dVel[k + 2] +=  x * swirl * dt;

      dVel[k + 0] *= 0.985;
      dVel[k + 1] *= 0.985;
      dVel[k + 2] *= 0.985;

      dPos[k + 0] += dVel[k + 0];
      dPos[k + 1] += dVel[k + 1];
      dPos[k + 2] += dVel[k + 2];
    }
    debrisGeo.attributes.position.needsUpdate = true;
  } else {
    // Keep a minimum residual glow even after the burst ends
    debrisMat.opacity = lerp(debrisMat.opacity, 0.12, 0.05);
  }

  // ---------------- Main Particles Update ----------------
  const drag = 0.985;

  // BIGBANG impulse
  if (phase === 1) {
    const impulseBase = (0.26 + 0.42 * bangStrength) * (dt / 0.016);
    const swirlBase = warpMode ? 0.075 : 0.045;
    const jitterBase = 0.012;

    for (let i = 0; i < N; i++) {
      const k = i * 3;
      const x = pos[k + 0];
      const y = pos[k + 1];
      const z = pos[k + 2];

      const len = Math.sqrt(x * x + y * y + z * z) + 1e-6;
      const nx = x / len, ny = y / len, nz = z / len;

      // Tangent direction for swirl
      const tx = -nz;
      const tz = nx;

      // Rings move less vertically than the planet body
      const yScale = role[i] === 1 ? 0.18 : 0.75;

      // Per-particle stable noise
      const sx = (seed[k + 0] - 0.5);
      const sy = (seed[k + 1] - 0.5);
      const sz = (seed[k + 2] - 0.5);

      const impulse = impulseBase * (0.9 + seed[k + 0] * 0.6);
      const swirl = swirlBase * (0.6 + seed[k + 1] * 0.9);

      vel[k + 0] += nx * impulse + tx * swirl + sx * jitterBase;
      vel[k + 1] += ny * impulse * yScale + sy * jitterBase * 0.7;
      vel[k + 2] += nz * impulse + tz * swirl + sz * jitterBase;
    }

    bangTime -= dt;
    if (bangTime <= 0) {
      setPhase(2); // Switch to tissue mode (snapshot preservation)
    }
  }

  for (let i = 0; i < N; i++) {
    const k = i * 3;

    // Phase 0 follows Saturn targets, phase 2 follows the snapshot targets
    const target = (phase === 2 && driftReady) ? driftTargets : saturnTargets;
    const tx = target[k + 0];
    const ty = target[k + 1];
    const tz = target[k + 2];

    // Hard snap back when returning to Saturn
    const hardReturn = (phase === 0 && returnBoost > 0);
    if (hardReturn) {
      const kk = 0.18;
      pos[k + 0] = lerp(pos[k + 0], tx, kk);
      pos[k + 1] = lerp(pos[k + 1], ty, kk);
      pos[k + 2] = lerp(pos[k + 2], tz, kk);
      vel[k + 0] *= 0.55;
      vel[k + 1] *= 0.55;
      vel[k + 2] *= 0.55;
      continue;
    }

    let x = pos[k + 0];
    let y = pos[k + 1];
    let z = pos[k + 2];

    let vx = vel[k + 0];
    let vy = vel[k + 1];
    let vz = vel[k + 2];

    // Phase 2 "holds" around the snapshot more gently
    const spring = (phase === 0) ? 2.15 : 1.10;
    vx += (tx - x) * spring * dt;
    vy += (ty - y) * spring * dt;
    vz += (tz - z) * spring * dt;

    // Subtle swirl + breathing to keep the tissue structure alive
    if (phase === 2) {
      const swirl = warpMode ? 0.006 : 0.0035;
      vx += -z * swirl;
      vz +=  x * swirl;

      const breathe = 0.004 * Math.sin(time * 1.2 + seed[k + 1] * 10.0);
      vy += breathe;
    }

    // Hand interaction (touching / pulling / pushing the weave)
    if (handActive) {
      const dx = x - handPoint.x;
      const dy = y - handPoint.y;
      const dz = z - handPoint.z;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-6;

      const handRadius = 0.24;
      if (dist < handRadius) {
        const nx = dx / dist, ny = dy / dist, nz = dz / dist;
        const falloff = 1 - dist / handRadius;

        const pull = lerp(0.0, 1.0, pinchLike);
        const push = isOpen ? 1.0 : 0.0;

        const strength = (0.85 + falloff * 0.8) * falloff;
        const sign = push - pull;

        vx += nx * strength * sign * dt * 5.2;
        vy += ny * strength * sign * dt * 5.2;
        vz += nz * strength * sign * dt * 5.2;
      }
    }

    vx *= drag;
    vy *= drag;
    vz *= drag;

    x += vx;
    y += vy;
    z += vz;

    pos[k + 0] = x;
    pos[k + 1] = y;
    pos[k + 2] = z;

    vel[k + 0] = vx;
    vel[k + 1] = vy;
    vel[k + 2] = vz;
  }

  geometry.attributes.position.needsUpdate = true;

  // ---------------- Tissue Line Update ----------------
  // Most visible in phase 2, faintly visible in phase 0
  const lineTargetOpacity = (phase === 2) ? (warpMode ? 0.22 : 0.16) : 0.05;
  lineMat.opacity = lerp(lineMat.opacity, lineTargetOpacity, 0.08);

  // Update every frame (tweak NODE_COUNT / LINK_COUNT for performance)
  let lp = 0;
  for (let s = 0; s < LINK_COUNT; s++) {
    const a = linkA[s] * 3;
    const b = linkB[s] * 3;

    linePos[lp++] = pos[a + 0];
    linePos[lp++] = pos[a + 1];
    linePos[lp++] = pos[a + 2];

    linePos[lp++] = pos[b + 0];
    linePos[lp++] = pos[b + 1];
    linePos[lp++] = pos[b + 2];
  }
  lineGeo.attributes.position.needsUpdate = true;

  // ---------------- Material Feel by Phase ----------------
  if (phase === 1) {
    material.opacity = 0.98;
    material.size = warpMode ? 0.018 : 0.017;
    debrisMat.size = warpMode ? 0.016 : 0.014;
  } else if (phase === 2) {
    // Tissue mode: slightly softer and denser feel
    material.opacity = 0.88;
    material.size = warpMode ? 0.016 : 0.015;
    debrisMat.size = warpMode ? 0.014 : 0.012;
  } else {
    material.opacity = 0.98;
    material.size = 0.0155;
  }

  renderer.render(scene, camera3);

  // // Debug HUD
  // if (debugEl) {
  //   debugEl.textContent = `phase: ${phase}  phaseT: ${phaseT.toFixed(2)}
  // warpMode(V): ${warpMode}
  // handActive: ${handActive}
  // extendedCount: ${extendedCount}
  // isOpen: ${isOpen} openStable: ${openStableTime.toFixed(2)}
  // isFist: ${isFist}
  // isVsign: ${isVsign} vStable: ${vStableTime.toFixed(2)}
  // pinch: ${pinchLike.toFixed(2)}  camZ: ${camZ.toFixed(2)}
  // debrisLife: ${debrisLife.toFixed(2)}
  // returnBoost: ${returnBoost.toFixed(2)}
  // lineOpacity: ${lineMat.opacity.toFixed(2)}
  //
  // [Gesture]
  // - Open palm hold: BIGBANG
  // - Fist: Return Saturn
  // - Pinch: Zoom
  // - V sign hold: Warp toggle`;
  // }
}

animate();

// ---------------- Camera Init ----------------
async function initCamera() {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: "user", width: 640, height: 480 },
    audio: false,
  });
  video.srcObject = stream;

  const cam = new Camera(video, {
    onFrame: async () => {
      await hands.send({ image: video });
    },
    width: 640,
    height: 480,
  });
  cam.start();
}

// ---------------- Resize ----------------
window.addEventListener("resize", () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera3.aspect = window.innerWidth / window.innerHeight;
  camera3.updateProjectionMatrix();
});
