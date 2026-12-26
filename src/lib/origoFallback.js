import { origoPlannedProducts } from './origoPlannedProducts.js';

// Initial pilot: original STL files hosted separately from the application.
const entries = [
  { code: 'AN02-04', version: 'V13', name: 'Arcada superior troquelizada',
    slug: 'arcada-superior-troquelizada', arch: 'superior',
    teeth: [11,12,13,14,15,16,17,18,21,22,23,24,25,26,27,28],
    sizeBytes: 392875428 },
  { code: 'AN02-05', version: 'V03', name: 'Arcada inferior troquelizada',
    slug: 'arcada-inferior-troquelizada', arch: 'inferior',
    teeth: [31,32,33,34,35,36,37,38,41,42,43,44,45,46,47,48],
    sizeBytes: 460683328 },
];

// AN01: individual teeth with crown and root, positioned in the original arch coordinates.
// The STL assets are prepared separately for hosting; do not advertise downloads before deployment.
const an01Entries = [
  {code:'AN01-SUPERIOR',version:'V01',name:'Anatomia individual — dentes superiores',
    slug:'dentes-superiores-individuais',arch:'superior',
    teeth:[11,12,13,14,15,16,17,18,21,22,23,24,25,26,27,28],sizeBytes:250705544},
  {code:'AN01-INFERIOR',version:'V02',name:'Anatomia individual — dentes inferiores',
    slug:'dentes-inferiores-individuais',arch:'inferior',
    teeth:[31,32,33,34,35,36,37,38,41,42,43,44,45,46,47,48],sizeBytes:338632144},
];
const an01Products = an01Entries.map(({teeth,...entry})=>({
  id:entry.code,...entry,specialty:'Anatomia Dentária',family:'Dentes individuais',
  category:'Dentes individuais',assetsPending:true,previewUrl:null,
  components:teeth.map(tooth=>entry.code.toLowerCase()+'-'+tooth),
}));
const an01Components = Object.fromEntries(an01Entries.flatMap(entry=>entry.teeth.map(tooth=>{
  const id=entry.code.toLowerCase()+'-'+tooth;
  return [id,{id,tooth,name:'Elemento '+tooth,
    sourceName:'AN01_'+tooth+'_Posicionado_'+entry.version+'.stl',
    url:'/origo-assets/v1/'+entry.code+'/'+tooth+'.stl'}];
})));

// Catalog placeholders: the seven components per segment have no published models yet.
const an03Entries = [
  ['AN03-01', 'Segmento anterior superior troquelizado', 'segmento-anterior-superior-troquelizado', 'superior'],
  ['AN03-02', 'Segmento anterior inferior troquelizado', 'segmento-anterior-inferior-troquelizado', 'inferior'],
  ['AN03-03', 'Segmento posterior superior direito troquelizado', 'segmento-posterior-superior-direito-troquelizado', 'superior'],
  ['AN03-04', 'Segmento posterior superior esquerdo troquelizado', 'segmento-posterior-superior-esquerdo-troquelizado', 'superior'],
  ['AN03-05', 'Segmento posterior inferior esquerdo troquelizado', 'segmento-posterior-inferior-esquerdo-troquelizado', 'inferior'],
  ['AN03-06', 'Segmento posterior inferior direito troquelizado', 'segmento-posterior-inferior-direito-troquelizado', 'inferior'],
];
const an03Products = an03Entries.map(([code, name, slug, arch]) => ({
  id:code, code, version:'V01', name, slug, arch,
  specialty:'Anatomia Dentária', family:'Segmentos troquelizados',
  category:'Segmentos troquelizados', assetsPending:true, previewUrl:null,
  components:Array.from({length:7}, (_,index)=>code.toLowerCase()+'-pending-'+(index+1)),
}));

export const origoFallbackCatalog = {
  schemaVersion: 1,
  catalogVersion: '1.0',
  publicationStatus: 'published',
  metadataOnly: false,
  products: [...entries.map(({ teeth, ...entry }) => ({
    id: entry.code, ...entry,
    category: 'Arcadas troquelizadas',
    components: [...teeth.map((tooth) => entry.code.toLowerCase() + '-' + tooth), entry.code.toLowerCase() + '-base'],
    previewUrl: '/origo-assets/v1/' + entry.code + '/preview.png',
    visualizationUrl: '/origo-assets/v1/visualization/' + entry.code + '-' + entry.version + '.glb',
  })),...an01Products,...an03Products,...origoPlannedProducts],
  components: {...Object.fromEntries(entries.flatMap(entry => [...entry.teeth, null].map(tooth => {
    const suffix = tooth === null ? 'base' : String(tooth);
    const id = entry.code.toLowerCase() + '-' + suffix;
    return [id, {id, tooth, name: tooth === null ? 'Base gengival' : 'Elemento ' + tooth,
      sourceName: entry.code + '-' + entry.version + '-' + suffix + '.stl',
      url: '/origo-assets/v1/' + entry.code + '/' + suffix + '.stl'}];
  }))),...an01Components},
};
