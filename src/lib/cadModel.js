import * as THREE from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';

export const SUPPORTED_CAD_EXTENSIONS = ['stl', 'obj', 'ply', 'step', 'stp'];
export const MAX_CAD_FILE_BYTES = 80 * 1024 * 1024;

export function cadExtension(name) {
  return String(name || '').split('.').pop().toLowerCase();
}

export function validateCadFile(file) {
  if (!file || !SUPPORTED_CAD_EXTENSIONS.includes(cadExtension(file.name))) {
    throw new Error('Formato não aceito. Selecione um arquivo STL, OBJ, PLY, STEP ou STP.');
  }
  if (file.size === 0) throw new Error('O arquivo selecionado está vazio.');
  if (file.size > MAX_CAD_FILE_BYTES) {
    throw new Error('O arquivo excede o limite de 80 MB. Divida ou simplifique o modelo.');
  }
  return cadExtension(file.name);
}

const defaultMaterial = () => new THREE.MeshStandardMaterial({
  color: 0x91b9e6,
  metalness: 0.15,
  roughness: 0.54,
  side: THREE.DoubleSide,
});

function flatNumbers(array) {
  if (!Array.isArray(array)) return array || [];
  return Array.isArray(array[0]) ? array.flat() : array;
}

function safeName(name, fallback) {
  return typeof name === 'string' && name.trim() ? name.trim().slice(0, 140) : fallback;
}

function cadColor(value) {
  if (!Array.isArray(value) || value.length < 3 || !value.every((v) => Number.isFinite(Number(v)))) {
    return null;
  }
  const scale = value.some((v) => Number(v) > 1) ? 255 : 1;
  return new THREE.Color(Number(value[0]) / scale, Number(value[1]) / scale, Number(value[2]) / scale);
}

export function createStlModel(buffer, name) {
  const geometry = new STLLoader().parse(buffer);
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
  const model = new THREE.Group();
  model.add(new THREE.Mesh(geometry, defaultMaterial()));
  model.children[0].name = safeName(name, 'Malha STL');
  return model;
}

export function createObjModel(text) {
  const model = new OBJLoader().parse(text);
  model.traverse((object) => {
    if (!object.isMesh) return;
    if (!object.geometry.getAttribute('normal')) object.geometry.computeVertexNormals();
    const original = Array.isArray(object.material) ? object.material[0] : object.material;
    const color = original?.color || new THREE.Color(0x91b9e6);
    object.material = new THREE.MeshStandardMaterial({
      color, side: THREE.DoubleSide, metalness: 0.08, roughness: 0.66,
    });
  });
  return model;
}

