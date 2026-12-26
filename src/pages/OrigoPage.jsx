import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Helmet } from 'react-helmet';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft, BookOpen, ChevronDown, ChevronLeft, ChevronRight, Download,
  Eye, EyeOff, Focus, Layers, Menu, RotateCcw, Ruler, Scissors, Search,
  SlidersHorizontal, Sun, X, Grid2X2,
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
  ['components','Seleção',Layers],
  ['visibility','Visibilidade',Eye],
  ['views','Vistas',Focus],
  ['restore','Restaurar',RotateCcw],
  ['download','Download',Download],
];

const catalogPreviewUrls = {
  'AN01-SUPERIOR':'/origo-previews/AN01-SUPERIOR.webp?v=cb63ef4d',
  'AN01-INFERIOR':'/origo-previews/AN01-INFERIOR.webp?v=ffb2fe33',
  'AN02-04':'/origo-previews/AN02-04.webp?v=1e22dbdb',
  'AN02-05':'/origo-previews/AN02-05.webp?v=7df9d770',
  'AN03-01':'/origo-previews/AN03-01.webp?v=b1a7220659',
  'AN03-02':'/origo-previews/AN03-02.webp?v=cbb87dc12d',
  'AN03-03':'/origo-previews/AN03-03.webp?v=ea8dac3bf1',
  'AN03-04':'/origo-previews/AN03-04.webp?v=fc2537586b',
  'AN03-05':'/origo-previews/AN03-05.webp?v=a278136438',
  'AN03-06':'/origo-previews/AN03-06.webp?v=19b7405d8e',
};
const specialtyNames = {AN:'Anatomia Dentária',PF:'Prótese Fixa',RI:'Restaurações Indiretas',PT:'Prótese Total',PPR:'Prótese Parcial Removível',DE:'Dentística',IM:'Implantodontia',DX:'Dispositivos experimentais'};
const specialtyOptions = [
  {name:'Anatomia Dentária', type:'anatomy'},
  {name:'Prótese Fixa', type:'bridge'},
  {name:'Restaurações Indiretas', type:'restoration'},
  {name:'Prótese Parcial Removível', type:'partial'},
  {name:'Dentística', type:'restoration'},
  {name:'Prótese Total', type:'denture'},
];

/* Minimal odontological line icons, exclusive to the ORIGO category filters.
   Distinct forms: tooth and roots, direct filling, fixed bridge, complete denture, removable partial clasp. */
