import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { detectInterference, analyzeThickness } from '../src/lib/cadAnalysis.js';

function cube(size = 2) {
  return new THREE.Mesh(
    new THREE.BoxGeometry(size, size, size),
    new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }),
  );
}

test('separated closed boxes have disjoint bounds and no interference samples', () => {
  const a = cube();
  const b = cube();
  b.position.set(8, 0, 0);
  const result = detectInterference(a, b);
  assert.equal(result.boundsOverlap, false);
  assert.equal(result.count, 0);
  assert.equal(result.points.length, 0);
});

test('intersecting closed boxes generate visible candidate overlap samples', () => {
  const a = cube();
  const b = cube();
  b.position.set(1, 0, 0);
  const result = detectInterference(a, b);
  assert.equal(result.boundsOverlap, true);
  assert.ok(result.tested > 0);
  assert.ok(result.count > 0, 'at least one surface sample should fall inside the other box');
  for (const point of result.points) assert.ok(point instanceof THREE.Vector3);
});

test('thickness heatmap estimates a solid cube wall and leaves source geometry unchanged', () => {
  const mesh = cube();
  const source = mesh.geometry;
  const originalMaterial = mesh.material;
  const result = analyzeThickness(mesh);
  assert.ok(result.readings >= 5);
  assert.ok(result.min > 1.8 && result.min < 2.2, 'cube thickness should be approximately 2');
  assert.ok(result.max > 1.8 && result.max < 2.2);
  assert.equal(result.geometry.attributes.color.count, source.attributes.position.count);
  assert.equal(mesh.geometry, source, 'source geometry must not be replaced by the analysis function');
  assert.equal(mesh.material, originalMaterial);
  result.geometry.dispose();
});
