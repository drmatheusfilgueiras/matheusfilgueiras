import * as THREE from 'three';

// Lightweight, bounded mesh sampling for interactive inspection, not metrology.
// Do not report zero penetration as proof of collision-free geometry.
const MAX_TRIANGLES = 900000;
const MAX_VERTICES = 2700000;
const MAX_SAMPLES = 240;
const ANALYSIS_DIRECTION = new THREE.Vector3(0.763, 0.429, 0.486).normalize();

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
    throw Error('Malha muito densa para a análise interativa (limite: 900 mil triângulos por peça).');
  }
  mesh.updateWorldMatrix(true, false);
}

// In-memory triangle BVH: avoids 240 full-mesh raycasts on high-resolution dental STL files.
// Built from world-space triangles, so transforms and assembly positions are respected.
function buildRayIndex(mesh) {
  const count = faceCount(mesh);
  if (!count) throw Error('A peça não contém faces triangulares.');
  const coordinates = new Float32Array(count * 9);
  const centroids = new Float32Array(count * 3);
  const ids = new Uint32Array(count);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    ids[i] = i;
    triangleVertex(mesh, i, 0, a); triangleVertex(mesh, i, 1, b); triangleVertex(mesh, i, 2, c);
    const offset = i * 9;
    coordinates.set([a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z], offset);
    centroids.set([(a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3,
      (a.z + b.z + c.z) / 3], i * 3);
  }
  function build(start, end) {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    const cmn = [Infinity, Infinity, Infinity], cmx = [-Infinity, -Infinity, -Infinity];
    for (let k = start; k < end; k++) {
      const id = ids[k];
      for (let axis = 0; axis < 3; axis++) {
        const midpoint = centroids[id * 3 + axis];
        cmn[axis] = Math.min(cmn[axis], midpoint); cmx[axis] = Math.max(cmx[axis], midpoint);
        for (let corner = 0; corner < 3; corner++) {
          const value = coordinates[id * 9 + corner * 3 + axis];
          min[axis] = Math.min(min[axis], value);
          max[axis] = Math.max(max[axis], value);
        }
      }
    }
    const node = { min, max, start, end, left: null, right: null };
    if (end - start <= 12) return node;
    const spans = cmx.map((value, axis) => value - cmn[axis]);
    const axis = spans.indexOf(Math.max(...spans));
    const splitValue = (cmn[axis] + cmx[axis]) * .5;
    let lo = start, hi = end - 1;
    while (lo <= hi) {
      if (centroids[ids[lo] * 3 + axis] < splitValue) lo++;
      else { const old = ids[lo]; ids[lo] = ids[hi]; ids[hi] = old; hi--; }
    }
    const mid = lo > start && lo < end ? lo : Math.floor((start + end) / 2);
    node.left = build(start, mid);
    node.right = build(mid, end);
    return node;
  }
  return { coordinates, ids, root: build(0, count) };
}

function rayBox(node, origin, direction, near, far) {
  let low = near, high = far;
  for (let axis = 0; axis < 3; axis++) {
    const component = direction[axis];
    if (Math.abs(component) < 1e-14) {
      if (origin[axis] < node.min[axis] || origin[axis] > node.max[axis]) return false;
      continue;
    }
    let t1 = (node.min[axis] - origin[axis]) / component;
    let t2 = (node.max[axis] - origin[axis]) / component;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    low = Math.max(low, t1);
    high = Math.min(high, t2);
    if (high < low) return false;
  }
  return true;
}

function rayTriangle(data, id, origin, direction, near, far) {
  const k = id * 9;
  const ax = data[k], ay = data[k + 1], az = data[k + 2];
  const ex = data[k + 3] - ax, ey = data[k + 4] - ay, ez = data[k + 5] - az;
  const fx = data[k + 6] - ax, fy = data[k + 7] - ay, fz = data[k + 8] - az;
  const px = direction[1] * fz - direction[2] * fy;
  const py = direction[2] * fx - direction[0] * fz;
  const pz = direction[0] * fy - direction[1] * fx;
  const det = ex * px + ey * py + ez * pz;
  if (Math.abs(det) < 1e-12) return null;
  const inv = 1 / det;
  const tx = origin[0] - ax, ty = origin[1] - ay, tz = origin[2] - az;
  const u = (tx * px + ty * py + tz * pz) * inv;
  if (u < -1e-8 || u > 1 + 1e-8) return null;
  const qx = ty * ez - tz * ey, qy = tz * ex - tx * ez, qz = tx * ey - ty * ex;
  const v = (direction[0] * qx + direction[1] * qy + direction[2] * qz) * inv;
  if (v < -1e-8 || u + v > 1 + 1e-8) return null;
  const t = (fx * qx + fy * qy + fz * qz) * inv;
  return t >= near && t <= far ? t : null;
}

