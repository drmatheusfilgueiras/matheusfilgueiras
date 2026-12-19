import * as THREE from 'three';

export const SCULPT_BRUSHES = Object.freeze([
  { id: 'smooth', label: 'Suavizar' },
  { id: 'inflate', label: 'Inflar' },
  { id: 'deflate', label: 'Reduzir' },
  { id: 'pull', label: 'Puxar' },
  { id: 'push', label: 'Empurrar' },
  { id: 'flatten', label: 'Achatar' },
]);

export const MAX_SCULPT_VERTICES = 75000;

// A compact vertex-identity map allows independently triangulated STL surfaces
// to deform without opening cracks between their duplicate vertices.
export function buildSculptTopology(geometry) {
  const position = geometry.getAttribute('position');
  if (!position || !position.count || position.count > MAX_SCULPT_VERTICES) {
    throw new Error('A escultura aceita malhas com até 75 mil vértices. Simplifique o modelo antes de esculpir.');
  }
  const span = new THREE.Box3().setFromBufferAttribute(position).getSize(new THREE.Vector3()).length();
  const tolerance = Math.max(span * 1e-7, 1e-8);
  const unique = [];
  const keyToUnique = new Map();
  const indices = new Uint32Array(position.count);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    if (![x, y, z].every(Number.isFinite)) throw new Error('Coordenadas inválidas na malha.');
    const key = [x, y, z].map((value) => Math.round(value / tolerance)).join('|');
    let id = keyToUnique.get(key);
    if (id === undefined) {
      id = unique.length;
      keyToUnique.set(key, id);
      unique.push({ vertices: [], neighbors: new Set() });
    }
    indices[i] = id;
    unique[id].vertices.push(i);
  }
  const faces = geometry.getIndex();
  const count = faces?.count ?? position.count;
  for (let i = 0; i + 2 < count; i += 3) {
    const a = indices[faces ? faces.getX(i) : i];
    const b = indices[faces ? faces.getX(i + 1) : i + 1];
    const c = indices[faces ? faces.getX(i + 2) : i + 2];
    for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      if (p !== q) {
        unique[p].neighbors.add(q);
        unique[q].neighbors.add(p);
      }
    }
  }
  return { unique, indices };
}

export function applySculptDab(geometry, topology, options) {
  const { mode, center, normal, cameraDirection, radius, strength, step = 1 } = options;
  if (!SCULPT_BRUSHES.some((brush) => brush.id === mode)) throw new Error('Pincel desconhecido.');
  if (!(radius > 0) || !Number.isFinite(radius)) throw new Error('Defina um raio de pincel válido.');
  const power = THREE.MathUtils.clamp(Number(strength) || 0, 0, 1);
  if (!power) return 0;
  const position = geometry.getAttribute('position');
  const source = position.array.slice();
  const normalAttribute = geometry.getAttribute('normal');
  const axis = normal.clone().normalize();
  const towardsCamera = cameraDirection?.clone().normalize() || axis;
  const radiusSq = radius * radius;
  const vertices = topology.unique;
  const coords = vertices.map(({ vertices: group }) => {
    const i = group[0] * 3;
    return new THREE.Vector3(source[i], source[i + 1], source[i + 2]);
  });
  const changes = new Map();
  for (let id = 0; id < vertices.length; id++) {
    const current = coords[id];
    const distanceSquared = current.distanceToSquared(center);
    if (distanceSquared >= radiusSq) continue;
    const t = 1 - Math.sqrt(distanceSquared) / radius;
    const falloff = t * t * (3 - 2 * t);
    const weight = falloff * power * Math.min(Math.max(step, 0), 2);
    const offset = new THREE.Vector3();
    if (mode === 'smooth') {
      const neighbors = vertices[id].neighbors;
      if (!neighbors.size) continue;
      for (const neighbor of neighbors) offset.add(coords[neighbor]);
      offset.multiplyScalar(1 / neighbors.size).sub(current).multiplyScalar(Math.min(weight, 0.65));
    } else if (mode === 'flatten') {
      const distance = current.clone().sub(center).dot(axis);
      offset.copy(axis).multiplyScalar(-distance * Math.min(weight, 0.55));
    } else {
      const first = vertices[id].vertices[0];
      const vertexNormal = normalAttribute
        ? new THREE.Vector3().fromBufferAttribute(normalAttribute, first).normalize() : axis;
      const direction = (mode === 'pull' || mode === 'push') ? towardsCamera : vertexNormal;
      const sign = mode === 'push' || mode === 'deflate' ? -1 : 1;
      offset.copy(direction).multiplyScalar(sign * radius * weight * 0.09);
    }
    if (offset.lengthSq() > 1e-16) changes.set(id, offset);
  }
  for (const [id, offset] of changes) {
    for (const index of vertices[id].vertices) {
      const i = 3 * index;
      position.array[i] = source[i] + offset.x;
      position.array[i + 1] = source[i + 1] + offset.y;
      position.array[i + 2] = source[i + 2] + offset.z;
    }
  }
  if (changes.size) {
    position.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
  return changes.size;
}
