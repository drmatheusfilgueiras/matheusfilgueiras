import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, BufferGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial } from 'three';
import { computeBooleanGeometry, prepareSolidMesh, validateSolidGeometry } from '../src/lib/cadBoolean.js';
import { readFile } from 'node:fs/promises';

const source = (path) => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('boolean preflight recognizes closed solids and rejects open triangular meshes', () => {
  const closed = new BoxGeometry(10, 12, 8);
  assert.equal(validateSolidGeometry(closed).triangles, 12);
  const open = new BufferGeometry();
  open.setAttribute('position', new Float32BufferAttribute([
    0, 0, 0, 10, 0, 0, 0, 10, 0,
  ], 3));
  assert.throws(() => validateSolidGeometry(open), /fechada/);
});

test('world transforms are incorporated without editing the source mesh', () => {
  const geometry = new BoxGeometry(10, 10, 10);
  const mesh = new Mesh(geometry, new MeshBasicMaterial());
  mesh.position.set(100, -30, 14);
  mesh.rotation.set(0.4, 0.25, -0.1);
  mesh.scale.set(1.2, 0.8, 1.4);
  mesh.updateMatrixWorld(true);
  const before = Array.from(geometry.getAttribute('position').array);
  const prepared = prepareSolidMesh(mesh);
  assert.equal(validateSolidGeometry(prepared).triangles, 12);
  assert.deepEqual(Array.from(geometry.getAttribute('position').array), before);
  prepared.dispose();
  geometry.dispose();
  mesh.material.dispose();
});

test('union, difference and intersection produce exportable nonempty world-space meshes', async () => {
  const a = new Mesh(new BoxGeometry(12, 12, 12), new MeshBasicMaterial());
  const b = new Mesh(new BoxGeometry(10, 10, 10), new MeshBasicMaterial());
  a.position.set(60, -45, 18);
  b.position.set(65, -45, 18);
  a.updateMatrixWorld(true);
  b.updateMatrixWorld(true);
  for (const operation of ['union', 'difference', 'intersection']) {
    const geometry = await computeBooleanGeometry(a, b, operation);
    assert.ok(geometry.getAttribute('position').count >= 3);
    assert.ok(geometry.getAttribute('normal'));
    assert.equal(geometry.drawRange.count, Infinity, 'result must not retain CSG drawRange');
    assert.ok(geometry.boundingBox.min.x > 40, 'patient coordinates preserved');
    geometry.dispose();
  }
  a.geometry.dispose(); b.geometry.dispose();
  a.material.dispose(); b.material.dispose();
});

test('boolean operations reject invalid requests without modifying inputs', async () => {
  const a = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
  await assert.rejects(() => computeBooleanGeometry(a, a, 'difference'), /diferentes/);
  await assert.rejects(() => computeBooleanGeometry(a, new Mesh(new BoxGeometry()), 'xor'), /desconhecida/);
  a.geometry.dispose(); a.material.dispose();
});

test('UI exposes non-destructive CSG preview, confirm and restore workflow', async () => {
  const engine = await source('src/lib/cadEngine.js');
  const page = await source('src/pages/CadViewerPage.jsx');
  assert.match(engine, /async previewBooleanOperation\(idA, idB, operation\)/);
  assert.match(engine, /confirmBooleanPreview\(\)/);
  assert.match(engine, /clearBooleanPreview\(\)/);
  assert.match(engine, /const before = this.captureState\(\)/);
  assert.match(engine, /this.recordChange\(before\)/);
  assert.match(engine, /for \(const original of preview.originals\) original.object.visible = original.visible/);
  assert.match(page, /\['boolean', 'Booleanas', Combine/);
  assert.match(page, /\['difference', 'Diferença'\]/);
  assert.match(page, /\['union', 'União'\]/);
  assert.match(page, /\['intersection', 'Interseção'\]/);
  assert.match(page, /Pré-visualizar resultado/);
  assert.match(page, /Confirmar e criar nova peça/);
  assert.match(page, /Cancelar prévia/);
});

test('canvas-first interaction shows active panels beside their tool row and hides dropdowns', async () => {
  const page = await source('src/pages/CadViewerPage.jsx');
  const css = await source('src/pages/CadViewerPage.css');
  assert.match(page, /const inspectorToolRows = \[\]/);
  assert.match(page, /inspectorToolRows\.map\(/);
  assert.match(page, /tools\.some\(\(\[tool\]\) => tool === activeInspectorTool\) && inspectorPanel/);
  assert.match(page, /const selectedParts = \(selected \|\| \[\]\)/);
  assert.match(page, /Shift<\/strong> e clique na peça B/);
  assert.match(page, /selectedParts\[0\]\?\.name/);
  assert.match(page, /selectedParts\[1\]\?\.name/);
  assert.doesNotMatch(page, /id="cad-boolean-part-a"/);
  assert.doesNotMatch(page, /id="cad-boolean-part-b"/);
  assert.doesNotMatch(page, /cad-measure-select/);
  assert.match(css, /\.cad-inspector-tool-list/);
  assert.match(css, /\.cad-option-grid/);
});