function rayIntersections(index, point, vector, near = 0, far = Infinity, firstOnly = false) {
  const origin = [point.x, point.y, point.z];
  const direction = [vector.x, vector.y, vector.z];
  const stack = [index.root];
  const hits = [];
  let limit = far, closest = null;
  while (stack.length) {
    const node = stack.pop();
    if (!rayBox(node, origin, direction, near, limit)) continue;
    if (node.left) { stack.push(node.left, node.right); continue; }
    for (let k = node.start; k < node.end; k++) {
      const t = rayTriangle(index.coordinates, index.ids[k], origin, direction, near, limit);
      if (t == null) continue;
      if (firstOnly) { limit = t; closest = t; }
      else hits.push(t);
    }
  }
  return firstOnly ? closest : hits.sort((a, b) => a - b);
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
  for (const distance of hits) {
    if (distance - previous > tolerance) {
      count++;
      previous = distance;
    }
  }
  return count;
}

function insideMesh(point, index, epsilon) {
  // Ray parity requires a closed manifold; shared-edge hits are deduplicated.
  const origin = point.clone().addScaledVector(ANALYSIS_DIRECTION, epsilon);
  return deduplicatedHits(rayIntersections(index, origin, ANALYSIS_DIRECTION), epsilon * 3) % 2 === 1;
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
  const bvhA = buildRayIndex(meshA);
  const bvhB = buildRayIndex(meshB);
  const hits = [];
  let tested = 0;
  for (const [source, targetIndex] of [[meshA, bvhB], [meshB, bvhA]]) {
    for (const point of samples(source)) {
      if (!common.containsPoint(point)) continue;
      tested++;
      if (insideMesh(point, targetIndex, epsilon)) hits.push(point);
    }
  }
  // Mark sampled regions likely inside the opposing mesh, without changing either one.
  return { count: hits.length, tested, points: hits, boundsOverlap: true };
}

function thicknessAt(point, normal, index, boundsSize) {
  const epsilon = Math.max(boundsSize * 1e-6, 1e-7);
  for (const sign of [1, -1]) {
    const inward = normal.clone().multiplyScalar(-sign);
    const origin = point.clone().addScaledVector(inward, epsilon * 5);
    const closest = rayIntersections(index, origin, inward, epsilon * 10, boundsSize * 2, true);
    if (closest != null) return closest + epsilon * 5;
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
    if (normal.lengthSq() > 1e-8) out.push({ point, normal: normal.clone() });
  }
  return out;
}

export function analyzeThickness(mesh) {
  meshReady(mesh);
  const bounds = new THREE.Box3().setFromObject(mesh);
  const size = bounds.getSize(new THREE.Vector3()).length();
  if (!size) throw Error('A geometria não possui dimensões válidas.');
  const index = buildRayIndex(mesh);
  const readings = [];
  for (const { point, normal } of surfaceSamples(mesh, MAX_SAMPLES)) {
    const value = thicknessAt(point, normal, index, size);
    if (Number.isFinite(value) && value > 0 && value < size * 2) readings.push({ point, value });
  }
  if (readings.length < 5) throw Error('Não foi possível estimar a espessura. Use uma malha fechada, com normais consistentes.');
  const values = readings.map(({ value }) => value).sort((a, b) => a - b);
  const lower = values[Math.floor(values.length * .05)];
  const upper = values[Math.floor(values.length * .95)];
  const spread = Math.max(upper - lower, 1e-9);
  function buildNearestTree(entries, depth = 0) {
    if (!entries.length) return null;
    const axis = depth % 3;
    const ordered = entries.slice().sort((a, b) => a.point.getComponent(axis) - b.point.getComponent(axis));
    const middle = Math.floor(ordered.length / 2);
    return { sample: ordered[middle], axis,
      left: buildNearestTree(ordered.slice(0, middle), depth + 1),
      right: buildNearestTree(ordered.slice(middle + 1), depth + 1) };
  }
  function nearest(tree, point, best) {
    if (!tree) return;
    const dist = point.distanceToSquared(tree.sample.point);
    if (dist < best.distance) { best.distance = dist; best.value = tree.sample.value; }
    const delta = point.getComponent(tree.axis) - tree.sample.point.getComponent(tree.axis);
    const nearSide = delta < 0 ? tree.left : tree.right;
    const farSide = delta < 0 ? tree.right : tree.left;
    nearest(nearSide, point, best);
    if (delta * delta < best.distance) nearest(farSide, point, best);
  }
  const nearestTree = buildNearestTree(readings);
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
    const nearestValue = { distance: Infinity, value: readings[0].value };
    nearest(nearestTree, world, nearestValue);
    const ratio = THREE.MathUtils.clamp((nearestValue.value - lower) / spread, 0, 1);
    if (ratio < 1 / 3) tint.copy(blue).lerp(cyan, ratio * 3);
    else if (ratio < 2 / 3) tint.copy(cyan).lerp(yellow, ratio * 3 - 1);
    else tint.copy(yellow).lerp(red, ratio * 3 - 2);
    color[i * 3] = tint.r; color[i * 3 + 1] = tint.g; color[i * 3 + 2] = tint.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  return { geometry, min: lower, max: upper, readings: readings.length, total: Math.min(faceCount(mesh), MAX_SAMPLES), approximation: true };
}