function DentalCategoryIcon({type}) {
  return <svg className="origo-specialty-icon" width="22" height="22" viewBox="0 0 32 32"
    fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round"
    aria-hidden="true" focusable="false">
    {type === 'anatomy' && <>
      <path d="M7.7 6.7c2.4-1.4 5.2-.9 8.3.1 3.1-1 5.9-1.5 8.3-.1 4.5 2.6 3.1 9 .8 14.4-1.1 2.8-2.5 6.1-4.3 6.1-2.3 0-2.5-7.4-4.8-7.4s-2.5 7.4-4.8 7.4c-1.8 0-3.2-3.3-4.3-6.1-2.3-5.4-3.7-11.8.8-14.4Z"/>
      <path d="M11.6 8.6c2.4 1.2 5 1.5 8.8.2" opacity=".58"/>
    </>}
    {type === 'restoration' && <>
      <path d="M8 7.8c2.4-1.3 5.1-.7 8 .1 2.9-.8 5.6-1.4 8-.1 4.2 2.2 3.2 8 .6 13.2-1.3 3-2.3 5.6-4.1 5.6-2.3 0-2.3-6.4-4.5-6.4s-2.2 6.4-4.5 6.4c-1.8 0-2.8-2.6-4.1-5.6C4.8 15.8 3.8 10 8 7.8Z"/>
      <path d="M11.1 7.4 13 11l3-1.2 2.8 1.2 2.1-3.6M13 11l.5 3.5 2.5 1.6 2.5-1.6.3-3.5" strokeWidth="1.7"/>
    </>}
    {type === 'bridge' && <>
      <path d="M3.3 10.2c0-2.5 1.9-4.5 4.6-4.5h1.9c2.7 0 4.5 2 4.5 4.5v8.4H3.3v-8.4ZM14.3 10.2c0-2.5 1.8-4.5 4.4-4.5h.8c2.6 0 4.4 2 4.4 4.5v8.4h-9.6v-8.4ZM23.9 10.2c0-2.5 1.8-4.5 4.2-4.5h.4v12.9h-4.6v-8.4Z"/>
      <path d="M4.6 21.2h22.8M5.6 23.6h20.8M8.3 18.6v6.9M19 18.6v6.9" opacity=".85"/>
    </>}
    {type === 'denture' && <>
      <path d="M3.2 15.4C4.1 7.5 8.4 4.8 16 4.8s11.9 2.7 12.8 10.6c.5 4.8-2.8 9.3-12.8 9.3S2.7 20.2 3.2 15.4Z"/>
      <path d="M5.1 15.3c2.8 3.7 6.5 5.2 10.9 5.2s8.1-1.5 10.9-5.2" opacity=".75"/>
      <path d="M5.3 12.2h21.4M9.5 8.1l1.2 9.1M16 7.4v11M22.5 8.1l-1.2 9.1"/>
      <path d="M9.1 25.9c4.5 2.2 9.3 2.2 13.8 0"/>
    </>}
    {type === 'partial' && <>
      <path d="M3.3 15.2C4.3 7.4 8.5 5 16 5s11.7 2.4 12.7 10.2c.5 4.5-2.8 9.3-12.7 9.3S2.8 19.7 3.3 15.2Z"/>
      <path d="M6 13.5c2.5 3.5 6 5.3 10 5.3s7.5-1.8 10-5.3" opacity=".65"/>
      <path d="M5 13.2h6.4V8.3M20.6 8.3v4.9H27M8.1 9.4v7.2M23.9 9.4v7.2"/>
      <path d="M12.1 17.9c2.7-2 5.1-2 7.8 0M11.4 20.9c2.8-1 6.4-1 9.2 0" strokeWidth="1.95"/>
      <path d="M10.2 12.8c1.7 0 2.6 1.5 2.6 3.1M21.8 12.8c-1.7 0-2.6 1.5-2.6 3.1"/>
    </>}
  </svg>;
}
const classify = (item) => {
  const prefix = String(item.code || '').match(/^[A-Z]+/)?.[0] || '';
  const specialty = item.specialty || specialtyNames[prefix] || 'Outras geometrias';
  const family = item.family || (prefix==='AN' ? (String(item.code).startsWith('AN01') ? 'Dentes individuais' : String(item.code).startsWith('AN02') ? 'Arcadas dentárias' : 'Anatomia') : specialty);
  return {specialty, family, category:item.category || family};
};
const normalize = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
function OrigoLicense({compact = false}) {
  return <div className={'origo-license'+(compact ? ' is-compact' : '')}>
    <span><a href="https://matheusfilgueiras.com/origo">Origo 3D</a> © 2026 by{' '}
      <a href="https://matheusfilgueiras.com">Matheus Filgueiras</a> is licensed under{' '}
      <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a></span>
    <span className="origo-license-icons" aria-hidden="true">
      <img src="https://mirrors.creativecommons.org/presskit/icons/cc.svg" alt=""/>
      <img src="https://mirrors.creativecommons.org/presskit/icons/by.svg" alt=""/>
    </span>
  </div>;
}

function ToolButton({active, disabled, Icon, children, onClick}) {
  return <button type="button" className={'origo-tool' + (active ? ' is-active' : '')}
    onClick={onClick} aria-expanded={active} disabled={disabled}>
    <Icon size={17}/><span>{children}</span>
  </button>;
}

