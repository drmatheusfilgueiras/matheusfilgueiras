import * as THREE from 'three';

export const PRIMITIVE_TYPES = Object.freeze([
  { id: 'box', label: 'Cubo' },
  { id: 'sphere', label: 'Esfera' },
  { id: 'cylinder', label: 'Cilindro' },
  { id: 'cone', label: 'Cone' },
]);

export function createPrimitive(type, size = 20) {
  const dimension = Number(size);
  if (!Number.isFinite(dimension) || dimension <= 0 || dimension > 100000) {
    throw new Error('Informe um tamanho maior que zero e até 100.000 unidades.');
  }
  let geometry;
  switch (type) {
    case 'box': geometry = new THREE.BoxGeometry(dimension, dimension, dimension); break;
    case 'sphere': geometry = new THREE.SphereGeometry(dimension / 2, 48, 32); break;
    case 'cylinder': geometry = new THREE.CylinderGeometry(dimension / 2, dimension / 2, dimension, 48); break;
    case 'cone': geometry = new THREE.ConeGeometry(dimension / 2, dimension, 48); break;
    default: throw new Error('Forma básica não reconhecida.');
  }
  const label = PRIMITIVE_TYPES.find((entry) => entry.id === type).label;
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    color: 0x9dbfdd, roughness: 0.6, metalness: 0.04, side: THREE.DoubleSide,
  }));
  mesh.name = label;
  // Our CAD workspace uses Z as the vertical axis.
  if (type === 'cylinder' || type === 'cone') mesh.rotation.x = Math.PI / 2;
  group.add(mesh);
  return { group, name: label };
}

// Collect only user-visible, non-deleted meshes. Work with their world
// matrices so a shared dental coordinate system is never recentered.
export function collectExportMeshes(parts, layers, partIds = []) {
  const selected = new Set(partIds.map(String));
  const root = new THREE.Group();
  for (const part of parts) {
    if (part.deleted || !part.object.visible || (selected.size && !selected.has(part.id))) continue;
    const layer = layers.find((item) => item.id === part.layerId);
    if (!layer || layer.deleted || !layer.visible || !layer.group.visible) continue;
    const source = part.object;
    source.updateWorldMatrix(true, false);
    const mesh = source.clone(false);
    mesh.geometry = source.geometry;
    mesh.material = source.material;
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(source.matrixWorld);
    root.add(mesh);
  }
  root.updateMatrixWorld(true);
  if (!root.children.length) throw new Error('Não há peças visíveis para exportar.');
  return root;
}

export async function exportCadMeshes(root, format) {
  if (format === 'stl') {
    const { STLExporter } = await import('three/addons/exporters/STLExporter.js');
    const data = new STLExporter().parse(root, { binary: true });
    const payload = data instanceof DataView
      ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
      : data;
    return new Blob([payload], { type: 'model/stl' });
  }
  if (format === 'ply') {
    const { PLYExporter } = await import('three/addons/exporters/PLYExporter.js');
    const result = await new Promise((resolve, reject) => {
      try {
        new PLYExporter().parse(root, (data) => resolve(data), { binary: true });
      } catch (error) { reject(error); }
    });
    return new Blob([result], { type: 'application/octet-stream' });
  }
  throw new Error('Formato de exportação não reconhecido.');
}
