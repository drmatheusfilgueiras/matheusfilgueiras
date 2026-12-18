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
  const ply = await exportCadMeshes(exportRoot, 'ply');
  assert.ok(ply.size > 60);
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
