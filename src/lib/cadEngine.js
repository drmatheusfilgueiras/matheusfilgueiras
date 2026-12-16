import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { cubeCssMatrix, presetCameraOrientation, stepCameraOrientation } from './cadOrientation.js';

const Z_AXIS = new THREE.Vector3(0, 0, 1);

// A restrained studio rig improves the sense of volume without altering CAD geometry.

function materialsOf(mesh) {
  return Array.isArray(mesh.material) ? mesh.material : [mesh.material];
}

function trianglesIn(mesh) {
  const geometry = mesh.geometry;
  const count = geometry.index?.count ?? geometry.getAttribute('position')?.count ?? 0;
  return Math.floor(count / 3);
}

function disposeMesh(object) {
  object.traverse((child) => {
    if (child.geometry) child.geometry.dispose();
    if (child.material) materialsOf(child).forEach((material) => material?.dispose());
  });
}

export class CadEngine {
  constructor(container, callbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x121d2b);
    this.isDark = true;
    this.model = null;
    this.parts = [];
    this.selected = null;
    this.markers = [];
    this.measurePoints = [];
    this.measureMode = false;
    this.wireframe = false;
    this.edgesVisible = false;
    this.radius = 40;
    this.orthoSize = 140;
    this.projection = 'perspective';
    this.baseDistance = 210;
    this.disposed = false;
    this.cameraMotion = null;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.23;
    // r187: PCFShadowMap already has soft filtering. Render only after model changes.
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.domElement.className = 'cad-canvas';
    this.renderer.domElement.setAttribute('aria-label', 'Área de visualização 3D');
    container.appendChild(this.renderer.domElement);

    this.perspective = new THREE.PerspectiveCamera(42, 1, 0.1, 100000);
    this.orthographic = new THREE.OrthographicCamera(-90, 90, 90, -90, 0.1, 100000);
    for (const camera of [this.perspective, this.orthographic]) {
      camera.up.copy(Z_AXIS);
      camera.position.set(140, -180, 120);
      camera.lookAt(0, 0, 0);
    }
    this.camera = this.perspective;
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.09;
    this.controls.screenSpacePanning = true;
    this.controls.minDistance = 0.01;
    this.controls.maxDistance = 100000;
    this.controls.target.set(0, 0, 0);
    this.controls.update();
    this.onControlStart = () => { this.cameraMotion = null; };
    this.onControlsChange = () => this.notifyOrientation();
    this.controls.addEventListener('start', this.onControlStart);
    this.controls.addEventListener('change', this.onControlsChange);

    // Less uniform ambient light makes cavities, curvature and edges easier to read.
    this.scene.add(new THREE.HemisphereLight(0xd8eaff, 0x25344c, 1.45));
    this.keyLight = new THREE.DirectionalLight(0xffffff, 2.45);
    this.keyLight.position.set(120, -160, 220);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.bias = -0.00012;
    this.keyLight.shadow.radius = 2.1;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    const fill = new THREE.DirectionalLight(0xb5d4ff, 0.88);
    fill.position.set(-100, 130, 70);
    this.scene.add(fill);
    const rim = new THREE.DirectionalLight(0xe6f2ff, 0.58);
    rim.position.set(-80, 90, 150);
    this.scene.add(rim);

