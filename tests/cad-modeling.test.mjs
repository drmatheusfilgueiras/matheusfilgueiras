import test from 'node:test';
import assert from 'node:assert/strict';
import { Box3, Vector3, Mesh, BoxGeometry, Group, MeshBasicMaterial } from 'three';
import { createPrimitive, collectExportMeshes, exportCadMeshes } from '../src/lib/cadModeling.js';
import { readFile } from 'node:fs/promises';

const source = (path) => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('creates four independent, centered primitive meshes', () => {
  for (const type of ['box', 'sphere', 'cylinder', 'cone']) {
    const { group, name } = createPrimitive(type, 24);
    assert.ok(name);
    assert.equal(group.children.length, 1);
    const bounds = new Box3().setFromObject(group);
    const size = bounds.getSize(new Vector3());
    assert.ok(size.x >= 22 && size.x <= 25);
    assert.ok(size.y >= 22 && size.y <= 25);
    assert.ok(size.z >= 22 && size.z <= 25);
    group.children[0].geometry.dispose();
    group.children[0].material.dispose();
  }
  assert.throws(() => createPrimitive('box', 0), /maior que zero/);
  assert.throws(() => createPrimitive('torus', 12), /não reconhecida/);
});

test('export respects world coordinates, visibility, selection and source matrices', async () => {
  const root = new Group();
  const pivot = new Group();
  pivot.position.set(245, -100, 45);
  root.add(pivot);
  const mesh = new Mesh(new BoxGeometry(10, 10, 10), new MeshBasicMaterial());
  pivot.add(mesh);
  const part = { id: '1', layerId: 'layer', object: mesh, deleted: false };
  const layer = { id: 'layer', group: root, visible: true, deleted: false };
  const exportRoot = collectExportMeshes([part], [layer]);
  assert.equal(exportRoot.children.length, 1);
  assert.deepEqual(exportRoot.children[0].matrix.elements.slice(12, 15), [245, -100, 45]);
  const stl = await exportCadMeshes(exportRoot, 'stl');
  assert.ok(stl.size > 84);
  const priorRAF = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (callback) => setTimeout(callback, 0);
  try {
    const ply = await exportCadMeshes(exportRoot, 'ply');
    assert.ok(ply.size > 60);
  } finally {
    if (priorRAF) globalThis.requestAnimationFrame = priorRAF;
    else delete globalThis.requestAnimationFrame;
  }
  layer.visible = false;
  assert.throws(() => collectExportMeshes([part], [layer]), /peças visíveis/);
  layer.visible = true;
  assert.throws(() => collectExportMeshes([part], [layer], ['other']), /peças visíveis/);
});