export function createPlyModel(buffer, name) {
  // PLYLoader also parses point clouds as positions; require explicit faces here
  // because the CAD engine and its analysis tools operate on triangle meshes.
  const header = new TextDecoder('ascii').decode(buffer.slice(0, Math.min(buffer.byteLength, 65536)));
  const headerEnd = header.indexOf('end_header');
  const headerText = headerEnd >= 0 ? header.slice(0, headerEnd) : '';
  if (!/^ply\\s*$/m.test(headerText) || !/^element\\s+face\\s+[1-9]\\d*\\s*$/m.test(headerText)) {
    throw new Error('O PLY não contém uma malha triangular. Arquivos PLY somente de pontos ainda não são suportados.');
  }
  // PLYLoader supports ASCII and binary little/big-endian PLY meshes.
  const geometry = new PLYLoader().parse(buffer);
  const position = geometry.getAttribute('position');
  if (!position || position.count < 3 || (geometry.index?.count ?? position.count) < 3) {
    geometry.dispose();
    throw new Error('O PLY não contém uma malha triangular. Arquivos PLY somente de pontos ainda não são suportados.');
  }
  const triangles = (geometry.index?.count ?? position.count) / 3;
  if (!Number.isInteger(triangles)) {
    geometry.dispose();
    throw new Error('O PLY não contém faces triangulares válidas.');
  }
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
  const model = new THREE.Group();
  const hasVertexColor = !!geometry.getAttribute('color');
  const material = new THREE.MeshStandardMaterial({
    color: hasVertexColor ? 0xffffff : 0x91b9e6,
    vertexColors: hasVertexColor,
    metalness: 0.08,
    roughness: 0.67,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = safeName(name, 'Malha PLY');
  model.add(mesh);
  return model;
}

export function createStepModel(result) {
  if (!result?.success || !Array.isArray(result.meshes)) throw new Error('STEP sem malhas válidas.');
  const model = new THREE.Group();
  const visited = new Set();

  function appendMesh(parent, index) {
    const source = result.meshes[index];
    if (!source) return;
    const positions = flatNumbers(source.attributes?.position?.array);
    const triangles = flatNumbers(source.index?.array);
    if (!positions || positions.length < 9) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    if (triangles?.length) geometry.setIndex(new THREE.Uint32BufferAttribute(triangles, 1));

    const normals = flatNumbers(source.attributes?.normal?.array);
    if (normals?.length === positions.length) {
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    } else geometry.computeVertexNormals();

    const base = cadColor(source.color) || new THREE.Color(0x91b9e6);
    const materials = [new THREE.MeshStandardMaterial({
      color: base, roughness: 0.52, metalness: 0.12, side: THREE.DoubleSide,
    })];

    // Preserve CAD face colors when they are supplied by the STEP file.
    const faceCount = geometry.index ? geometry.index.count / 3 : positions.length / 9;
    for (const face of source.brep_faces || []) {
      if (!Number.isInteger(face.first) || !Number.isInteger(face.last)) continue;
      if (face.first < 0 || face.last < face.first || face.last >= faceCount) continue;
      const custom = cadColor(face.color);
      let materialIndex = 0;
      if (custom) {
        materialIndex = materials.length;
        materials.push(new THREE.MeshStandardMaterial({
          color: custom, roughness: 0.52, metalness: 0.12, side: THREE.DoubleSide,
        }));
      }
      geometry.addGroup(face.first * 3, (face.last - face.first + 1) * 3, materialIndex);
    }
    const mesh = new THREE.Mesh(geometry, materials.length > 1 ? materials : materials[0]);
    mesh.name = safeName(source.name, 'Peça ' + (index + 1));
    mesh.userData.stepMeshIndex = index;
    parent.add(mesh);
    visited.add(index);
  }

  function appendNode(parent, node, depth = 0) {
    if (!node || depth > 50) return;
    const group = new THREE.Group();
    group.name = safeName(node.name, 'Conjunto');
    parent.add(group);
    for (const index of node.meshes || []) if (Number.isInteger(index)) appendMesh(group, index);
    for (const child of node.children || []) appendNode(group, child, depth + 1);
  }

  if (result.root) appendNode(model, result.root);
  // Some exporters omit the root hierarchy; still show all generated solids.
  for (let i = 0; i < result.meshes.length; i += 1) {
    if (!visited.has(i)) appendMesh(model, i);
  }
  return model;
}

export function createExampleModel() {
  const model = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({
    color: 0x8db5dc, roughness: 0.43, metalness: 0.3, side: THREE.DoubleSide,
  });
  const base = new THREE.Mesh(new THREE.BoxGeometry(74, 52, 8), material.clone());
  base.name = 'Base';
  base.position.z = 4;
  model.add(base);

  const support = new THREE.Mesh(new THREE.BoxGeometry(16, 40, 48), material.clone());
  support.name = 'Suporte vertical';
  support.position.set(-25, 0, 28);
  model.add(support);

  const ring = new THREE.Mesh(new THREE.TorusGeometry(14, 5, 16, 60), material.clone());
  ring.name = 'Anel';
  ring.rotation.y = Math.PI / 2;
  ring.position.set(-17, 0, 39);
  model.add(ring);

  for (const x of [-23, 23]) {
    for (const y of [-17, 17]) {
      const screw = new THREE.Mesh(
        new THREE.CylinderGeometry(3.7, 3.7, 1.4, 20),
        new THREE.MeshStandardMaterial({ color: 0x405977, metalness: 0.65, roughness: 0.3 }),
      );
      screw.rotation.x = Math.PI / 2;
      screw.position.set(x, y, 8.7);
      screw.name = 'Fixação';
      model.add(screw);
    }
  }
  return model;
}
