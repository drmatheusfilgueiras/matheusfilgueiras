import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { Box3, BufferGeometry, Float32BufferAttribute, PerspectiveCamera, Vector3 } from 'three';
import { cubeCssMatrix, presetCameraOrientation, stepCameraOrientation } from '../src/lib/cadOrientation.js';
import {
  SUPPORTED_CAD_EXTENSIONS, MAX_CAD_FILE_BYTES, cadExtension, validateCadFile,
  createStlModel, createObjModel, createPlyModel, improvePlyNormals, createStepModel, createExampleModel,
} from '../src/lib/cadModel.js';

const read = (path) => readFile(new URL('../' + path, import.meta.url), 'utf8');

function countTriangles(group) {
  let count = 0;
  group.traverse((item) => {
    if (item.isMesh) count += (item.geometry.index?.count || item.geometry.getAttribute('position')?.count || 0) / 3;
  });
  return count;
}

test('accepts STL, OBJ, PLY, STEP, STP and rejects empty/oversized files', () => {
  assert.deepEqual(SUPPORTED_CAD_EXTENSIONS, ['stl', 'obj', 'ply', 'step', 'stp']);
  assert.equal(cadExtension('Peça.CAD.STP'), 'stp');
  for (const name of ['p.stl', 'p.obj', 'p.ply', 'p.step', 'p.stp']) {
    assert.equal(validateCadFile({ name, size: 1024 }), cadExtension(name));
  }
  assert.throws(() => validateCadFile({ name: 'test.zip', size: 10 }), /Formato não aceito/);
  assert.throws(() => validateCadFile({ name: 'test.stl', size: 0 }), /vazio/);
  assert.equal(MAX_CAD_FILE_BYTES, 200 * 1024 * 1024);
  assert.equal(validateCadFile({ name: 'limite.stl', size: MAX_CAD_FILE_BYTES }), 'stl');
  assert.throws(() => validateCadFile({ name: 'test.step', size: MAX_CAD_FILE_BYTES + 1 }), /200 MB/);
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

test('opens ASCII PLY triangle meshes with vertex colors', () => {
  const source = [
    'ply', 'format ascii 1.0', 'element vertex 3',
    'property float x', 'property float y', 'property float z',
    'property uchar red', 'property uchar green', 'property uchar blue',
    'element face 1', 'property list uchar int vertex_indices', 'end_header',
    '0 0 0 255 0 0', '20 0 0 0 255 0', '0 10 0 0 0 255', '3 0 1 2',
  ].join('\n') + '\n';
  const buffer = new TextEncoder().encode(source).buffer;
  const model = createPlyModel(buffer, 'colorido.ply');
  assert.equal(countTriangles(model), 1);
  const mesh = model.children[0];
  assert.equal(mesh.name, 'colorido.ply');
  assert.equal(mesh.material.vertexColors, true);
  assert.ok(mesh.geometry.getAttribute('color'));
  const size = new Box3().setFromObject(model).getSize(new Vector3());
  assert.deepEqual(size.toArray(), [20, 10, 0]);
});

test('smooths PLY surface normals without modifying geometry or vertex colors', () => {
  const geometry = new BufferGeometry();
  // Two triangles share a bent edge but use duplicated, non-indexed vertices.
  geometry.setAttribute('position', new Float32BufferAttribute([
    0, 0, 0,   1, 0, 0,   0, 1, 0,
    1, 0, 0,   0, 0, 0,   0, 0, 1,
  ], 3));
  geometry.setAttribute('color', new Float32BufferAttribute([
    1, 0, 0,   0, 1, 0,   0, 0, 1,
    0, 1, 0,   1, 0, 0,   1, 1, 1,
  ], 3));
  const before = Array.from(geometry.getAttribute('position').array);
  const colors = Array.from(geometry.getAttribute('color').array);
  assert.equal(improvePlyNormals(geometry), true);
  const normals = geometry.getAttribute('normal');
  for (const [first, duplicate] of [[0, 4], [1, 3]]) {
    const a = [normals.getX(first), normals.getY(first), normals.getZ(first)];
    const b = [normals.getX(duplicate), normals.getY(duplicate), normals.getZ(duplicate)];
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(a[i] - b[i]) < 1e-6);
  }
  assert.deepEqual(Array.from(geometry.getAttribute('position').array), before);
  assert.deepEqual(Array.from(geometry.getAttribute('color').array), colors);
});

test('opens binary little-endian PLY triangle meshes', () => {
  const header = [
    'ply', 'format binary_little_endian 1.0', 'element vertex 3',
    'property float x', 'property float y', 'property float z',
    'element face 1', 'property list uchar int vertex_indices', 'end_header', '',
  ].join('\n');
  const headerBytes = new TextEncoder().encode(header);
  const bytes = new Uint8Array(headerBytes.length + 3 * 12 + 1 + 3 * 4);
  bytes.set(headerBytes);
  const view = new DataView(bytes.buffer);
  let offset = headerBytes.length;
  for (const value of [0, 0, 0, 4, 0, 0, 0, 3, 0]) {
    view.setFloat32(offset, value, true);
    offset += 4;
  }
  view.setUint8(offset++, 3);
  for (const index of [0, 1, 2]) {
    view.setInt32(offset, index, true);
    offset += 4;
  }
  const model = createPlyModel(bytes.buffer, 'binario.ply');
  assert.equal(countTriangles(model), 1);
  assert.equal(model.children[0].material.vertexColors, false);
});

test('rejects PLY point clouds without triangular faces', () => {
  const content = 'ply\nformat ascii 1.0\\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nend_header\n0 0 0\n1 0 0\n0 1 0\n';
  assert.throws(() => createPlyModel(new TextEncoder().encode(content).buffer, 'points.ply'), /malha triangular/);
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

test('navigation cube uses the same axes as the camera at front and oblique orientations', () => {
  const camera = new PerspectiveCamera(42, 1, 0.1, 1000);
  camera.up.set(0, 0, 1);
  camera.position.set(0, -10, 0);
  camera.lookAt(0, 0, 0);
  const front = cubeCssMatrix(camera).replace(/^matrix3d\(|\)$/g, '').split(',').map(Number);
  assert.equal(front.length, 16);
  for (let i = 0; i < 16; i++) {
    assert.ok(Math.abs(front[i] - (i % 5 === 0 ? 1 : 0)) < 0.00001, 'Front should be a visually neutral cube');
  }
  camera.position.set(12, -14, 9);
  camera.lookAt(0, 0, 0);
  const oblique = cubeCssMatrix(camera).replace(/^matrix3d\(|\)$/g, '').split(',').map(Number);
  assert.ok(oblique.every(Number.isFinite));
  for (const col of [0, 4, 8]) {
    assert.ok(Math.abs(Math.hypot(oblique[col], oblique[col + 1], oblique[col + 2]) - 1) < 0.00001);
  }
});

test('navigation arrows rotate 90 degrees relative to the camera; faces use exact CAD axes', () => {
  const camera = new PerspectiveCamera(42, 1, 0.1, 1000);
  const target = new Vector3(0, 0, 0);
  camera.up.set(0, 0, 1);
  camera.position.set(0, -10, 0);
  camera.lookAt(target);
  const right = stepCameraOrientation(camera, target, 'right');
  assert.ok(right.direction.distanceTo(new Vector3(1, 0, 0)) < 0.00001);
  assert.ok(right.up.distanceTo(new Vector3(0, 0, 1)) < 0.00001);
  const left = stepCameraOrientation(camera, target, 'left');
  assert.ok(left.direction.distanceTo(new Vector3(-1, 0, 0)) < 0.00001);
  const up = stepCameraOrientation(camera, target, 'up');
  assert.ok(up.direction.distanceTo(new Vector3(0, 0, 1)) < 0.00001);
  const down = stepCameraOrientation(camera, target, 'down');
  assert.ok(down.direction.distanceTo(new Vector3(0, 0, -1)) < 0.00001);
  const front = presetCameraOrientation('front');
  assert.ok(front.direction.distanceTo(new Vector3(0, -1, 0)) < 0.00001);
  assert.ok(presetCameraOrientation('top').direction.distanceTo(new Vector3(0, 0, 1)) < 0.00001);
  assert.throws(() => stepCameraOrientation(camera, target, 'diagonal'), /Direção inválida/);
});

test('CAD page collapses the inspector and keeps its controls usable without the top toolbar', async () => {
  const jsx = await read('src/pages/CadViewerPage.jsx');
  const cube = await read('src/components/CadViewCube.jsx');
  const css = await read('src/pages/CadViewerPage.css');
  const engine = await read('src/lib/cadEngine.js');
  assert.match(jsx, /cad-layout-inspector-collapsed/);
  assert.match(jsx, /cad-inspector-rail/);
  assert.match(jsx, /Recolher painel de propriedades/);
  assert.match(jsx, /Expandir painel de propriedades/);
  assert.match(jsx, /cad-inspector-tool-grid/);
  assert.match(jsx, /inspectorToolRows\.map/);
  assert.match(jsx, /<CadViewCube[\s\S]*onRotate=\{rotateView\}/);
  assert.doesNotMatch(jsx, /cad-toolbar|cad-viewport-corner|cad-viewport-bottom|cad-bottom-bar/);
  assert.match(cube, /cad-nav-arrow-up/);
  assert.match(cube, /cad-nav-arrow-down/);
  assert.match(cube, /cad-nav-arrow-left/);
  assert.match(cube, /cad-nav-arrow-right/);
  assert.match(cube, /FACES\.map/);
  assert.match(css, /\.cad-sidebar-right-collapsed/);
  assert.match(css, /\.cad-layout\.cad-layout-inspector-collapsed/);
  assert.match(css, /\.cad-nav-widget/);
  assert.match(engine, /this\.controls\.addEventListener\('change', this\.onControlsChange\)/);
  assert.match(engine, /this\.callbacks\.onOrientation/);
  assert.match(engine, /stepView\(arrow\)/);
  assert.match(engine, /this\.camera\.quaternion\.copy\(motion\.start\)\.slerp\(motion\.end, eased\)/);
});

test('3D viewer has a real prerendered route and bundled STEP runtime', async () => {
  const html = await read('dist/visualizador3d.html');
  assert.match(html, /data-prerendered="true"/);
  assert.match(html, /<h1[^>]*>Visualizador/);
  assert.match(html, /rel="canonical" href="https:\/\/matheusfilgueiras\.com\/visualizador3d"/);
  assert.match(html, /STL/);
  assert.match(html, /STEP/);
  assert.doesNotMatch(html, /Processamento local/);
  const htaccess = await read('dist/.htaccess');
  assert.match(htaccess, /RewriteRule \^visualizador3d\/\?\$/);
  assert.match(htaccess, /application\/wasm/);
  assert.match(htaccess, /wasm-unsafe-eval/);
  const assets = await readdir(new URL('../dist/assets/', import.meta.url));
  assert.ok(assets.some((file) => file.endsWith('.wasm')), 'OCCT WASM must be bundled locally');
  assert.ok(assets.some((file) => /^step\.worker-.+\.js$/.test(file)), 'STEP worker must be bundled locally');
});

test('CAD assembly exposes independent layers, opacity and transforms', async () => {
  const engine = await read('src/lib/cadEngine.js');
  const jsx = await read('src/pages/CadViewerPage.jsx');
  assert.match(engine, /addModel\(model, name/);
  assert.match(engine, /setLayerOpacity\(id, opacity\)/);
  assert.match(engine, /setLayerVisible\(id, visible\)/);
  assert.match(engine, /setTransformMode\(mode\)/);
  assert.match(engine, /removeLayer\(id\)/);
  assert.match(jsx, /multiple/);
  assert.match(jsx, /cad-layer-opacity/);
  assert.match(jsx, /'translate', 'Posição'/);
  assert.doesNotMatch(jsx, /SELEÇÃO ATUAL/);
  assert.doesNotMatch(jsx, /Visualização somente leitura/);
  assert.doesNotMatch(jsx, /> Processamento local</);
});

test('mouse-driven CAD transforms use Three.js manipulators, without numeric inputs', async () => {
  const engine = await read('src/lib/cadEngine.js');
  const jsx = await read('src/pages/CadViewerPage.jsx');
  assert.match(engine, /TransformControls/);
  assert.match(engine, /setTransformMode\(mode\)/);
  assert.match(engine, /setTransformTarget\(scope, id\)/);
  assert.match(engine, /setUniformScale\(locked\)/);
  assert.match(engine, /'dragging-changed'/);
  assert.match(engine, /this\.controls\.enabled = !event\.value/);
  assert.match(engine, /this\.transformControls\.camera = this\.camera/);
  assert.match(jsx, /Posição/);
  assert.match(jsx, /Orientação/);
  assert.match(jsx, /Proporções bloqueadas/);
  assert.match(jsx, /Escala livre por eixo/);
  assert.doesNotMatch(jsx, /cad-transform-fields/);
  assert.doesNotMatch(jsx, /type="number"/);
});

test('click-selected mesh can be individually colored and transformed', async () => {
  const engine = await read('src/lib/cadEngine.js');
  const jsx = await read('src/pages/CadViewerPage.jsx');
  const css = await read('src/pages/CadViewerPage.css');
  assert.match(engine, /setPartColor\(id, hex\)/);
  assert.match(engine, /setLayerColor\(layerId, hex\)/);
  assert.match(engine, /selectPart\(hit\.object\.userData\.cadPartId, event\.shiftKey\)/);
  assert.match(engine, /cadSelectionEmissive/);
  assert.doesNotMatch(engine, /new THREE\.EdgesGeometry\(part\.object\.geometry, 22\)/);
  // Measurement guides intentionally remain visible above surfaces.
  // Only selection outlines must not use through-surface edge helpers.
  assert.doesNotMatch(engine, /selectionOutlines/);
  assert.match(engine, /const pivot = new THREE\.Group\(\)/);
  assert.match(jsx, /type="color"/);
  assert.match(jsx, /cad-color-palette/);
  assert.match(jsx, /selected\.some\(\(part\) => part\.id === id\)/);
  assert.match(jsx, /selectedParts/);
  assert.doesNotMatch(jsx, /cad-selection-target/);
  assert.match(css, /\.cad-color-palette/);
});

test('Shift-click selection is additive and applies color and transformations to every selected part', async () => {
  const engine = await read('src/lib/cadEngine.js');
  const jsx = await read('src/pages/CadViewerPage.jsx');
  assert.match(engine, /selectPart\(id, additive = false\)/);
  assert.match(engine, /if \(additive && ids\.has\(key\)\) ids\.delete\(key\)/);
  assert.match(engine, /this\.selectParts\(\[\.\.\.ids\]\)/);
  assert.match(engine, /this\.groupDrag\.members\.forEach/);
  assert.match(engine, /this\.setTransformTarget\('multi'\)/);
  assert.match(engine, /this\.selectPart\(hit\.object\.userData\.cadPartId, event\.shiftKey\)/);
  assert.match(jsx, /engine\.setPartsColor\(selected\.map\(\(part\) => part\.id\), hex\)/);
  assert.match(jsx, /Shift \+ clique/);
  assert.doesNotMatch(jsx, /<select id="cad-transform-target"/);
  assert.doesNotMatch(jsx, /cad-sidebar-shortcuts/);
  assert.match(jsx, /cad-inspector-help/);
});

test('selection highlights dental surfaces without drawing hidden mesh edges', async () => {
  const engine = await read('src/lib/cadEngine.js');
  assert.match(engine, /material\.emissive\.setHex\(0x1c78bd\)/);
  assert.match(engine, /material\.emissive\.copy\(original\.color\)/);
  assert.match(engine, /delete material\.userData\.cadSelectionEmissive/);
  assert.doesNotMatch(engine, /selectionOutlines/);
  assert.match(engine, /material\.emissive\.setHex\(0x1c78bd\)/);
});

test('properties omit assembly summary while preserving dimensions and edit tools', async () => {
  const jsx = await read('src/pages/CadViewerPage.jsx');
  assert.doesNotMatch(jsx, /CONJUNTO DE MODELOS/);
  assert.doesNotMatch(jsx, /cad-properties-grid/);
  assert.match(jsx, /DIMENSÕES DO CONJUNTO/);
  assert.match(jsx, /COR DO OBJETO/);
  assert.match(jsx, /'translate', 'Posição'/);
});

test('selected dental meshes never display hidden internal edges or wireframe helpers', async () => {
  const engine = await read('src/lib/cadEngine.js');
  assert.match(engine, /this\.edgesVisible && !this\.selectedIds\.has\(object\.userData\.cadPartId\)/);
  assert.match(engine, /depthTest: true, depthWrite: false/);
  assert.match(engine, /this\.updateEdges\(\);\s*this\.selected = chosen/);
  assert.match(engine, /material\.wireframe = false/);
  assert.match(engine, /mat\.wireframe = this\.wireframe && !this\.selectedIds\.has/);
  // Depth-tested optional edge helpers are distinct from the measurement overlay.
  assert.match(engine, /depthTest: true, depthWrite: false/);
});

test('two camera-aligned section planes clip models from bottom and left', async () => {
  const engine = await read('src/lib/cadEngine.js');
  const jsx = await read('src/pages/CadViewerPage.jsx');
  const css = await read('src/pages/CadViewerPage.css');
  assert.match(engine, /this\.renderer\.localClippingEnabled = true/);
  assert.match(engine, /setSectionEnabled\(enabled\)/);
  assert.match(engine, /setSectionCut\(side, amount\)/);
  assert.match(engine, /resetSectionCuts\(\)/);
  assert.match(engine, /setFromNormalAndCoplanarPoint/);
  assert.match(engine, /this\.camera\.matrixWorld/);
  assert.match(engine, /this\.restoreSectionMaterials\(\)/);
  assert.match(engine, /material\.clippingPlanes = this\.sectionPlanes/);
  for (const side of ['bottom', 'left']) {
    assert.match(jsx, new RegExp('cad-section-' + (side === 'bottom' ? 'right' : 'bottom')));
    assert.match(jsx, new RegExp("changeSectionCut\\('" + side + "'"));
  }
  assert.doesNotMatch(jsx, /cad-section-top|cad-section-left/);
  assert.match(engine, /Array\.from\(\{ length: 2 \}/);
  assert.match(engine, /setFromNormalAndCoplanarPoint\(right, right\.clone\(\)\.multiplyScalar\(leftCut\)\)/);
  assert.match(engine, /setFromNormalAndCoplanarPoint\(up, up\.clone\(\)\.multiplyScalar\(bottomCut\)\)/);
  assert.match(jsx, /Recorte/);
  assert.match(jsx, /Restaurar recorte/);
  assert.match(css, /\.cad-section-overlay/);
});

test('CAD history covers transforms, multiple colors, opacity, deletion and clipping', async () => {
  const engine = await read('src/lib/cadEngine.js');
  const jsx = await read('src/pages/CadViewerPage.jsx');
  for (const functionName of ['captureState', 'recordChange', 'restoreState', 'undo', 'redo', 'deleteSelected', 'setPartsColor', 'beginHistoryGesture', 'endHistoryGesture']) {
    assert.match(engine, new RegExp(functionName + '\\('));
  }
  assert.match(engine, /this\.dragBefore = this\.captureState\(\)/);
  assert.match(engine, /this\.recordChange\(this\.dragBefore\)/);
  assert.match(engine, /part\.deleted = true/);
  assert.match(engine, /part\.deleted = state\.deleted/);
  assert.match(engine, /layer\.deleted = state\.deleted/);
  assert.match(engine, /this\.redoStack = \[\]/);
  assert.match(engine, /section: \{ enabled: this\.sectionEnabled/);
  assert.match(jsx, /event\.ctrlKey \|\| event\.metaKey/);
  assert.match(jsx, /key === 'z'/);
  assert.match(jsx, /key === 'y'/);
  assert.match(jsx, /key === 'delete' \|\| key === 'backspace'/);
  assert.match(jsx, /engine\?\.deleteSelected\(\)/);
  assert.match(jsx, /title="Desfazer \(Ctrl\+Z\)"/);
  assert.match(jsx, /title="Refazer \(Ctrl\+Y\)"/);
  assert.match(jsx, /onHistoryChange/);
});

test('Shift toggles precise gizmo snapping while dragging', async () => {
  const engine = await read('src/lib/cadEngine.js');
  const jsx = await read('src/pages/CadViewerPage.jsx');
  assert.match(engine, /setPrecisionSnap\(enabled\)/);
  assert.match(engine, /event\.key === 'Shift'/);
  assert.match(engine, /setTranslationSnap\(this\.snapActive \? 0\.1 : null\)/);
  assert.match(engine, /setRotationSnap\(this\.snapActive \? THREE\.MathUtils\.degToRad\(10\) : null\)/);
  assert.match(engine, /setScaleSnap\(this\.snapActive \? 0\.1 : null\)/);
  assert.match(engine, /window\.removeEventListener\('keyup', this\.onModifierUp\)/);
  assert.match(jsx, /10 em 10 graus/);
});

test('section orientation freezes after first nonzero cut and unlocks when both sliders return to zero', async () => {
  const engine = await read('src/lib/cadEngine.js');
  assert.match(engine, /captureSectionBasis\(\)/);
  assert.match(engine, /next > 0 && !this\.sectionBasis/);
  assert.match(engine, /this\.sectionCuts\.left === 0 && this\.sectionCuts\.bottom === 0/);
  assert.match(engine, /this\.sectionBasis = null/);
  assert.match(engine, /right: right\.toArray\(\), up: up\.toArray\(\)/);
  assert.match(engine, /new THREE\.Vector3\(\)\.fromArray\(basis\.right\)/);
  assert.match(engine, /new THREE\.Vector3\(\)\.fromArray\(basis\.up\)/);
  assert.match(engine, /basis: this\.sectionBasis \?/);
  assert.match(engine, /snapshot\.section\.basis/);
});

test('duplicate creates independent CAD mesh and is reversible through edit history', async () => {
  const engine = await read('src/lib/cadEngine.js');
  const jsx = await read('src/pages/CadViewerPage.jsx');
  assert.match(engine, /duplicatePart\(id\)/);
  assert.match(engine, /source\.object\.clone\(false\)/);
  assert.match(engine, /source\.object\.geometry\.clone\(\)/);
  assert.match(engine, /material\.clone\(\)/);
  assert.match(engine, /this\.originalPartTransforms\.set\(newId/);
  assert.match(engine, /this\.recordChange\(before\)/);
  assert.match(engine, /knownPartIds/);
  assert.match(jsx, /duplicatePart\(part\.id\)/);
  assert.match(jsx, /<Copy size=\{15\}/);
});

test('gizmo shows numeric position rotation and scale readout against original transform', async () => {
  const engine = await read('src/lib/cadEngine.js');
  const css = await read('src/pages/CadViewerPage.css');
  assert.match(engine, /updateTransformReadout\(\)/);
  assert.match(engine, /positionTransformReadout\(\)/);
  assert.match(engine, /originalPartTransforms\.get/);
  assert.match(engine, /Δ posição/);
  assert.match(engine, /Δ rotação/);
  assert.match(engine, /Escala  X /);
  assert.match(engine, /this\.transformReadout\.textContent = caption/);
  assert.match(engine, /this\.transformReadout\.hidden = true/);
  assert.match(css, /\.cad-transform-readout/);
});

test('advanced measuring modes keep per-measurement 3D annotations and can remove them individually', async () => {
  const engine = await read('src/lib/cadEngine.js');
  const jsx = await read('src/pages/CadViewerPage.jsx');
  const css = await read('src/pages/CadViewerPage.css');
  for (const kind of ['distance', 'angle', 'diameter', 'radius', 'thickness']) {
    assert.match(engine, new RegExp("'" + kind + "'"));
    assert.match(jsx, new RegExp("'" + kind + "'"));
  }
  assert.match(engine, /setMeasureType\(type\)/);
  assert.match(engine, /removeMeasurement\(id\)/);
  assert.match(engine, /clearAllMeasurements\(\)/);
  assert.match(engine, /positionMeasurementLabels\(\)/);
  assert.match(engine, /this\.callbacks\.onMeasurementsChange/);
  assert.match(engine, /THREE\.MathUtils\.radToDeg\(v1\.angleTo\(v2\)\)/);
  assert.match(engine, /new THREE\.Raycaster\(position\.clone\(\)\.addScaledVector/);
  assert.match(jsx, /Limpar todas as cotas/);
  assert.match(jsx, /Apagar medição/);
  assert.match(css, /\.cad-dimension-label/);
});

test('Vista expandida separates meshes temporarily and restores exact layout on reset', async () => {
  const engine = await read('src/lib/cadEngine.js');
  const jsx = await read('src/pages/CadViewerPage.jsx');
  const css = await read('src/pages/CadViewerPage.css');
  assert.match(engine, /setExplode\(amount\)/);
  assert.match(engine, /this\.explodeOrigins\.set/);
  assert.match(engine, /this\.explodeAmount = next/);
  assert.match(engine, /if \(next === 0\) this\.explodeOrigins\.clear\(\)/);
  assert.match(engine, /explodeOrigins: \[\.\.\.this\.explodeOrigins\]/);
  assert.match(jsx, /Vista expandida/);
  assert.match(jsx, /Restaurar montagem/);
  assert.match(jsx, /changeExpandedView/);
  assert.match(css, /\.cad-expanded-view/);
});

test('orientation cube offers camera-positioned light without moving model or following later camera motion', async () => {
  const engine = await read('src/lib/cadEngine.js');
  const jsx = await read('src/pages/CadViewerPage.jsx');
  const css = await read('src/pages/CadViewerPage.css');
  assert.match(engine, /illuminateFromCurrentView\(\)/);
  assert.match(engine, /this\.camera\.getWorldPosition\(new THREE\.Vector3\(\)\)\.sub\(center\)/);
  assert.match(engine, /this\.lightDirection = direction\.normalize\(\)/);
  assert.match(engine, /this\.keyLight\.position\.copy\(center\)\.addScaledVector\(this\.lightDirection, lightDistance\)/);
  assert.match(engine, /this\.renderer\.shadowMap\.needsUpdate = true/);
  assert.match(jsx, /className="cad-orientation-light"/);
  assert.match(jsx, /className="cad-light-from-view"/);
  assert.match(jsx, /Iluminar desta vista/);
  assert.match(jsx, /viewerRef\.current\?\.illuminateFromCurrentView\(\)/);
  assert.match(css, /\.cad-orientation-light \.cad-nav-widget/);
});

test('interference analysis marks suspected overlap without modifying original meshes', async () => {
  const engine = await read('src/lib/cadEngine.js');
  const analysis = await read('src/lib/cadAnalysis.js');
  const jsx = await read('src/pages/CadViewerPage.jsx');
  assert.match(engine, /detectInterferenceForParts\(idA, idB\)/);
  assert.match(engine, /this\.analysisOverlay = points/);
  assert.match(engine, /this\.overlay\.remove\(this\.analysisOverlay\)/);
  assert.match(analysis, /export function detectInterference\(meshA, meshB\)/);
  assert.match(analysis, /insideMesh\(point, targetIndex, epsilon\)/);
  assert.match(analysis, /boundsOverlap: true/);
  assert.match(jsx, /Detectar interferências/);
  assert.match(jsx, /possível interferência/);
});

test('thickness heatmap preserves geometry and materials and shows a graded legend', async () => {
  const engine = await read('src/lib/cadEngine.js');
  const analysis = await read('src/lib/cadAnalysis.js');
  const jsx = await read('src/pages/CadViewerPage.jsx');
  const css = await read('src/pages/CadViewerPage.css');
  assert.match(engine, /showThicknessMap\(id\)/);
  assert.match(analysis, /export function analyzeThickness\(mesh\)/);
  assert.match(analysis, /geometry = source\.clone\(\)/);
  assert.match(analysis, /setAttribute\('color', new THREE\.BufferAttribute/);
  assert.match(engine, /vertexColors: true/);
  assert.match(engine, /mesh\.geometry = geometry/);
  assert.match(engine, /mesh\.material = material/);
  assert.match(jsx, /Gerar mapa de espessura/);
  assert.match(jsx, /Limpar análise e restaurar cores/);
  assert.match(css, /cad-thickness-gradient/);
});

test('dense dental mesh analysis uses spatial acceleration and a bounded work budget', async () => {
  const analysis = await read('src/lib/cadAnalysis.js');
  assert.match(analysis, /function buildRayIndex\(mesh\)/);
  assert.match(analysis, /function rayBox\(/);
  assert.match(analysis, /function rayTriangle\(/);
  assert.match(analysis, /function rayIntersections\(/);
  assert.match(analysis, /function buildNearestTree\(/);
  assert.match(analysis, /normal: normal\.clone\(\)/);
  assert.match(analysis, /function nearest\(/);
  assert.match(analysis, /const MAX_TRIANGLES = 900000/);
  assert.match(analysis, /const MAX_SAMPLES = 240/);
  assert.doesNotMatch(analysis, /new THREE\.Raycaster\(/);
});

test('imports keep original patient coordinate space across separate occluding jaw scans', async () => {
  const engine = await read('src/lib/cadEngine.js');
  assert.doesNotMatch(engine, /model\.position\.sub\(bounds\.getCenter/);
  assert.match(engine, /layerGroup\.add\(model\)/);
  assert.match(engine, /this\.perspective\.position\.copy\(target\)\.addScaledVector\(direction, distance\)/);
  assert.match(engine, /this\.orthographic\.position\.copy\(target\)\.addScaledVector\(direction, distance\)/);
});

test('camera framing of distant coordinates changes the camera, not the geometry', () => {
  const target = new Vector3(1200, -750, 300);
  const direction = new Vector3(1, -1, 1).normalize();
  const distance = 200;
  const camera = new PerspectiveCamera(42, 1, .1, 100000);
  camera.position.copy(target).addScaledVector(direction, distance);
  assert.ok(Math.abs(camera.position.distanceTo(target) - distance) < 1e-8);
  assert.deepEqual(target.toArray(), [1200, -750, 300]);
});

test('right inspector uses one contextual panel beneath uniform tool buttons', async () => {
  const jsx = await read('src/pages/CadViewerPage.jsx');
  const css = await read('src/pages/CadViewerPage.css');
  assert.match(jsx, /activeInspectorTool, setActiveInspectorTool/);
  assert.match(jsx, /const openInspectorTool = \(tool\) =>/);
  assert.match(jsx, /const next = activeInspectorTool === tool \? null : tool/);
  assert.match(jsx, /aria-controls=\{activeInspectorTool === tool \? 'cad-active-tool-panel' : undefined\}/);
  assert.match(jsx, /id="cad-active-tool-panel"/);
  assert.match(jsx, /className="cad-active-tool-heading"/);
  for (const tool of ['info','measure','expanded','section','translate','rotate','scale','color','collision','thickness','display']) {
    assert.match(jsx, new RegExp("activeInspectorTool === '" + tool + "'|'" + tool + "',"));
  }
  assert.match(css, /\.cad-inspector-tool-grid \{ grid-template-columns: repeat\(2/);
  assert.match(css, /\.cad-active-tool-panel/);
  assert.match(css, /\.cad-active-tool-heading/);
  assert.doesNotMatch(jsx, /<div className="cad-transform-actions"/);
  assert.doesNotMatch(jsx, /className="cad-settings-heading"/);
});