test('modeling operations use same geometry history as transforms and preserve imported files', async () => {
  const engine = await source('src/lib/cadEngine.js');
  const ui = await source('src/pages/CadViewerPage.jsx');
  assert.match(engine, /async insertPrimitive\(type, size = 20\)/);
  assert.match(engine, /addModel\(group, name, \{ recordHistory: true \}\)/);
  assert.match(engine, /const knownLayerIds = new Set\(snapshot.layers.map/);
  assert.match(engine, /layer.deleted = true;\s*layer.group.visible = false/);
  assert.match(engine, /async exportModel\(format, selectedOnly = false\)/);
  assert.match(ui, /workspaceMode === 'model'/);
  assert.match(ui, /Visualizar<\/button>/);
  assert.match(ui, /Modelar<\/button>/);
  assert.match(ui, /Criar forma/);
  assert.match(ui, /Exportar arquivo/);
  assert.match(ui, /cad-inspector-tool-grid/);
});

test('primitive drawing is committed on pointer release and remains undoable', async () => {
  const engine = await source('src/lib/cadEngine.js');
  const page = await source('src/pages/CadViewerPage.jsx');
  const css = await source('src/pages/CadViewerPage.css');

  assert.match(engine, /setPrimitiveDrawType\(type\)/);
  assert.match(engine, /onPrimitiveDown = \(event\) =>/);
  assert.match(engine, /onPrimitiveMove = \(event\) =>/);
  assert.match(engine, /onPrimitiveUp = \(event\) =>/);
  assert.match(engine, /onPrimitiveCancel = \(event\) =>/);
  assert.match(engine, /this\.renderer\.domElement\.addEventListener\('pointerdown', this\.onPrimitiveDown, true\)/);
  assert.match(engine, /this\.renderer\.domElement\.setPointerCapture\(event\.pointerId\)/);
  assert.match(engine, /this\.updatePrimitiveDrag\(event\)/);
  assert.match(engine, /this\.finishPrimitiveDrag\(true\)/);
  assert.match(engine, /drag\.pixelDistance >= 5/);
  assert.match(engine, /this\.addModel\(drag\.preview, name, \{ recordHistory: true, skipFit: true \}\)/);
  assert.match(engine, /this\.finishPrimitiveDrag\(false\)/);
  assert.match(engine, /event\.key === 'Escape' && this\.primitiveDrag/);

  assert.match(page, /setPrimitiveDrawType\(/);
  assert.match(page, /primitiveType : null/);
  assert.match(page, /Clique e arraste sobre o canvas 3D/);
  assert.match(page, /Segure <strong>Shift<\/strong>/);
  assert.doesNotMatch(page, /id="cad-primitive-size"/);
  assert.doesNotMatch(page, /onClick=\{insertPrimitive\}/);
  assert.match(css, /\.cad-primitive-readout/);
  assert.match(css, /\.cad-canvas\.cad-primitive-drawing/);
});

test('proportional Shift constrains dimensions without editing other models', async () => {
  const engine = await source('src/lib/cadEngine.js');
  assert.match(engine, /if \(event\.shiftKey\) \{/);
  assert.match(engine, /width = uniform; depth = uniform; height = uniform/);
  assert.match(engine, /drag\.preview\.scale\.set\(diameter, diameter, height\)/);
  assert.match(engine, /drag\.preview\.scale\.set\(width, depth, height\)/);
  assert.match(engine, /this\.controls\.enabled = false/);
  assert.match(engine, /this\.controls\.enabled = true/);
  assert.match(engine, /this\.primitiveReadout\.textContent = cylindrical/);
  assert.match(engine, /this\.scene\.remove\(drag\.preview\)/);
  assert.match(engine, /this\.controls\.target\)/);
});

test('empty modeling workspace permits pointer drawing and avoids blocking overlay', async () => {
  const page = await source('src/pages/CadViewerPage.jsx');
  assert.match(page, /!\(workspaceMode === 'model' && activeInspectorTool === 'primitive'\)/);
  assert.match(page, /cad-draw-empty-hint/);
  assert.match(page, /onPrimitiveCreated: \(info\) =>/);
  assert.match(page, /onPrimitiveDrawing: \(drawing\) =>/);
});

test('new models rest on global XY table with a Z-up orientation in every camera view', async () => {
  const engine = await source('src/lib/cadEngine.js');
  assert.match(engine, /new THREE\.Plane\(new THREE\.Vector3\(0, 0, 1\), 0\)/);
  assert.match(engine, /preview\.quaternion\.identity\(\)/);
  assert.match(engine, /new THREE\.CylinderGeometry\(0\.5, 0\.5, 1, 48\)\.rotateX\(Math\.PI \/ 2\)/);
  assert.match(engine, /new THREE\.ConeGeometry\(0\.5, 1, 48\)\.rotateX\(Math\.PI \/ 2\)/);
  assert.match(engine, /drag\.preview\.position\.set\([\s\S]*?height \/ 2,/);
  assert.doesNotMatch(engine, /primitivePlane = new THREE\.Plane\(\)\.setFromNormalAndCoplanarPoint\(normal, this\.controls\.target\)/);
  assert.doesNotMatch(engine, /preview\.quaternion\.copy\(this\.camera\.quaternion\)/);
});
