import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Helmet } from 'react-helmet';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft, BookOpen, ChevronDown, ChevronLeft, ChevronRight, Download,
  Eye, EyeOff, Focus, Layers, Menu, RotateCcw, Ruler, Scissors, Search,
  SlidersHorizontal, Sun, X,
} from 'lucide-react';
import CadViewCube from '@/components/CadViewCube';
import { origoFallbackCatalog } from '@/lib/origoFallback';
import './CadViewerPage.css';
import './OrigoPage.css';

const upper = [18,17,16,15,14,13,12,11,21,22,23,24,25,26,27,28];
const lower = [48,47,46,45,44,43,42,41,31,32,33,34,35,36,37,38];
const ivory = '#e8dfcd';
const pink = '#dca8ae';
const choices = [
  ['components','Componentes',Layers],
  ['appearance','Aparência',SlidersHorizontal],
  ['measure','Medir',Ruler],
  ['section','Recorte',Scissors],
  ['explode','Vista explodida',Layers],
  ['download','Downloads',Download],
];

const fmt = (bytes) => bytes >= 1048576
  ? (bytes / 1048576).toLocaleString('pt-BR',{maximumFractionDigits:1}) + ' MB'
  : (bytes / 1024).toLocaleString('pt-BR',{maximumFractionDigits:0}) + ' KB';

function ToolButton({active, disabled, Icon, children, onClick}) {
  return <button type="button" className={'origo-tool' + (active ? ' is-active' : '')}
    onClick={onClick} aria-expanded={active} disabled={disabled}>
    <Icon size={17}/><span>{children}</span>
  </button>;
}

