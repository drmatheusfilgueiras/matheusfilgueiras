import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Helmet } from 'react-helmet';
import {
  ArrowLeft, Box, Check, ChevronDown, CircleHelp, Crosshair, Download,
  Eye, EyeOff, FileBox, FileUp, Focus, Grid3X3, Layers3, LoaderCircle,
  Lock, LockOpen, Maximize2, Monitor, Moon, Move3D, PanelRightClose, PanelRightOpen, Rotate3D, Ruler,
  Copy, Expand, Palette, ScanSearch, Redo2, Scan, Scissors, Sun, Undo2, UploadCloud, X,
  Shapes, Save, Combine, Brush,
} from 'lucide-react';
import Seo from '@/components/Seo';
import CadViewCube from '@/components/CadViewCube';
import './CadViewerPage.css';

const STEP_EXTENSIONS = ['step', 'stp'];
const FORMATS = '.stl,.obj,.ply,.step,.stp';
const SAMPLE_NAME = 'Exemplo de conjunto mecânico';
const formatNumber = (number) => Number(number).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
const fileSize = (bytes) => bytes ? (bytes / 1024 / 1024).toFixed(2).replace('.', ',') + ' MB' : 'Exemplo integrado';

export default function CadViewerPage() {
  const mountRef = useRef(null);
  const cubeRef = useRef(null);
  const fileInputRef = useRef(null);
  const viewerRef = useRef(null);
  const workerRef = useRef(null);
  const aliveRef = useRef(true);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState('');
  const [filename, setFilename] = useState('');
  const [model, setModel] = useState(null);
  const [format, setFormat] = useState('');
  const [bytes, setBytes] = useState(0);
  const [selected, setSelected] = useState(null);
  const [measurement, setMeasurement] = useState(null);
  const [measureMode, setMeasureMode] = useState(false);
  const [measureType, setMeasureType] = useState('distance');
  const [measurements, setMeasurements] = useState([]);
  const [expandedView, setExpandedView] = useState(0);
  const [unit, setUnit] = useState('mm');
  const measurementUnitRef = useRef('mm');
  const [projection, setProjection] = useState('perspective');
  const [inspectorCollapsed, setInspectorCollapsed] = useState(false);
  const [activeInspectorTool, setActiveInspectorTool] = useState('info');
  const [workspaceMode, setWorkspaceMode] = useState('view');
  const [primitiveType, setPrimitiveType] = useState('box');
  const [primitiveDrawing, setPrimitiveDrawing] = useState(false);
  const [exportFormat, setExportFormat] = useState('stl');
  const [exportSelectedOnly, setExportSelectedOnly] = useState(false);
  const [modelingBusy, setModelingBusy] = useState(false);
  const [modelingMessage, setModelingMessage] = useState('');
  const [booleanOperation, setBooleanOperation] = useState('difference');
  const [booleanBusy, setBooleanBusy] = useState(false);
  const [booleanPreview, setBooleanPreview] = useState(null);
  const [booleanError, setBooleanError] = useState('');
  const [sculptBrush, setSculptBrush] = useState('smooth');
  const [sculptRadius, setSculptRadius] = useState(5);
  const [sculptStrength, setSculptStrength] = useState(25);
  const [sculptDrawing, setSculptDrawing] = useState(false);
  const [sculptError, setSculptError] = useState('');
  const [grid, setGrid] = useState(true);
  const [axes, setAxes] = useState(true);
  const [edges, setEdges] = useState(false);
  const [wireframe, setWireframe] = useState(false);
  const [background, setBackground] = useState('dark');
  const [showHelp, setShowHelp] = useState(false);
  measurementUnitRef.current = STEP_EXTENSIONS.includes(format) ? 'mm' : unit;
  const [transformScope, setTransformScope] = useState(null);
  const PALETTE = ['#d7e4f2', '#f1f5f9', '#f2c6b8', '#e7a6b8', '#e7d494', '#a7c9bc', '#93bde5', '#6f7e96'];
  const [transformMode, setTransformMode] = useState(null);
  const [uniformScale, setUniformScale] = useState(true);
  const [history, setHistory] = useState({ undo: 0, redo: 0 });
  const [sectionMode, setSectionMode] = useState(false);
  const [sectionCuts, setSectionCuts] = useState({ left: 0, bottom: 0 });
  const [analysisMode, setAnalysisMode] = useState('collision');
  const [analysisBusy, setAnalysisBusy] = useState(false);
  const [analysisResult, setAnalysisResult] = useState(null);
  const [analysisError, setAnalysisError] = useState('');

  useEffect(() => {
    aliveRef.current = true;
    let cancelled = false;
    let engine = null;
    import('../lib/cadEngine.js')
      .then(({ CadEngine }) => {
        if (cancelled || !mountRef.current) return;
        engine = new CadEngine(mountRef.current, {
          onSelect: (parts) => {
            if (cancelled) return;
            setSelected(parts);
            setTransformScope(parts.length > 1 ? 'multi' : parts.length === 1 ? 'part:' + parts[0].id : null);
          },
          onTransformChange: (info) => {
            if (cancelled) return;
            setModel(info);
            setSectionMode(engine.sectionEnabled);
            setSectionCuts({ ...engine.sectionCuts });
            setExpandedView(engine.explodeAmount);
          },
          onHistoryChange: (next) => { if (!cancelled) setHistory(next); },
          onMeasure: (result) => { if (!cancelled) setMeasurement(result); },
          onMeasurementsChange: (items) => { if (!cancelled) setMeasurements(items); },
          onAnalysisReset: () => {
            if (!cancelled) { setAnalysisResult(null); setAnalysisError(''); }
          },
          onSculptDrawing: (drawing) => { if (!cancelled) setSculptDrawing(drawing); },
          onSculptError: (message) => { if (!cancelled) setSculptError(message); },
          onPrimitiveDrawing: (drawing) => { if (!cancelled) setPrimitiveDrawing(drawing); },
          onPrimitiveCreated: (info) => {
            if (cancelled) return;
            setModel(info);
            setFilename('Modelagem');
            setModelingMessage('Forma criada. Arraste novamente para adicionar outra.');
          },
          getMeasurementUnit: () => measurementUnitRef.current,
          onOrientation: (matrix) => {
            if (!cancelled && cubeRef.current) cubeRef.current.style.transform = matrix;
          },
        });
        viewerRef.current = engine;
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) setError('Não foi possível iniciar o visualizador. Verifique se o navegador oferece suporte a WebGL.');
      });
    return () => {
      aliveRef.current = false;
      cancelled = true;
      workerRef.current?.terminate();
      workerRef.current = null;
      engine?.dispose();
      viewerRef.current = null;
    };
  }, []);

  const openPicker = () => fileInputRef.current?.click();

  const readStep = useCallback(async (buffer) => {
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL('../workers/step.worker.js', import.meta.url), { type: 'module' });
      workerRef.current = worker;
      const timer = window.setTimeout(() => {
        worker.terminate();
        workerRef.current = null;
        reject(new Error('A conversão STEP ultrapassou o tempo permitido. Experimente um arquivo menor.'));
      }, 180000);
      const finish = () => {
        window.clearTimeout(timer);
        worker.terminate();
        workerRef.current = null;
      };
      worker.onmessage = ({ data }) => {
        if (data?.id !== 'cad-step') return;
        finish();
        if (data.success) resolve(data.result);
        else reject(new Error(data.error || 'O arquivo STEP não pôde ser processado.'));
      };
      worker.onerror = () => {
        finish();
        reject(new Error('Falha no módulo de conversão STEP. Recarregue a página e tente novamente.'));
      };
      worker.postMessage({ id: 'cad-step', bytes: buffer }, [buffer]);
    });
  }, []);

  const applyModel = useCallback((object, name, extension, fileBytes) => {
    if (!aliveRef.current || !viewerRef.current) return;
    const info = viewerRef.current.addModel(object, name);
    setFilename(name);
    setFormat(extension);
    setBytes((old) => old + fileBytes);
    setModel(info);
    viewerRef.current.selectParts([]);
    setSelected([]);
    setMeasurement(null);
    setMeasureMode(false);
    setUnit('mm');
    setTransformScope(null);
    viewerRef.current.setMeasure(false);
    viewerRef.current.view('iso');
  }, []);

  const handleFile = useCallback(async (file) => {
    if (!file || !viewerRef.current) return;
    setBusy(true);
    setError('');
    try {
      const importer = await import('../lib/cadModel.js');
      const extension = importer.validateCadFile(file);
      let object;
      if (extension === 'stl') object = importer.createStlModel(await file.arrayBuffer(), file.name);
      else if (extension === 'obj') object = importer.createObjModel(await file.text());
      else if (extension === 'ply') object = importer.createPlyModel(await file.arrayBuffer(), file.name);
      else {
        const result = await readStep(await file.arrayBuffer());
        object = importer.createStepModel(result);
      }
      applyModel(object, file.name, extension, file.size);
    } catch (cause) {
      if (aliveRef.current) {
        setError(cause instanceof Error ? cause.message : 'Não foi possível abrir o modelo.');
      }
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  }, [applyModel, readStep]);

  const loadDemo = useCallback(async () => {
    if (!viewerRef.current || busy) return;
    setBusy(true);
    setError('');
    try {
      const { createExampleModel } = await import('../lib/cadModel.js');
      applyModel(createExampleModel(), SAMPLE_NAME, 'exemplo', 0);
    } catch {
      setError('O modelo de demonstração não pôde ser iniciado.');
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  }, [applyModel, busy]);

  const changeView = useCallback((next) => {
    viewerRef.current?.view(next);
  }, []);
  const rotateView = useCallback((direction) => {
    viewerRef.current?.stepView(direction);
  }, []);
  const toggle = (key, value) => {
    const engine = viewerRef.current;
    if (!engine) return;
    if (key === 'grid') { engine.setGrid(value); setGrid(value); }
    if (key === 'axes') { engine.setAxes(value); setAxes(value); }
    if (key === 'edges') { engine.setEdges(value); setEdges(value); }
    if (key === 'wireframe') { engine.setWireframe(value); setWireframe(value); }
  };
  const changeProjection = (value) => {
    viewerRef.current?.setProjection(value);
    setProjection(value);
  };
  const changeBackground = (value) => {
    viewerRef.current?.setBackground(value);
    setBackground(value);
  };
  const changeMeasure = (value) => {
    viewerRef.current?.setMeasure(value);
    setMeasureMode(value);
    setMeasurement(null);
    if (value) setTransformMode(null);
  };
  useEffect(() => {
    viewerRef.current?.setPrimitiveDrawType(
      ready && workspaceMode === 'model' && activeInspectorTool === 'primitive'
        ? primitiveType : null
    );
  }, [ready, workspaceMode, activeInspectorTool, primitiveType]);

  const cancelBoolean = () => {
    viewerRef.current?.clearBooleanPreview();
    setBooleanPreview(null);
    setBooleanError('');
  };

  const runBooleanPreview = async () => {
    const engine = viewerRef.current;
    if (!engine || booleanBusy) return;
    setBooleanBusy(true);
    setBooleanError('');
    setBooleanPreview(null);
    try {
      const result = await engine.previewBooleanOperation(currentBooleanA, currentBooleanB, booleanOperation);
      if (aliveRef.current && result) setBooleanPreview(result);
    } catch (error) {
      if (aliveRef.current) setBooleanError(error?.message || 'Falha na operação booleana.');
    } finally {
      if (aliveRef.current) setBooleanBusy(false);
    }
  };

  const confirmBoolean = () => {
    try {
      const info = viewerRef.current?.confirmBooleanPreview();
      if (info) {
        setModel(info);
        setBooleanPreview(null);
        setBooleanError('');
        setModelingMessage('Nova malha criada. As peças originais permanecem ocultas e podem ser restauradas.');
      }
    } catch (error) {
      setBooleanError(error?.message || 'Não foi possível confirmar a operação.');
    }
  };

  useEffect(() => {
    const engine = viewerRef.current;
    if (!engine) return undefined;
    let cancelled = false;
    if (ready && workspaceMode === 'model' && activeInspectorTool === 'sculpt') {
      engine.setSculptMode({ mode: sculptBrush, radius: sculptRadius,
        strength: sculptStrength / 100 }).then(() => {
        if (cancelled) engine.setSculptMode(null);
      }).catch((error) => { if (!cancelled) setSculptError(error?.message || 'Falha ao iniciar o pincel.'); });
    } else {
      engine.setSculptMode(null);
    }
    return () => { cancelled = true; };
  }, [ready, workspaceMode, activeInspectorTool]);

  useEffect(() => {
    if (workspaceMode === 'model' && activeInspectorTool === 'sculpt') {
      viewerRef.current?.updateSculptSettings({ mode: sculptBrush, radius: sculptRadius,
        strength: sculptStrength / 100 });
    }
  }, [sculptBrush, sculptRadius, sculptStrength, workspaceMode, activeInspectorTool]);

  const switchWorkspace = (next) => {
    if (workspaceMode === next) return;
    cancelBoolean();
    setWorkspaceMode(next);
    setActiveInspectorTool(next === 'model' ? 'primitive' : 'info');
    if (measureMode) changeMeasure(false);
    viewerRef.current?.setTransformMode(null);
    setTransformMode(null);
    setModelingMessage('');
  };

  const downloadModel = async () => {
    const engine = viewerRef.current;
    if (!engine || modelingBusy) return;
    setModelingBusy(true);
    setModelingMessage('');
    try {
      const blob = await engine.exportModel(exportFormat, exportSelectedOnly);
      if (!aliveRef.current) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'modelagem-3d.' + exportFormat;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      setModelingMessage('Arquivo preparado para download.');
    } catch (error) {
      if (aliveRef.current) setModelingMessage(error?.message || 'Falha ao exportar.');
    } finally { if (aliveRef.current) setModelingBusy(false); }
  };

  const openInspectorTool = (tool) => {
    const next = activeInspectorTool === tool ? null : tool;
    if (next !== 'boolean') cancelBoolean();
    setActiveInspectorTool(next);
    if (next === 'sculpt') setSculptError('');
    if (next !== 'measure' && measureMode) changeMeasure(false);
    if (!['translate', 'rotate', 'scale'].includes(next) && transformMode) {
      viewerRef.current?.setTransformMode(null);
      setTransformMode(null);
    }
    if (next === 'measure' && !measureMode) changeMeasure(true);
    if (['translate', 'rotate', 'scale'].includes(next)) {
      if (measureMode) changeMeasure(false);
      viewerRef.current?.setTransformMode(next);
      setTransformMode(next);
    }
    if (next === 'section' && !sectionMode) {
      viewerRef.current?.setSectionEnabled(true);
      setSectionMode(true);
    }
    if (next === 'collision' || next === 'thickness') {
      if (analysisMode !== next) clearAnalysis();
      setAnalysisMode(next);
    }
  };
  const changeMeasureType = (type) => {
    viewerRef.current?.setMeasureType(type);
    setMeasureType(type);
    setMeasurement(null);
  };
  const changeExpandedView = (value) => {
    viewerRef.current?.setExplode(Number(value));
    setExpandedView(Number(value));
  };
  const removeMeasurement = (id) => viewerRef.current?.removeMeasurement(id);
  const updateColor = (hex) => {
    const engine = viewerRef.current;
    if (!engine || !selected?.length) return;
    engine.setPartsColor(selected.map((part) => part.id), hex);
    setModel(engine.modelInfo());
  };
  const changeSectionCut = (side, value) => {
    const next = Number(value);
    viewerRef.current?.setSectionCut(side, next);
    setSectionCuts((previous) => ({ ...previous, [side]: next }));
  };
  const resetSection = () => {
    viewerRef.current?.resetSectionCuts();
    setSectionCuts({ left: 0, bottom: 0 });
  };
  const changeUniformScale = () => {
    const next = !uniformScale;
    viewerRef.current?.setUniformScale(next);
    setUniformScale(next);
  };
  const updateOpacity = (id, value) => {
    viewerRef.current?.setLayerOpacity(id, Number(value));
    setModel(viewerRef.current?.modelInfo() || null);
  };
  const updateLayerVisibility = (id, visible) => {
    viewerRef.current?.setLayerVisible(id, visible);
    setModel(viewerRef.current?.modelInfo() || null);
  };
  const removeLayer = (id) => {
    const next = viewerRef.current?.removeLayer(id) || null;
    setModel(next);
    if (!next) { setSelected([]); setTransformScope(null); }
    if (!next) { setFilename(''); setBytes(0); setFormat(''); setTransformMode(null); setSectionMode(false); setSectionCuts({ left: 0, bottom: 0 }); }
  };
  const duplicatePart = (id) => {
    const info = viewerRef.current?.duplicatePart(id);
    if (info) setModel(info);
  };
  const setVisibility = (id, visible) => {
    viewerRef.current?.setPartVisible(id, visible);
    setModel((old) => old ? ({
      ...old, parts: old.parts.map((part) => part.id === id ? { ...part, visible } : part),
    }) : old);
  };
  const clearAnalysis = () => {
    viewerRef.current?.clearAnalysis();
    setAnalysisResult(null);
    setAnalysisError('');
  };
  const runAnalysis = async (kind, partA, partB) => {
    const engine = viewerRef.current;
    if (!engine || analysisBusy) return;
    if (measureMode) changeMeasure(false);
    setAnalysisError('');
    setAnalysisBusy(true);
    try {
      const result = kind === 'collision'
        ? await engine.detectInterferenceForParts(partA, partB)
        : await engine.showThicknessMap(partA);
      if (aliveRef.current && result) setAnalysisResult({ mode: kind, ...result });
    } catch (cause) {
      if (aliveRef.current) setAnalysisError(cause instanceof Error ? cause.message : 'Não foi possível analisar este modelo.');
    } finally {
      if (aliveRef.current) setAnalysisBusy(false);
    }
  };
  const saveScreenshot = () => {
    if (!viewerRef.current || !model) return;
    const anchor = document.createElement('a');
    anchor.href = viewerRef.current.snapshot();
    anchor.download = (filename.replace(/\.[^.]+$/, '') || 'modelo') + '-vista-3d.png';
    anchor.click();
  };

  useEffect(() => {
    const onKey = (event) => {
      const target = event.target;
      const editing = target?.isContentEditable || target?.tagName === 'TEXTAREA' || target?.tagName === 'SELECT' ||
        (target?.tagName === 'INPUT' && !['range', 'color', 'checkbox', 'button'].includes(target.type));
      if (editing || event.altKey) return;
      const key = event.key.toLowerCase();
      const engine = viewerRef.current;
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && key === 'z') {
        if (engine?.undo()) event.preventDefault();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && (key === 'y' || (event.shiftKey && key === 'z'))) {
        if (engine?.redo()) event.preventDefault();
        return;
      }
      if (event.ctrlKey || event.metaKey) return;
      if (key === 'delete' || key === 'backspace') {
        if (engine?.deleteSelected()) event.preventDefault();
        return;
      }
      if (['BUTTON'].includes(target?.tagName)) return;
      if (key === 'f') engine?.fit();
      else if (key === '1') changeView('iso');
      else if (key === '2') changeView('front');
      else if (key === '3') changeView('top');
      else if (key === '4') changeView('right');
      else if (key === 'escape' && measureMode) changeMeasure(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [changeView, measureMode]);

  const isStep = STEP_EXTENSIONS.includes(format);
  const currentUnit = isStep ? 'mm' : unit;
  const hasModel = !!model;
  const analysisParts = (model?.parts || []).filter((part) => part.visible &&
    model.layers.some((layer) => layer.id === part.layerId && layer.visible));
  const booleanParts = analysisParts;
  const selectedParts = (selected || []).map((item) => analysisParts.find((part) => part.id === item.id)).filter(Boolean);
  const currentBooleanA = selectedParts[0]?.id || '';
  const currentBooleanB = selectedParts[1]?.id || '';
  const currentPartA = selectedParts[0]?.id || '';
  const currentPartB = selectedParts[1]?.id || '';
  const currentThicknessPart = selectedParts[0]?.id || '';
  const busyOrNotReady = !ready || busy;

  const inspectorToolItems = workspaceMode === 'model' ? [
    ['primitive', 'Criar formas', Shapes, ready],
    ['boolean', 'Booleanas', Combine, hasModel],
    ['sculpt', 'Esculpir', Brush, hasModel],
    ['export', 'Exportar', Save, hasModel],
    ['info', 'Informações', FileBox, true],
    ['translate', 'Posição', Move3D, !!selected?.length],
    ['rotate', 'Orientação', Rotate3D, !!selected?.length],
    ['scale', 'Escala', Maximize2, !!selected?.length],
    ['color', 'Cores', Palette, !!selected?.length],
  ] : [
    ['info', 'Informações', FileBox, true],
    ['measure', 'Medir', Ruler, hasModel],
    ['expanded', 'Vista expandida', Expand, hasModel && model.parts.length > 1],
    ['section', 'Recorte', Scissors, hasModel],
    ['translate', 'Posição', Move3D, !!selected?.length],
    ['rotate', 'Orientação', Rotate3D, !!selected?.length],
    ['scale', 'Escala', Maximize2, !!selected?.length],
    ['color', 'Cores', Palette, !!selected?.length],
    ['collision', 'Interferências', ScanSearch, hasModel],
    ['thickness', 'Espessura', Layers3, hasModel],
    ['display', 'Exibição', Monitor, true],
  ];
  const inspectorToolRows = [];
  for (let index = 0; index < inspectorToolItems.length; index += 2) {
    inspectorToolRows.push(inspectorToolItems.slice(index, index + 2));
  }
  const inspectorPanel = (
          <div id="cad-active-tool-panel" className="cad-active-tool-panel">
            {activeInspectorTool && (<>
              <div className="cad-active-tool-heading">
                <strong>{({
                  info: 'Informações do modelo', primitive: 'Criar formas', boolean: 'Operações booleanas',
                  sculpt: 'Pincéis de escultura',
                  export: 'Exportar modelos', measure: 'Medições avançadas',
                  expanded: 'Vista expandida', section: 'Recorte',
                  translate: 'Posição', rotate: 'Orientação', scale: 'Escala',
                  color: 'Cores do objeto', collision: 'Detector de interferências',
                  thickness: 'Mapa de espessura', display: 'Exibição',
                })[activeInspectorTool]}</strong>
                <button type="button" aria-label="Fechar ferramenta" title="Fechar ferramenta"
                  onClick={() => openInspectorTool(activeInspectorTool)}><X size={16}/></button>
              </div>
              {workspaceMode === 'model' && activeInspectorTool === 'primitive' && (
                <div className="cad-modeling-panel">
                  <span className="cad-property-label">TIPO DE FORMA</span>
                  <div className="cad-option-grid" role="group" aria-label="Tipo de forma">
                    {[
                      ['box', 'Cubo'], ['sphere', 'Esfera'],
                      ['cylinder', 'Cilindro'], ['cone', 'Cone'],
                    ].map(([id, label]) => <button type="button" key={id}
                      className={primitiveType === id ? 'cad-choice-active' : ''}
                      aria-pressed={primitiveType === id}
                      onClick={() => setPrimitiveType(id)}>{label}</button>)}
                  </div>
                  <p><strong>{primitiveDrawing ? 'Desenhando forma…' : 'Clique e arraste sobre o canvas 3D.'}</strong></p>
                  <p>Pressione o botão esquerdo e mova o mouse para definir as dimensões. As medidas aparecem ao lado do ponteiro. Segure <strong>Shift</strong> para criar proporções iguais. Solte o botão para confirmar.</p>
                  <p>Um clique sem arrastar cancela a criação. A forma permanece nas coordenadas em que foi desenhada, sem alterar os modelos existentes.</p>
                  {modelingMessage && <span role="status" className="cad-modeling-status">{modelingMessage}</span>}
                </div>
              )}
              {workspaceMode === 'model' && activeInspectorTool === 'sculpt' && (
                <div className="cad-modeling-panel cad-sculpt-panel">
                  <span className="cad-property-label">PINCEL</span>
                  <div className="cad-sculpt-choices" role="group" aria-label="Pincel de escultura">
                    {[
                      ['smooth','Suavizar'], ['inflate','Inflar'], ['deflate','Reduzir'],
                      ['pull','Puxar'], ['push','Empurrar'], ['flatten','Achatar'],
                    ].map(([id, label]) => (
                      <button type="button" key={id} aria-pressed={sculptBrush === id}
                        className={sculptBrush === id ? 'cad-choice-active' : ''}
                        onClick={() => setSculptBrush(id)}>{label}</button>
                    ))}
                  </div>
                  <label htmlFor="cad-sculpt-radius" className="cad-sculpt-slider-label">
                    Raio do pincel <strong>{sculptRadius} {currentUnit}</strong>
                  </label>
                  <input id="cad-sculpt-radius" type="range" min="0.5" max="50" step="0.5"
                    value={sculptRadius} onChange={(event) => setSculptRadius(Number(event.target.value))}/>
                  <label htmlFor="cad-sculpt-strength" className="cad-sculpt-slider-label">
                    Intensidade <strong>{sculptStrength}%</strong>
                  </label>
                  <input id="cad-sculpt-strength" type="range" min="1" max="100" step="1"
                    value={sculptStrength} onChange={(event) => setSculptStrength(Number(event.target.value))}/>
                  <div className="cad-selection-summary">
                    <div><span>Peça para esculpir</span>
                      <strong>{selectedParts.length === 1 ? selectedParts[0]?.name :
                        'Selecione exatamente uma malha no canvas'}</strong></div>
                  </div>
                  <p>Selecione uma peça e arraste o botão esquerdo sobre sua superfície. O círculo indica a área afetada. Para girar a câmera, use o botão direito; para cancelar o pincel, feche esta ferramenta.</p>
                  <p>{sculptDrawing ? 'Editando a superfície…' :
                    'Cada traço é uma operação que pode ser desfeita com Ctrl+Z.'}</p>
                  {sculptError && <p role="alert" className="cad-analysis-error">{sculptError}</p>}
                </div>
              )}
              {workspaceMode === 'model' && activeInspectorTool === 'boolean' && (
                <div className="cad-modeling-panel cad-boolean-panel">
                  <div className="cad-boolean-operations" role="group" aria-label="Operação booleana">
                    {[
                      ['difference', 'Diferença'],
                      ['union', 'União'],
                      ['intersection', 'Interseção'],
                    ].map(([id, label]) => (
                      <button key={id} type="button" aria-pressed={booleanOperation === id}
                        className={booleanOperation === id ? 'cad-choice-active' : ''}
                        disabled={booleanBusy || !!booleanPreview}
                        onClick={() => { cancelBoolean(); setBooleanOperation(id); }}>{label}</button>
                    ))}
                  </div>
                  <p>Clique na peça principal A no modelo 3D. Segure <strong>Shift</strong> e clique na peça B.</p>
                  <div className="cad-selection-summary">
                    <div><span>A · Peça principal</span><strong>{booleanPreview ? model?.parts.find((p) => p.id === booleanPreview.idA)?.name : selectedParts[0]?.name || 'Clique em uma malha'}</strong></div>
                    <div><span>B · Peça-ferramenta</span><strong>{booleanPreview ? model?.parts.find((p) => p.id === booleanPreview.idB)?.name : selectedParts[1]?.name || 'Shift + clique na segunda'}</strong></div>
                  </div>
                  {!booleanPreview && <button type="button" className="cad-analysis-clear"
                    onClick={() => viewerRef.current?.selectParts([])} disabled={!selectedParts.length}>Limpar seleção</button>}
                  <p>Para Diferença, B remove material de A. Os originais são preservados.</p>
                  {!booleanPreview ? (
                    <button type="button" className="cad-modeling-action"
                      disabled={booleanBusy || selectedParts.length !== 2}
                      onClick={runBooleanPreview}>{booleanBusy ? 'Calculando…' : 'Pré-visualizar resultado'}</button>
                  ) : (
                    <div className="cad-boolean-confirm">
                      <div className="cad-boolean-summary" role="status">
                        Prévia gerada · {booleanPreview.triangles.toLocaleString('pt-BR')} triângulos
                      </div>
                      {booleanPreview.warning && (
                        <p className="cad-analysis-error" role="alert">{booleanPreview.warning}</p>
                      )}
                      <button type="button" className="cad-modeling-action" onClick={confirmBoolean}>Confirmar e criar nova peça</button>
                      <button type="button" className="cad-analysis-clear" onClick={cancelBoolean}>Cancelar prévia</button>
                    </div>
                  )}
                  {booleanError && <p className="cad-analysis-error" role="alert">{booleanError}</p>}
                  {modelingMessage && <span className="cad-modeling-status" role="status">{modelingMessage}</span>}
                </div>
              )}
              {workspaceMode === 'model' && activeInspectorTool === 'export' && (
                <div className="cad-modeling-panel">
                  <span className="cad-property-label">FORMATO DE SAÍDA</span>
                  <div className="cad-option-grid" role="group" aria-label="Formato de exportação">
                    {[['stl','STL'],['ply','PLY']].map(([id,label]) => <button type="button" key={id}
                      className={exportFormat === id ? 'cad-choice-active' : ''}
                      aria-pressed={exportFormat === id}
                      onClick={() => setExportFormat(id)}>{label}</button>)}
                  </div>
                  <label className="cad-modeling-check">
                    <input type="checkbox" checked={exportSelectedOnly} onChange={(event) => setExportSelectedOnly(event.target.checked)}/>
                    Exportar somente a seleção
                  </label>
                  <button type="button" className="cad-modeling-action" disabled={!hasModel || modelingBusy}
                    onClick={downloadModel}>Exportar arquivo</button>
                  <p>Exportação na posição global atual, sem centralização automática. Peças ocultas não são exportadas. STL não armazena cores nem unidades.</p>
                  {modelingMessage && <span role="status" className="cad-modeling-status">{modelingMessage}</span>}
                </div>
              )}
              {activeInspectorTool === 'info' && (
                <div className="cad-properties">
                  {!hasModel ? <p className="cad-unit-note">Abra um arquivo para consultar as dimensões.</p> : (<>
              <div className="cad-metric-heading">
                <span className="cad-property-label">DIMENSÕES DO CONJUNTO</span>
                {!isStep && <select aria-label="Unidade assumida do modelo" value={unit} onChange={(event) => setUnit(event.target.value)}>
                  <option value="mm">mm</option><option value="cm">cm</option><option value="in">pol</option>
                </select>}
              </div>
              <div className="cad-dimensions">
                {['X · LARGURA', 'Y · PROFUNDIDADE', 'Z · ALTURA'].map((axis, i) => (
                  <div key={axis}><span>{axis}</span><strong>{formatNumber(model.dimensions[i])} <small>{currentUnit}</small></strong></div>
                ))}
              </div>
              <p className="cad-unit-note">{isStep ? 'O arquivo STEP é convertido para milímetros.' : 'STL, OBJ e PLY não definem unidade física. A unidade selecionada é interpretativa; a geometria não é redimensionada.'}</p>

                  </>)}
                </div>
              )}
              {hasModel && activeInspectorTool === 'section' && (
                <div className="cad-properties cad-tool-details">
                  <div className="cad-section-properties">
                    <p className="cad-unit-note">O recorte mantém sua orientação mesmo depois de girar a câmera.</p>
                    <button type="button" className="cad-section-reset" onClick={() => {
                      const next = !sectionMode;
                      viewerRef.current?.setSectionEnabled(next);
                      setSectionMode(next);
                    }}>{sectionMode ? 'Desativar recorte' : 'Ativar recorte'}</button>
                    {sectionMode && <button type="button" className="cad-section-reset" onClick={resetSection}>Restaurar recorte</button>}
                  </div>
                </div>
              )}
              {hasModel && activeInspectorTool === 'color' && (
                <div className="cad-properties cad-tool-details">                <div className="cad-color-editor">
                  <span className="cad-property-label">COR DO OBJETO</span>
                  <div className="cad-color-choice">
                    <label className="cad-color-input" title="Escolher uma cor personalizada">
                      <input type="color" aria-label="Selecionar cor dos objetos selecionados"
                        disabled={!selected?.length}
                        onPointerDown={() => viewerRef.current?.beginHistoryGesture()}
                        onPointerUp={() => viewerRef.current?.endHistoryGesture()}
                        onBlur={() => viewerRef.current?.endHistoryGesture()}
                        value={model.parts.find((part) => part.id === selected?.[0]?.id)?.color || '#d7e4f2'}
                        onChange={(event) => updateColor(event.target.value)} />
                      <span>Personalizar</span>
                    </label>
                    <div className="cad-color-palette" role="group" aria-label="Cores rápidas">
                      {PALETTE.map((hex) => <button key={hex} type="button" style={{ backgroundColor: hex }}
                        title={'Aplicar cor ' + hex} aria-label={'Aplicar cor ' + hex}
                        onClick={() => updateColor(hex)} disabled={!selected?.length} />)}
                    </div>
                  </div>
                  <small>A cor será aplicada às peças selecionadas, sem alterar os arquivos originais.</small>
                </div>
</div>
              )}
              {hasModel && ['translate','rotate','scale'].includes(activeInspectorTool) && (
                <div className="cad-properties cad-tool-details">
                  <div className="cad-transform-panel">                {transformMode === 'scale' && (
                  <button type="button" className={'cad-scale-lock' + (uniformScale ? ' cad-scale-locked' : '')} aria-pressed={uniformScale} onClick={changeUniformScale}>
                    {uniformScale ? <Lock size={16}/> : <LockOpen size={16}/>}
                    <span>{uniformScale ? 'Proporções bloqueadas' : 'Escala livre por eixo'}</span>
                  </button>
                )}
                <p className="cad-unit-note">{transformMode === 'rotate'
                  ? 'Arraste os anéis coloridos ao redor do objeto para girar em cada eixo.'
                  : transformMode === 'scale'
                    ? 'Arraste as alças no modelo para aumentar ou diminuir. O cadeado mantém as proporções.'
                    : transformMode === 'translate'
                      ? 'Arraste as setas para mover por eixo ou o controle central para deslocar no plano da sua visão.'
                      : 'Escolha uma ferramenta e arraste diretamente no modelo. Clique novamente para desativá-la.'}</p>
</div>
                </div>
              )}
              {hasModel && activeInspectorTool === 'measure' && (
                <div className="cad-properties cad-tool-details">              {measureMode && (
                <div className="cad-measure-result cad-advanced-measure">
                  <div className="cad-measure-title"><Crosshair size={15}/> MEDIÇÕES AVANÇADAS</div>
                  <div className="cad-option-grid" role="group" aria-label="Tipo de medição">
                    {[
                      ['distance','Distância'],['angle','Ângulo'],['diameter','Diâmetro'],
                      ['radius','Raio'],['thickness','Espessura'],
                    ].map(([id,label]) => <button type="button" key={id}
                      className={measureType === id ? 'cad-choice-active' : ''}
                      aria-pressed={measureType === id} onClick={() => changeMeasureType(id)}>{label}</button>)}
                  </div>
                  {measurement?.error
                    ? <span role="status">{measurement.error}</span>
                    : measurement?.value != null
                      ? <strong>{formatNumber(measurement.value)} <small>{measureType === 'angle' ? '°' : currentUnit}</small></strong>
                      : <span>{measureType === 'angle'
                          ? 'Selecione três pontos; o segundo é o vértice do ângulo.'
                          : measureType === 'thickness'
                            ? 'Clique numa superfície fechada para avaliar a espessura na direção da normal.'
                            : 'Escolha dois pontos da superfície.'}</span>}
                  <div className="cad-measure-controls">
                    <button type="button" onClick={() => viewerRef.current?.clearMeasurement()}>Reiniciar pontos</button>
                    <button type="button" onClick={() => { changeMeasure(false); setActiveInspectorTool(null); }}>Concluir</button>
                  </div>
                  {measurements.length > 0 && (
                    <div className="cad-measure-list">
                      {measurements.map((item) => (
                        <div key={item.id} className="cad-measure-item">
                          <span>{({ distance: 'Distância', angle: 'Ângulo', diameter: 'Diâmetro', radius: 'Raio', thickness: 'Espessura' })[item.type]}
                            <strong>{formatNumber(item.value)} {item.type === 'angle' ? '°' : currentUnit}</strong>
                          </span>
                          <button type="button" aria-label={'Apagar medição ' + item.id} title="Apagar esta medição" onClick={() => removeMeasurement(item.id)}><X size={15}/></button>
                        </div>
                      ))}
                      <button type="button" className="cad-measure-clear-all" onClick={() => viewerRef.current?.clearAllMeasurements()}>Limpar todas as cotas</button>
                    </div>
                  )}
                  <small>Diâmetro e raio dependem dos pontos escolhidos; a espessura é uma amostra direcional sobre malha fechada.</small>
                </div>
              )}
</div>
              )}
              {hasModel && activeInspectorTool === 'expanded' && (
                <div className="cad-properties cad-tool-details">              <div className="cad-expanded-view">
                <div className="cad-property-label">VISTA EXPANDIDA</div>
                <label htmlFor="cad-expand-amount">Separação dos componentes <strong>{expandedView}%</strong></label>
                <input id="cad-expand-amount" type="range" min="0" max="100" step="1" value={expandedView} disabled={model.parts.length < 2}
                  onPointerDown={() => viewerRef.current?.beginHistoryGesture()}
                  onPointerUp={() => viewerRef.current?.endHistoryGesture()}
                  onPointerCancel={() => viewerRef.current?.endHistoryGesture()}
                  onBlur={() => viewerRef.current?.endHistoryGesture()}
                  onKeyDown={() => viewerRef.current?.beginHistoryGesture()}
                  onKeyUp={() => viewerRef.current?.endHistoryGesture()}
                  onChange={(event) => changeExpandedView(event.target.value)}/>
                <button type="button" onClick={() => changeExpandedView(0)} disabled={!expandedView}>Restaurar montagem</button>
                <small>{model.parts.length < 2 ? 'Adicione pelo menos duas peças para expandir a montagem.' : 'A separação é temporária e não altera a geometria original.'}</small>
              </div>
</div>
              )}
              {hasModel && ['collision','thickness'].includes(activeInspectorTool) && (
                <div className="cad-tool-details">          <div className="cad-analysis-panel">
            {analysisMode === 'collision' ? (
              <>
                <p className="cad-tool-help">Clique nas duas peças diretamente no canvas (Shift + clique na segunda).</p>
                <div className="cad-selection-summary">
                  <div><span>Peça A</span><strong>{selectedParts[0]?.name || 'Selecione uma malha'}</strong></div>
                  <div><span>Peça B</span><strong>{selectedParts[1]?.name || 'Shift + clique'}</strong></div>
                </div>
                <button type="button" className="cad-analysis-run" disabled={selectedParts.length !== 2 || analysisBusy}
                  onClick={() => runAnalysis('collision', currentPartA, currentPartB)}>
                  {analysisBusy ? 'Analisando…' : 'Detectar interferências'}
                </button>
                {analysisResult?.mode === 'collision' && (
                  <div className="cad-analysis-result" role="status">
                    <strong>{!analysisResult.boundsOverlap
                      ? 'Sem sobreposição dos limites das peças'
                      : analysisResult.count > 0
                        ? analysisResult.count + ' pontos de possível interferência'
                        : 'Nenhuma interferência identificada nas amostras'}</strong>
                    <span>{analysisResult.tested} pontos avaliados na região de sobreposição.</span>
                    {analysisResult.count > 0 && <span>Os pontos destacados em vermelho indicam regiões suspeitas.</span>}
                  </div>
                )}
                <small>Verificação aproximada por amostragem de superfícies fechadas. Não detecta obrigatoriamente todos os contatos nem mede a profundidade de penetração.</small>
              </>
            ) : (
              <>
                <p className="cad-tool-help">Clique na peça que deseja analisar.</p>
                <div className="cad-selection-summary">
                  <div><span>Malha selecionada</span><strong>{selectedParts[0]?.name || 'Clique em uma malha'}</strong></div>
                </div>
                <button type="button" className="cad-analysis-run" disabled={selectedParts.length !== 1 || analysisBusy}
                  onClick={() => runAnalysis('thickness', currentThicknessPart)}>
                  {analysisBusy ? 'Calculando espessuras…' : 'Gerar mapa de espessura'}
                </button>
                {analysisResult?.mode === 'thickness' && (
                  <div className="cad-analysis-result" role="status">
                    <div className="cad-thickness-gradient" aria-label="Escala de cores: azul fino, vermelho espesso"/>
                    <div className="cad-thickness-range">
                      <span>{formatNumber(analysisResult.min)} {currentUnit}</span>
                      <span>{formatNumber(analysisResult.max)} {currentUnit}</span>
                    </div>
                    <strong>{analysisResult.readings} amostras válidas</strong>
                    <span>Azul = menor espessura; vermelho = maior espessura.</span>
                  </div>
                )}
                <small>Mapa estimado por raios internos, interpolado na malha. Requer superfícies fechadas e normais coerentes; não representa a espessura mínima certificada.</small>
              </>
            )}
            {analysisError && <p className="cad-analysis-error" role="alert">{analysisError}</p>}
            <button type="button" className="cad-analysis-clear"
              disabled={analysisBusy || (!analysisResult && !analysisError)}
              onClick={clearAnalysis}>Limpar análise e restaurar cores</button>
          </div>

</div>
              )}
              {activeInspectorTool === 'display' && (          <div className="cad-control-block">
            <span className="cad-control-label">PROJEÇÃO</span>
            <div className="cad-option-grid" role="group" aria-label="Projeção">
              {[['perspective','Perspectiva'],['orthographic','Ortográfica']].map(([id,label]) =>
                <button key={id} type="button" className={projection === id ? 'cad-choice-active' : ''}
                  aria-pressed={projection === id} disabled={!ready}
                  onClick={() => changeProjection(id)}>{label}</button>)}
            </div>
            <span className="cad-control-label cad-spaced-label">MODO DE VISUALIZAÇÃO</span>
            <div className="cad-segmented">
              <button type="button" className={!wireframe ? 'cad-segment-active' : ''} onClick={() => toggle('wireframe', false)} disabled={!ready}>Sólido</button>
              <button type="button" className={wireframe ? 'cad-segment-active' : ''} onClick={() => toggle('wireframe', true)} disabled={!ready}>Malha</button>
            </div>
            <div className="cad-toggle-list">
              {[
                ['grid', 'Grade de referência', Grid3X3, grid],
                ['axes', 'Eixos XYZ', Move3D, axes],
                ['edges', 'Arestas destacadas', Layers3, edges],
              ].map(([key, name, Icon, value]) => (
                <label className="cad-switch-row" key={key}>
                  <span><Icon size={15}/>{name}</span>
                  <input type="checkbox" checked={value} disabled={!ready} onChange={(event) => toggle(key, event.target.checked)} />
                  <span className="cad-switch-track" />
                </label>
              ))}
            </div>
            <span className="cad-control-label cad-spaced-label">FUNDO</span>
            <div className="cad-segmented">
              <button type="button" className={background === 'dark' ? 'cad-segment-active' : ''} onClick={() => changeBackground('dark')} disabled={!ready}><Moon size={14}/> Escuro</button>
              <button type="button" className={background === 'light' ? 'cad-segment-active' : ''} onClick={() => changeBackground('light')} disabled={!ready}><Sun size={14}/> Claro</button>
            </div>
          </div>

)}
            </>)}
          </div>
  );

  return (
    <div className="cad-page apple-test">
      <Helmet>
        <title>Visualizador 3D — STL, OBJ, PLY e STEP | Matheus Filgueiras</title>
        <meta name="description" content="Visualizador CAD 3D gratuito no navegador. Abra arquivos STL, OBJ, PLY e STEP, examine peças, alterne vistas, confira dimensões e faça medições sem editar o modelo." />
      </Helmet>
      <Seo
        title="Visualizador 3D — STL, OBJ, PLY e STEP | Matheus Filgueiras"
        description="Visualize STL, OBJ, PLY e STEP em 3D diretamente no navegador, com vistas técnicas, medições e controles CAD."
        url="https://matheusfilgueiras.com/visualizador3d"
        siteName="Matheus Filgueiras"
      />
      <header className="cad-header">
        <div className="cad-brand">
          <a className="cad-home-link" href="/" title="Voltar para o site"><ArrowLeft size={18} /></a>
          <div className="cad-brand-mark"><Box size={20} strokeWidth={1.7} /></div>
          <div>
            <div className="cad-brand-subtitle">MATHEUS FILGUEIRAS / FERRAMENTAS</div>
            <h1 className="cad-brand-title">Visualizador <span>3D</span></h1>
          </div>
        </div>
        <div className="cad-header-right">
          <div className="cad-workspace-switch" role="group" aria-label="Modo de trabalho">
            <button type="button" className={workspaceMode === 'view' ? 'cad-workspace-active' : ''}
              aria-pressed={workspaceMode === 'view'} onClick={() => switchWorkspace('view')}>Visualizar</button>
            <button type="button" className={workspaceMode === 'model' ? 'cad-workspace-active' : ''}
              aria-pressed={workspaceMode === 'model'} onClick={() => switchWorkspace('model')}>Modelar</button>
          </div>
        </div>
      </header>

      <input
        ref={fileInputRef}
        type="file"
        accept={FORMATS}
        multiple
        aria-label="Selecionar arquivo CAD"
        className="sr-only"
        onChange={(event) => {
          Array.from(event.target.files || []).reduce((chain, file) => chain.then(() => handleFile(file)), Promise.resolve());
          event.target.value = '';
        }}
      />

      <div className={'cad-layout' + (inspectorCollapsed ? ' cad-layout-inspector-collapsed' : '')}>
        <aside className="cad-sidebar cad-sidebar-left" aria-label="Explorador de modelos">
          <div className="cad-panel-heading"><Layers3 size={17} /><span>EXPLORADOR</span></div>
          <div
            role="button" tabIndex={0}
            className={'cad-dropzone' + (dragging ? ' cad-dropzone-active' : '')}
            onClick={openPicker}
            onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openPicker(); } }}
            onDragOver={(event) => { event.preventDefault(); if (!dragging) setDragging(true); }}
            onDragLeave={(event) => { event.preventDefault(); setDragging(false); }}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              Array.from(event.dataTransfer.files || []).reduce((chain, file) => chain.then(() => handleFile(file)), Promise.resolve());
            }}
          >
            <div className="cad-upload-icon">{busy ? <LoaderCircle className="cad-spin" size={23} /> : <UploadCloud size={23} />}</div>
            <strong>{busy ? 'Processando modelo…' : 'Adicionar arquivos ou camadas'}</strong>
            <span>ou clique para selecionar</span>
            <div className="cad-ext-pills"><span>STL</span><span>OBJ</span><span>PLY</span><span>STEP / STP</span></div>
            <small>STL, OBJ, PLY e STEP · Até 200 MB por arquivo</small>
            <small>Coordenadas originais preservadas — ideal para modelos em oclusão.</small>
          </div>
          <button type="button" className="cad-demo-button" onClick={loadDemo} disabled={busyOrNotReady}>
            <Box size={15} /> Carregar modelo de exemplo
          </button>

          <div className="cad-panel-heading cad-tree-heading"><Layers3 size={17} /><span>ESTRUTURA DO MODELO</span>
            {hasModel && <b className="cad-count">{model.parts.length}</b>}
          </div>
          <div className="cad-tree">
            {!hasModel ? (
              <div className="cad-panel-empty">As peças e componentes aparecerão aqui após a importação.</div>
            ) : (
              <>
                {model.layers.map((layer) => (
                  <div className="cad-layer" key={layer.id}>
                    <div className={'cad-tree-file' + (selected?.length && layer.partIds.every((id) => selected.some((part) => part.id === id)) ? ' cad-tree-selected' : '')}>
                      <button type="button" className="cad-layer-name" title={layer.name} onClick={() => viewerRef.current?.selectParts(layer.partIds)}>
                        <Layers3 size={16} /><span>{layer.name}</span>
                      </button>
                      <button type="button" className="cad-visibility" title={layer.visible ? 'Ocultar camada' : 'Mostrar camada'} aria-label={(layer.visible ? 'Ocultar ' : 'Mostrar ') + layer.name} onClick={() => updateLayerVisibility(layer.id, !layer.visible)}>
                        {layer.visible ? <Eye size={16}/> : <EyeOff size={16}/>}
                      </button>
                      <button type="button" className="cad-visibility" title="Remover camada" aria-label={'Remover ' + layer.name} onClick={() => removeLayer(layer.id)}><X size={15}/></button>
                    </div>
                    <div className="cad-layer-opacity">
                      <label htmlFor={'opacity-' + layer.id}>Transparência</label>
                      <input id={'opacity-' + layer.id} type="range" min="0" max="100" step="1" value={100 - layer.opacity}
                        onPointerDown={() => viewerRef.current?.beginHistoryGesture()}
                        onPointerUp={() => viewerRef.current?.endHistoryGesture()}
                        onPointerCancel={() => viewerRef.current?.endHistoryGesture()}
                        onBlur={() => viewerRef.current?.endHistoryGesture()}
                        onKeyDown={() => viewerRef.current?.beginHistoryGesture()}
                        onKeyUp={() => viewerRef.current?.endHistoryGesture()}
                        onChange={(event) => updateOpacity(layer.id, 100 - Number(event.target.value))}
                        aria-label={'Transparência de ' + layer.name} />
                      <output>{100 - layer.opacity}%</output>
                    </div>
                    {model.parts.filter((part) => part.layerId === layer.id).map((part) => (
                      <div key={part.id} className={'cad-tree-part' + (selected?.some((item) => item.id === part.id) ? ' cad-tree-selected' : '')}>
                        <button type="button" className="cad-tree-name" onClick={(event) => viewerRef.current?.selectPart(part.id, event.shiftKey)} title={'Selecionar ' + part.name}>
                          <Box size={15}/><span>{part.name}</span>
                        </button>
                        <button type="button" className="cad-visibility" title={'Duplicar ' + part.name} aria-label={'Duplicar ' + part.name} onClick={() => duplicatePart(part.id)}>
                          <Copy size={15}/>
                        </button>
                        <button type="button" className="cad-visibility" title={part.visible ? 'Ocultar peça' : 'Mostrar peça'} aria-label={(part.visible ? 'Ocultar ' : 'Mostrar ') + part.name} onClick={() => setVisibility(part.id, !part.visible)}>
                          {part.visible ? <Eye size={16}/> : <EyeOff size={16}/>}
                        </button>
                      </div>
                    ))}
                  </div>
                ))}
              </>
            )}
          </div>


        </aside>

        <main className="cad-main">
          <div className="cad-viewport" aria-label="Viewport 3D">
            <div ref={mountRef} className="cad-canvas-mount" />
            {!hasModel && !busy && !(workspaceMode === 'model' && activeInspectorTool === 'primitive') && (
              <div className="cad-viewport-empty">
                <div className="cad-empty-visual">
                  <Box size={54} strokeWidth={1} />
                  <div className="cad-empty-ring cad-empty-ring-one" />
                  <div className="cad-empty-ring cad-empty-ring-two" />
                </div>
                <div className="cad-eyebrow">WORKSPACE CAD / 3D</div>
                <h2>Seu modelo, de todos os ângulos.</h2>
                <p>Importe um arquivo para inspecionar geometria, componentes, dimensões e vistas técnicas em um ambiente interativo.</p>
                <button type="button" className="cad-primary-button" onClick={openPicker} disabled={busyOrNotReady}>
                  <FileUp size={17} /> Selecionar arquivo 3D
                </button>
                <button type="button" className="cad-quiet-button" onClick={loadDemo} disabled={busyOrNotReady}>Ou explorar um modelo de demonstração</button>
              </div>
            )}
            {!hasModel && !busy && workspaceMode === 'model' && activeInspectorTool === 'primitive' && (
              <div className="cad-draw-empty-hint" aria-hidden="true">Arraste no canvas para criar a primeira peça · Shift = proporcional</div>
            )}
            {busy && (
              <div className="cad-loading" role="status" aria-live="polite">
                <LoaderCircle size={32} className="cad-spin" />
                <strong>Preparando seu modelo</strong>
                <span>Interpretando a geometria localmente…</span>
              </div>
            )}
            {sectionMode && hasModel && (
              <div className="cad-section-overlay" aria-label="Controles de recorte 3D">
                {sectionCuts.left > 0 && <div className="cad-section-guide cad-section-guide-vertical" style={{ left: sectionCuts.left + '%' }}/>}
                {sectionCuts.bottom > 0 && <div className="cad-section-guide cad-section-guide-horizontal" style={{ bottom: sectionCuts.bottom + '%' }}/>}
                <label className="cad-section-slider cad-section-bottom" title="Recortar horizontalmente da esquerda para a direita">
                  <span>HORIZONTAL</span>
                  <input type="range" min="0" max="100" value={sectionCuts.left}
                    onPointerDown={() => viewerRef.current?.beginHistoryGesture()}
                    onPointerUp={() => viewerRef.current?.endHistoryGesture()}
                    onPointerCancel={() => viewerRef.current?.endHistoryGesture()}
                    onBlur={() => viewerRef.current?.endHistoryGesture()}
                    onKeyDown={() => viewerRef.current?.beginHistoryGesture()}
                    onKeyUp={() => viewerRef.current?.endHistoryGesture()}
                    onChange={(event) => changeSectionCut('left', event.target.value)} aria-label="Recorte horizontal da esquerda para a direita"/>
                </label>
                <label className="cad-section-slider cad-section-right" title="Recortar verticalmente de baixo para cima">
                  <span>VERTICAL</span>
                  <input type="range" min="0" max="100" value={sectionCuts.bottom}
                    onPointerDown={() => viewerRef.current?.beginHistoryGesture()}
                    onPointerUp={() => viewerRef.current?.endHistoryGesture()}
                    onPointerCancel={() => viewerRef.current?.endHistoryGesture()}
                    onBlur={() => viewerRef.current?.endHistoryGesture()}
                    onKeyDown={() => viewerRef.current?.beginHistoryGesture()}
                    onKeyUp={() => viewerRef.current?.endHistoryGesture()}
                    onChange={(event) => changeSectionCut('bottom', event.target.value)} aria-label="Recorte vertical de baixo para cima"/>
                </label>
              </div>
            )}
            {error && <div className="cad-error" role="alert"><span>{error}</span><button onClick={() => setError('')} aria-label="Fechar aviso" type="button"><X size={17}/></button></div>}
            <div className="cad-orientation-light">
              <CadViewCube
                cubeRef={cubeRef}
                ready={ready && !busy}
                onView={changeView}
                onRotate={rotateView}
              />
              <button type="button" className="cad-light-from-view"
                disabled={!hasModel || busy || !ready}
                title="Posicionar a luz principal a partir da vista atual"
                onClick={() => viewerRef.current?.illuminateFromCurrentView()}>
                <Sun size={13}/>
                <span>Iluminar desta vista</span>
              </button>
            </div>
          </div>

        </main>

        <aside className={'cad-sidebar cad-sidebar-right' + (inspectorCollapsed ? ' cad-sidebar-right-collapsed' : '')} aria-label="Propriedades e aparência">
          {inspectorCollapsed ? (
            <div className="cad-inspector-rail" aria-label="Ferramentas compactas">
              <button type="button" title="Expandir propriedades" aria-label="Expandir painel de propriedades" onClick={() => setInspectorCollapsed(false)}><PanelRightOpen size={19}/></button>
              <span className="cad-rail-divider" aria-hidden="true" />
              <button type="button" title="Propriedades" aria-label="Abrir propriedades do modelo" onClick={() => { setInspectorCollapsed(false); setActiveInspectorTool('info'); }}><FileBox size={19}/></button>
              <button type="button" title="Enquadrar modelo" aria-label="Enquadrar modelo" disabled={!hasModel} onClick={() => viewerRef.current?.fit()}><Focus size={19}/></button>
              <button type="button" title="Vista isométrica" aria-label="Vista isométrica" disabled={!ready} onClick={() => changeView('iso')}><Scan size={19}/></button>
              <button type="button" title="Medir distância" aria-label="Medir distância" aria-pressed={measureMode} disabled={!hasModel} onClick={() => { setInspectorCollapsed(false); openInspectorTool('measure'); }}><Ruler size={19}/></button>
              <button type="button" title="Opções de exibição" aria-label="Abrir opções de exibição" onClick={() => { setInspectorCollapsed(false); setActiveInspectorTool('display'); }}><Monitor size={19}/></button>
              <button type="button" title="Salvar imagem PNG" aria-label="Salvar imagem PNG" disabled={!hasModel} onClick={saveScreenshot}><Download size={19}/></button>
              <button type="button" title="Ajuda" aria-label="Abrir ajuda" onClick={() => setShowHelp(true)}><CircleHelp size={19}/></button>
            </div>
          ) : (
            <>
              <div className="cad-panel-heading cad-inspector-heading">
                <FileBox size={17}/>
                <span>PROPRIEDADES</span>
                <button type="button" className="cad-inspector-collapse" aria-label="Recolher painel de propriedades" title="Recolher para a direita" onClick={() => setInspectorCollapsed(true)}><PanelRightClose size={19}/></button>
              </div>
              <div className="cad-inspector-tools">
                <span className="cad-property-label">FERRAMENTAS</span>
                <div className="cad-inspector-tool-list">
                  <div className="cad-inspector-tool-grid">
                    <button type="button" onClick={() => viewerRef.current?.undo()} disabled={!hasModel || !history.undo} title="Desfazer (Ctrl+Z)"><Undo2 size={17}/><span>Desfazer</span></button>
                    <button type="button" onClick={() => viewerRef.current?.redo()} disabled={!hasModel || !history.redo} title="Refazer (Ctrl+Y)"><Redo2 size={17}/><span>Refazer</span></button>
                    <button type="button" onClick={() => viewerRef.current?.fit()} disabled={!hasModel} title="Enquadrar (F)"><Focus size={17}/><span>Enquadrar</span></button>
                    <button type="button" onClick={() => changeView('iso')} disabled={!ready} title="Isométrica (1)"><Scan size={17}/><span>Isométrica</span></button>
                  </div>
                  {inspectorToolRows.map((tools, index) => (
                    <React.Fragment key={'tool-row-' + index}>
                      <div className="cad-inspector-tool-grid">
                        {tools.map(([tool, name, Icon, enabled]) => (
                          <button type="button" key={tool}
                            className={activeInspectorTool === tool ? 'cad-tool-active' : ''}
                            aria-pressed={activeInspectorTool === tool}
                            aria-expanded={activeInspectorTool === tool}
                            aria-controls={activeInspectorTool === tool ? 'cad-active-tool-panel' : undefined}
                            title={name} disabled={!enabled || analysisBusy || booleanBusy}
                            onClick={() => openInspectorTool(tool)}>
                            <Icon size={17}/><span>{name}</span>
                          </button>
                        ))}
                      </div>
                      {activeInspectorTool && tools.some(([tool]) => tool === activeInspectorTool) && inspectorPanel}
                    </React.Fragment>
                  ))}
                  <div className="cad-inspector-tool-grid">
                    <button type="button" onClick={saveScreenshot} disabled={!hasModel} title="Capturar PNG"><Download size={17}/><span>Capturar</span></button>
                  </div>
                </div>
              </div>
          <div className="cad-inspector-help">
            <button type="button" onClick={() => setShowHelp(true)}><CircleHelp size={17}/> Ajuda e orientações</button>
          </div>
            </>
          )}
        </aside>
      </div>
      {showHelp && (
        <div className="cad-help-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowHelp(false); }}>
          <section className="cad-help-dialog" role="dialog" aria-modal="true" aria-labelledby="cad-help-title">
            <button type="button" onClick={() => setShowHelp(false)} className="cad-help-close" aria-label="Fechar ajuda"><X size={20}/></button>
            <div className="cad-brand-mark"><Rotate3D size={22}/></div>
            <h2 id="cad-help-title">Como usar o visualizador</h2>
            <p>Abra um arquivo STL, OBJ, PLY, STEP ou STP, ou use o exemplo integrado. Tudo é analisado no próprio navegador, sem upload para a hospedagem.</p>
            <ul>
              <li><strong>Girar:</strong> arraste com o botão esquerdo.</li>
              <li><strong>Panorâmica:</strong> arraste com o botão direito ou Shift + botão esquerdo.</li>
              <li><strong>Zoom:</strong> utilize a roda do mouse ou o gesto de pinça.</li>
              <li><strong>Camadas:</strong> importe vários arquivos, ajuste a transparência pelo controle deslizante e oculte ou remova cada camada.</li>
              <li><strong>Posição:</strong> arraste as setas para mover os objetos; segure Shift para deslocar em passos de 0,1 unidade do modelo (mm em STEP ou arquivos interpretados em mm).</li>
              <li><strong>Orientação:</strong> arraste os anéis de rotação em torno dos eixos. Segure Shift para girar de 10 em 10 graus.</li>
              <li><strong>Escala:</strong> arraste as alças e use o cadeado para manter as proporções. Com Shift, a escala muda em incrementos de 0,1.</li>
              <li><strong>Seleção:</strong> clique numa peça para selecioná-la. Segure Shift e clique em outras peças para adicionar ou remover da seleção; todas recebem contorno azul.</li>
              <li><strong>Cores:</strong> aplique uma cor personalizada ou uma cor rápida a todas as peças selecionadas.</li>
              <li><strong>Histórico:</strong> Ctrl+Z desfaz e Ctrl+Y refaz transformações, cores, opacidade, visibilidade e exclusões. Também há botões em Ferramentas.</li>
              <li><strong>Excluir:</strong> selecione uma ou mais peças e pressione Delete. A exclusão pode ser desfeita.</li>
              <li><strong>Criar formas no Modelador:</strong> escolha cubo, esfera, cilindro ou cone, pressione o botão esquerdo sobre o canvas e arraste para definir as dimensões. Segure Shift para manter proporções iguais; solte para confirmar, ou pressione Esc para cancelar.</li>
              <li><strong>Coordenadas originais:</strong> as peças mantêm a posição do arquivo, inclusive arcadas superior e inferior em oclusão quando exportadas no mesmo sistema de referência. Enquadrar move apenas a câmera.</li>
              <li><strong>Duplicar:</strong> clique no ícone de cópia ao lado de uma peça no explorador. A nova peça é independente e pode ser editada ou desfeita com Ctrl+Z.</li>
              <li><strong>Transformação:</strong> durante a movimentação, veja os valores numéricos ao lado do manipulador no objeto, comparados com a posição, rotação e escala originais.</li>
              <li><strong>Peças:</strong> o ícone de olho controla a visibilidade.</li>
              <li><strong>Medições avançadas:</strong> escolha distância, ângulo, diâmetro estimado, raio estimado ou espessura pontual; os resultados permanecem no modelo até serem apagados.</li>
              <li><strong>Vista expandida:</strong> separe os componentes pelo controle da barra direita e use Restaurar montagem para voltar ao encaixe anterior.</li>
              <li><strong>Análise geométrica:</strong> escolha duas peças para identificar possíveis interferências, ou uma peça para gerar um mapa de espessura aproximado. Limpar análise restaura as cores originais.</li>
              <li><strong>Recorte:</strong> ative em Propriedades e deslize as barras inferior (horizontal) e direita (vertical). É uma inspeção visual não destrutiva; as superfícies abertas não são tampadas.</li>
              <li><strong>Cubo de orientação:</strong> clique em uma face para vê-la diretamente, ou nas setas para girar a câmera em 90°. O cubo acompanha a rotação do mouse.</li>
              <li><strong>Ferramentas:</strong> selecione um botão na barra direita para abrir seus controles logo abaixo. Só um painel de detalhes fica aberto por vez; clicar novamente recolhe a ferramenta.</li>
              <li><strong>Painel de propriedades:</strong> recolha para a direita e continue usando as ferramentas pelos ícones da barra compacta.</li>
              <li><strong>PLY:</strong> aceita malhas triangulares ASCII ou binárias, preservando cores por vértice quando fornecidas; nuvens apenas de pontos não são suportadas.</li>
              <li><strong>STEP:</strong> a primeira conversão baixa o módulo OpenCascade/WebAssembly. Os modelos são triangulados apenas para exibição.</li>
            </ul>
            <p className="cad-help-disclaimer">As transformações são aplicadas aos objetos na visualização, preservando os arquivos originais e sem alterar a geometria paramétrica de arquivos STEP. Arquivos OBJ com texturas externas (.mtl) são apresentados sem essas texturas.</p>
            <button className="cad-primary-button" type="button" onClick={() => setShowHelp(false)}><Check size={17}/> Entendi</button>
          </section>
        </div>
      )}
    </div>
  );
}
