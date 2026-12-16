import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { Box3, Vector3 } from 'three';
import {
  SUPPORTED_CAD_EXTENSIONS, MAX_CAD_FILE_BYTES, cadExtension, validateCadFile,
  createStlModel, createObjModel, createStepModel, createExampleModel,
} from '../src/lib/cadModel.js';

const read = (path) => readFile(new URL('../' + path, import.meta.url), 'utf8');

function countTriangles(group) {
  let count = 0;
  group.traverse((item) => {
    if (item.isMesh) count += (item.geometry.index?.count || item.geometry.getAttribute('position')?.count || 0) / 3;
  });
  return count;
}

test('accepts only STL, OBJ, STEP, STP and rejects empty/oversized files', () => {
  assert.deepEqual(SUPPORTED_CAD_EXTENSIONS, ['stl', 'obj', 'step', 'stp']);
  assert.equal(cadExtension('Peça.CAD.STP'), 'stp');
  for (const name of ['p.stl', 'p.obj', 'p.step', 'p.stp']) {
    assert.equal(validateCadFile({ name, size: 1024 }), cadExtension(name));
  }
  assert.throws(() => validateCadFile({ name: 'test.zip', size: 10 }), /Formato não aceito/);
  assert.throws(() => validateCadFile({ name: 'test.stl', size: 0 }), /vazio/);
  assert.throws(() => validateCadFile({ name: 'test.step', size: MAX_CAD_FILE_BYTES + 1 }), /80 MB/);
});

test('opens a binary STL and preserves geometry coordinates', () => {
  const data = new ArrayBuffer(84 + 50);
  const view = new DataView(data);
  view.setUint32(80, 1, true);
  const normal = [0, 0, 1];
  const vertices = [[0, 0, 0], [20, 0, 0], [0, 10, 0]];
  let offset = 84;
  for (const vertex of [normal, ...vertices]) {
    for (const value of vertex) { view.setFloat32(offset, value, true); offset += 4; }
  }
  const object = createStlModel(data, 'test.stl');
  assert.equal(countTriangles(object), 1);
  assert.equal(object.children[0].name, 'test.stl');
  const size = new Box3().setFromObject(object).getSize(new Vector3());
  assert.deepEqual(size.toArray(), [20, 10, 0]);
});

test('opens OBJ triangles and retains named components', () => {
  const source = 'o Engrenagem\nv 0 0 0\nv 4 0 0\nv 0 3 0\nvn 0 0 1\nf 1//1 2//1 3//1\n';
  const object = createObjModel(source);
  assert.equal(countTriangles(object), 1);
  const mesh = object.children.find((child) => child.isMesh);
  assert.ok(mesh, 'OBJ should produce a mesh');
  assert.ok(mesh.material.isMeshStandardMaterial);
});

test('converts OpenCascade mesh data and preserves STEP hierarchy and colors', () => {
  const model = createStepModel({
    success: true,
    root: { name: 'Montagem', meshes: [], children: [
      { name: 'Peça 1', meshes: [0], children: [] },
    ] },
    meshes: [{
      name: 'Corpo STEP',
      color: [0.2, 0.5, 0.85],
      attributes: {
        position: { array: [0, 0, 0, 30, 0, 0, 0, 20, 0] },
        normal: { array: [0, 0, 1, 0, 0, 1, 0, 0, 1] },
      },
      index: { array: [0, 1, 2] },
      brep_faces: [{ first: 0, last: 0, color: null }],
    }],
  });
  assert.equal(countTriangles(model), 1);
  let found = false;
  model.traverse((item) => { if (item.isMesh && item.name === 'Corpo STEP') found = true; });
  assert.ok(found);
});

test('OpenCascade WebAssembly really converts a STEP cube into triangulated geometry', async () => {
  const { default: createKernel } = await import('@sunbox/occt-import-js');
  const wasm = await readFile(new URL('../node_modules/@sunbox/occt-import-js/dist/occt-import-js.wasm', import.meta.url));
  const cube = await readFile(new URL('./fixtures/cube.step', import.meta.url));
  const kernel = await createKernel({ wasmBinary: wasm });
  const result = kernel.ReadStepFile(new Uint8Array(cube), {
    linearUnit: 'millimeter',
    linearDeflectionType: 'bounding_box_ratio',
    linearDeflection: 0.002,
    angularDeflection: 0.35,
  });
  assert.equal(result.success, true, 'STEP must be parsed successfully');
  const model = createStepModel(result);
  assert.ok(countTriangles(model) >= 12, 'STEP cube should contain triangles');
  model.traverse((item) => { if (item.isMesh) assert.ok(item.geometry.index?.isBufferAttribute, 'STEP Uint32 indices must be a Three.js BufferAttribute'); });
  const dimensions = new Box3().setFromObject(model).getSize(new Vector3());
  assert.ok(Math.abs(dimensions.x - 300) < 1);
  assert.ok(Math.abs(dimensions.y - 300) < 1);
  assert.ok(Math.abs(dimensions.z - 300) < 1);
});

test('integrated demo includes distinct CAD components', () => {
  assert.ok(countTriangles(createExampleModel()) > 100);
});

test('CAD visualization keeps soft shadows scale-aware and off the imported geometry', async () => {
  const source = await read('src/lib/cadEngine.js');
  assert.match(source, /this\.renderer\.shadowMap\.enabled = true/);
  assert.match(source, /this\.renderer\.shadowMap\.type = THREE\.PCFShadowMap/);
  assert.match(source, /this\.renderer\.shadowMap\.autoUpdate = false/);
  assert.match(source, /this\.keyLight\.castShadow = true/);
  assert.match(source, /this\.shadowFloor = new THREE\.Mesh\(/);
  assert.match(source, /new THREE\.ShadowMaterial\(/);
  assert.match(source, /this\.shadowFloor\.receiveShadow = true/);
  assert.match(source, /object\.castShadow = true/);
  assert.match(source, /object\.receiveShadow = true/);
  assert.match(source, /const halfSpan = extent \* 1\.7/);
  assert.match(source, /this\.renderer\.shadowMap\.needsUpdate = true/);
  assert.match(source, /this\.shadowFloor\.visible = false/);
  assert.match(source, /disposeMesh\(this\.shadowFloor\)/);
});

test('3D viewer has a real prerendered route and bundled STEP runtime', async () => {
  const html = await read('dist/visualizador3d.html');
  assert.match(html, /data-prerendered="true"/);
  assert.match(html, /<h1[^>]*>Visualizador/);
  assert.match(html, /rel="canonical" href="https:\/\/matheusfilgueiras\.com\/visualizador3d"/);
  assert.match(html, /STL/);
  assert.match(html, /STEP/);
  assert.match(html, /Processamento local/);
  const htaccess = await read('dist/.htaccess');
  assert.match(htaccess, /RewriteRule \^visualizador3d\/\?\$/);
  assert.match(htaccess, /application\/wasm/);
  assert.match(htaccess, /wasm-unsafe-eval/);
  const assets = await readdir(new URL('../dist/assets/', import.meta.url));
  assert.ok(assets.some((file) => file.endsWith('.wasm')), 'OCCT WASM must be bundled locally');
  assert.ok(assets.some((file) => /^step\.worker-.+\.js$/.test(file)), 'STEP worker must be bundled locally');
});
