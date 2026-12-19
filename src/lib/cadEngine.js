import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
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
    this.lightDirection = null;
    this.model = null;
    this.parts = [];
    this.layers = [];
    this.nextPartId = 1;
    this.nextLayerId = 1;
    this.selected = null;
    this.selectedIds = new Set();
    this.groupPivot = new THREE.Group();
    this.groupPivot.name = 'Seleção múltipla';
    this.scene.add(this.groupPivot);
    this.groupDrag = null;
    this.markers = [];
    this.measurePoints = [];
    this.measureMode = false;
    this.measureType = 'distance';
    this.analysisOverlay = null;
    this.thicknessOverlay = null;
    this.analysisGeneration = 0;
    this.booleanPreview = null;
    this.booleanGeneration = 0;
    this.sculptConfig = null;
    this.sculptStroke = null;
    this.sculptRevisions = new Map();
    this.measurements = [];
    this.nextMeasurementId = 1;
    this.explodeAmount = 0;
    this.explodeOrigins = new Map();
    this.explodeCenter = new THREE.Vector3();
    this.wireframe = false;
    this.edgesVisible = false;
    this.radius = 40;
    this.orthoSize = 140;
    this.projection = 'perspective';
    this.baseDistance = 210;
    this.disposed = false;
    this.cameraMotion = null;
    this.transformMode = null;
    this.transformScope = 'all';
    this.transformUniform = true;
    this.transformDragging = false;
    this.scaleDragStart = null;
    this.sectionEnabled = false;
    this.sectionCuts = { left: 0, bottom: 0 };
    this.sectionBasis = null;
    this.sectionPlanes = Array.from({ length: 2 }, () => new THREE.Plane());
    this.sectionMaterials = new Map();
    this.undoStack = [];
    this.redoStack = [];
    this.historySuspended = false;
    this.dragBefore = null;
    this.historyLimit = 60;
    this.gestureBefore = null;
    this.originalPartTransforms = new Map();
    this.transformReadout = document.createElement('div');
    this.transformReadout.className = 'cad-transform-readout';
    this.transformReadout.setAttribute('aria-live', 'off');
    this.transformReadout.hidden = true;
    container.appendChild(this.transformReadout);
    this.readoutActive = false;
    this.readoutWorldPosition = new THREE.Vector3();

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
    this.renderer.localClippingEnabled = true;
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

    // CAD manipulators are scene overlays: no input fields are needed.
    // The translate gizmo includes a camera-facing free-move handle (XYZ).
    this.transformControls = new TransformControls(this.camera, this.renderer.domElement);
    this.transformHelper = this.transformControls.getHelper();
    this.transformHelper.visible = false;
    this.scene.add(this.transformHelper);
    this.transformControls.setSize(0.85);
    this.snapActive = false;
    this.onModifierDown = (event) => {
      if (event.key === 'Shift') {
        this.setPrecisionSnap(true);
        if (this.primitiveDrag?.lastPointer) this.updatePrimitiveDrag({ ...this.primitiveDrag.lastPointer, shiftKey: true });
      }
      if (event.key === 'Escape' && this.sculptStroke) {
        event.preventDefault();
        this.finishSculptStroke(false);
      }
      if (event.key === 'Escape' && this.primitiveDrag) {
        event.preventDefault();
        this.finishPrimitiveDrag(false);
      }
    };
    this.onModifierUp = (event) => {
      if (event.key === 'Shift') {
        this.setPrecisionSnap(false);
        if (this.primitiveDrag?.lastPointer) this.updatePrimitiveDrag({ ...this.primitiveDrag.lastPointer, shiftKey: false });
      }
    };
    this.onWindowBlur = () => {
      this.setPrecisionSnap(false);
      this.finishPrimitiveDrag(false);
      this.finishSculptStroke(false);
    };
    window.addEventListener('keydown', this.onModifierDown);
    window.addEventListener('keyup', this.onModifierUp);
    window.addEventListener('blur', this.onWindowBlur);
    this.transformControls.addEventListener('dragging-changed', (event) => {
      this.transformDragging = !!event.value;
      this.controls.enabled = !event.value;
      if (event.value) {
        this.clearAnalysis();
        this.readoutActive = true;
        this.updateTransformReadout();
        this.dragBefore = this.captureState();
        if (this.selectedIds.size > 1 && this.transformControls.object === this.groupPivot) {
          this.groupPivot.updateMatrixWorld(true);
          this.groupDrag = {
            initial: this.groupPivot.matrixWorld.clone(),
            members: this.parts.filter((part) => this.selectedIds.has(part.id)).map((part) => {
              part.pivot.updateWorldMatrix(true, false);
              return { object: part.pivot, world: part.pivot.matrixWorld.clone() };
            }),
          };
        }
        this.scaleDragStart = this.transformControls.object?.scale.clone() || null;
      } else {
        this.readoutActive = false;
        this.transformReadout.hidden = true;
        if (this.dragBefore) this.recordChange(this.dragBefore);
        this.dragBefore = null;
        this.scaleDragStart = null;
        this.groupDrag = null;
        this.refreshBounds();
        this.callbacks.onTransformChange?.(this.modelInfo());
      }
    });
    this.transformControls.addEventListener('objectChange', () => {
      const object = this.transformControls.object;
      if (!object) return;
      if (this.transformMode === 'scale' && this.transformUniform && this.scaleDragStart) {
        const axis = this.transformControls.axis || 'XYZ';
        const initial = this.scaleDragStart;
        const dimension = ['X', 'Y', 'Z'].find((key) => axis.includes(key))?.toLowerCase() || 'x';
        const ratio = Math.max(0.001, object.scale[dimension] / initial[dimension]);
        object.scale.copy(initial).multiplyScalar(ratio);
      }
      if (this.groupDrag && object === this.groupPivot) this.applyGroupTransform();
      this.updateTransformReadout();
      // The geometry remains untouched; only the selected parts move.
      this.clearMeasurement();
      this.callbacks.onTransformChange?.(this.modelInfo());
    });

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

    this.sculptCursor = new THREE.Mesh(
      new THREE.RingGeometry(0.97, 1, 64),
      new THREE.MeshBasicMaterial({ color: 0x6ed6ff, transparent: true, opacity: 0.88,
        depthTest: false, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.sculptCursor.visible = false;
    this.sculptCursor.renderOrder = 18;
    this.sculptCursor.raycast = () => {};
    this.scene.add(this.sculptCursor);
    this.sculptRaycaster = new THREE.Raycaster();
    this.onSculptDown = (event) => {
      if (!this.sculptConfig || event.button !== 0 || this.sculptStroke) return;
      const part = this.currentSculptPart();
      if (!part) return;
      const hit = this.sculptHit(event, part);
      if (!hit) return;
      event.preventDefault(); event.stopImmediatePropagation();
      this.controls.enabled = false;
      this.cameraMotion = null;
      const before = this.captureState();
      const source = part.object.geometry;
      const working = source.clone();
      part.object.geometry = working;
      let topology;
      try {
        topology = this.makeSculptTopology(working);
      } catch (error) {
        part.object.geometry = source;
        working.dispose();
        this.controls.enabled = true;
        this.callbacks.onSculptError?.(error.message);
        return;
      }
      this.sculptStroke = { part, before, source, working, topology,
        pointerId: event.pointerId, last: 0, moved: false, hits: 0 };
      this.renderer.domElement.setPointerCapture(event.pointerId);
      this.applySculptAt(event, hit);
      this.callbacks.onSculptDrawing?.(true);
    };
    this.onSculptMove = (event) => {
      if (!this.sculptConfig) return;
      const part = this.sculptStroke?.part || this.currentSculptPart();
      const hit = part && this.sculptHit(event, part);
      if (hit) this.positionSculptCursor(hit.point);
      else this.sculptCursor.visible = false;
      if (!this.sculptStroke || this.sculptStroke.pointerId !== event.pointerId) return;
      event.preventDefault(); event.stopImmediatePropagation();
      if (hit && performance.now() - this.sculptStroke.last >= 24) this.applySculptAt(event, hit);
    };
    this.onSculptUp = (event) => {
      if (!this.sculptStroke || this.sculptStroke.pointerId !== event.pointerId) return;
      event.preventDefault(); event.stopImmediatePropagation();
      this.finishSculptStroke(true);
    };
    this.onSculptCancel = (event) => {
      if (this.sculptStroke && this.sculptStroke.pointerId === event.pointerId) this.finishSculptStroke(false);
    };
    this.renderer.domElement.addEventListener('pointerdown', this.onSculptDown, true);
    this.renderer.domElement.addEventListener('pointermove', this.onSculptMove, true);
    this.renderer.domElement.addEventListener('pointerup', this.onSculptUp, true);
    this.renderer.domElement.addEventListener('pointercancel', this.onSculptCancel, true);
    this.startPointer = null;
    this.primitiveDrawType = null;
    this.primitiveDrag = null;
    this.primitiveReadout = document.createElement('div');
    this.primitiveReadout.className = 'cad-primitive-readout';
    this.primitiveReadout.hidden = true;
    this.primitiveReadout.setAttribute('aria-live', 'off');
    container.appendChild(this.primitiveReadout);
    // Capturing before OrbitControls prevents drawing from orbiting the camera.
    this.onPrimitiveDown = (event) => {
      if (!this.primitiveDrawType || event.button !== 0 || this.primitiveDrag) return;
      const type = this.primitiveDrawType;
      const point = this.primitivePointerPoint(event);
      if (!point) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      this.cameraMotion = null;
      this.controls.enabled = false;
      this.setTransformMode(null);
      const preview = new THREE.Group();
      preview.name = 'Prévia de ' + type;
      const geometry = this.primitiveGeometry(type);
      const material = new THREE.MeshStandardMaterial({
        color: 0x71b5f2, roughness: 0.64, transparent: true,
        opacity: 0.58, depthWrite: false, side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = ({ box: 'Cubo', sphere: 'Esfera', cylinder: 'Cilindro', cone: 'Cone' })[type];
      // Geometry is oriented to the world Z axis. Never rotate the draft
      // toward the camera: its base always rests on the XY worktable.
      preview.add(mesh);
      preview.position.copy(point);
      preview.quaternion.identity();
      preview.scale.setScalar(0.0001);
      this.scene.add(preview);
      this.primitiveDrag = {
        type, pointerId: event.pointerId, start: point, preview,
        screenX: event.clientX, screenY: event.clientY,
        plane: this.primitivePlane.clone(),
        pixelDistance: 0,
      };
      this.renderer.domElement.setPointerCapture(event.pointerId);
      this.callbacks.onPrimitiveDrawing?.(true);
    };
    this.onPrimitiveMove = (event) => {
      if (!this.primitiveDrag || event.pointerId !== this.primitiveDrag.pointerId) return;
      event.preventDefault();
      this.updatePrimitiveDrag(event);
    };
    this.onPrimitiveUp = (event) => {
      if (!this.primitiveDrag || event.pointerId !== this.primitiveDrag.pointerId) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      this.updatePrimitiveDrag(event);
      this.finishPrimitiveDrag(true);
    };
    this.onPrimitiveCancel = (event) => {
      if (this.primitiveDrag && event.pointerId === this.primitiveDrag.pointerId) this.finishPrimitiveDrag(false);
    };
    this.renderer.domElement.addEventListener('pointerdown', this.onPrimitiveDown, true);
    this.renderer.domElement.addEventListener('pointermove', this.onPrimitiveMove, true);
    this.renderer.domElement.addEventListener('pointerup', this.onPrimitiveUp, true);
    this.renderer.domElement.addEventListener('pointercancel', this.onPrimitiveCancel, true);
    this.startPointer = null;
    this.pointerDown = (event) => {
      this.startPointer = { x: event.clientX, y: event.clientY, onGizmo: !!this.transformControls.axis };
    };
    this.pointerUp = (event) => {
      if (!this.startPointer) return;
      const distance = Math.hypot(event.clientX - this.startPointer.x, event.clientY - this.startPointer.y);
      const onGizmo = this.startPointer.onGizmo;
      this.startPointer = null;
      if (onGizmo || distance > 5 || event.button !== 0 || !this.parts.length || this.transformDragging) return;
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
      if (this.sectionEnabled) this.updateSectionPlanes();
      this.positionTransformReadout();
      this.positionMeasurementLabels();
      this.renderer.render(this.scene, this.camera);
    });
    this.notifyOrientation();
  }

  currentSculptPart() {
    if (!this.sculptConfig || this.selectedIds.size !== 1) return null;
    const id = [...this.selectedIds][0];
    const part = this.parts.find((item) => item.id === id);
    const layer = part && this.layers.find((item) => item.id === part.layerId);
    return part && !part.deleted && part.object.visible && layer && !layer.deleted && layer.visible ? part : null;
  }

  sculptHit(event, part) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const coords = new THREE.Vector2(
      (event.clientX - rect.left) / rect.width * 2 - 1,
      -(event.clientY - rect.top) / rect.height * 2 + 1,
    );
    this.sculptRaycaster.setFromCamera(coords, this.camera);
    const hits = this.sculptRaycaster.intersectObject(part.object, false);
    return hits[0] || null;
  }

  positionSculptCursor(point) {
    this.sculptCursor.visible = !!this.sculptConfig;
    if (!this.sculptConfig) return;
    this.sculptCursor.position.copy(point);
    this.sculptCursor.quaternion.copy(this.camera.quaternion);
    this.sculptCursor.scale.setScalar(this.sculptConfig.radius);
  }

  async ensureSculptTopology(geometry) {
    const { buildSculptTopology } = await import('./cadSculpt.js');
    return buildSculptTopology(geometry);
  }

  // Synchronous topology construction avoids promise races during pointerdown.
  makeSculptTopology(geometry) {
    if (!this.sculptTopologyBuilder) throw new Error('Ferramenta de escultura ainda não inicializada.');
    return this.sculptTopologyBuilder(geometry);
  }

  async setSculptMode(config) {
    this.finishSculptStroke(false);
    this.sculptConfig = null;
    this.sculptCursor.visible = false;
    if (!config) return;
    const { buildSculptTopology, applySculptDab, SCULPT_BRUSHES } = await import('./cadSculpt.js');
    if (this.disposed) return;
    if (!SCULPT_BRUSHES.some(({ id }) => id === config.mode)) return;
    this.sculptTopologyBuilder = buildSculptTopology;
    this.applySculptDab = applySculptDab;
    this.sculptConfig = {
      mode: config.mode,
      radius: Math.max(0.01, Math.min(10000, Number(config.radius) || 5)),
      strength: THREE.MathUtils.clamp(Number(config.strength) || 0.25, 0.01, 1),
    };
    this.setTransformMode(null);
  }

  updateSculptSettings(config) {
    if (!this.sculptConfig) return;
    this.sculptConfig.mode = config.mode || this.sculptConfig.mode;
    this.sculptConfig.radius = Math.max(0.01, Math.min(10000, Number(config.radius) || 5));
    this.sculptConfig.strength = THREE.MathUtils.clamp(Number(config.strength) || 0.25, 0.01, 1);
  }

  applySculptAt(event, hit) {
    const stroke = this.sculptStroke;
    if (!stroke || !this.sculptConfig) return;
    const mesh = stroke.part.object;
    mesh.updateWorldMatrix(true, false);
    const inverse = mesh.matrixWorld.clone().invert();
    const center = hit.point.clone().applyMatrix4(inverse);
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
    const worldNormal = hit.face?.normal?.clone().applyMatrix3(normalMatrix).normalize() ||
      new THREE.Vector3(0, 0, 1);
    const localNormal = worldNormal.clone().transformDirection(inverse);
    const cameraDirection = this.camera.position.clone().sub(hit.point)
      .transformDirection(inverse).normalize();
    const scale = mesh.getWorldScale(new THREE.Vector3());
    const radius = this.sculptConfig.radius / Math.max(scale.x, scale.y, scale.z, 1e-6);
    const changes = this.applySculptDab(stroke.working, stroke.topology, {
      mode: this.sculptConfig.mode, center, normal: localNormal, cameraDirection,
      radius, strength: this.sculptConfig.strength,
    });
    stroke.last = performance.now();
    stroke.hits += changes;
    stroke.moved = stroke.moved || changes > 0;
    this.positionSculptCursor(hit.point);
  }

  finishSculptStroke(commit) {
    const stroke = this.sculptStroke;
    if (!stroke) return;
    this.sculptStroke = null;
    if (this.renderer.domElement.hasPointerCapture(stroke.pointerId)) {
      this.renderer.domElement.releasePointerCapture(stroke.pointerId);
    }
    this.controls.enabled = true;
    this.sculptCursor.visible = false;
    if (!commit || !stroke.moved) {
      stroke.part.object.geometry = stroke.source;
      stroke.working.dispose();
    } else {
      const part = stroke.part;
      let versions = this.sculptRevisions.get(part.id);
      if (!versions) {
        versions = new Map([[0, stroke.source]]);
        this.sculptRevisions.set(part.id, versions);
        part.sculptRevision = 0;
      }
      const revision = Math.max(...versions.keys()) + 1;
      versions.set(revision, stroke.working);
      part.sculptRevision = revision;
      part.triangles = trianglesIn(part.object);
      this.recordChange(stroke.before);
      this.pruneSculptRevisions();
      this.refreshBounds();
      this.callbacks.onTransformChange?.(this.modelInfo());
    }
    this.callbacks.onSculptDrawing?.(false);
  }

  primitiveGeometry(type) {
    switch (type) {
      case 'box': return new THREE.BoxGeometry(1, 1, 1);
      case 'sphere': return new THREE.SphereGeometry(0.5, 48, 32);
      case 'cylinder': return new THREE.CylinderGeometry(0.5, 0.5, 1, 48).rotateX(Math.PI / 2);
      case 'cone': return new THREE.ConeGeometry(0.5, 1, 48).rotateX(Math.PI / 2);
      default: throw new Error('Forma desconhecida.');
    }
  }

  setPrimitiveDrawType(type) {
    if (this.primitiveDrag) this.finishPrimitiveDrag(false);
    this.primitiveDrawType = ['box', 'sphere', 'cylinder', 'cone'].includes(type) ? type : null;
    this.renderer.domElement.classList.toggle('cad-primitive-drawing', !!this.primitiveDrawType);
    this.renderer.domElement.style.cursor = this.primitiveDrawType ? 'crosshair' : (this.measureMode ? 'crosshair' : 'grab');
  }

  primitivePointerPoint(event, plane = null) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const x = (event.clientX - rect.left) / rect.width * 2 - 1;
    const y = -(event.clientY - rect.top) / rect.height * 2 + 1;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(x, y), this.camera);
    if (!plane) {
      // The worktable is always the global XY plane at Z=0, regardless
      // of the camera orientation. This preserves all patient scan coordinates.
      this.primitivePlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    }
    const result = ray.ray.intersectPlane(plane || this.primitivePlane, new THREE.Vector3());
    // Nearly edge-on views may produce distant/unstable intersections.
    return result && [result.x, result.y, result.z].every(Number.isFinite) &&
      result.distanceTo(this.controls.target) < 100000 ? result : null;
  }

  updatePrimitiveDrag(event) {
    const drag = this.primitiveDrag;
    if (!drag) return;
    const point = this.primitivePointerPoint(event, drag.plane);
    if (!point) return;
    drag.lastPointer = { clientX: event.clientX, clientY: event.clientY, shiftKey: !!event.shiftKey };
    drag.pixelDistance = Math.hypot(event.clientX - drag.screenX, event.clientY - drag.screenY);
    const difference = point.clone().sub(drag.start);
    // X and Y always follow the table, not screen-space camera axes.
    let width = Math.max(Math.abs(difference.x), 0.001);
    let depth = Math.max(Math.abs(difference.y), 0.001);
    let height = Math.max(width, depth) * 0.6;
    if (event.shiftKey) {
      const uniform = Math.max(width, depth);
      width = uniform; depth = uniform; height = uniform;
    }
    const cylindrical = drag.type === 'cylinder' || drag.type === 'cone';
    if (cylindrical) {
      // Horizontal footprint controls diameter; the second drag dimension
      // controls physical vertical height along world Z.
      const diameter = width;
      height = event.shiftKey ? diameter : Math.max(Math.abs(difference.y), 0.001);
      drag.preview.scale.set(diameter, diameter, height);
    } else {
      drag.preview.scale.set(width, depth, height);
    }
    drag.preview.position.set(
      (point.x + drag.start.x) / 2,
      (point.y + drag.start.y) / 2,
      height / 2,
    );
    const fmt = (value) => value.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
    const units = this.callbacks.getMeasurementUnit?.() || 'un.';
    this.primitiveReadout.textContent = cylindrical
      ? 'Ø ' + fmt(width) + ' × altura ' + fmt(height) + ' ' + units
      : (drag.type === 'sphere' ? 'L ' : 'Largura ') + fmt(width) +
        ' × comprimento ' + fmt(depth) + ' × altura ' + fmt(height) + ' ' + units;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.primitiveReadout.style.left = THREE.MathUtils.clamp(event.clientX - rect.left + 14, 10, Math.max(10, rect.width - 240)) + 'px';
    this.primitiveReadout.style.top = THREE.MathUtils.clamp(event.clientY - rect.top + 16, 8, Math.max(8, rect.height - 65)) + 'px';
    this.primitiveReadout.hidden = false;
  }

  finishPrimitiveDrag(confirm) {
    const drag = this.primitiveDrag;
    if (!drag) return;
    this.primitiveDrag = null;
    this.primitiveReadout.hidden = true;
    if (this.renderer.domElement.hasPointerCapture(drag.pointerId)) {
      this.renderer.domElement.releasePointerCapture(drag.pointerId);
    }
    this.controls.enabled = true;
    this.scene.remove(drag.preview);
    const valid = confirm && drag.pixelDistance >= 5;
    if (!valid) {
      drag.preview.traverse((object) => {
        if (object.isMesh) { object.geometry.dispose(); object.material.dispose(); }
      });
      this.callbacks.onPrimitiveDrawing?.(false);
      return;
    }
    const mesh = drag.preview.children[0];
    mesh.material.opacity = 1;
    mesh.material.transparent = false;
    mesh.material.depthWrite = true;
    mesh.material.color.setHex(0x9dbfdd);
    const name = mesh.name;
    this.addModel(drag.preview, name, { recordHistory: true, skipFit: true });
    const layer = this.layers[this.layers.length - 1];
    this.selectParts(layer.parts.map((part) => part.id));
    this.callbacks.onPrimitiveDrawing?.(false);
    this.callbacks.onPrimitiveCreated?.(this.modelInfo());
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
    this.clearBooleanPreview();
    this.finishSculptStroke(false);
    this.sculptConfig = null;
    this.sculptCursor.visible = false;
    this.finishPrimitiveDrag(false);
    this.setPrimitiveDrawType(null);
    this.clearAnalysis();
    this.lightDirection = null;
    this.restoreSectionMaterials();
    this.sectionEnabled = false;
    this.sectionCuts = { left: 0, bottom: 0 };
    this.sectionBasis = null;
    this.undoStack = [];
    this.redoStack = [];
    this.dragBefore = null;
    this.gestureBefore = null;
    this.originalPartTransforms.clear();
    this.readoutActive = false;
    this.transformReadout.hidden = true;
    this.explodeAmount = 0;
    this.explodeOrigins.clear();
    this.clearAllMeasurements();
    this.clearMeasurement();
    this.selectParts([]);
    if (this.model) {
      this.scene.remove(this.model);
      disposeMesh(this.model);
    }
    this.model = null;
    this.layers = [];
    this.parts = [];
    for (const versions of this.sculptRevisions.values()) {
      for (const geometry of versions.values()) geometry.dispose();
    }
    this.sculptRevisions.clear();
    this.nextPartId = 1;
    this.nextLayerId = 1;
    this.transformControls.detach();
    this.transformHelper.visible = false;
    this.groupDrag = null;
    this.shadowFloor.visible = false;
    this.renderer.shadowMap.needsUpdate = true;
  }

  loadModel(model) {
    this.clearModel();
    return this.addModel(model, 'Modelo');
  }

  addModel(model, name = 'Modelo', options = {}) {
    this.clearAnalysis();
    const meshes = [];
    model.traverse((object) => {
      if (object.isMesh && trianglesIn(object)) meshes.push(object);
    });
    if (!meshes.length) {
      disposeMesh(model);
      throw new Error('O arquivo não contém superfícies trianguladas que possam ser exibidas.');
    }
    const bounds = new THREE.Box3().setFromObject(model);
    const size = bounds.getSize(new THREE.Vector3());
    if (bounds.isEmpty() || ![size.x, size.y, size.z].every(Number.isFinite)) {
      disposeMesh(model);
      throw new Error('O modelo contém coordenadas inválidas.');
    }
    // Capture the initial empty workspace too, so adding the first primitive
    // can be undone without ever discarding the original imported geometry.
    if (!this.model) {
      this.model = new THREE.Group();
      this.scene.add(this.model);
    }
    const before = options.recordHistory ? this.captureState() : null;
    const layerId = String(this.nextLayerId++);
    const layerGroup = new THREE.Group();
    layerGroup.name = name;
    // Preserve the source coordinate system and object transforms. In particular,
    // maxillary and mandibular scans exported in the same patient coordinate
    // system must remain in occlusion when imported as separate files.
    // Camera fitting is responsible for framing the assembly, not re-centering it.
    layerGroup.add(model);
    const layerParts = meshes.map((object) => {
      const id = String(this.nextPartId++);
      object.userData.cadPartId = id;
      object.name = object.name || 'Peça ' + id;
      object.castShadow = true;
      object.receiveShadow = true;
      materialsOf(object).forEach((material, index) => {
        // Clone so opacity, selection and wireframe never affect another layer.
        const copy = material.clone();
        copy.side = THREE.DoubleSide;
        copy.wireframe = this.wireframe;
        if (Array.isArray(object.material)) object.material[index] = copy;
        else object.material = copy;
        material.dispose();
      });
      // Give individual meshes a centered transform pivot without changing vertices.
      const parent = object.parent;
      const center = new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3());
      const pivot = new THREE.Group();
      pivot.name = 'Pivô · ' + object.name;
      if (parent) {
        model.updateWorldMatrix(true, true);
        parent.updateWorldMatrix(true, false);
        parent.add(pivot);
        pivot.position.copy(parent.worldToLocal(center.clone()));
        pivot.updateWorldMatrix(true, false);
        pivot.attach(object);
      }
      const part = { id, layerId, name: object.name, triangles: trianglesIn(object), object, pivot };
      this.parts.push(part);
      this.originalPartTransforms.set(id, {
        position: pivot.position.clone(), quaternion: pivot.quaternion.clone(), scale: pivot.scale.clone(),
      });
      return part;
    });
    const layer = { id: layerId, name, group: layerGroup, opacity: 100, visible: true, parts: layerParts };
    this.layers.push(layer);
    this.model.add(layerGroup);
    this.updateEdges();
    this.refreshBounds();
    if (this.sectionEnabled) this.applySectionMaterials();
    this.setTransformTarget('layer', layerId);
    if (!options.skipFit) this.fit();
    if (options.recordHistory) {
      this.recordChange(before);
      this.callbacks.onTransformChange?.(this.modelInfo());
    }
    return this.modelInfo();
  }

  visibleBounds() {
    const bounds = new THREE.Box3();
    for (const part of this.parts) {
      const layer = this.layers.find((item) => item.id === part.layerId);
      if (!part.deleted && part.object.visible && layer?.visible && !layer.deleted) {
        bounds.expandByObject(part.object);
      }
    }
    return bounds;
  }

  modelInfo() {
    const bounds = this.visibleBounds();
    const size = bounds.isEmpty() ? new THREE.Vector3() : bounds.getSize(new THREE.Vector3());
    const activeParts = this.parts.filter((part) => !part.deleted && !this.layers.find((layer) => layer.id === part.layerId)?.deleted);
    return {
      dimensions: size.toArray(),
      triangles: activeParts.reduce((sum, part) => sum + part.triangles, 0),
      parts: activeParts.map(({ id, layerId, name, triangles, object }) =>
        ({ id, layerId, name, triangles, visible: object.visible, color: materialsOf(object)[0]?.color?.getHexString() ? '#' + materialsOf(object)[0].color.getHexString() : null })),
      layers: this.layers.filter((layer) => !layer.deleted).map(({ id, name, opacity, visible, parts }) =>
        ({ id, name, opacity, visible, partIds: parts.filter((part) => !part.deleted).map((part) => part.id) })),
    };
  }

  captureState() {
    const transform = (object) => ({
      position: object.position.toArray(),
      quaternion: object.quaternion.toArray(),
      scale: object.scale.toArray(),
    });
    return {
      assembly: this.model ? transform(this.model) : null,
      exploded: this.explodeAmount,
      explodeOrigins: [...this.explodeOrigins].map(([id, origin]) =>
        [id, { position: origin.position.toArray(), offset: origin.offset.toArray() }]),
      section: { enabled: this.sectionEnabled, cuts: { ...this.sectionCuts }, basis: this.sectionBasis ? { ...this.sectionBasis, right: [...this.sectionBasis.right], up: [...this.sectionBasis.up] } : null },
      layers: this.layers.map((layer) => ({
        id: layer.id, visible: layer.visible, deleted: !!layer.deleted,
        opacity: layer.opacity, transform: transform(layer.group),
      })),
      parts: this.parts.map((part) => ({
        id: part.id, deleted: !!part.deleted, visible: part.object.visible,
        sculptRevision: part.sculptRevision || 0,
        transform: transform(part.pivot),
        colors: materialsOf(part.object).map((mat) => mat.color?.getHexString() || null),
      })),
    };
  }

  beginHistoryGesture() {
    if (!this.gestureBefore && this.model) this.gestureBefore = this.captureState();
  }

  endHistoryGesture() {
    const before = this.gestureBefore;
    this.gestureBefore = null;
    if (before) this.recordChange(before);
  }

  recordChange(before) {
    if (this.historySuspended || this.gestureBefore || !before) return;
    if (JSON.stringify(before) === JSON.stringify(this.captureState())) return;
    this.undoStack.push(before);
    if (this.undoStack.length > this.historyLimit) this.undoStack.shift();
    this.redoStack = [];
    this.callbacks.onHistoryChange?.({ undo: this.undoStack.length, redo: 0 });
    this.pruneSculptRevisions();
  }

  pruneSculptRevisions() {
    // A long sculpting session must not retain every obsolete geometry copy.
    const used = new Map();
    const mark = (partId, revision) => {
      if (!used.has(partId)) used.set(partId, new Set());
      used.get(partId).add(revision || 0);
    };
    for (const part of this.parts) mark(part.id, part.sculptRevision || 0);
    for (const state of [...this.undoStack, ...this.redoStack]) {
      for (const entry of state.parts) mark(entry.id, entry.sculptRevision || 0);
    }
    for (const [id, versions] of this.sculptRevisions) {
      for (const [revision, geometry] of versions) {
        if (used.get(id)?.has(revision)) continue;
        // Only dispose old revisions that are not the displayed mesh.
        if (!this.parts.some((part) => part.object.geometry === geometry)) geometry.dispose();
        versions.delete(revision);
      }
    }
  }

  restoreState(snapshot) {
    if (!snapshot || !this.model) return;
    this.clearAnalysis();
    this.historySuspended = true;
    const restoreTransform = (object, data) => {
      if (!data) return;
      object.position.fromArray(data.position);
      object.quaternion.fromArray(data.quaternion);
      object.scale.fromArray(data.scale);
      object.updateMatrixWorld(true);
    };
    restoreTransform(this.model, snapshot.assembly);
    if (typeof snapshot.exploded === 'number') {
      this.explodeAmount = snapshot.exploded;
      this.explodeOrigins = new Map((snapshot.explodeOrigins || []).map(([id, origin]) =>
        [id, { position: new THREE.Vector3().fromArray(origin.position),
          offset: new THREE.Vector3().fromArray(origin.offset) }]));
    }
    if (snapshot.section) {
      this.sectionCuts = { ...snapshot.section.cuts };
      this.sectionBasis = snapshot.section.basis ? { ...snapshot.section.basis, right: [...snapshot.section.basis.right], up: [...snapshot.section.basis.up] } : null;
      this.setSectionEnabled(snapshot.section.enabled);
    }
    const knownLayerIds = new Set(snapshot.layers.map((entry) => entry.id));
    for (const layer of this.layers) {
      if (knownLayerIds.has(layer.id)) continue;
      layer.deleted = true;
      layer.group.visible = false;
    }
    for (const state of snapshot.layers) {
      const layer = this.layers.find((item) => item.id === state.id);
      if (!layer) continue;
      layer.deleted = false;
      layer.visible = state.visible;
      layer.group.visible = state.visible && !state.deleted;
      restoreTransform(layer.group, state.transform);
      this.setLayerOpacity(layer.id, state.opacity);
      layer.deleted = state.deleted;
    }
    const knownPartIds = new Set(snapshot.parts.map((entry) => entry.id));
    for (const part of this.parts) {
      if (!knownPartIds.has(part.id)) {
        // A duplicated mesh added after this snapshot must disappear on undo.
        part.deleted = true;
        part.object.visible = false;
      }
    }
    for (const state of snapshot.parts) {
      const part = this.parts.find((item) => item.id === state.id);
      if (!part) continue;
      part.deleted = state.deleted;
      part.object.visible = state.visible && !state.deleted;
      const versions = this.sculptRevisions.get(part.id);
      if (versions && versions.has(state.sculptRevision || 0)) {
        part.object.geometry = versions.get(state.sculptRevision || 0);
        part.sculptRevision = state.sculptRevision || 0;
      }
      restoreTransform(part.pivot, state.transform);
      materialsOf(part.object).forEach((mat, index) => {
        if (mat.color && state.colors[index]) mat.color.set('#' + state.colors[index]);
      });
    }
    this.selectParts([]);
    this.clearMeasurement();
    this.refreshBounds();
    if (this.sectionEnabled) this.updateSectionPlanes();
    this.historySuspended = false;
    this.callbacks.onTransformChange?.(this.modelInfo());
  }

  undo() {
    this.clearBooleanPreview();
    this.endHistoryGesture();
    if (!this.undoStack.length || !this.model) return false;
    const current = this.captureState();
    const previous = this.undoStack.pop();
    this.redoStack.push(current);
    this.restoreState(previous);
    this.callbacks.onHistoryChange?.({ undo: this.undoStack.length, redo: this.redoStack.length });
    this.pruneSculptRevisions();
    return true;
  }

  redo() {
    this.clearBooleanPreview();
    this.endHistoryGesture();
    if (!this.redoStack.length || !this.model) return false;
    const current = this.captureState();
    const next = this.redoStack.pop();
    this.undoStack.push(current);
    this.restoreState(next);
    this.callbacks.onHistoryChange?.({ undo: this.undoStack.length, redo: this.redoStack.length });
    this.pruneSculptRevisions();
    return true;
  }

  async insertPrimitive(type, size = 20) {
    const { createPrimitive } = await import('./cadModeling.js');
    const { group, name } = createPrimitive(type, size);
    // A new layer is reversible in the same undo stack as ordinary transforms.
    const info = this.addModel(group, name, { recordHistory: true });
    const latest = this.layers[this.layers.length - 1];
    this.selectParts(latest.parts.map((part) => part.id));
    return info;
  }

  clearBooleanPreview() {
    this.booleanGeneration++;
    const preview = this.booleanPreview;
    this.booleanPreview = null;
    if (!preview) return;
    for (const original of preview.originals) original.object.visible = original.visible;
    this.scene.remove(preview.mesh);
    preview.mesh.geometry.dispose();
    preview.mesh.material.dispose();
    this.renderer.shadowMap.needsUpdate = true;
  }

  async previewBooleanOperation(idA, idB, operation) {
    this.clearBooleanPreview();
    this.clearAnalysis();
    if (!idA || !idB || idA === idB) throw new Error('Escolha duas peças distintas.');
    const find = (id) => this.parts.find((part) => part.id === id && !part.deleted &&
      part.object.visible && this.layers.some((layer) =>
        layer.id === part.layerId && !layer.deleted && layer.visible));
    const a = find(idA), b = find(idB);
    if (!a || !b) throw new Error('Selecione duas peças visíveis.');
    if (this.explodeAmount) throw new Error('Restaure a montagem antes da operação booleana.');
    const generation = this.booleanGeneration;
    // Dynamic import preserves the light initial viewer bundle.
    const { computeBooleanGeometry } = await import('./cadBoolean.js');
    let geometry;
    try {
      geometry = await computeBooleanGeometry(a.object, b.object, operation);
    } catch (error) {
      // The default splitter is faster, but near-coplanar overlaps can
      // require constrained Delaunay clipping. Invalid inputs still fail.
      if (/malha|triângulos|topologia|coordenadas|simplifique/i.test(error?.message || '')) throw error;
      geometry = await computeBooleanGeometry(a.object, b.object, operation, true);
    }
    if (this.disposed || generation !== this.booleanGeneration) {
      geometry.dispose();
      return null;
    }
    const material = new THREE.MeshStandardMaterial({
      color: 0x59b6e8, roughness: 0.62, metalness: 0.04,
      transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: true,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = { union: 'União', difference: 'Diferença', intersection: 'Interseção' }[operation];
    mesh.userData.cadBooleanPreview = true;
    // Hide selection gizmos during preview, so the calculated result remains readable.
    this.setTransformMode(null);
    this.selectParts([]);
    const originals = [a, b].map((part) => ({ object: part.object, visible: part.object.visible }));
    for (const original of originals) original.object.visible = false;
    this.booleanPreview = { mesh, originals, idA, idB, operation };
    this.scene.add(mesh);
    this.renderer.shadowMap.needsUpdate = true;
    return { triangles: Math.floor(geometry.getAttribute('position').count / 3),
      operation, idA, idB, warning: geometry.userData.csgWarning || null };
  }

  confirmBooleanPreview() {
    const preview = this.booleanPreview;
    if (!preview) throw new Error('Pré-visualize o resultado antes de confirmar.');
    const resultGeometry = preview.mesh.geometry.clone();
    const name = preview.mesh.name + ' · ' + preview.idA + ' / ' + preview.idB;
    this.clearBooleanPreview();
    const before = this.captureState();
    const group = new THREE.Group();
    const material = new THREE.MeshStandardMaterial({
      color: 0x91b9e6, roughness: 0.62, metalness: 0.08, side: THREE.DoubleSide,
    });
    group.add(new THREE.Mesh(resultGeometry, material));
    group.children[0].name = name;
    try {
      this.addModel(group, name, { skipFit: true });
    } catch (error) {
      group.traverse((part) => {
        part.geometry?.dispose();
        part.material?.dispose();
      });
      throw error;
    }
    // Sources remain in the tree for recovery, but are hidden to show only
    // the resulting solid. Undo restores them and hides the added layer.
    for (const id of [preview.idA, preview.idB]) {
      const part = this.parts.find((item) => item.id === id);
      if (part) part.object.visible = false;
    }
    this.selectParts(this.layers[this.layers.length - 1].parts.map((part) => part.id));
    this.refreshBounds();
    this.recordChange(before);
    this.callbacks.onTransformChange?.(this.modelInfo());
    return this.modelInfo();
  }

  async exportModel(format, selectedOnly = false) {
    this.clearBooleanPreview();
    // Reset temporary heatmaps/markers, but keep user-made transforms intact.
    this.clearAnalysis();
    const { collectExportMeshes, exportCadMeshes } = await import('./cadModeling.js');
    const ids = selectedOnly ? [...this.selectedIds] : [];
    if (selectedOnly && !ids.length) throw new Error('Selecione uma peça para exportar.');
    const root = collectExportMeshes(this.parts, this.layers, ids);
    return exportCadMeshes(root, format);
  }

  deleteSelected() {
    this.clearBooleanPreview();
    this.clearAnalysis();
    if (!this.selectedIds.size) return false;
    const before = this.captureState();
    for (const part of this.parts) {
      if (!this.selectedIds.has(part.id)) continue;
      part.deleted = true;
      part.object.visible = false;
    }
    this.selectParts([]);
    this.refreshBounds();
    this.recordChange(before);
    this.callbacks.onTransformChange?.(this.modelInfo());
    return true;
  }

  setSectionEnabled(enabled) {
    this.clearAnalysis();
    const before = this.captureState();
    this.sectionEnabled = !!enabled;
    if (this.sectionEnabled) {
      this.applySectionMaterials();
      this.updateSectionPlanes();
    } else {
      this.restoreSectionMaterials();
    }
    this.renderer.shadowMap.needsUpdate = true;
    this.recordChange(before);
  }

  setSectionCut(side, amount) {
    this.clearAnalysis();
    if (!['left', 'bottom'].includes(side)) return;
    const before = this.captureState();
    const next = THREE.MathUtils.clamp(Number(amount) || 0, 0, 100);
    // Capture the camera's axes only when the first cut actually begins.
    if (this.sectionEnabled && next > 0 && !this.sectionBasis) this.captureSectionBasis();
    this.sectionCuts[side] = next;
    if (this.sectionCuts.left === 0 && this.sectionCuts.bottom === 0) this.sectionBasis = null;
    if (this.sectionEnabled) this.updateSectionPlanes();
    this.recordChange(before);
  }

  resetSectionCuts() {
    this.clearAnalysis();
    const before = this.captureState();
    this.sectionCuts = { left: 0, bottom: 0 };
    this.sectionBasis = null;
    if (this.sectionEnabled) this.updateSectionPlanes();
    this.recordChange(before);
  }

  applySectionMaterials() {
    for (const part of this.parts) {
      for (const material of materialsOf(part.object)) {
        if (!material) continue;
        if (!this.sectionMaterials.has(material)) {
          this.sectionMaterials.set(material, {
            clippingPlanes: material.clippingPlanes,
            clipIntersection: material.clipIntersection,
          });
        }
        material.clippingPlanes = this.sectionPlanes;
        // Either of the two independent section planes may remove a fragment.
        material.clipIntersection = false;
        material.needsUpdate = true;
      }
    }
  }

  restoreSectionMaterials() {
    for (const [material, original] of this.sectionMaterials) {
      material.clippingPlanes = original.clippingPlanes;
      material.clipIntersection = original.clipIntersection;
      material.needsUpdate = true;
    }
    this.sectionMaterials.clear();
  }

  captureSectionBasis() {
    if (!this.model) return;
    const bounds = this.visibleBounds();
    if (bounds.isEmpty()) return;
    this.camera.updateMatrixWorld(true);
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0).normalize();
    const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1).normalize();
    // Lock the world-space orientation AND extent at the start of the first cut.
    // Future camera rotations must not affect existing section planes.
    const corners = [
      [bounds.min.x, bounds.min.y, bounds.min.z], [bounds.min.x, bounds.min.y, bounds.max.z],
      [bounds.min.x, bounds.max.y, bounds.min.z], [bounds.min.x, bounds.max.y, bounds.max.z],
      [bounds.max.x, bounds.min.y, bounds.min.z], [bounds.max.x, bounds.min.y, bounds.max.z],
      [bounds.max.x, bounds.max.y, bounds.min.z], [bounds.max.x, bounds.max.y, bounds.max.z],
    ];
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    corners.forEach(([x, y, z]) => {
      const vertex = new THREE.Vector3(x, y, z);
      const projectedX = vertex.dot(right);
      const projectedY = vertex.dot(up);
      minX = Math.min(minX, projectedX); maxX = Math.max(maxX, projectedX);
      minY = Math.min(minY, projectedY); maxY = Math.max(maxY, projectedY);
    });
    const epsilon = Math.max(maxX - minX, maxY - minY, 1) * 0.0001;
    this.sectionBasis = {
      right: right.toArray(), up: up.toArray(),
      minX: minX - epsilon, maxX: maxX + epsilon,
      minY: minY - epsilon, maxY: maxY + epsilon,
    };
  }

  updateSectionPlanes() {
    if (!this.sectionEnabled || !this.model) return;
    // Before the first cut, follow the camera. Once cutting starts, preserve
    // the original world-space planes across view changes and orbiting.
    if (!this.sectionBasis) this.captureSectionBasis();
    const basis = this.sectionBasis;
    if (!basis) return;
    // No active cut: use the current view only to park the planes outside the
    // geometry; do not lock the orientation until a slider moves above zero.
    if (this.sectionCuts.left === 0 && this.sectionCuts.bottom === 0) this.sectionBasis = null;
    const right = new THREE.Vector3().fromArray(basis.right);
    const up = new THREE.Vector3().fromArray(basis.up);
    const leftCut = basis.minX + (basis.maxX - basis.minX) * this.sectionCuts.left / 100;
    const bottomCut = basis.minY + (basis.maxY - basis.minY) * this.sectionCuts.bottom / 100;
    this.sectionPlanes[0].setFromNormalAndCoplanarPoint(right, right.clone().multiplyScalar(leftCut));
    this.sectionPlanes[1].setFromNormalAndCoplanarPoint(up, up.clone().multiplyScalar(bottomCut));
  }

  refreshBounds() {
    if (!this.model) return;
    const bounds = this.visibleBounds();
    if (bounds.isEmpty()) {
      this.shadowFloor.visible = false;
      return;
    }
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const extent = Math.max(size.x, size.y, size.z, 1);
    this.radius = Math.max(size.length() / 2, 0.01);
    this.grid.scale.setScalar(extent / 120);
    this.grid.position.z = bounds.min.z - extent * 0.01;
    this.axes.scale.setScalar(extent / 120);
    this.shadowFloor.scale.set(extent * 2.5, extent * 2.5, 1);
    this.shadowFloor.position.set(center.x, center.y, bounds.min.z - extent * 0.004);
    this.shadowFloor.visible = this.layers.some((layer) => layer.visible && !layer.deleted && layer.opacity === 100);
    const lightDistance = extent * 3.5;
    if (this.lightDirection) {
      this.keyLight.position.copy(center).addScaledVector(this.lightDirection, lightDistance);
    } else {
      this.keyLight.position.set(center.x + extent * 1.35, center.y - extent * 1.5, center.z + lightDistance);
    }
    this.keyLight.target.position.copy(center);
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
  }

  setTransformTarget(scope, id) {
    this.transformScope = scope === 'multi' ? 'multi' : scope === 'all' ? 'all' : scope === 'part' ? 'part:' + String(id) : String(id);
    const object = this.transformScope === 'multi'
      ? this.groupPivot
      : this.transformScope === 'all'
      ? this.model
      : this.transformScope.startsWith('part:')
        ? this.parts.find((part) => part.id === this.transformScope.slice(5))?.pivot
        : this.layers.find((layer) => layer.id === this.transformScope)?.group;
    this.transformControls.detach();
    if (object && this.transformMode) {
      this.transformControls.attach(object);
      this.transformHelper.visible = true;
      this.transformControls.setSpace(this.transformMode === 'translate' ? 'world' : 'local');
    } else {
      this.transformHelper.visible = false;
    }
  }

  setTransformMode(mode) {
    this.transformMode = ['translate', 'rotate', 'scale'].includes(mode) ? mode : null;
    this.transformControls.setMode(this.transformMode || 'translate');
    if (this.selectedIds.size > 1) this.setTransformTarget('multi');
    else if (this.selectedIds.size === 1) this.setTransformTarget('part', [...this.selectedIds][0]);
    else this.setTransformTarget('none', '');
    // Free move is always available in the center; constrained arrows follow XYZ.
    this.renderer.domElement.style.cursor = this.measureMode ? 'crosshair' : 'grab';
  }

  updateTransformReadout() {
    if (!this.readoutActive || !this.transformMode || !this.transformControls.object) return;
    const target = this.transformControls.object;
    const selected = this.parts.filter((part) => this.selectedIds.has(part.id));
    if (!selected.length) return;
    const fmt = (value, digits = 2) => (Math.abs(value) < 1e-8 ? 0 : value).toLocaleString('pt-BR', {
      minimumFractionDigits: digits, maximumFractionDigits: digits, signDisplay: 'exceptZero',
    });
    let caption = '';
    if (selected.length === 1) {
      const pivot = selected[0].pivot;
      const baseline = this.originalPartTransforms.get(selected[0].id);
      if (!baseline) return;
      if (this.transformMode === 'translate') {
        const original = baseline.position.clone();
        const delta = pivot.position.clone().sub(original);
        caption = 'Δ posição  X ' + fmt(delta.x) + '  Y ' + fmt(delta.y) + '  Z ' + fmt(delta.z);
      } else if (this.transformMode === 'rotate') {
        const delta = pivot.quaternion.clone().multiply(baseline.quaternion.clone().invert());
        const euler = new THREE.Euler().setFromQuaternion(delta, 'XYZ');
        caption = 'Δ rotação  X ' + fmt(THREE.MathUtils.radToDeg(euler.x), 1) + '°  Y '
          + fmt(THREE.MathUtils.radToDeg(euler.y), 1) + '°  Z ' + fmt(THREE.MathUtils.radToDeg(euler.z), 1) + '°';
      } else {
        const ratios = pivot.scale.clone().divide(baseline.scale);
        caption = 'Escala  X ' + fmt(ratios.x * 100, 1) + '%  Y ' + fmt(ratios.y * 100, 1)
          + '%  Z ' + fmt(ratios.z * 100, 1) + '%';
      }
    } else if (this.transformMode === 'translate' && this.groupDrag) {
      const initial = new THREE.Vector3().setFromMatrixPosition(this.groupDrag.initial);
      const delta = this.groupPivot.position.clone().sub(initial);
      caption = 'Δ grupo  X ' + fmt(delta.x) + '  Y ' + fmt(delta.y) + '  Z ' + fmt(delta.z);
    } else if (this.groupDrag) {
      const before = new THREE.Vector3(), beforeQuat = new THREE.Quaternion(), beforeScale = new THREE.Vector3();
      this.groupDrag.initial.decompose(before, beforeQuat, beforeScale);
      if (this.transformMode === 'rotate') {
        const change = this.groupPivot.quaternion.clone().multiply(beforeQuat.invert());
        const angle = 2 * Math.acos(THREE.MathUtils.clamp(Math.abs(change.w), -1, 1));
        caption = 'Δ rotação do grupo  ' + fmt(THREE.MathUtils.radToDeg(angle), 1) + '°';
      } else {
        caption = 'Escala do grupo  ' + fmt(this.groupPivot.scale.x / beforeScale.x * 100, 1) + '%';
      }
    }
    this.transformReadout.textContent = caption;
    this.transformReadout.hidden = !caption;
    target.updateWorldMatrix(true, false);
    this.readoutWorldPosition.setFromMatrixPosition(target.matrixWorld);
    this.positionTransformReadout();
  }

  positionTransformReadout() {
    if (!this.readoutActive || this.transformReadout.hidden) return;
    const point = this.readoutWorldPosition.clone().project(this.camera);
    if (point.z < -1 || point.z > 1) { this.transformReadout.hidden = true; return; }
    const x = (point.x * 0.5 + 0.5) * this.container.clientWidth;
    const y = (-point.y * 0.5 + 0.5) * this.container.clientHeight;
    this.transformReadout.style.left = THREE.MathUtils.clamp(x, 88, Math.max(88, this.container.clientWidth - 88)) + 'px';
    this.transformReadout.style.top = THREE.MathUtils.clamp(y - 66, 12, Math.max(12, this.container.clientHeight - 35)) + 'px';
  }

  duplicatePart(id) {
    this.clearAnalysis();
    const source = this.parts.find((part) => part.id === String(id) && !part.deleted);
    if (!source) return null;
    const before = this.captureState();
    const newId = String(this.nextPartId++);
    const pivot = new THREE.Group();
    pivot.name = 'Pivô · ' + source.name + ' (cópia)';
    pivot.position.copy(source.pivot.position);
    pivot.quaternion.copy(source.pivot.quaternion);
    pivot.scale.copy(source.pivot.scale);
    source.pivot.parent.add(pivot);
    const mesh = source.object.clone(false);
    mesh.geometry = source.object.geometry.clone();
    mesh.material = Array.isArray(source.object.material)
      ? source.object.material.map((material) => material.clone())
      : source.object.material.clone();
    mesh.userData = { ...source.object.userData, cadPartId: newId, cadEdges: null };
    mesh.name = source.name + ' (cópia)';
    mesh.visible = true;
    for (const mat of materialsOf(mesh)) {
      const original = mat.userData?.cadSelectionEmissive;
      if (original && mat.emissive) {
        mat.emissive.copy(original.color);
        mat.emissiveIntensity = original.intensity;
        delete mat.userData.cadSelectionEmissive;
      }
    }
    mesh.position.copy(source.object.position);
    mesh.quaternion.copy(source.object.quaternion);
    mesh.scale.copy(source.object.scale);
    pivot.add(mesh);
    const bounds = this.visibleBounds();
    const offset = Math.max(bounds.getSize(new THREE.Vector3()).length() * .025, .01);
    // Small lateral offset makes the duplicate discernible and independently selectable.
    pivot.position.x += offset;
    const part = { id: newId, layerId: source.layerId, name: mesh.name,
      triangles: trianglesIn(mesh), object: mesh, pivot };
    this.parts.push(part);
    this.layers.find((layer) => layer.id === source.layerId).parts.push(part);
    this.originalPartTransforms.set(newId, {
      position: pivot.position.clone(), quaternion: pivot.quaternion.clone(), scale: pivot.scale.clone(),
    });
    if (this.sectionEnabled) this.applySectionMaterials();
    this.selectParts([newId]);
    this.refreshBounds();
    this.recordChange(before);
    const info = this.modelInfo();
    this.callbacks.onTransformChange?.(info);
    return info;
  }

  setPrecisionSnap(enabled) {
    this.snapActive = Boolean(enabled);
    this.transformControls.setTranslationSnap(this.snapActive ? 0.1 : null);
    this.transformControls.setRotationSnap(this.snapActive ? THREE.MathUtils.degToRad(10) : null);
    this.transformControls.setScaleSnap(this.snapActive ? 0.1 : null);
  }

  setUniformScale(locked) {
    this.transformUniform = !!locked;
  }

  setPartColor(id, hex) {
    this.clearAnalysis();
    const part = this.parts.find((item) => item.id === id);
    if (!part || !/^#[0-9a-f]{6}$/i.test(hex)) return;
    const before = this.captureState();
    const next = new THREE.Color(hex);
    materialsOf(part.object).forEach((material) => {
      if (material.color) material.color.copy(next);
    });
    this.recordChange(before);
    return this.modelInfo();
  }

  setPartsColor(ids, hex) {
    this.clearAnalysis();
    if (!Array.isArray(ids) || !/^#[0-9a-f]{6}$/i.test(hex)) return;
    const before = this.captureState();
    const selection = new Set(ids.map(String));
    for (const part of this.parts) {
      if (!selection.has(part.id) || part.deleted) continue;
      for (const material of materialsOf(part.object)) {
        if (material.color) material.color.set(hex);
      }
    }
    this.recordChange(before);
    return this.modelInfo();
  }

  setLayerColor(layerId, hex) {
    const layer = this.layers.find((item) => item.id === layerId);
    if (!layer || !/^#[0-9a-f]{6}$/i.test(hex)) return;
    this.setPartsColor(layer.parts.map((part) => part.id), hex);
    return this.modelInfo();
  }

  getTransform(scope, id) {
    const object = scope === 'all' ? this.model : this.layers.find((layer) => layer.id === id)?.group;
    if (!object) return null;
    return {
      position: object.position.toArray(),
      rotation: [object.rotation.x, object.rotation.y, object.rotation.z].map((angle) => angle * 180 / Math.PI),
      scale: object.scale.toArray(),
    };
  }

  setTransform(scope, id, kind, axis, value) {
    this.clearAnalysis();
    const object = scope === 'all' ? this.model : this.layers.find((layer) => layer.id === id)?.group;
    if (!object || !['position', 'rotation', 'scale'].includes(kind) || ![0, 1, 2].includes(axis) || !Number.isFinite(value)) return null;
    const before = this.captureState();
    if (kind === 'rotation') object.rotation[['x', 'y', 'z'][axis]] = value * Math.PI / 180;
    else if (kind === 'scale') {
      if (value <= 0 || value > 10000) return null;
      object.scale.setComponent(axis, value);
    } else object.position.setComponent(axis, value);
    object.updateMatrixWorld(true);
    this.clearMeasurement();
    this.refreshBounds();
    this.recordChange(before);
    return this.getTransform(scope, id);
  }

  setLayerOpacity(id, opacity) {
    this.clearAnalysis();
    const layer = this.layers.find((item) => item.id === id);
    if (!layer || layer.deleted) return;
    const before = this.captureState();
    layer.opacity = Math.max(0, Math.min(100, Number(opacity)));
    layer.parts.forEach(({ object }) => materialsOf(object).forEach((material) => {
      material.transparent = layer.opacity < 100;
      material.opacity = layer.opacity / 100;
      material.depthWrite = layer.opacity === 100;
      material.needsUpdate = true;
      object.castShadow = layer.opacity === 100;
    }));
    this.refreshBounds();
    this.recordChange(before);
  }

  setLayerVisible(id, visible) {
    this.clearAnalysis();
    const layer = this.layers.find((item) => item.id === id);
    if (!layer || layer.deleted) return;
    const before = this.captureState();
    layer.visible = !!visible;
    layer.group.visible = !!visible;
    if (!visible) this.selectParts([...this.selectedIds].filter((partId) => !layer.parts.some((part) => part.id === partId)));
    this.refreshBounds();
    this.recordChange(before);
  }

  removeLayer(id) {
    this.clearAnalysis();
    const index = this.layers.findIndex((layer) => layer.id === id);
    if (index < 0) return this.modelInfo();
    const layer = this.layers[index];
    if (layer.deleted) return this.modelInfo();
    const before = this.captureState();
    this.selectParts([...this.selectedIds].filter((partId) => !layer.parts.some((part) => part.id === partId)));
    this.clearMeasurement();
    layer.deleted = true;
    layer.group.visible = false;
    this.selectParts([...this.selectedIds]);
    this.refreshBounds();
    this.recordChange(before);
    const info = this.modelInfo();
    this.callbacks.onTransformChange?.(info);
    return info;
  }

  fit() {
    if (!this.model) return;
    this.cameraMotion = null;
    const fov = this.perspective.fov * Math.PI / 180;
    const distance = Math.max(this.radius / Math.sin(fov / 2) * 1.28, 1);
    this.baseDistance = distance;
    const bounds = this.visibleBounds();
    const target = bounds.isEmpty() ? new THREE.Vector3() : bounds.getCenter(new THREE.Vector3());
    const direction = this.camera.position.clone().sub(this.controls.target).normalize();
    if (direction.lengthSq() === 0) direction.set(1, -1, 0.8).normalize();
    this.perspective.position.copy(target).addScaledVector(direction, distance);
    this.orthographic.position.copy(target).addScaledVector(direction, distance);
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
    this.transformControls.camera = this.camera;
    this.resize();
    this.controls.update();
    this.notifyOrientation();
  }

  illuminateFromCurrentView() {
    if (!this.model) return;
    const bounds = this.visibleBounds();
    if (bounds.isEmpty()) return;
    // Freeze the light's viewing direction at the instant the button is pressed.
    // Orbiting afterwards changes the camera only; the light stays put.
    const center = bounds.getCenter(new THREE.Vector3());
    const direction = this.camera.getWorldPosition(new THREE.Vector3()).sub(center);
    if (direction.lengthSq() < 1e-10) this.camera.getWorldDirection(direction).negate();
    this.lightDirection = direction.normalize();
    this.refreshBounds();
    this.keyLight.target.updateMatrixWorld(true);
    this.keyLight.updateMatrixWorld(true);
    this.renderer.shadowMap.needsUpdate = true;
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
    this.clearAnalysis();
    this.wireframe = !!value;
    this.parts.forEach(({ object }) => materialsOf(object).forEach((mat) => {
      mat.wireframe = this.wireframe && !this.selectedIds.has(object.userData.cadPartId);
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
      // Never draw triangle/inner-surface edges over a selected prosthetic part.
      // Depth-tested edges are reserved for unselected meshes and only when explicitly enabled.
      if (this.edgesVisible && !this.selectedIds.has(object.userData.cadPartId)) {
        const edges = new THREE.LineSegments(
          new THREE.EdgesGeometry(object.geometry, 28),
          new THREE.LineBasicMaterial({
            color: this.isDark ? 0x0a1627 : 0x26394d,
            transparent: true, opacity: 0.65, depthTest: true, depthWrite: false,
          }),
        );
        edges.raycast = () => {};
        object.add(edges);
        object.userData.cadEdges = edges;
      }
    });
  }

  applyGroupTransform() {
    if (!this.groupDrag) return;
    this.groupPivot.updateMatrixWorld(true);
    const delta = new THREE.Matrix4().multiplyMatrices(
      this.groupPivot.matrixWorld,
      this.groupDrag.initial.clone().invert(),
    );
    this.groupDrag.members.forEach(({ object, world }) => {
      object.parent.updateWorldMatrix(true, false);
      const local = new THREE.Matrix4()
        .copy(object.parent.matrixWorld).invert()
        .multiply(delta).multiply(world);
      local.decompose(object.position, object.quaternion, object.scale);
      object.updateMatrixWorld(true);
    });
  }

  selectParts(ids) {
    const selectable = new Set(this.parts
      .filter((part) => !part.deleted && part.object.visible &&
        this.layers.find((layer) => layer.id === part.layerId && !layer.deleted)?.visible)
      .map((part) => part.id));
    // Selection order is intentional: first click is A; Shift + click is B.
    this.selectedIds = new Set(ids.map(String).filter((id) => selectable.has(id)));
    // Selection is represented by a subtle material tint, not geometry edges.
    // EdgesGeometry with depthTest:false leaked hidden/internal dental surfaces
    // through the visible mesh, producing cyan lines across the prosthesis.
    for (const part of this.parts) {
      materialsOf(part.object).forEach((material) => {
        const original = material.userData?.cadSelectionEmissive;
        if (original && material.emissive) {
          material.emissive.copy(original.color);
          material.emissiveIntensity = original.intensity;
          delete material.userData.cadSelectionEmissive;
        }
        // Wireframe lines must never appear on the active selection.
        material.wireframe = this.wireframe;
      });
    }
    const chosen = [...this.selectedIds].map((id) => this.parts.find((part) => part.id === id)).filter(Boolean);
    chosen.forEach((part) => {
      materialsOf(part.object).forEach((material) => {
        if (!material.emissive) return;
        material.userData.cadSelectionEmissive = {
          color: material.emissive.clone(),
          intensity: material.emissiveIntensity,
        };
        material.emissive.setHex(0x1c78bd);
        material.emissiveIntensity = 0.22;
        material.wireframe = false;
      });
    });
    // Refresh optional edge helpers AFTER selection changes; this disposes stale
    // helpers from previously selected parts as well.
    this.updateEdges();
    this.selected = chosen.length === 1 ? chosen[0].object : null;
    if (chosen.length > 1) {
      const bounds = new THREE.Box3();
      chosen.forEach((part) => bounds.expandByObject(part.object));
      this.groupPivot.position.copy(bounds.getCenter(new THREE.Vector3()));
      this.groupPivot.rotation.set(0, 0, 0);
      this.groupPivot.scale.set(1, 1, 1);
      this.groupPivot.updateMatrixWorld(true);
      this.setTransformTarget('multi');
    } else if (chosen.length === 1) {
      this.setTransformTarget('part', chosen[0].id);
    } else {
      this.setTransformTarget('none', '');
    }
    this.callbacks.onSelect?.(chosen.map(({ id, layerId, name, triangles }) =>
      ({ id, layerId, name, triangles })));
  }

  selectPart(id, additive = false) {
    const ids = additive ? new Set(this.selectedIds) : new Set();
    if (id != null) {
      const key = String(id);
      if (additive && ids.has(key)) ids.delete(key);
      else ids.add(key);
    }
    this.selectParts([...ids]);
  }

  setPartVisible(id, visible) {
    this.clearAnalysis();
    const part = this.parts.find((item) => item.id === id);
    if (part && !part.deleted) {
      const before = this.captureState();
      part.object.visible = !!visible;
      this.renderer.shadowMap.needsUpdate = true;
      if (!visible && this.selectedIds.has(String(id))) this.selectParts([...this.selectedIds].filter((key) => key !== String(id)));
      this.recordChange(before);
    }
  }

  setExplode(amount) {
    this.clearAnalysis();
    const next = THREE.MathUtils.clamp(Number(amount) || 0, 0, 100);
    const before = this.captureState();
    if (next > 0 && this.explodeAmount === 0) {
      const bounds = this.visibleBounds();
      this.explodeCenter.copy(bounds.isEmpty() ? new THREE.Vector3() : bounds.getCenter(new THREE.Vector3()));
      this.explodeOrigins.clear();
      for (const part of this.parts) {
        if (part.deleted) continue;
        part.pivot.updateWorldMatrix(true, false);
        const center = new THREE.Box3().setFromObject(part.object).getCenter(new THREE.Vector3());
        const direction = center.sub(this.explodeCenter);
        if (direction.lengthSq() < 1e-10) direction.set(Math.cos(Number(part.id) * 2.4), Math.sin(Number(part.id) * 2.4), .3);
        direction.normalize();
        // Store local-space origins so restoring 0 always gives the exact initial assembly.
        const parent = part.pivot.parent;
        parent.updateWorldMatrix(true, false);
        const worldOffset = Math.max(bounds.getSize(new THREE.Vector3()).length() * .9, 1);
        const localDirection = direction.clone().transformDirection(parent.matrixWorld.clone().invert());
        const localOffset = localDirection.multiplyScalar(worldOffset);
        this.explodeOrigins.set(part.id, { position: part.pivot.position.clone(), offset: localOffset });
      }
    }
    for (const part of this.parts) {
      const origin = this.explodeOrigins.get(part.id);
      if (!origin) continue;
      part.pivot.position.copy(origin.position).addScaledVector(origin.offset, next / 100);
      part.pivot.updateMatrixWorld(true);
    }
    this.explodeAmount = next;
    if (next === 0) this.explodeOrigins.clear();
    this.refreshBounds();
    this.renderer.shadowMap.needsUpdate = true;
    this.recordChange(before);
    this.callbacks.onTransformChange?.(this.modelInfo());
  }

  clearAnalysis() {
    this.analysisGeneration++;
    if (this.analysisOverlay) {
      this.overlay.remove(this.analysisOverlay);
      this.analysisOverlay.geometry.dispose();
      this.analysisOverlay.material.dispose();
      this.analysisOverlay = null;
    }
    if (this.thicknessOverlay) {
      const { mesh, geometry, material } = this.thicknessOverlay;
      const currentGeometry = mesh.geometry;
      const currentMaterials = materialsOf(mesh);
      // Restore the original mesh and retain user-selected colors.
      mesh.geometry = geometry;
      mesh.material = material;
      if (this.sectionEnabled) {
        for (const item of currentMaterials) this.sectionMaterials.delete(item);
      }
      if (currentGeometry !== geometry) currentGeometry.dispose();
      for (const item of currentMaterials) {
        if (!materialsOf(mesh).includes(item)) item.dispose();
      }
      this.thicknessOverlay = null;
      this.selectParts([...this.selectedIds]);
    }
    this.callbacks.onAnalysisReset?.();
  }

  async detectInterferenceForParts(idA, idB) {
    this.clearAnalysis();
    const a = this.parts.find((part) => part.id === String(idA) && !part.deleted && part.object.visible);
    const b = this.parts.find((part) => part.id === String(idB) && !part.deleted && part.object.visible);
    if (!a || !b || a === b) throw Error('Selecione duas peças visíveis e diferentes.');
    const generation = this.analysisGeneration;
    const { detectInterference } = await import('./cadAnalysis.js');
    if (this.disposed || generation !== this.analysisGeneration) return null;
    const result = detectInterference(a.object, b.object);
    if (result.points.length) {
      const geometry = new THREE.BufferGeometry().setFromPoints(result.points);
      const points = new THREE.Points(geometry, new THREE.PointsMaterial({
        color: 0xff394d, size: 7, sizeAttenuation: false,
        transparent: true, opacity: 0.95, depthTest: false, depthWrite: false,
      }));
      points.renderOrder = 5;
      points.raycast = () => {};
      this.overlay.add(points);
      this.analysisOverlay = points;
    }
    return {
      count: result.count, tested: result.tested,
      boundsOverlap: result.boundsOverlap, approximation: true,
    };
  }

  async showThicknessMap(id) {
    this.clearAnalysis();
    const part = this.parts.find((item) => item.id === String(id) && !item.deleted && item.object.visible);
    if (!part) throw Error('Selecione uma peça visível para analisar.');
    const generation = this.analysisGeneration;
    const { analyzeThickness } = await import('./cadAnalysis.js');
    if (this.disposed || generation !== this.analysisGeneration) return null;
    // Compute first so a validation error leaves the current selection intact.
    const result = analyzeThickness(part.object);
    this.selectParts([]);
    const mesh = part.object;
    const originalMaterial = materialsOf(mesh)[0];
    const material = new THREE.MeshStandardMaterial({
      color: 0xffffff, vertexColors: true, side: THREE.DoubleSide,
      roughness: 0.75, metalness: 0, flatShading: false,
      transparent: !!originalMaterial?.transparent,
      opacity: originalMaterial?.opacity ?? 1,
      depthWrite: originalMaterial?.depthWrite ?? true,
      clippingPlanes: this.sectionEnabled ? this.sectionPlanes : [],
    });
    this.thicknessOverlay = { mesh, geometry: mesh.geometry, material: mesh.material };
    mesh.geometry = result.geometry;
    mesh.material = material;
    return {
      min: result.min, max: result.max, readings: result.readings,
      total: result.total, approximation: true,
    };
  }

  setMeasureType(type) {
    if (!['distance', 'angle', 'diameter', 'radius', 'thickness'].includes(type)) return;
    this.measureType = type;
    this.clearMeasurement();
  }

  clearAllMeasurements() {
    for (const measurement of this.measurements) {
      measurement.label?.remove();
      for (const item of measurement.objects) {
        this.overlay.remove(item);
        disposeMesh(item);
      }
    }
    this.measurements = [];
    this.callbacks.onMeasurementsChange?.([]);
  }

  removeMeasurement(id) {
    const i = this.measurements.findIndex((item) => item.id === id);
    if (i < 0) return;
    this.measurements[i].label?.remove();
    for (const item of this.measurements[i].objects) {
      this.overlay.remove(item);
      disposeMesh(item);
    }
    this.measurements.splice(i, 1);
    this.callbacks.onMeasurementsChange?.(this.measurements.map(({ id, type, value }) => ({ id, type, value })));
  }

  positionMeasurementLabels() {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    for (const item of this.measurements) {
      const p = item.anchor.clone().project(this.camera);
      const visible = p.z >= -1 && p.z <= 1 && Math.abs(p.x) <= 1.1 && Math.abs(p.y) <= 1.1;
      item.label.hidden = !visible;
      if (!visible) continue;
      item.label.style.left = ((p.x + 1) * .5 * width) + 'px';
      item.label.style.top = ((1 - p.y) * .5 * height - 14) + 'px';
    }
  }

  setMeasure(enabled) {
    this.measureMode = !!enabled;
    if (enabled) this.setTransformMode(null);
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
    const hits = caster.intersectObjects(this.parts.filter((part) => !part.deleted && part.object.visible && this.layers.find((layer) => layer.id === part.layerId && !layer.deleted)?.visible).map((part) => part.object), false);
    if (!hits.length) {
      if (!this.measureMode && !this.transformControls.axis && !event.shiftKey) this.selectParts([]);
      return;
    }
    const hit = hits[0];
    if (!this.measureMode) {
      if (this.transformControls.axis || this.transformDragging) return;
      this.selectPart(hit.object.userData.cadPartId, event.shiftKey);
      return;
    }


    const type = this.measureType;
    const needed = type === 'angle' ? 3 : type === 'thickness' ? 1 : 2;
    if (this.measurePoints.length >= needed) this.clearMeasurement();
    const position = hit.point.clone();
    const marker = new THREE.Mesh(
      new THREE.SphereGeometry(Math.max(this.radius * 0.012, 0.05), 12, 12),
      new THREE.MeshBasicMaterial({ color: 0xffbf69, depthTest: false }),
    );
    marker.position.copy(position);
    marker.renderOrder = 3;
    this.overlay.add(marker);
    this.markers.push(marker);
    this.measurePoints.push(position);

    if (this.measurePoints.length < needed) {
      this.callbacks.onMeasure?.({ type, points: this.measurePoints.map((p) => p.toArray()), distance: null });
      return;
    }
    let value;
    if (type === 'angle') {
      const v1 = this.measurePoints[0].clone().sub(this.measurePoints[1]);
      const v2 = this.measurePoints[2].clone().sub(this.measurePoints[1]);
      value = THREE.MathUtils.radToDeg(v1.angleTo(v2));
    } else if (type === 'thickness') {
      // First-hit thickness of a closed mesh along the reverse surface normal.
      // This is a directional sample, NOT a global minimum-thickness analysis.
      if (!hit.face) {
        this.clearMeasurement();
        this.callbacks.onMeasure?.({ type, error: 'Esta superfície não possui uma normal válida.' });
        return;
      }
      const normalMatrix = new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld);
      const normal = hit.face.normal.clone().applyMatrix3(normalMatrix).normalize();
      const epsilon = Math.max(this.radius * 0.00001, 0.000001);
      const innerRay = new THREE.Raycaster(position.clone().addScaledVector(normal, -epsilon * 4), normal.clone().negate(), epsilon * 2);
      const intersections = innerRay.intersectObject(hit.object, false);
      if (!intersections.length) {
        this.clearMeasurement();
        this.callbacks.onMeasure?.({ type, error: 'Espessura indisponível neste ponto. Experimente uma superfície fechada.' });
        return;
      }
      const exit = intersections[0].point;
      this.measurePoints.push(exit);
      value = position.distanceTo(exit);
    } else {
      value = this.measurePoints[0].distanceTo(this.measurePoints[1]);
      if (type === 'radius') value /= 2;
    }
    if (!Number.isFinite(value)) {
      this.clearMeasurement();
      return;
    }
    const objects = [...this.markers];
    const vertices = type === 'angle'
      ? [this.measurePoints[0], this.measurePoints[1], this.measurePoints[2]]
      : [this.measurePoints[0], this.measurePoints[1]];
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(vertices),
      new THREE.LineBasicMaterial({ color: 0xffbf69, depthTest: false }),
    );
    line.renderOrder = 3;
    this.overlay.add(line);
    objects.push(line);
    const label = document.createElement('span');
    label.className = 'cad-dimension-label';
    const unit = type === 'angle' ? '°' : this.callbacks.getMeasurementUnit?.() || '';
    const number = value.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
    label.textContent = number + (unit === '°' ? '°' : unit ? ' ' + unit : '');
    label.style.pointerEvents = 'none';
    this.container.appendChild(label);
    const anchor = type === 'angle' ? this.measurePoints[1].clone()
      : this.measurePoints[0].clone().add(this.measurePoints[1]).multiplyScalar(.5);
    this.measurements.push({ id: this.nextMeasurementId++, type, value, objects, label, anchor });
    this.markers = [];
    this.measurePoints = [];
    this.callbacks.onMeasurementsChange?.(this.measurements.map(({ id, type, value: number }) => ({ id, type, value: number })));
    this.callbacks.onMeasure?.({ type, value, distance: type === 'angle' ? null : value, points: vertices.map((p) => p.toArray()) });
  }

  snapshot() {
    if (this.sectionEnabled) this.updateSectionPlanes();
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL('image/png');
  }

  dispose() {
    this.clearBooleanPreview();
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.finishSculptStroke(false);
    this.renderer.domElement.removeEventListener('pointerdown', this.onSculptDown, true);
    this.renderer.domElement.removeEventListener('pointermove', this.onSculptMove, true);
    this.renderer.domElement.removeEventListener('pointerup', this.onSculptUp, true);
    this.renderer.domElement.removeEventListener('pointercancel', this.onSculptCancel, true);
    this.scene.remove(this.sculptCursor);
    this.sculptCursor.geometry.dispose();
    this.sculptCursor.material.dispose();
    this.renderer.domElement.removeEventListener('pointerdown', this.onPrimitiveDown, true);
    this.renderer.domElement.removeEventListener('pointermove', this.onPrimitiveMove, true);
    this.renderer.domElement.removeEventListener('pointerup', this.onPrimitiveUp, true);
    this.renderer.domElement.removeEventListener('pointercancel', this.onPrimitiveCancel, true);
    this.primitiveReadout.remove();
    this.renderer.domElement.removeEventListener('pointerdown', this.pointerDown);
    this.renderer.domElement.removeEventListener('pointerup', this.pointerUp);
    this.controls.removeEventListener('change', this.onControlsChange);
    this.controls.removeEventListener('start', this.onControlStart);
    this.controls.dispose();
    window.removeEventListener('keydown', this.onModifierDown);
    window.removeEventListener('keyup', this.onModifierUp);
    window.removeEventListener('blur', this.onWindowBlur);
    this.clearModel();
    this.transformControls.dispose();
    this.scene.remove(this.transformHelper);
    this.scene.remove(this.groupPivot);
    disposeMesh(this.grid);
    disposeMesh(this.axes);
    disposeMesh(this.shadowFloor);
    this.keyLight.shadow.dispose();
    this.renderer.dispose();
    this.transformReadout.remove();
    this.renderer.domElement.remove();
  }
}
