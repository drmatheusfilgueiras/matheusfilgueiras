import * as THREE from 'three';

// Clinical scans may have holes, duplicate faces and non-manifold topology.
// Only accept bounded, closed, oriented triangle meshes for solid CSG.
export const BOOLEAN_OPERATIONS = Object.freeze([
  { id: 'difference', label: 'Diferença (A − B)' },
  { id: 'union', label: 'União (A + B)' },
  { id: 'intersection', label: 'Interseção (A ∩ B)' },
]);
export const MAX_BOOLEAN_TRIANGLES = 80000;
export const MAX_BOOLEAN_RESULT_TRIANGLES = 320000;

export function validateSolidGeometry(geometry, maxTriangles = MAX_BOOLEAN_TRIANGLES) {
  const position = geometry?.getAttribute('position');
  const indices = geometry?.index;
  const count = indices ? indices.count : position?.count || 0;
  const triangles = count / 3;
  if (!position || count < 12 || !Number.isInteger(triangles)) {
    throw new Error('A peça precisa ser uma malha triangular fechada.');
  }
  if (triangles > maxTriangles) {
    throw new Error('A peça excede ' + maxTriangles.toLocaleString('pt-BR') +
      ' triângulos. Simplifique a malha antes desta operação.');
  }
  const box = new THREE.Box3().setFromBufferAttribute(position);
  const span = box.getSize(new THREE.Vector3()).length();
  if (!Number.isFinite(span) || span <= 0) throw new Error('A peça contém coordenadas inválidas.');
  const tolerance = Math.max(span * 1e-7, 1e-8);
  const keys = new Map();
  const vertexKey = (i) => {
    if (keys.has(i)) return keys.get(i);
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    if (![x, y, z].every(Number.isFinite)) throw new Error('A peça contém coordenadas inválidas.');
    const key = [x, y, z].map((v) => Math.round(v / tolerance)).join(',');
    keys.set(i, key);
    return key;
  };
  const edges = new Map();
  let invalidFaces = 0;
  for (let i = 0; i < count; i += 3) {
    const v = [0, 1, 2].map((j) => vertexKey(indices ? indices.getX(i + j) : i + j));
    if (new Set(v).size !== 3) { invalidFaces++; continue; }
    for (let j = 0; j < 3; j++) {
      const first = v[j], second = v[(j + 1) % 3];
      const key = first < second ? first + '|' + second : second + '|' + first;
      const sign = first < second ? 1 : -1;
      const edge = edges.get(key) || { count: 0, winding: 0 };
      edge.count++;
      edge.winding += sign;
      edges.set(key, edge);
    }
  }
  let brokenEdges = 0;
  for (const edge of edges.values()) if (edge.count !== 2 || edge.winding !== 0) brokenEdges++;
  if (invalidFaces || brokenEdges) {
    throw new Error('A malha possui ' + (invalidFaces + brokenEdges) +
      ' inconsistências de topologia (bordas abertas, faces degeneradas ou orientação). ' +
      'Corrija a malha antes de aplicar uma operação booleana.');
  }
  return { triangles, edges: edges.size };
}

export function prepareSolidMesh(object) {
  if (!object?.isMesh || !object.geometry) throw new Error('Escolha uma peça 3D válida.');
  object.updateWorldMatrix(true, false);
  const source = object.geometry;
  const position = source.getAttribute('position');
  const idx = source.getIndex();
  const count = idx?.count ?? position?.count ?? 0;
  if (!position || !count || count % 3) throw new Error('A peça não possui triângulos válidos.');
  if (count / 3 > MAX_BOOLEAN_TRIANGLES) {
    throw new Error('A peça excede o limite de ' + MAX_BOOLEAN_TRIANGLES.toLocaleString('pt-BR') + ' triângulos.');
  }
  // Flatten attributes to independent, world-space triangles: works for
  // imported STL, OBJ, PLY, STEP and rotated/scaled primitive pieces alike.
  const flat = new Float32Array(count * 3);
  const temp = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    temp.fromBufferAttribute(position, idx ? idx.getX(i) : i).applyMatrix4(object.matrixWorld);
    flat.set([temp.x, temp.y, temp.z], i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(flat, 3));
  validateSolidGeometry(geometry);
  geometry.computeVertexNormals();
  return geometry;
}

export async function computeBooleanGeometry(objectA, objectB, operation, useRobustClipping = false) {
  const actions = ['union', 'difference', 'intersection'];
  if (!actions.includes(operation)) throw new Error('Operação booleana desconhecida.');
  if (objectA === objectB) throw new Error('Escolha duas peças diferentes.');
  const geometryA = prepareSolidMesh(objectA);
  let geometryB;
  try {
    geometryB = prepareSolidMesh(objectB);
    // Lazy loaded to keep the basic viewer lightweight.
    const { Brush, Evaluator, ADDITION, SUBTRACTION, INTERSECTION } = await import('three-bvh-csg');
    const brushA = new Brush(geometryA, new THREE.MeshStandardMaterial());
    const brushB = new Brush(geometryB, new THREE.MeshStandardMaterial());
    brushA.updateMatrixWorld(true);
    brushB.updateMatrixWorld(true);
    const evaluator = new Evaluator();
    evaluator.attributes = ['position', 'normal'];
    evaluator.useGroups = false;
    evaluator.useCDTClipping = useRobustClipping;
    const op = { union: ADDITION, difference: SUBTRACTION, intersection: INTERSECTION }[operation];
    const mesh = evaluator.evaluate(brushA, brushB, op);
    const result = mesh.geometry;
    if (!result) throw new Error('Não foi possível construir a malha resultante.');
    // CSG can retain an oversized backing buffer with a limited drawRange,
    // which breaks subsequent STL/PLY exports. Copy only rendered triangles.
    const source = result.getAttribute('position');
    const index = result.getIndex();
    const start = Math.max(0, result.drawRange.start || 0);
    const limit = Math.min(index?.count ?? source?.count ?? 0,
      start + (Number.isFinite(result.drawRange.count) ? result.drawRange.count : Infinity));
    const count = Math.floor((limit - start) / 3) * 3;
    if (!source || count < 3) {
      result.dispose();
      throw new Error('A operação resultou em uma geometria vazia. Verifique a sobreposição.');
    }
    if (count / 3 > MAX_BOOLEAN_RESULT_TRIANGLES) {
      result.dispose();
      throw new Error('Resultado muito complexo; simplifique os modelos antes de continuar.');
    }
    const flat = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const vertex = index ? index.getX(start + i) : start + i;
      flat[3 * i] = source.getX(vertex);
      flat[3 * i + 1] = source.getY(vertex);
      flat[3 * i + 2] = source.getZ(vertex);
    }
    const finalGeometry = new THREE.BufferGeometry();
    finalGeometry.setAttribute('position', new THREE.BufferAttribute(flat, 3));
    try {
      // CSG split edges can contain T-junctions even when the rendered solid
      // is valid. This simple edge-pair test is conservative and may flag
      // false positives after trimming. Do not silently discard the result:
      // report the concern in the preview so it can be inspected or rejected.
      try {
        validateSolidGeometry(finalGeometry, MAX_BOOLEAN_RESULT_TRIANGLES);
      } catch (error) {
        finalGeometry.userData.csgWarning = 'O resultado exige revisão da malha antes de imprimir: ' + error.message;
      }
      finalGeometry.computeVertexNormals();
      finalGeometry.computeBoundingBox();
    } catch (error) {
      finalGeometry.dispose();
      throw error;
    } finally {
      result.dispose();
    }
    return finalGeometry;
  } finally {
    geometryA.dispose();
    geometryB?.dispose();
  }
}
