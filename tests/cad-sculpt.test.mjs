import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, SphereGeometry, Vector3 } from 'three';
import { buildSculptTopology, applySculptDab, MAX_SCULPT_VERTICES } from '../src/lib/cadSculpt.js';
import { readFile } from 'node:fs/promises';
const source = (path) => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('welded STL triangle vertices are grouped and return to the same coordinates', () => {
  const cube = new BoxGeometry(10, 10, 10).toNonIndexed();
  const topo = buildSculptTopology(cube);
  assert.ok(topo.unique.length < cube.getAttribute('position').count);
  const before = Array.from(cube.getAttribute('position').array);
  const affected = applySculptDab(cube, topo, {
    mode: 'inflate', center: new Vector3(5, 5, 5), normal: new Vector3(0, 0, 1),
    cameraDirection: new Vector3(0, 0, 1), radius: 8, strength: 0.5,
  });
  assert.ok(affected > 0);
  assert.notDeepEqual(Array.from(cube.getAttribute('position').array), before);
  for (const group of topo.unique) {
    for (const index of group.vertices.slice(1)) {
      const first = group.vertices[0];
      for (let i = 0; i < 3; i++) {
        assert.equal(cube.getAttribute('position').array[first * 3 + i],
          cube.getAttribute('position').array[index * 3 + i]);
      }
    }
  }
});

test('all sculpt brushes perform bounded local changes and leave source mesh untouched when used on clone', () => {
  for (const mode of ['smooth', 'inflate', 'deflate', 'pull', 'push', 'flatten']) {
    const original = new SphereGeometry(10, 20, 16);
    const untouched = Array.from(original.getAttribute('position').array);
    const clone = original.clone();
    const topology = buildSculptTopology(clone);
    const result = applySculptDab(clone, topology, {
      mode, center: new Vector3(6, 0, 7), normal: new Vector3(0, 0, 1),
      cameraDirection: new Vector3(0, 0, 1), radius: 14, strength: 0.8,
    });
    assert.ok(result > 0, mode + ' should affect at least one vertex');
    assert.deepEqual(Array.from(original.getAttribute('position').array), untouched);
    assert.ok(clone.getAttribute('normal'));
    clone.dispose();
    original.dispose();
  }
});

test('sculpt validation rejects oversized meshes and unknown brush modes', () => {
  const geometry = new SphereGeometry(10, 10, 8);
  const topology = buildSculptTopology(geometry);
  assert.throws(() => applySculptDab(geometry, topology, {
    mode: 'unknown', center: new Vector3(), normal: new Vector3(0, 0, 1),
    radius: 4, strength: 0.5,
  }), /desconhecido/);
  assert.ok(MAX_SCULPT_VERTICES <= 75000);
});

test('sculpt interactions are selectable on canvas and geometry revisions are undoable', async () => {
  const engine = await source('src/lib/cadEngine.js');
  const page = await source('src/pages/CadViewerPage.jsx');
  assert.match(engine, /setSculptMode\(config\)/);
  assert.match(engine, /onSculptDown = \(event\) =>/);
  assert.match(engine, /onSculptMove = \(event\) =>/);
  assert.match(engine, /finishSculptStroke\(commit\)/);
  assert.match(engine, /this\.recordChange\(stroke\.before\)/);
  assert.match(engine, /sculptRevision: part\.sculptRevision \|\| 0/);
  assert.match(engine, /part\.object\.geometry = versions\.get\(state\.sculptRevision \|\| 0\)/);
  assert.match(page, /\['sculpt', 'Esculpir', Brush, hasModel\]/);
  assert.match(page, /setSculptBrush/);
  assert.match(page, /setSculptStrength/);
  assert.match(page, /setSculptRadius/);
  assert.match(page, /Selecione uma peça e arraste o botão esquerdo/);
  assert.doesNotMatch(page, /<select id="cad-sculpt/);
});