export default function OrigoPage() {
  const { slug } = useParams();
  const [mount, setMount] = useState(null);
  const cubeRef = useRef(null);
  const engineRef = useRef(null);
  const [catalog, setCatalog] = useState(origoFallbackCatalog);
  const [catalogError, setCatalogError] = useState('');
  const [search, setSearch] = useState('');
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [specialtyFilter, setSpecialtyFilter] = useState('');
  const [activeTool, setActiveTool] = useState('components');
  const [selected, setSelected] = useState([]);
  const [modelInfo, setModelInfo] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadProgress, setLoadProgress] = useState('');
  const [downloadStatus, setDownloadStatus] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [multiMobile, setMultiMobile] = useState(false);
  const [infoCollapsed, setInfoCollapsed] = useState(true);
  const [expandedCategory, setExpandedCategory] = useState(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/origo-assets/v1/catalog.json', { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error('A biblioteca ainda não está disponível no servidor.');
        const data = await response.json();
        if (data.schemaVersion !== 1 || !Array.isArray(data.products) || data.publicationStatus !== 'published') {
          throw new Error('Os metadados da biblioteca precisam ser revisados.');
        }
        if (!cancelled) {
          const known = new Set(data.products.map(item=>item.id));
          const fallback = origoFallbackCatalog.products.filter(item=>!known.has(item.id));
          setCatalog({...data,products:[...data.products,...fallback],
            components:{...origoFallbackCatalog.components,...data.components}});
        }
      })
      .catch(() => { if (!cancelled) setCatalogError(''); });
    return () => { cancelled = true; };
  }, []);

  const published = catalog?.publicationStatus === 'published';
  const products = catalog?.products || [];
  const product = products.find((item) => item.slug === slug) || null;
  const activeCategory = product ? classify(product).specialty : null;
  const viewerCategories = Object.values(products.reduce((acc,item) => {
    const category = classify(item).specialty;
    if (!acc[category]) acc[category] = {name:category,items:[]};
    acc[category].items.push(item);
    return acc;
  }, {}));
  useEffect(() => {
    if (activeCategory) setExpandedCategory(activeCategory);
  }, [activeCategory]);

  const componentRecords = useMemo(() => product?.components
    .map((id) => catalog?.components?.[id]).filter(Boolean) || [], [product,catalog]);
  const byTooth = useMemo(() => new Map(componentRecords.map((component) =>
    [component.tooth === null ? 'base' : String(component.tooth), component])), [componentRecords]);
  
  const visibleProducts = products.filter(item => {
    const meta=classify(item);
    const text=normalize([item.name,item.code,item.version,meta.specialty,meta.family,meta.category,...item.components].join(' '));
    return (!specialtyFilter || meta.specialty===specialtyFilter) && normalize(search).trim().split(/\s+/).every(word=>text.includes(word));
  }).sort((a,b) => {
    const group = specialtyOptions.findIndex(option=>option.name===classify(a).specialty)
      - specialtyOptions.findIndex(option=>option.name===classify(b).specialty);
    return group || Number(a.code.match(/\d+/)?.[0] || 0) - Number(b.code.match(/\d+/)?.[0] || 0);
  });
  // Catalog sections are grouped only by specialty; families and product types remain metadata for search.
  const groups = Object.values(visibleProducts.reduce((acc,item)=>{
    const {specialty}=classify(item);
    if(!acc[specialty]) acc[specialty]={specialty,items:[]};
    acc[specialty].items.push(item);
    return acc;
  },{}));

  useEffect(() => {
    if (!product || !mount || !published || product.assetsPending) return undefined;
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

    }).catch((error) => {
      if (cancelled) return;
      console.error('ORIGO: falha ao carregar visualizador', error);
      setLoadError('Não foi possível carregar o modelo.');
    })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => {
      cancelled = true;
      controller.abort();
      engine?.dispose();
      if (engineRef.current === engine) engineRef.current = null;
    };
  }, [mount, product, componentRecords, published]);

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
    engine.setExplode(0);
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
    engine.setMeasure(false);
    setModelInfo(engine.modelInfo());
  };
  const changeTool = (id) => {
    if (id === 'restore') { restore(); engineRef.current?.view('iso'); engineRef.current?.fit(); return; }
    setActiveTool(activeTool===id ? null : id);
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
    if (all && product.archiveUrl) {
      const link = document.createElement('a');
      link.href = product.archiveUrl;
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link); link.click(); link.remove();
      setDownloadStatus('Download iniciado.');
      return;
    }
    setDownloading(true);setDownloadStatus('Preparando arquivos…');
    try {
      const {createOrigoZip,saveOrigoBlob} = await import('@/lib/origoZip.js');
      const blob = await createOrigoZip(records,(done,total) => setDownloadStatus('Preparando download… '+done+'/'+total));
      saveOrigoBlob(blob,product.code+'-'+(all?'conjunto-completo':'selecionados')+'.zip');
      setDownloadStatus('Download iniciado.');
    } catch(error) {
      console.error('ORIGO: falha ao preparar download',error);
      setDownloadStatus('Não foi possível baixar os arquivos. Tente novamente.');
    } finally { setDownloading(false); }
  };

  const toolPanel = (id) => {
    if (id==='components') return <div className="origo-tool-content">
      <p>Selecione os dentes no modelo ou no odontograma. Shift + clique para selecionar vários.</p>
      <div className="origo-selection-actions">
        <button onClick={()=>selectComponents(componentRecords.map((c)=>c.id))}>Selecionar todos</button>
        <button onClick={()=>selectComponents([])}>Limpar seleção</button>

      </div>
      <div className="origo-selection-summary">{selected.length ? selected.map((id)=>catalog.components[id]?.name).join(' · ') : 'Nenhum componente selecionado'}</div>
      <div className="origo-odontogram-label">Odontograma</div>
      <div className="origo-odontogram">
        {(product.arch==='superior' ? upper : lower).map((tooth)=>{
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
        {byTooth.has('base') && <button onClick={()=>toggleComponent(byTooth.get('base')?.id,multiMobile)}
          aria-pressed={selected.includes(byTooth.get('base')?.id)}>Base gengival</button>}
      </div>
      {selected.length===1 && <button className="origo-download-single" onClick={()=>downloadOne(catalog.components[selected[0]])}>
        <Download size={15}/> Baixar STL selecionado
      </button>}
    </div>;
    if (id==='visibility') return <div className="origo-tool-content">
      <button onClick={()=>setVisible(selected,false)} disabled={!selected.length}>Ocultar seleção</button>
      <button onClick={()=>setVisible(selected,true)} disabled={!selected.length}>Exibir seleção</button>
      <button onClick={()=>{setVisible(selected,true);setVisible(componentRecords.filter(c=>!selected.includes(c.id)).map(c=>c.id),false);}} disabled={!selected.length}>Isolar seleção</button>
      <button onClick={()=>setVisible(componentRecords.map(c=>c.id),true)}>Exibir todos</button>
    </div>;
    if (id==='views') return <div className="origo-tool-content">
      <button onClick={()=>engineRef.current?.fit()}>Enquadrar</button>
      <button onClick={()=>engineRef.current?.view('iso')}>Isométrica</button>
    </div>;
    if (id==='download') return <div className="origo-tool-content">
      <button className="origo-primary-action" disabled={downloading||!selected.length}
        onClick={()=>downloadZip(false)}>Baixar componentes selecionados ({selected.length})</button>
      <button className="origo-primary-action" disabled={downloading}
        onClick={()=>downloadZip(true)}>Baixar conjunto completo ({componentRecords.length})</button>
      {downloadStatus && <p role="status">{downloadStatus}</p>}
    </div>;
    return null;
  };

  return <div className={"origo-page"+(slug && product && published && !product.assetsPending ? " origo-viewer-page" : "")}>
    <Helmet><link rel="icon" type="image/svg+xml" href="/assets/brand/origo-symbol.svg"/><title>ORIGO 3D — Biblioteca Odontológica Digital</title>
      <meta name="description" content="ORIGO 3D: biblioteca digital de geometrias odontológicas para ensino, pesquisa e aprendizagem."/>
      <link rel="canonical" href={'https://matheusfilgueiras.com' +
        (slug ? '/origo/anatomia/' + slug : '/origo')}/>
    </Helmet>
    {slug && <header className="origo-header">
      <Link to="/" className="origo-back"><ArrowLeft size={17}/> Site principal</Link>
      <Link to="/origo" className="origo-wordmark" aria-label="ORIGO 3D — Catálogo"><img className="origo-horizontal-logo" src="/assets/brand/origo-horizontal.svg?v=9f2b37156f43" alt="ORIGO 3D" width="240" height="49" style={{width:"min(240px, 42vw)",height:"auto",maxHeight:49,maxWidth:"100%",objectFit:"contain",display:"block",flexShrink:1}}/></Link>
      <Link to="/origo" className="origo-header-link"><BookOpen size={16}/> Catálogo</Link>
    </header>}
    {!catalog ? <main className="origo-pending">
      <span className="origo-kicker">ORIGO 3D · BIBLIOTECA CIENTÍFICA</span>
      <h1>O conhecimento ganha forma.</h1>
      <p>O acervo inicial está sendo preparado para publicação. A plataforma disponibilizará modelos tridimensionais odontológicos para ensino, pesquisa e aprendizagem.</p>
      <div className="origo-pending-message">{catalogError ||
        'As versões originais e os metadados estão em revisão antes da disponibilização pública.'}</div>
      <Link to="/" className="origo-text-link">Voltar ao site</Link>
    </main> : !slug ? <main className="origo-catalog">
      <div className="origo-intro"><img className="origo-home-logo" src="/assets/brand/origo-horizontal.svg?v=9f2b37156f43" alt="ORIGO 3D" width="320" height="86" style={{display:"block",width:"min(320px, 78vw)",maxWidth:"100%",height:"auto",margin:"0 auto 22px",objectFit:"contain",position:"relative",left:"50%",transform:"translateX(-50%)",marginLeft:0,marginRight:0}}/><span className="origo-kicker">BIBLIOTECA CIENTÍFICA DIGITAL</span>
        <h1>O conhecimento ganha forma.</h1>
        <p>Explore geometrias odontológicas tridimensionais para ensino, pesquisa e aprendizagem.</p>
      </div>
      {!published && <div className="origo-catalog-status" role="status">Acervo em preparação: visualização e downloads disponíveis após publicação oficial.</div>}
      <div className="origo-search"><Search size={18}/><input aria-label="Pesquisar modelos" placeholder="Pesquisar modelos, elementos e códigos…"
        value={search} onChange={e=>setSearch(e.target.value)}/>{search && <button type="button" aria-label="Limpar pesquisa" onClick={()=>setSearch('')}><X size={16}/></button>}</div>
      <nav className="origo-specialties" aria-label="Especialidades">
        <button type="button" aria-pressed={!specialtyFilter} onClick={()=>setSpecialtyFilter('')}><Grid2X2 size={17} aria-hidden="true"/> <span>Todo o acervo</span></button>
        {specialtyOptions.map(({name,type})=><button type="button" key={name} aria-pressed={specialtyFilter===name}
          onClick={()=>setSpecialtyFilter(name)}><DentalCategoryIcon type={type}/> <span>{name}</span></button>)}
      </nav>
      <div className="origo-results-heading"><h2>Explore o acervo</h2><span role="status">{visibleProducts.length} {visibleProducts.length===1?'modelo':'modelos'}</span></div>
      {groups.map(group=><section className="origo-catalog-group" key={group.specialty}>
        <div className="origo-category"><h3>{group.specialty}</h3></div>
        <div className="origo-cards">{group.items.map(item=>{
          const previewUrl = catalogPreviewUrls[item.code] || item.previewUrl;
          const Card = item.assetsPending ? 'article' : Link;
          const navigation = item.assetsPending ? {} : {to:'/origo/anatomia/'+item.slug};
          return <Card key={item.id} {...navigation} className={'origo-card'+(item.assetsPending?' is-pending':'')}>
            <div className="origo-card-image">{previewUrl
              ? <img src={previewUrl} alt={'Prévia oficial: '+item.name} loading="lazy" decoding="async"
                  onError={e=>{e.currentTarget.hidden=true;e.currentTarget.nextElementSibling.hidden=false;}}/>
              : null}<div className="origo-card-awaiting" hidden={Boolean(previewUrl)}>
                <Layers size={32}/><span>{item.assetsPending ? 'Prévia em breve' : 'Prévia indisponível'}</span>
              </div></div>
            <div className="origo-card-body"><small>{item.code} · {item.version}</small><h2>{item.name}</h2>
              <span>{item.components.length} componentes</span>
              <strong>{item.assetsPending ? 'Em breve' : (published ? 'Visualizar modelo' : 'Consultar modelo')}
                {!item.assetsPending && <ChevronRight size={16}/>}</strong>
            </div>
          </Card>;
        })}</div>
      </section>)}
      {!visibleProducts.length && <div className="origo-empty" role="status">
        <p>{specialtyFilter && !search.trim() ? 'Modelos desta especialidade em preparação.' : 'Nenhum modelo encontrado para os filtros selecionados.'}</p>
        <button onClick={()=>{setSearch('');setSpecialtyFilter('');}}>Ver todo o acervo</button>
      </div>}
    </main> : !product ? <main className="origo-pending"><h1>Produto não encontrado.</h1><Link to="/origo">Voltar à biblioteca</Link></main> : (!published || product.assetsPending) ?
    <main className="origo-pending origo-product-awaiting">
      <span className="origo-kicker">{classify(product).specialty.toUpperCase()} · {product.code}</span>
      <h1>{product.name}</h1>
      <p>Produto {product.version}, composto por {product.components.length} componentes.</p>
      <div className="origo-pending-message">Este conjunto estará disponível em breve.</div>
      <Link to="/origo" className="origo-text-link">Voltar ao catálogo</Link>
    </main> :
    <div className="origo-workspace">
      <aside className={'origo-left'+(leftCollapsed?' is-collapsed':'')}>
        <button className="origo-collapse" onClick={()=>setLeftCollapsed(!leftCollapsed)}
          aria-label={leftCollapsed?'Expandir biblioteca':'Recolher biblioteca'}><Menu size={18}/></button>
        {!leftCollapsed && <div className="origo-left-inner">
          <span className="origo-sidebar-title">BIBLIOTECA</span>
          <Link to="/origo"><BookOpen size={15}/> Catálogo</Link>
          <nav className="origo-tree" aria-label="Modelos por especialidade">
            {viewerCategories.map(category => {
              const isOpen = expandedCategory === category.name;
              return <div className="origo-tree-category" key={category.name}>
                <button type="button" className={'origo-tree-category-toggle'+(isOpen?' is-open':'')}
                  onClick={()=>setExpandedCategory(isOpen ? null : category.name)}
                  aria-expanded={isOpen}>
                  <span>{category.name}</span><ChevronDown size={15} aria-hidden="true"/>
                </button>
                {isOpen && <div className="origo-tree-products">
                  {category.items.map(item=><Link key={item.id} className={item.id===product.id?' is-current':''}
                    to={'/origo/anatomia/'+item.slug}>{item.name}</Link>)}
                </div>}
              </div>;
            })}
          </nav>
        </div>}
      </aside>
      <main className="origo-viewer">
        <div className="origo-viewer-heading"><div><small><Link to="/origo" style={{color:"inherit",textDecoration:"underline"}}>Biblioteca</Link> / Anatomia Dentária / {classify(product).family}</small>
          <h1>{product.name}</h1><span>{product.code} · {product.version}</span></div>

        </div>
        <div className="origo-canvas" ref={setMount}>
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
            <p>Os modelos não constituem dispositivos clínicos validados.</p>
          </div>}
          <OrigoLicense compact/>
        </div>}
      </aside>
    </div>}
    {!(slug && product && published && !product.assetsPending) && <footer className="origo-footer"><OrigoLicense/></footer>}
  </div>;
}