export default function OrigoPage() {
  const { slug } = useParams();
  const mountRef = useRef(null);
  const cubeRef = useRef(null);
  const engineRef = useRef(null);
  const [catalog, setCatalog] = useState(origoFallbackCatalog);
  const [catalogError, setCatalogError] = useState('');
  const [search, setSearch] = useState('');
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [expandedCategory, setExpandedCategory] = useState(true);
  const [activeTool, setActiveTool] = useState('components');
  const [selected, setSelected] = useState([]);
  const [modelInfo, setModelInfo] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadProgress, setLoadProgress] = useState('');
  const [downloadStatus, setDownloadStatus] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [opacity, setOpacity] = useState(100);
  const [exploded, setExploded] = useState(0);
  const [measureMode, setMeasureMode] = useState(false);
  const [sectionEnabled, setSectionEnabled] = useState(false);
  const [section, setSection] = useState({left:0,bottom:0});
  const [multiMobile, setMultiMobile] = useState(false);
  const [measurement, setMeasurement] = useState('');
  const [infoCollapsed, setInfoCollapsed] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetch('/origo-assets/v1/catalog.json', { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error('A biblioteca ainda não está disponível no servidor.');
        const data = await response.json();
        if (data.schemaVersion !== 1 || !Array.isArray(data.products) || data.publicationStatus !== 'published') {
          throw new Error('Os metadados da biblioteca precisam ser revisados.');
        }
        if (!cancelled) setCatalog(data);
      })
      .catch(() => { if (!cancelled) setCatalogError(''); });
    return () => { cancelled = true; };
  }, []);

  const published = catalog?.publicationStatus === 'published';
  const products = catalog?.products || [];
  const product = products.find((item) => item.slug === slug) || null;
  const componentRecords = useMemo(() => product?.components
    .map((id) => catalog?.components?.[id]).filter(Boolean) || [], [product,catalog]);
  const byTooth = useMemo(() => new Map(componentRecords.map((component) =>
    [component.tooth === null ? 'base' : String(component.tooth), component])), [componentRecords]);
  const visibleProducts = products.filter((item) => {
    const text = [item.name,item.code,item.category,item.version, ...item.components].join(' ').toLowerCase();
    return text.includes(search.toLowerCase().trim());
  });

  useEffect(() => {
    const mount = mountRef.current;
    if (!product || !mount || !published) return undefined;
    let cancelled = false;
    let engine;
    const controller = new AbortController();
    setLoadProgress('Preparando visualizador…');
    setLoading(true);
    setLoadError('');
    setModelInfo(null);
    setSelected([]);
    Promise.all([
      import('@/lib/cadEngine.js'),
      import('three/addons/loaders/STLLoader.js'),
      import('three'),
    ]).then(async ([{CadEngine},{STLLoader},THREE]) => {
      if (cancelled) return;
      engine = new CadEngine(mount, {
        onSelect: (parts) => { if (!cancelled) setSelected(parts.map((part) => part.name)); },
        onTransformChange: (info) => { if (!cancelled) setModelInfo(info); },
        onOrientation: (matrix) => {
          if (!cancelled && cubeRef.current) cubeRef.current.style.transform = matrix;
        },
        onMeasure: (value) => {
          if (!cancelled && value?.value != null) setMeasurement(value.value.toLocaleString('pt-BR',{maximumFractionDigits:2}) + ' mm');
        },
        getMeasurementUnit: () => 'mm',
      });
      engineRef.current = engine;
      engine.setBackground('dark');
      engine.setGrid(false);
      engine.setProjection('orthographic');
      engine.shadowFloor.material.visible = false;
      engine.setAxes(false);
      // This page intentionally never enables CAD editing or creation.
      const loader = new STLLoader();
      // Show each original mesh as soon as it arrives, instead of waiting for the entire arch.
      const ordered = [...componentRecords].sort((a,b) => Number(b.tooth === null) - Number(a.tooth === null));
      // Fetch up to three original STL files concurrently, retaining deterministic assembly order.
      const fetchOriginal = async (component) => {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(180000)]);
        const response = await fetch(component.url, {signal});
        if (!response.ok) throw new Error(component.name + ': HTTP ' + response.status);
        return response.arrayBuffer();
      };
      for (let start = 0; start < ordered.length; start += 3) {
        if (cancelled) return;
        const batch = ordered.slice(start, start + 3);
        const buffers = await Promise.all(batch.map(fetchOriginal));
        for (let j = 0; j < batch.length; j++) {
          if (cancelled) return;
          const component = batch[j];
          const i = start + j;
          setLoadProgress('Carregando ' + component.name + ' · ' + (i+1) + '/' + ordered.length);
          const geometry = loader.parse(buffers[j]);
          buffers[j] = null;
          if (cancelled) { geometry.dispose(); return; }
          const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
            color: ivory, roughness: 0.75, metalness: 0
          }));
          mesh.name = component.id;
          const group = new THREE.Group();
          group.add(mesh);
          setModelInfo(engine.addModel(group, component.name, {skipFit: i !== 0}));
          await new Promise(resolve => requestAnimationFrame(resolve));
        }
      }
      if (!cancelled) engine.fit();

    }).catch((error) => { if (!cancelled) setLoadError('Não foi possível abrir a prévia 3D: ' + error.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => {
      cancelled = true;
      controller.abort();
      engine?.dispose();
      if (engineRef.current === engine) engineRef.current = null;
    };
  }, [product?.id, product?.visualizationUrl, published]);

  const findPart = (componentId) => engineRef.current?.parts.find((part) => part.name === componentId);
  const selectComponents = (ids) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.selectParts(ids.map((id) => findPart(id)?.id).filter(Boolean));
  };
  const toggleComponent = (id, additive = false) => {
    selectComponents(additive
      ? selected.includes(id) ? selected.filter((item) => item !== id) : [...selected,id]
      : selected.length === 1 && selected[0] === id ? [] : [id]);
  };
  const setVisible = (ids, visible) => {
    const engine = engineRef.current;
    if (!engine) return;
    ids.forEach((id) => {
      const part = findPart(id);
      if (part) engine.setPartVisible(part.id,visible);
    });
    setModelInfo(engine.modelInfo());
  };
  const restore = () => {
    const engine = engineRef.current;
    if (!engine || !product) return;
    engine.setExplode(0);setExploded(0);
    componentRecords.forEach((c) => {
      const part = findPart(c.id);
      if (!part) return;
      engine.setPartVisible(part.id,true);
      const material = part.object.material;
      const mats = Array.isArray(material) ? material : [material];
      mats.forEach((m) => { m.opacity=1; m.transparent=false; });
    });
    engine.setPartsColor(engine.parts.map((part)=>part.id), ivory);
    engine.selectParts([]); engine.clearAllMeasurements();
    engine.resetSectionCuts();engine.setSectionEnabled(false);
    setSection({left:0,bottom:0});setSectionEnabled(false);
    setOpacity(100);setMeasurement('');setMeasureMode(false);
    engine.setMeasure(false);
    setModelInfo(engine.modelInfo());
  };
  const changeTool = (id) => {
    const next = activeTool===id ? null : id;
    setActiveTool(next);
    const measuring = next==='measure';
    setMeasureMode(measuring);
    engineRef.current?.setMeasure(measuring);
    if (next==='section' && !sectionEnabled) {
      engineRef.current?.setSectionEnabled(true);
      setSectionEnabled(true);
    }
  };
  const setSelectedColor = (color) => {
    const engine = engineRef.current;
    if (!selected.length || !engine) return;
    engine.setPartsColor(selected.map((id)=>findPart(id)?.id).filter(Boolean),color);
    setModelInfo(engine.modelInfo());
  };
  const setSelectedOpacity = (value) => {
    setOpacity(value);
    selected.forEach((id) => {
      const part = findPart(id);
      if (!part) return;
      const mats = Array.isArray(part.object.material) ? part.object.material : [part.object.material];
      mats.forEach((mat) => { mat.transparent=value<100;mat.opacity=value/100;mat.depthWrite=value===100; });
    });
  };
  const downloadOne = (component) => {
    if (!component) return;
    const link = document.createElement('a');
    link.href=component.url;
    link.download=component.sourceName;
    document.body.appendChild(link); link.click();link.remove();
  };
  const downloadZip = async (all = false) => {
    const records = all ? componentRecords : selected.map((id)=>catalog.components[id]).filter(Boolean);
    if (!records.length) return;
    if (downloading) return;
    setDownloading(true);setDownloadStatus('Preparando arquivos…');
    try {
      const {createOrigoZip,saveOrigoBlob} = await import('@/lib/origoZip.js');
      const blob = await createOrigoZip(records,(done,total) => setDownloadStatus('Conferindo arquivos: '+done+'/'+total));
      saveOrigoBlob(blob,product.code+'-'+(all?'conjunto-completo':'selecionados')+'.zip');
      setDownloadStatus('ZIP preparado, com os arquivos STL originais.');
    } catch(error) {
      setDownloadStatus(error?.message || 'Não foi possível preparar o ZIP.');
    } finally { setDownloading(false); }
  };

  const toolPanel = (id) => {
    if (id==='components') return <div className="origo-tool-content">
      <p>Clique nos dentes no modelo ou no odontograma. Use Shift para selecionar vários.</p>
      <div className="origo-selection-actions">
        <button onClick={()=>selectComponents(componentRecords.map((c)=>c.id))}>Selecionar todos</button>
        <button onClick={()=>selectComponents([])}>Limpar seleção</button>
        <button onClick={()=>setVisible(selected,false)} disabled={!selected.length}>Ocultar</button>
        <button onClick={()=>setVisible(selected,true)} disabled={!selected.length}>Exibir</button>
        <button onClick={()=>setVisible(componentRecords.filter((c)=>!selected.includes(c.id)).map((c)=>c.id),false)}
          disabled={!selected.length}>Isolar</button>
        <button onClick={restore}>Restaurar conjunto</button>
      </div>
      <div className="origo-selection-summary">{selected.length ? selected.map((id)=>catalog.components[id]?.name).join(' · ') : 'Nenhum componente selecionado'}</div>
      <div className="origo-odontogram-label">Odontograma</div>
      <div className="origo-odontogram">
        {(product.code==='AN02-04' ? upper : lower).map((tooth)=>{
          const c=byTooth.get(String(tooth));
          const meta=modelInfo?.parts.find((item)=>item.name===c?.id);
          return <button key={tooth} type="button"
            className={(selected.includes(c?.id)?' is-selected':'')+(!meta?.visible?' is-hidden':'')}
            title={'Elemento '+tooth} aria-pressed={selected.includes(c?.id)}
            onClick={(event)=>toggleComponent(c.id,event.shiftKey || multiMobile)}>{tooth}</button>;
        })}
      </div>
      <div className="origo-inline">
        <button onClick={()=>setMultiMobile(!multiMobile)} aria-pressed={multiMobile}>{multiMobile?'Multisseleção ativada':'Ativar multisseleção'}</button>
        <button onClick={()=>toggleComponent(byTooth.get('base')?.id,multiMobile)}
          aria-pressed={selected.includes(byTooth.get('base')?.id)}>Base gengival</button>
      </div>
      {selected.length===1 && <button className="origo-download-single" onClick={()=>downloadOne(catalog.components[selected[0]])}>
        <Download size={15}/> Baixar STL selecionado
      </button>}
    </div>;
    if (id==='appearance') return <div className="origo-tool-content">
      <p>As alterações de aparência não modificam os arquivos originais.</p>
      <div className="origo-color-row">
        {[ivory,pink,'#dcecf1','#a0c6c9','#bdbdbd'].map((color)=><button key={color} type="button" aria-label={'Cor '+color}
          style={{backgroundColor:color}} onClick={()=>setSelectedColor(color)} disabled={!selected.length}/>)}
      </div>
      <label>Transparência da seleção <strong>{100-opacity}%</strong></label>
      <input type="range" min="15" max="100" value={opacity}
        onChange={(event)=>setSelectedOpacity(Number(event.target.value))} disabled={!selected.length}/>
      <button onClick={restore}>Restaurar aparência e montagem</button>
    </div>;
    if (id==='measure') return <div className="origo-tool-content">
      <p>Clique em dois pontos sobre a superfície para medir a distância entre eles.</p>
      {measurement && <div className="origo-measure-result">{measurement}</div>}
      <button onClick={()=>{engineRef.current?.clearAllMeasurements();setMeasurement('');}}>Limpar medições</button>
    </div>;
    if (id==='section') return <div className="origo-tool-content">
      <p>Corte visual reversível: a orientação é preservada ao movimentar a câmera.</p>
      {[['left','Recorte lateral'],['bottom','Recorte inferior']].map(([key,label])=>
        <label key={key}>{label} <strong>{section[key]}%</strong>
          <input type="range" min="0" max="100" value={section[key]}
            onChange={(event)=>{const value=Number(event.target.value);
              engineRef.current?.setSectionCut(key,value);setSection((old)=>({...old,[key]:value}));}}/>
        </label>)}
      <button onClick={()=>{engineRef.current?.resetSectionCuts();setSection({left:0,bottom:0});}}>Restaurar corte</button>
      <button onClick={()=>{engineRef.current?.setSectionEnabled(!sectionEnabled);setSectionEnabled(!sectionEnabled);}}>
        {sectionEnabled?'Desativar recorte':'Ativar recorte'}</button>
    </div>;
    if (id==='explode') return <div className="origo-tool-content">
      <p>Separe visualmente os componentes sem modificar os STL originais.</p>
      <label>Separação <strong>{exploded}%</strong>
        <input type="range" min="0" max="100" value={exploded}
          onChange={(event)=>{const value=Number(event.target.value);engineRef.current?.setExplode(value);setExploded(value);}}/>
      </label><button onClick={()=>{engineRef.current?.setExplode(0);setExploded(0);}}>Restaurar montagem</button>
    </div>;
    if (id==='download') return <div className="origo-tool-content">
      <p>Downloads em STL original, sem alteração da malha ou das coordenadas.</p>
      <button className="origo-primary-action" disabled={downloading||!selected.length}
        onClick={()=>downloadZip(false)}>Baixar componentes selecionados ({selected.length})</button>
      <button className="origo-primary-action" disabled={downloading}
        onClick={()=>downloadZip(true)}>Baixar conjunto completo ({componentRecords.length})</button>
      <small>Conjunto original: {fmt(product.sizeBytes)}. O ZIP é montado no navegador e pode exigir memória em dispositivos móveis.</small>
      {downloadStatus && <p role="status">{downloadStatus}</p>}
    </div>;
    return null;
  };

  return <div className="origo-page">
    <Helmet><link rel="icon" type="image/svg+xml" href="/assets/brand/origo-symbol.svg"/><title>ORIGO 3D — Biblioteca Odontológica Digital</title>
      <meta name="description" content="ORIGO 3D: biblioteca digital de geometrias odontológicas para ensino, pesquisa e aprendizagem."/>
      <link rel="canonical" href={'https://matheusfilgueiras.com' +
        (slug ? '/origo/anatomia/' + slug : '/origo')}/>
    </Helmet>
    <header className="origo-header">
      <Link to="/" className="origo-back"><ArrowLeft size={17}/> Site principal</Link>
      <Link to="/origo" className="origo-wordmark"><img src="/assets/brand/origo-symbol.svg" alt="" width="44" height="44"/><div><span>ORIGO 3D</span><small>Making science tangible.</small></div></Link>
      <Link to="/origo" className="origo-header-link"><BookOpen size={16}/> Catálogo</Link>
    </header>
    {!catalog ? <main className="origo-pending">
      <span className="origo-kicker">ORIGO 3D · BIBLIOTECA CIENTÍFICA</span>
      <h1>O conhecimento ganha forma.</h1>
      <p>O acervo inicial está sendo preparado para publicação. A plataforma disponibilizará modelos tridimensionais odontológicos para ensino, pesquisa e aprendizagem.</p>
      <div className="origo-pending-message">{catalogError ||
        'As versões originais e os metadados estão em revisão antes da disponibilização pública.'}</div>
      <Link to="/" className="origo-text-link">Voltar ao site</Link>
    </main> : !slug ? <main className="origo-catalog">
      <div className="origo-intro"><img className="origo-intro-symbol" src="/assets/brand/origo-symbol.svg" alt="Símbolo ORIGO 3D" width="104" height="104"/><span className="origo-kicker">BIBLIOTECA CIENTÍFICA DIGITAL</span>
        <h1>O conhecimento ganha forma.</h1>
        <p>O ORIGO 3D é uma biblioteca digital de modelos odontológicos tridimensionais desenvolvida para apoiar o ensino, a pesquisa e a aprendizagem em odontologia.</p>
      </div>
      {!published && <div className="origo-catalog-status" role="status">Acervo em preparação: o catálogo pode ser consultado, mas a visualização 3D e os downloads estarão disponíveis após a publicação dos arquivos oficiais.</div>}
      <div className="origo-search"><Search size={18}/><input aria-label="Pesquisar modelos" placeholder="Pesquisar modelos, elementos e códigos…"
        value={search} onChange={(e)=>{setSearch(e.target.value);setExpandedCategory(true);}}/></div>
      <div className="origo-category"><button onClick={()=>setExpandedCategory(!expandedCategory)} aria-expanded={expandedCategory}>
        <span>Anatomia Dentária <small>Arcadas dentárias / Arcadas troquelizadas</small></span><ChevronDown size={17}/>
      </button></div>
      {expandedCategory && <div className="origo-cards">
        {visibleProducts.map((item)=><Link key={item.id} to={'/origo/anatomia/'+item.slug} className="origo-card">
          <div className="origo-card-image">{published
            ? <img src={item.previewUrl} alt={'Prévia oficial: '+item.name} loading="lazy"/>
            : <div className="origo-card-awaiting"><Layers size={32}/><span>Prévia oficial pendente de publicação</span></div>}</div>
          <div className="origo-card-body"><small>{item.code} · {item.version}</small><h2>{item.name}</h2>
            <span>Arcadas troquelizadas · {item.components.length} componentes</span>
            <strong>{published ? 'Visualizar modelo' : 'Consultar ficha do produto'} <ChevronRight size={16}/></strong>
          </div></Link>)}
        {!visibleProducts.length && <p>Nenhum modelo encontrado.</p>}
      </div>}
    </main> : !product ? <main className="origo-pending"><h1>Produto não encontrado.</h1><Link to="/origo">Voltar à biblioteca</Link></main> : !published ?
    <main className="origo-pending origo-product-awaiting">
      <span className="origo-kicker">ANATOMIA DENTÁRIA · {product.code}</span>
      <h1>{product.name}</h1>
      <p>Produto oficial {product.version}, composto por 16 dentes individuais e uma base gengival.</p>
      <div className="origo-pending-message">Os arquivos da montagem ainda não estão disponíveis nesta hospedagem. A visualização interativa e os downloads permanecerão desativados até a instalação e aprovação do acervo original.</div>
      <Link to="/origo" className="origo-text-link">Voltar ao catálogo</Link>
    </main> :
    <div className="origo-workspace">
      <aside className={'origo-left'+(leftCollapsed?' is-collapsed':'')}>
        <button className="origo-collapse" onClick={()=>setLeftCollapsed(!leftCollapsed)}
          aria-label={leftCollapsed?'Expandir biblioteca':'Recolher biblioteca'}><Menu size={18}/></button>
        {!leftCollapsed && <div className="origo-left-inner">
          <span className="origo-sidebar-title">BIBLIOTECA</span>
          <Link to="/origo"><BookOpen size={15}/> Catálogo</Link>
          <div className="origo-tree"><strong>Anatomia Dentária</strong><span>Arcadas dentárias</span>
            <span>Arcadas troquelizadas</span>
            {products.map((item)=><Link key={item.id} className={item.id===product.id?' is-current':''}
              to={'/origo/anatomia/'+item.slug}>{item.name}</Link>)}</div>
        </div>}
      </aside>
      <main className="origo-viewer">
        <div className="origo-viewer-heading"><div><small><Link to="/origo" style={{color:"inherit",textDecoration:"underline"}}>Biblioteca</Link> / Anatomia Dentária / Arcadas troquelizadas</small>
          <h1>{product.name}</h1><span>{product.code} · {product.version}</span></div>
          <button onClick={restore}><RotateCcw size={15}/> Restaurar</button>
        </div>
        <div className="origo-canvas" ref={mountRef}>
          {loading && !modelInfo && <div className="origo-overlay">{loadProgress}</div>}
          {loading && modelInfo && <div className="origo-canvas-hint" role="status">{loadProgress}</div>}
          {loadError && <div className="origo-overlay is-error" role="alert">{loadError}</div>}
          {!loading && !loadError && <div className="origo-canvas-hint">Arraste para girar · Shift + clique para multisseleção · Role para aproximar</div>}
          <div className="origo-cube"><CadViewCube cubeRef={cubeRef}
            ready={!!modelInfo} onView={(direction)=>engineRef.current?.view(direction)}
            onRotate={(direction)=>engineRef.current?.stepView(direction)}/></div>
          <button className="origo-illuminate" onClick={()=>engineRef.current?.illuminateFromCurrentView()} disabled={!modelInfo}>
            <Sun size={14}/> Iluminar desta vista</button>
        </div>
      </main>
      <aside className={'origo-right'+(rightCollapsed?' is-collapsed':'')}>
        <button className="origo-collapse" onClick={()=>setRightCollapsed(!rightCollapsed)}
          aria-label={rightCollapsed?'Expandir propriedades':'Recolher propriedades'}>
          {rightCollapsed?<ChevronLeft size={19}/>:<ChevronRight size={19}/>}</button>
        {!rightCollapsed && <div className="origo-right-inner">
          <span className="origo-sidebar-title">PROPRIEDADES</span>
          <div className="origo-context"><strong>{product.code}</strong><small>{product.components.length} componentes · {product.version}</small></div>
          <div className="origo-tool-grid"><button onClick={()=>engineRef.current?.fit()}><Focus size={16}/> Enquadrar</button>
            <button onClick={()=>engineRef.current?.view('iso')}><RotateCcw size={16}/> Isométrica</button></div>
          {Array.from({length:Math.ceil(choices.length/2)},(_,index)=>choices.slice(index*2,index*2+2)).map((pair,index)=>
            <React.Fragment key={index}>
              <div className="origo-tool-grid">
                {pair.map(([id,label,Icon])=><ToolButton key={id} Icon={Icon} active={activeTool===id}
                  onClick={()=>changeTool(id)}>{label}</ToolButton>)}
              </div>
              {pair.some(([id])=>id===activeTool) && <section className="origo-tool-panel">
                <div className="origo-tool-heading"><strong>{choices.find(([id])=>id===activeTool)?.[1]}</strong>
                  <button aria-label="Fechar ferramenta" onClick={()=>changeTool(activeTool)}><X size={15}/></button></div>
                {toolPanel(activeTool)}
              </section>}
            </React.Fragment>
          )}
          <button className="origo-technical-toggle" onClick={()=>setInfoCollapsed(!infoCollapsed)} aria-expanded={!infoCollapsed}>
            Informações técnicas <ChevronDown size={16}/></button>
          {!infoCollapsed && <div className="origo-technical">
            <p><strong>Produto:</strong> {product.name}</p>
            <p><strong>Versão:</strong> {product.version}</p>
            <p><strong>Arquivos:</strong> STL original, inclusive na visualização.</p>
            <p><strong>Finalidade:</strong> educacional e científica.</p>
            <p>Os modelos não constituem dispositivos clínicos validados.</p>
          </div>}
        </div>}
      </aside>
    </div>}
    <footer className="origo-footer"><img src="/assets/brand/origo-symbol.svg" alt="" width="26" height="26"/> ORIGO 3D · Open Repository of Interactive Geometries in Odontology · Making science tangible.</footer>
  </div>;
}
