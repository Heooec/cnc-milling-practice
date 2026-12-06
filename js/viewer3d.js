// 3D 보기 (three.js — CDN 에서 불러옴, 인터넷 연결 필요)
//  높이맵(0.1mm 칸)을 0.2mm 간격 그물로 만들어 보여 줌: 도면 형상(목표) / 내 가공 결과(시뮬레이션 소재)
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { makeTarget } from './grade.js';

const RAMP = [[0, [222, 228, 234]], [0.12, [167, 214, 196]], [0.3, [96, 184, 170]], [0.55, [52, 132, 160]], [0.8, [40, 84, 132]], [1, [30, 50, 92]]];
function ramp(f) {
  if (f <= 0) return RAMP[0][1];
  for (let k = 1; k < RAMP.length; k++) if (f <= RAMP[k][0]) {
    const [a, ca] = RAMP[k - 1], [b, cb] = RAMP[k], u = (f - a) / (b - a);
    return [ca[0] + (cb[0] - ca[0]) * u, ca[1] + (cb[1] - ca[1]) * u, ca[2] + (cb[2] - ca[2]) * u];
  }
  return RAMP[RAMP.length - 1][1];
}

// 높이맵 → 메시 (윗면 + 옆면 + 바닥, 관통 구멍은 뚫림)
function buildMesh(d, hm) {
  const { nx, ny, h, cell } = hm, t = d.t;
  const S = 2;                                  // 0.2mm 간격
  const NX = Math.floor(nx / S), NY = Math.floor(ny / S);
  const step = cell * S;
  const hAt = (i, j) => h[Math.min(ny - 1, j * S) * nx + Math.min(nx - 1, i * S)];
  const hole = (z) => z <= -t + 0.01;
  // 윗면
  const pos = new Float32Array((NX + 1) * (NY + 1) * 3), col = new Float32Array((NX + 1) * (NY + 1) * 3);
  for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) {
    const k = j * (NX + 1) + i, z = hAt(i, j);
    pos[3 * k] = Math.min(d.W, i * step); pos[3 * k + 1] = Math.min(d.H, j * step); pos[3 * k + 2] = z;
    const c = hole(z) ? [60, 70, 80] : ramp(-z / t);
    col[3 * k] = c[0] / 255; col[3 * k + 1] = c[1] / 255; col[3 * k + 2] = c[2] / 255;
  }
  const idx = [];
  const bot = [];
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const a = j * (NX + 1) + i, b = a + 1, c = a + NX + 1, e = c + 1;
    const allHole = hole(pos[3 * a + 2]) && hole(pos[3 * b + 2]) && hole(pos[3 * c + 2]) && hole(pos[3 * e + 2]);
    if (allHole) continue;
    idx.push(a, b, e, a, e, c);
    bot.push(i, j);
  }
  const top = new THREE.BufferGeometry();
  top.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  top.setAttribute('color', new THREE.BufferAttribute(col, 3));
  top.setIndex(idx);
  // 옆면 4개 + 바닥
  const sp = [];
  const quad = (p, q, r, s) => sp.push(...p, ...q, ...r, ...p, ...r, ...s);
  for (let i = 0; i < NX; i++) {
    const x0 = i * step, x1 = Math.min(d.W, (i + 1) * step);
    quad([x0, 0, -t], [x1, 0, -t], [x1, 0, hAt(i + 1, 0)], [x0, 0, hAt(i, 0)]);
    quad([x1, d.H, -t], [x0, d.H, -t], [x0, d.H, hAt(i, NY)], [x1, d.H, hAt(i + 1, NY)]);
  }
  for (let j = 0; j < NY; j++) {
    const y0 = j * step, y1 = Math.min(d.H, (j + 1) * step);
    quad([0, y1, -t], [0, y0, -t], [0, y0, hAt(0, j)], [0, y1, hAt(0, j + 1)]);
    quad([d.W, y0, -t], [d.W, y1, -t], [d.W, y1, hAt(NX, j + 1)], [d.W, y0, hAt(NX, j)]);
  }
  for (let k = 0; k < bot.length; k += 2) {
    const i = bot[k], j = bot[k + 1];
    const x0 = i * step, x1 = Math.min(d.W, (i + 1) * step), y0 = j * step, y1 = Math.min(d.H, (j + 1) * step);
    quad([x0, y0, -t], [x0, y1, -t], [x1, y1, -t], [x1, y0, -t]);
  }
  const side = new THREE.BufferGeometry();
  side.setAttribute('position', new THREE.BufferAttribute(new Float32Array(sp), 3));
  side.computeVertexNormals();
  return { top, side };
}

