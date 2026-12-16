import * as THREE from 'three';

// The CSS navigation cube uses a different basis from Three.js:
// CSS X = world X, CSS Y = -world Z, CSS Z = -world Y.
// This keeps "Frente" toward -Y and "Superior" toward +Z.
export function cubeCssMatrix(camera) {
  camera.updateMatrixWorld(true);
  const m = camera.matrixWorld.elements;
  const right = new THREE.Vector3(m[0], m[1], m[2]);
  const up = new THREE.Vector3(m[4], m[5], m[6]);
  const towardViewer = new THREE.Vector3(m[8], m[9], m[10]);
  const values = [
    right.x, -up.x, towardViewer.x, 0,
    -right.z, up.z, -towardViewer.z, 0,
    -right.y, up.y, -towardViewer.y, 0,
    0, 0, 0, 1,
  ];
  return 'matrix3d(' + values.map((value) => Number(value.toFixed(7))).join(',') + ')';
}

export const CAD_VIEWS = {
  iso: { direction: [1, -1, 0.82], up: [0, 0, 1] },
  front: { direction: [0, -1, 0], up: [0, 0, 1] },
  back: { direction: [0, 1, 0], up: [0, 0, 1] },
  left: { direction: [-1, 0, 0], up: [0, 0, 1] },
  right: { direction: [1, 0, 0], up: [0, 0, 1] },
  top: { direction: [0, 0, 1], up: [0, 1, 0] },
  bottom: { direction: [0, 0, -1], up: [0, -1, 0] },
};

export function presetCameraOrientation(name) {
  const config = CAD_VIEWS[name] || CAD_VIEWS.iso;
  return {
    direction: new THREE.Vector3(...config.direction).normalize(),
    up: new THREE.Vector3(...config.up),
  };
}

export function stepCameraOrientation(camera, target, arrow) {
  const angle = Math.PI / 2;
  const isHorizontal = arrow === 'left' || arrow === 'right';
  if (!['left', 'right', 'up', 'down'].includes(arrow)) {
    throw new Error('Direção inválida para o controle de orientação.');
  }
  const axis = isHorizontal
    ? new THREE.Vector3(0, 0, 1)
    : new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion).normalize();
  const signedAngle = arrow === 'right' || arrow === 'down' ? angle : -angle;
  const rotation = new THREE.Quaternion().setFromAxisAngle(axis, signedAngle);
  return {
    direction: camera.position.clone().sub(target).normalize().applyQuaternion(rotation).normalize(),
    up: new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion).applyQuaternion(rotation).normalize(),
  };
}
