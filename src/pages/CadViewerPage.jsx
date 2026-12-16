import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Helmet } from 'react-helmet';
import {
  ArrowLeft, Box, Check, ChevronDown, CircleHelp, Crosshair, Download,
  Eye, EyeOff, FileBox, FileUp, Focus, Grid3X3, Layers3, LoaderCircle,
  Monitor, Moon, Move3D, PanelRightClose, PanelRightOpen, Rotate3D, Ruler,
  Scan, Sun, UploadCloud, X,
} from 'lucide-react';
import Seo from '@/components/Seo';
import CadViewCube from '@/components/CadViewCube';
import './CadViewerPage.css';

const STEP_EXTENSIONS = ['step', 'stp'];
const FORMATS = '.stl,.obj,.step,.stp';
const SAMPLE_NAME = 'Exemplo de conjunto mecânico';
const formatNumber = (number) => Number(number).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
const fileSize = (bytes) => bytes ? (bytes / 1024 / 1024).toFixed(2).replace('.', ',') + ' MB' : 'Exemplo integrado';

function Key({ children }) { return <kbd className="cad-key">{children}</kbd>; }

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
  const [unit, setUnit] = useState('mm');
  const [projection, setProjection] = useState('perspective');
  const [inspectorCollapsed, setInspectorCollapsed] = useState(false);
  const [grid, setGrid] = useState(true);
  const [axes, setAxes] = useState(true);
  const [edges, setEdges] = useState(false);
  const [wireframe, setWireframe] = useState(false);
  const [background, setBackground] = useState('dark');
  const [showHelp, setShowHelp] = useState(false);

  useEffect(() => {
    aliveRef.current = true;
    let cancelled = false;
    let engine = null;
    import('../lib/cadEngine.js')
      .then(({ CadEngine }) => {
        if (cancelled || !mountRef.current) return;
        engine = new CadEngine(mountRef.current, {
          onSelect: (part) => { if (!cancelled) setSelected(part); },
          onMeasure: (result) => { if (!cancelled) setMeasurement(result); },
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
    const info = viewerRef.current.loadModel(object);
    setFilename(name);
    setFormat(extension);
    setBytes(fileBytes);
    setModel(info);
    setSelected(null);
    setMeasurement(null);
    setMeasureMode(false);
    setUnit('mm');
    viewerRef.current.setMeasure(false);
    viewerRef.current.view('iso');
  }, []);

  const handleFile = useCallback(async (file) => {
    if (!file || busy || !viewerRef.current) return;
    setBusy(true);
    setError('');
    try {
      const importer = await import('../lib/cadModel.js');
      const extension = importer.validateCadFile(file);
      let object;
      if (extension === 'stl') object = importer.createStlModel(await file.arrayBuffer(), file.name);
      else if (extension === 'obj') object = importer.createObjModel(await file.text());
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
  }, [applyModel, busy, readStep]);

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
  };
  const setVisibility = (id, visible) => {
    viewerRef.current?.setPartVisible(id, visible);
    setModel((old) => old ? ({
      ...old, parts: old.parts.map((part) => part.id === id ? { ...part, visible } : part),
    }) : old);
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
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(document.activeElement?.tagName)) return;
      const key = event.key.toLowerCase();
      if (key === 'f') viewerRef.current?.fit();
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
  const busyOrNotReady = !ready || busy;

  return (
    <div className="cad-page apple-test">
      <Helmet>
        <title>Visualizador 3D — STL, OBJ e STEP | Matheus Filgueiras</title>
        <meta name="description" content="Visualizador CAD 3D gratuito no navegador. Abra arquivos STL, OBJ e STEP, examine peças, alterne vistas, confira dimensões e faça medições sem editar o modelo." />
      </Helmet>
      <Seo
        title="Visualizador 3D — STL, OBJ e STEP | Matheus Filgueiras"
        description="Visualize STL, OBJ e STEP em 3D diretamente no navegador, com vistas técnicas, medições e controles CAD."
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
          <span className="cad-local-indicator"><span className="cad-status-dot" /> Processamento local</span>
          <span className="cad-header-divider" />
          <button type="button" className="cad-header-help" onClick={() => setShowHelp((old) => !old)} aria-expanded={showHelp}>
            <CircleHelp size={17} /> Ajuda
          </button>
          <button className="cad-primary-button cad-header-open" onClick={openPicker} disabled={busyOrNotReady} type="button">
            <FileUp size={17} /> Abrir modelo
          </button>
        </div>
      </header>

      <input
        ref={fileInputRef}
        type="file"
        accept={FORMATS}
        aria-label="Selecionar arquivo CAD"
        className="sr-only"
        onChange={(event) => {
          handleFile(event.target.files?.[0]);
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
              handleFile(event.dataTransfer.files?.[0]);
            }}
          >
            <div className="cad-upload-icon">{busy ? <LoaderCircle className="cad-spin" size={23} /> : <UploadCloud size={23} />}</div>
            <strong>{busy ? 'Processando modelo…' : 'Arraste seu arquivo aqui'}</strong>
            <span>ou clique para selecionar</span>
            <div className="cad-ext-pills"><span>STL</span><span>OBJ</span><span>STEP / STP</span></div>
            <small>Máximo de 80 MB · Sem envio ao servidor</small>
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
                <div className="cad-tree-file"><ChevronDown size={15} /><FileBox size={17} /> <span title={filename}>{filename}</span></div>
                {model.parts.map((part) => (
                  <div key={part.id} className={'cad-tree-part' + (selected?.id === part.id ? ' cad-tree-selected' : '')}>
                    <button type="button" className="cad-tree-name" onClick={() => viewerRef.current?.selectPart(part.id)} title={'Selecionar ' + part.name}>
                      <Box size={15} /> <span>{part.name}</span>
                    </button>
                    <button
                      type="button" className="cad-visibility"
                      title={part.visible ? 'Ocultar peça' : 'Mostrar peça'}
                      aria-label={(part.visible ? 'Ocultar ' : 'Mostrar ') + part.name}
                      onClick={() => setVisibility(part.id, !part.visible)}
                    >
                      {part.visible ? <Eye size={16} /> : <EyeOff size={16} />}
                    </button>
                  </div>
                ))}
              </>
            )}
          </div>

          <div className="cad-sidebar-note"><span className="cad-note-dot" /> Visualização somente leitura</div>
        </aside>

        <main className="cad-main">
          <div className="cad-viewport" aria-label="Viewport 3D">
            <div ref={mountRef} className="cad-canvas-mount" />
            {!hasModel && !busy && (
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
            {busy && (
              <div className="cad-loading" role="status" aria-live="polite">
                <LoaderCircle size={32} className="cad-spin" />
                <strong>Preparando seu modelo</strong>
                <span>Interpretando a geometria localmente…</span>
              </div>
            )}
            {error && <div className="cad-error" role="alert"><span>{error}</span><button onClick={() => setError('')} aria-label="Fechar aviso" type="button"><X size={17}/></button></div>}
            <CadViewCube
              cubeRef={cubeRef}
              ready={ready && !busy}
              onView={changeView}
              onRotate={rotateView}
            />
          </div>

        </main>

        <aside className={'cad-sidebar cad-sidebar-right' + (inspectorCollapsed ? ' cad-sidebar-right-collapsed' : '')} aria-label="Propriedades e aparência">
          {inspectorCollapsed ? (
            <div className="cad-inspector-rail" aria-label="Ferramentas compactas">
              <button type="button" title="Expandir propriedades" aria-label="Expandir painel de propriedades" onClick={() => setInspectorCollapsed(false)}><PanelRightOpen size={19}/></button>
              <span className="cad-rail-divider" aria-hidden="true" />
              <button type="button" title="Propriedades" aria-label="Abrir propriedades do modelo" onClick={() => setInspectorCollapsed(false)}><FileBox size={19}/></button>
              <button type="button" title="Enquadrar modelo" aria-label="Enquadrar modelo" disabled={!hasModel} onClick={() => viewerRef.current?.fit()}><Focus size={19}/></button>
              <button type="button" title="Vista isométrica" aria-label="Vista isométrica" disabled={!ready} onClick={() => changeView('iso')}><Scan size={19}/></button>
              <button type="button" title="Medir distância" aria-label="Medir distância" aria-pressed={measureMode} disabled={!hasModel} onClick={() => { setInspectorCollapsed(false); changeMeasure(!measureMode); }}><Ruler size={19}/></button>
              <button type="button" title="Opções de exibição" aria-label="Abrir opções de exibição" onClick={() => setInspectorCollapsed(false)}><Monitor size={19}/></button>
              <button type="button" title="Salvar imagem PNG" aria-label="Salvar imagem PNG" disabled={!hasModel} onClick={saveScreenshot}><Download size={19}/></button>
            </div>
          ) : (
            <>
              <div className="cad-panel-heading cad-inspector-heading">
                <FileBox size={17}/>
                <span>PROPRIEDADES</span>
                <button type="button" className="cad-inspector-collapse" aria-label="Recolher painel de propriedades" title="Recolher para a direita" onClick={() => setInspectorCollapsed(true)}><PanelRightClose size={19}/></button>
              </div>
              <div className="cad-inspector-tools">
                <div className="cad-property-label">FERRAMENTAS</div>
                <div className="cad-inspector-tool-grid">
                  <button type="button" onClick={() => viewerRef.current?.fit()} disabled={!hasModel} title="Enquadrar (F)"><Focus size={17}/><span>Enquadrar</span></button>
                  <button type="button" onClick={() => changeView('iso')} disabled={!ready} title="Vista isométrica (1)"><Scan size={17}/><span>Isométrica</span></button>
                  <button type="button" onClick={() => changeMeasure(!measureMode)} disabled={!hasModel} className={measureMode ? 'cad-tool-active' : ''} aria-pressed={measureMode} title="Medir entre dois pontos"><Ruler size={17}/><span>Medir</span></button>
                  <button type="button" onClick={saveScreenshot} disabled={!hasModel} title="Salvar captura PNG"><Download size={17}/><span>Capturar</span></button>
                </div>
              </div>
          {!hasModel ? (
            <div className="cad-panel-empty cad-inspector-empty">Abra um modelo para visualizar as suas dimensões e propriedades geométricas.</div>
          ) : (
            <div className="cad-properties">
              <span className="cad-property-label">ARQUIVO</span>
              <strong className="cad-file-name">{filename}</strong>
              <div className="cad-properties-grid">
                <div><span>FORMATO</span><strong>{format.toUpperCase()}</strong></div>
                <div><span>TAMANHO</span><strong>{fileSize(bytes)}</strong></div>
                <div><span>COMPONENTES</span><strong>{formatNumber(model.parts.length)}</strong></div>
                <div><span>TRIÂNGULOS</span><strong>{formatNumber(model.triangles)}</strong></div>
              </div>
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
              <p className="cad-unit-note">{isStep ? 'O arquivo STEP é convertido para milímetros.' : 'STL e OBJ não definem unidade física. A unidade selecionada é interpretativa; a geometria não é redimensionada.'}</p>
              {selected && <div className="cad-selection"><span className="cad-property-label">PEÇA SELECIONADA</span><strong>{selected.name}</strong><small>{formatNumber(selected.triangles)} triângulos</small><button type="button" onClick={() => viewerRef.current?.selectPart(null)}>Limpar seleção</button></div>}
              {measureMode && (
                <div className="cad-measure-result">
                  <div className="cad-measure-title"><Crosshair size={15}/> MEDIÇÃO</div>
                  {measurement?.distance != null
                    ? <strong>{formatNumber(measurement.distance)} <small>{currentUnit}</small></strong>
                    : <span>{measurement?.points?.length === 1 ? 'Selecione o segundo ponto.' : 'Clique no primeiro ponto sobre uma peça.'}</span>}
                  <div className="cad-measure-controls">
                    <button type="button" onClick={() => viewerRef.current?.clearMeasurement()}>Refazer</button>
                    <button type="button" onClick={() => changeMeasure(false)}>Concluir</button>
                  </div>
                  <small>Distância reta entre pontos na malha; não é uma medição paramétrica de CAD.</small>
                </div>
              )}
            </div>
          )}

          <div className="cad-panel-heading cad-settings-heading"><Monitor size={17}/><span>EXIBIÇÃO</span></div>
          <div className="cad-control-block">
            <label className="cad-control-label" htmlFor="cad-projection">PROJEÇÃO</label>
            <select id="cad-projection" value={projection} onChange={(event) => changeProjection(event.target.value)} disabled={!ready}>
              <option value="perspective">Perspectiva</option>
              <option value="orthographic">Ortográfica</option>
            </select>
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

          <div className="cad-sidebar-shortcuts">
            <span className="cad-property-label">ATALHOS</span>
            <div><span>Enquadrar o modelo</span><Key>F</Key></div>
            <div><span>Vistas iso / frente / topo / direita</span><span><Key>1</Key> <Key>2</Key> <Key>3</Key> <Key>4</Key></span></div>
            <div><span>Interromper medição</span><Key>Esc</Key></div>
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
            <p>Abra um arquivo STL, OBJ, STEP ou STP, ou use o exemplo integrado. Tudo é analisado no próprio navegador, sem upload para a hospedagem.</p>
            <ul>
              <li><strong>Girar:</strong> arraste com o botão esquerdo.</li>
              <li><strong>Panorâmica:</strong> arraste com o botão direito ou Shift + botão esquerdo.</li>
              <li><strong>Zoom:</strong> utilize a roda do mouse ou o gesto de pinça.</li>
              <li><strong>Peças:</strong> clique em uma peça para selecioná-la; o ícone de olho controla a visibilidade.</li>
              <li><strong>Medir:</strong> ative Medir e clique em dois pontos da superfície.</li>
              <li><strong>Cubo de orientação:</strong> clique em uma face para vê-la diretamente, ou nas setas para girar a câmera em 90°. O cubo acompanha a rotação do mouse.</li>
              <li><strong>Painel de propriedades:</strong> recolha para a direita e continue usando as ferramentas pelos ícones da barra compacta.</li>
              <li><strong>STEP:</strong> a primeira conversão baixa o módulo OpenCascade/WebAssembly. Os modelos são triangulados apenas para exibição.</li>
            </ul>
            <p className="cad-help-disclaimer">Visualização somente leitura. Não edita o STL, o OBJ ou a geometria paramétrica de arquivos STEP. Arquivos OBJ com texturas externas (.mtl) são apresentados sem essas texturas.</p>
            <button className="cad-primary-button" type="button" onClick={() => setShowHelp(false)}><Check size={17}/> Entendi</button>
          </section>
        </div>
      )}
    </div>
  );
}