// sources: [{ key, label, hm: {nx,ny,h,cell} }]
export function mountViewer(host, d, { stock = null } = {}) {
  const T = makeTarget(d);
  // 목표 높이맵 (드릴 구멍 = 관통)
  const th = new Float32Array(T.tz);
  for (let k = 0; k < th.length; k++) if (T.zone[k] === 1) th[k] = -d.t;
  const sources = [{ key: 'target', label: '도면 형상', hm: { nx: T.nx, ny: T.ny, h: th, cell: T.c } }];
  if (stock) sources.unshift({ key: 'stock', label: '내 가공 결과', hm: { nx: stock.nx, ny: stock.ny, h: stock.h, cell: stock.cell } });
  host.innerHTML = `<div class="v3d"><canvas></canvas>
    <div class="v3d-bar">${sources.map((s, k) => `<button class="btn sm${k ? '' : ' on'}" data-m="${s.key}">${s.label}</button>`).join('')}</div>
    <div class="v3d-hint">드래그: 회전 · 휠/핀치: 확대 · 오른쪽 드래그(두 손가락): 이동</div></div>`;
  const canvas = host.querySelector('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 1, 3000);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.5));
  const dl = new THREE.DirectionalLight(0xffffff, 2.0);
  dl.position.set(-60, 160, 120);
  scene.add(dl);
  const dl2 = new THREE.DirectionalLight(0xffffff, 0.6);
  dl2.position.set(120, 40, -80);
  scene.add(dl2);

  // 부품 좌표 (X, Y, Z위) → 화면 (x, y위, −z)
  const root = new THREE.Group();
  root.rotation.x = -Math.PI / 2;
  root.position.set(-d.W / 2, 0, d.H / 2);
  scene.add(root);
  const matTop = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.25, roughness: 0.55, side: THREE.DoubleSide });
  const matSide = new THREE.MeshStandardMaterial({ color: 0xaeb8c2, metalness: 0.35, roughness: 0.5, side: THREE.DoubleSide });
  const meshes = {};
  let cur = null;
  const show = (key) => {
    if (cur) cur.visible = false;
    if (!meshes[key]) {
      const src = sources.find((s) => s.key === key);
      const { top, side } = buildMesh(d, src.hm);
      const g = new THREE.Group();
      g.add(new THREE.Mesh(top, matTop), new THREE.Mesh(side, matSide));
      root.add(g);
      meshes[key] = g;
    }
    cur = meshes[key];
    cur.visible = true;
    host.querySelectorAll('[data-m]').forEach((b) => b.classList.toggle('on', b.dataset.m === key));
  };
  host.querySelector('.v3d-bar').addEventListener('click', (e) => { const b = e.target.closest('[data-m]'); if (b) show(b.dataset.m); });
  show(sources[0].key);

  let userMoved = false;
  controls.addEventListener('start', () => { userMoved = true; });
  const dir = new THREE.Vector3(0.45, 1.25, 1.1).normalize();
  const fitCam = () => {
    const vf = (camera.fov * Math.PI) / 180;
    const R = Math.hypot(d.W, d.H, d.t) / 2;
    const dist = (R / Math.sin(vf / 2)) * (camera.aspect < 1 ? 1.25 / camera.aspect : 1.05);
    camera.position.copy(dir).multiplyScalar(dist);
    controls.target.set(0, -d.t / 2, 0);
  };
  const resize = () => {
    const r = host.querySelector('.v3d').getBoundingClientRect();
    if (!r.width) return;
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / r.height;
    camera.updateProjectionMatrix();
    if (!userMoved) fitCam();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(host.querySelector('.v3d'));
  resize();
  let alive = true;
  const loopFn = () => {
    if (!alive) return;
    controls.update();
    renderer.render(scene, camera);
    requestAnimationFrame(loopFn);
  };
  loopFn();
  return () => {
    alive = false; ro.disconnect();
    Object.values(meshes).forEach((g) => g.traverse((o) => { if (o.geometry) o.geometry.dispose(); }));
    matTop.dispose(); matSide.dispose(); renderer.dispose();
  };
}
