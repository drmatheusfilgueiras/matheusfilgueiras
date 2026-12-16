import * as THREE from 'three';

// Lightweight, bounded mesh sampling for interactive inspection, not metrology.
// Do not report zero penetration as proof of collision-free geometry.
const MAX_TRIANGLES = 120000;
const MAX_VERTICES = 150000;
const MAX_SAMPLES = 180;
const ANALYSIS_DIRECTION = new THREE.Vector3(0.763, 0.429, 0.486).normalize();
const _vertex = new THREE.Vector3();
const _normal = new THREE.Vector3();

function faceCount(mesh) {
  const g = mesh.geometry;
  return Math.floor((g.index?.count ?? g.attributes.position?.count ?? 0) / 3);
}

function triangleVertex(mesh, faceIndex, corner, target) {
  const g = mesh.geometry;
  const index = g.index ? g.index.getX(faceIndex * 3 + corner) : faceIndex * 3 + corner;
  return target.fromBufferAttribute(g.attributes.position, index).applyMatrix4(mesh.matrixWorld);
}

function meshReady(mesh) {
  if (!mesh?.isMesh || !mesh.geometry?.attributes?.position) throw Error('Selecione uma malha 3D válida.');
  if (faceCount(mesh) > MAX_TRIANGLES || mesh.geometry.attributes.position.count > MAX_VERTICES) {
    throw Error('Malha muito densa para análise interativa. Simplifique o modelo antes de analisar (limite: 120 mil triângulos).');
  }
  mesh.updateWorldMatrix(true, false);
}

function samples(mesh, limit = MAX_SAMPLES) {
  const count = faceCount(mesh);
  const sampleCount = Math.min(count, limit);
  const points = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let k = 0; k < sampleCount; k++) {
    const i = Math.min(count - 1, Math.floor((k + .5) * count / sampleCount));
    triangleVertex(mesh, i, 0, a);
    triangleVertex(mesh, i, 1, b);
    triangleVertex(mesh, i, 2, c);
    points.push(a.clone().add(b).add(c).multiplyScalar(1 / 3));
  }
  return points;
}

function deduplicatedHits(hits, tolerance) {
  let count = 0;
  let previous = -Infinity;
  for (const hit of hits) {
    if (hit.distance - previous > tolerance) {
      count++;
      previous = hit.distance;
    }
  }
  return count;
}

function insideMesh(point, mesh, raycaster, epsilon) {
  // Odd-even ray parity assumes a closed, non-self-intersecting surface.
  raycaster.set(point.clone().addScaledVector(ANALYSIS_DIRECTION, epsilon), ANALYSIS_DIRECTION);
  raycaster.near = 0;
  raycaster.far = Infinity;
  return deduplicatedHits(raycaster.intersectObject(mesh, false), epsilon * 3) % 2 === 1;
}

export function detectInterference(meshA, meshB) {
  meshReady(meshA);
  meshReady(meshB);
  if (meshA === meshB) throw Error('Escolha duas peças diferentes.');
  const aBounds = new THREE.Box3().setFromObject(meshA);
  const bBounds = new THREE.Box3().setFromObject(meshB);
  const common = aBounds.clone().intersect(bBounds);
  if (common.isEmpty()) return { count: 0, tested: 0, points: [], boundsOverlap: false };
  const extent = common.getSize(new THREE.Vector3()).length();
  const epsilon = Math.max(extent * 1e-6, 1e-7);
  const raycaster = new THREE.Raycaster();
  const hits = [];
  let tested = 0;
  for (const [source, target] of [[meshA, meshB], [meshB, meshA]]) {
    for (const point of samples(source)) {
      if (!common.containsPoint(point)) continue;
      tested++;
      if (insideMesh(point, target, raycaster, epsilon)) hits.push(point);
    }
  }
  // Mark sampled regions likely inside the opposing mesh, without changing either one.
  return { count: hits.length, tested, points: hits, boundsOverlap: true };
}

function thicknessAt(point, normal, mesh, boundsSize, raycaster) {
  const epsilon = Math.max(boundsSize * 1e-6, 1e-7);
  // Start just inside the surface, excluding the same triangle.
  for (const sign of [1, -1]) {
    const inward = normal.clone().multiplyScalar(-sign);
    raycaster.set(point.clone().addScaledVector(inward, epsilon * 5), inward);
    raycaster.near = epsilon * 10;
    raycaster.far = boundsSize * 2;
    const hits = raycaster.intersectObject(mesh, false);
    if (hits.length) return hits[0].distance + epsilon * 5;
  }
  return null;
}

function surfaceSamples(mesh, limit) {
  const count = faceCount(mesh);
  const amount = Math.min(count, limit);
  const out = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const edge1 = new THREE.Vector3(), edge2 = new THREE.Vector3();
  for (let k = 0; k < amount; k++) {
    const i = Math.min(count - 1, Math.floor((k + .5) * count / amount));
    triangleVertex(mesh, i, 0, a); triangleVertex(mesh, i, 1, b); triangleVertex(mesh, i, 2, c);
    const point = a.clone().add(b).add(c).multiplyScalar(1 / 3);
    const normal = edge1.subVectors(b, a).cross(edge2.subVectors(c, a)).normalize();
    if (normal.lengthSq() > 1e-8) out.push({ point, normal });
  }
  return out;
}

export function analyzeThickness(mesh) {
  meshReady(mesh);
  const bounds = new THREE.Box3().setFromObject(mesh);
  const size = bounds.getSize(new THREE.Vector3()).length();
  if (!size) throw Error('A geometria não possui dimensões válidas.');
  const raycaster = new THREE.Raycaster();
  const readings = [];
  for (const { point, normal } of surfaceSamples(mesh, MAX_SAMPLES)) {
    const value = thicknessAt(point, normal, mesh, size, raycaster);
    if (Number.isFinite(value) && value > 0 && value < size * 2) readings.push({ point, value });
  }
  if (readings.length < 5) throw Error('Não foi possível estimar a espessura. Use uma malha fechada, com normais consistentes.');
  const values = readings.map(({ value }) => value).sort((a, b) => a - b);
  const lower = values[Math.floor(values.length * .05)];
  const upper = values[Math.floor(values.length * .95)];
  const spread = Math.max(upper - lower, 1e-9);
  const source = mesh.geometry;
  // Preserve original geometry. Indexed vertex colors interpolate the sample map.
  const geometry = source.clone();
  const position = geometry.attributes.position;
  const color = new Float32Array(position.count * 3);
  const blue = new THREE.Color('#2563eb');
  const cyan = new THREE.Color('#22d3ee');
  const yellow = new THREE.Color('#facc15');
  const red = new THREE.Color('#ef4444');
  const tint = new THREE.Color();
  const world = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    world.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
    let best = Infinity;
    let nearest = readings[0].value;
    for (const sample of readings) {
      const dist = world.distanceToSquared(sample.point);
      if (dist < best) { best = dist; nearest = sample.value; }
    }
    const ratio = THREE.MathUtils.clamp((nearest - lower) / spread, 0, 1);
    if (ratio < 1 / 3) tint.copy(blue).lerp(cyan, ratio * 3);
    else if (ratio < 2 / 3) tint.copy(cyan).lerp(yellow, ratio * 3 - 1);
    else tint.copy(yellow).lerp(red, ratio * 3 - 2);
    color[i * 3] = tint.r; color[i * 3 + 1] = tint.g; color[i * 3 + 2] = tint.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  return { geometry, min: lower, max: upper, readings: readings.length, total: Math.min(faceCount(mesh), MAX_SAMPLES), approximation: true };
}
