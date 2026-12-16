import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const Z_AXIS = new THREE.Vector3(0, 0, 1);
const CAD_BLUE = 0x91b9e6;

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

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.4;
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

    this.scene.add(new THREE.HemisphereLight(0xc8e5ff, 0x25344c, 2.0));
    const key = new THREE.DirectionalLight(0xffffff, 3.0);
    key.position.set(120, -160, 220);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0xaac8ff, 1.35);
    fill.position.set(-100, 130, 70);
    this.scene.add(fill);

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
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
    });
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
    const vectors = {
      iso: [1, -1, 0.82], front: [0, -1, 0], back: [0, 1, 0],
      right: [1, 0, 0], left: [-1, 0, 0], top: [0, 0, 1], bottom: [0, 0, -1],
    };
    const vector = vectors[direction] || vectors.iso;
    const distance = Math.max(this.camera.position.distanceTo(this.controls.target), this.baseDistance || 1);
    const target = this.controls.target.clone();
    this.camera.up.set(0, 0, 1);
    if (direction === 'top') this.camera.up.set(0, 1, 0);
    if (direction === 'bottom') this.camera.up.set(0, -1, 0);
    this.camera.position.copy(target.clone().add(new THREE.Vector3(...vector).normalize().multiplyScalar(distance)));
    this.camera.lookAt(target);
    this.controls.update();
  }

  setProjection(mode) {
    if (mode !== 'orthographic' && mode !== 'perspective') return;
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
  }

  setGrid(value) { this.grid.visible = !!value; }
  setAxes(value) { this.axes.visible = !!value; }

  setBackground(value) {
    this.isDark = value === 'dark';
    this.scene.background.set(this.isDark ? 0x121d2b : 0xf0f4f9);
    this.grid.material.opacity = this.isDark ? 0.5 : 0.32;
    if (this.edgesVisible) this.updateEdges();
  }

  setWireframe(value) {
    this.wireframe = !!value;
    this.parts.forEach(({ object }) => materialsOf(object).forEach((mat) => {
      mat.wireframe = this.wireframe;
    }));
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
    this.controls.dispose();
    this.clearModel();
    disposeMesh(this.grid);
    disposeMesh(this.axes);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