    // Transparent floor: it receives the model shadow without becoming a solid slab.
    this.shadowFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.ShadowMaterial({ color: 0x020913, opacity: 0.27, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.shadowFloor.receiveShadow = true;
    this.shadowFloor.visible = false;
    this.shadowFloor.renderOrder = 1;
    this.scene.add(this.shadowFloor);

    this.grid = new THREE.GridHelper(500, 50, 0x4b6887, 0x304357);
    this.grid.rotation.x = Math.PI / 2;
    this.grid.position.z = -0.18;
    this.grid.material.transparent = true;
    this.grid.material.opacity = 0.5;
    this.scene.add(this.grid);
    this.axes = new THREE.AxesHelper(42);
    this.scene.add(this.axes);
    this.overlay = new THREE.Group();
    this.scene.add(this.overlay);

    this.startPointer = null;
    this.pointerDown = (event) => {
      this.startPointer = { x: event.clientX, y: event.clientY };
    };
    this.pointerUp = (event) => {
      if (!this.startPointer) return;
      const distance = Math.hypot(event.clientX - this.startPointer.x, event.clientY - this.startPointer.y);
      this.startPointer = null;
      if (distance > 5 || event.button !== 0 || !this.parts.length) return;
      this.handlePick(event);
    };
    this.renderer.domElement.addEventListener('pointerdown', this.pointerDown);
    this.renderer.domElement.addEventListener('pointerup', this.pointerUp);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.renderer.setAnimationLoop(() => {
      if (this.disposed) return;
      if (this.cameraMotion) this.advanceCameraMotion();
      else this.controls.update();
      this.renderer.render(this.scene, this.camera);
    });
    this.notifyOrientation();
  }

  notifyOrientation() {
    this.callbacks.onOrientation?.(cubeCssMatrix(this.camera));
  }

  advanceCameraMotion() {
    const motion = this.cameraMotion;
    if (!motion) return;
    const progress = motion.duration
      ? Math.min(1, (performance.now() - motion.startedAt) / motion.duration)
      : 1;
    const eased = 1 - Math.pow(1 - progress, 3);
    this.camera.quaternion.copy(motion.start).slerp(motion.end, eased);
    this.camera.position.copy(motion.target).add(
      new THREE.Vector3(0, 0, motion.distance).applyQuaternion(this.camera.quaternion),
    );
    this.camera.updateMatrixWorld(true);
    this.notifyOrientation();
    if (progress === 1) {
      this.camera.up.copy(motion.up);
      this.cameraMotion = null;
      this.controls.update();
    }
  }

  rotateTo(direction, up) {
    this.cameraMotion = null;
    const target = this.controls.target.clone();
    const distance = Math.max(this.camera.position.distanceTo(target), 0.01);
    const destination = this.camera.clone();
    destination.position.copy(target).add(direction.clone().normalize().multiplyScalar(distance));
    destination.up.copy(up);
    destination.lookAt(target);
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    this.cameraMotion = {
      start: this.camera.quaternion.clone(),
      end: destination.quaternion.clone(),
      target,
      distance,
      up: up.clone(),
      startedAt: performance.now(),
      duration: reducedMotion ? 0 : 310,
    };
  }

  resize() {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(width, height, false);
    this.perspective.aspect = width / height;
    this.perspective.updateProjectionMatrix();
    const halfH = this.orthoSize / 2;
    const halfW = halfH * width / height;
    this.orthographic.left = -halfW;
    this.orthographic.right = halfW;
    this.orthographic.top = halfH;
    this.orthographic.bottom = -halfH;
    this.orthographic.updateProjectionMatrix();
  }

  clearModel() {
    this.clearMeasurement();
    this.selectPart(null);
    if (this.model) {
      this.scene.remove(this.model);
      disposeMesh(this.model);
      this.model = null;
    }
    this.parts = [];
    this.shadowFloor.visible = false;
    this.renderer.shadowMap.needsUpdate = true;
  }

  loadModel(model) {
    this.clearModel();
    const parts = [];
    model.traverse((object) => {
      if (!object.isMesh) return;
      const count = trianglesIn(object);
      if (!count) return;
      const id = String(parts.length + 1);
      object.userData.cadPartId = id;
      object.name = object.name || 'Peça ' + id;
      object.visible = true;
      object.castShadow = true;
      object.receiveShadow = true;
      parts.push({ id, name: object.name, triangles: count, object });
      materialsOf(object).forEach((material) => {
        material.wireframe = this.wireframe;
        material.side = THREE.DoubleSide;
      });
    });
    if (!parts.length) {
      disposeMesh(model);
      throw new Error('O arquivo não contém superfícies trianguladas que possam ser exibidas.');
    }
    const bounds = new THREE.Box3().setFromObject(model);
    if (bounds.isEmpty()) {
      disposeMesh(model);
      throw new Error('Não foi possível determinar os limites geométricos do modelo.');
    }
    const size = bounds.getSize(new THREE.Vector3());
    if (![size.x, size.y, size.z].every(Number.isFinite)) {
      disposeMesh(model);
      throw new Error('O modelo contém coordenadas inválidas.');
    }
    const center = bounds.getCenter(new THREE.Vector3());
    const extent = Math.max(size.x, size.y, size.z, 1);
    this.grid.scale.setScalar(extent / 120);
    this.grid.position.z = -size.z / 2 - extent * 0.01;
    this.axes.scale.setScalar(extent / 120);

    this.shadowFloor.scale.set(extent * 2.5, extent * 2.5, 1);
    this.shadowFloor.position.set(0, 0, -size.z / 2 - extent * 0.004);
    this.shadowFloor.visible = true;

    // Fit the directional shadow camera to the imported model, not a fixed-sized box.
    const lightDistance = extent * 3.5;
    this.keyLight.position.set(extent * 1.35, -extent * 1.5, lightDistance);
    const shadowCamera = this.keyLight.shadow.camera;
    const halfSpan = extent * 1.7;
    shadowCamera.left = -halfSpan;
    shadowCamera.right = halfSpan;
    shadowCamera.top = halfSpan;
    shadowCamera.bottom = -halfSpan;
    shadowCamera.near = Math.max(extent * 0.03, 0.00001);
    shadowCamera.far = extent * 8;
    shadowCamera.updateProjectionMatrix();
    this.keyLight.shadow.normalBias = extent * 0.00045;
    this.renderer.shadowMap.needsUpdate = true;
    model.position.sub(center);
    this.scene.add(model);
    this.model = model;
    this.parts = parts;
    this.radius = Math.max(size.length() / 2, 0.01);
    this.updateEdges();
    this.fit();
    return {
      dimensions: [size.x, size.y, size.z],
      triangles: parts.reduce((sum, item) => sum + item.triangles, 0),
      parts: parts.map(({ id, name, triangles }) => ({ id, name, triangles, visible: true })),
    };
  }

  fit() {
    if (!this.model) return;
    this.cameraMotion = null;
    const fov = this.perspective.fov * Math.PI / 180;
    const distance = Math.max(this.radius / Math.sin(fov / 2) * 1.28, 1);
    this.baseDistance = distance;
    const target = new THREE.Vector3(0, 0, 0);
    const direction = this.camera.position.clone().sub(this.controls.target).normalize();
    if (direction.lengthSq() === 0) direction.set(1, -1, 0.8).normalize();
    this.perspective.position.copy(direction.clone().multiplyScalar(distance));
    this.orthographic.position.copy(direction.clone().multiplyScalar(distance));
    this.orthoSize = distance * 2 * Math.tan(fov / 2);
    this.orthographic.zoom = 1;
    for (const cam of [this.perspective, this.orthographic]) {
      cam.near = Math.max(distance / 10000, 0.0001);
      cam.far = Math.max(distance * 400, 1000);
      cam.lookAt(target);
      cam.updateProjectionMatrix();
    }
    this.controls.target.copy(target);
    this.resize();
    this.controls.update();
  }

  view(direction) {
    const orientation = presetCameraOrientation(direction);
    this.rotateTo(orientation.direction, orientation.up);
  }

  stepView(arrow) {
    const orientation = stepCameraOrientation(this.camera, this.controls.target, arrow);
    this.rotateTo(orientation.direction, orientation.up);
  }

  setProjection(mode) {
    if (mode !== 'orthographic' && mode !== 'perspective') return;
    this.cameraMotion = null;
    if (this.projection === mode) return;
    const prev = this.camera;
    this.projection = mode;
    this.camera = mode === 'orthographic' ? this.orthographic : this.perspective;
    this.camera.position.copy(prev.position);
    this.camera.up.copy(prev.up);
    this.camera.quaternion.copy(prev.quaternion);
    const distance = prev.position.distanceTo(this.controls.target);
    if (mode === 'orthographic') {
      this.orthoSize = Math.max(0.01, distance * 2 * Math.tan(this.perspective.fov * Math.PI / 360));
      this.orthographic.zoom = 1;
    }
    this.controls.object = this.camera;
    this.resize();
    this.controls.update();
    this.notifyOrientation();
  }

  setGrid(value) { this.grid.visible = !!value; }
  setAxes(value) { this.axes.visible = !!value; }

  setBackground(value) {
    this.isDark = value === 'dark';
    this.scene.background.set(this.isDark ? 0x121d2b : 0xf0f4f9);
    this.grid.material.opacity = this.isDark ? 0.5 : 0.32;
    this.shadowFloor.material.opacity = this.isDark ? 0.27 : 0.16;
    if (this.edgesVisible) this.updateEdges();
  }

  setWireframe(value) {
    this.wireframe = !!value;
    this.parts.forEach(({ object }) => materialsOf(object).forEach((mat) => {
      mat.wireframe = this.wireframe;
    }));
    this.renderer.shadowMap.needsUpdate = true;
  }

  setEdges(value) {
    this.edgesVisible = !!value;
    this.updateEdges();
  }

  updateEdges() {
    this.parts.forEach(({ object }) => {
      const previous = object.userData.cadEdges;
      if (previous) {
        object.remove(previous);
        disposeMesh(previous);
        object.userData.cadEdges = null;
      }
      if (this.edgesVisible) {
        const edges = new THREE.LineSegments(
          new THREE.EdgesGeometry(object.geometry, 28),
          new THREE.LineBasicMaterial({ color: this.isDark ? 0x0a1627 : 0x26394d, transparent: true, opacity: 0.75 }),
        );
        edges.raycast = () => {};
        object.add(edges);
        object.userData.cadEdges = edges;
      }
    });
  }

  selectPart(id) {
    if (this.selected) {
      materialsOf(this.selected).forEach((mat) => {
        if (mat.userData.cadEmissive) {
          mat.emissive.copy(mat.userData.cadEmissive.color);
          mat.emissiveIntensity = mat.userData.cadEmissive.intensity;
          delete mat.userData.cadEmissive;
        }
      });
    }
    const part = this.parts.find((item) => item.id === id);
    this.selected = part?.object || null;
    if (this.selected) {
      materialsOf(this.selected).forEach((mat) => {
        if (!mat.emissive) return;
        mat.userData.cadEmissive = { color: mat.emissive.clone(), intensity: mat.emissiveIntensity };
        mat.emissive.setHex(0x2689e8);
        mat.emissiveIntensity = 0.35;
      });
    }
    this.callbacks.onSelect?.(part ? { id: part.id, name: part.name, triangles: part.triangles } : null);
  }

  setPartVisible(id, visible) {
    const part = this.parts.find((item) => item.id === id);
    if (part) {
      part.object.visible = !!visible;
      this.renderer.shadowMap.needsUpdate = true;
      if (!visible && this.selected === part.object) this.selectPart(null);
    }
  }

  setMeasure(enabled) {
    this.measureMode = !!enabled;
    this.renderer.domElement.style.cursor = this.measureMode ? 'crosshair' : 'grab';
    if (!enabled) this.clearMeasurement();
  }

  clearMeasurement() {
    this.measurePoints = [];
    for (const item of this.markers) {
      this.overlay.remove(item);
      disposeMesh(item);
    }
    this.markers = [];
    this.callbacks.onMeasure?.(null);
  }

  handlePick(event) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const point = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    const caster = new THREE.Raycaster();
    caster.setFromCamera(point, this.camera);
    const hits = caster.intersectObjects(this.parts.filter((part) => part.object.visible).map((part) => part.object), false);
    if (!hits.length) {
      if (!this.measureMode) this.selectPart(null);
      return;
    }
    const hit = hits[0];
    if (!this.measureMode) {
      this.selectPart(hit.object.userData.cadPartId);
      return;
    }

    if (this.measurePoints.length === 2) this.clearMeasurement();
    const position = hit.point.clone();
    this.measurePoints.push(position);
    const marker = new THREE.Mesh(
      new THREE.SphereGeometry(Math.max(this.radius * 0.012, 0.05), 12, 12),
      new THREE.MeshBasicMaterial({ color: 0xffbf69, depthTest: false }),
    );
    marker.position.copy(position);
    marker.renderOrder = 3;
    this.overlay.add(marker);
    this.markers.push(marker);
    if (this.measurePoints.length === 2) {
      const geometry = new THREE.BufferGeometry().setFromPoints(this.measurePoints);
      const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({
        color: 0xffbf69, depthTest: false,
      }));
      line.renderOrder = 3;
      this.overlay.add(line);
      this.markers.push(line);
      this.callbacks.onMeasure?.({
        distance: this.measurePoints[0].distanceTo(this.measurePoints[1]),
        points: this.measurePoints.map((p) => [p.x, p.y, p.z]),
      });
    } else this.callbacks.onMeasure?.({ points: [[position.x, position.y, position.z]], distance: null });
  }

  snapshot() {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL('image/png');
  }

  dispose() {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener('pointerdown', this.pointerDown);
    this.renderer.domElement.removeEventListener('pointerup', this.pointerUp);
    this.controls.removeEventListener('change', this.onControlsChange);
    this.controls.removeEventListener('start', this.onControlStart);
    this.controls.dispose();
    this.clearModel();
    disposeMesh(this.grid);
    disposeMesh(this.axes);
    disposeMesh(this.shadowFloor);
    this.keyLight.shadow.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
