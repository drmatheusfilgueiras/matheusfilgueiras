// Product metadata supplied for future collections. Geometry and renders are not available yet.
const collections = [
  ['Prótese Fixa', [
    ['PF01','V01','Preparo para coroa total — incisivo central superior (11)',8],
    ['PF02','V01','Preparo para coroa total — canino superior (13)',8],
    ['PF03','V01','Preparo para coroa total — primeiro pré-molar superior (14)',8],
    ['PF04','V01','Preparo para coroa total — primeiro molar superior (16)',8],
    ['PF05','V01','Preparo para coroa total — primeiro molar inferior (36)',8],
    ['PF06','V01','Comparativo de términos cervicais em preparos protéticos',11],
    ['PF08','V01','Prótese parcial fixa posterior superior (14–16)',7],
    ['PF09','V04','Prótese parcial fixa anterior superior (12–21)',7],
    ['PF10','V04','Prótese parcial fixa posterior inferior (33–37)',6],
  ]],
  ['Restaurações Indiretas', [
    ['RI01','V01','Inlay mésio-oclusal — primeiro molar inferior (36)',9],
    ['RI02','V01','Onlay — primeiro molar superior (26)',9],
    ['RI03','V02','Onlay — primeiro molar inferior (46)',9],
    ['RI04','V02','Overlay — primeiro molar inferior (36)',9],
    ['RI05','V02','Tabletop — primeiro molar inferior (46)',9],
    ['RI06','V02','Endocrown — primeiro molar inferior (36)',9],
    ['RI07','V01','Endocrown — primeiro pré-molar superior (14)',9],
    ['RI09','V01','Expositor comparativo de restaurações indiretas',17],
    ['RI10','V02','Facetas vestibulares anteriores superiores (13–11)',13],
    ['RI11','V01','Faceta palatina — incisivo central superior (21)',9],
    ['RI13','V01','Coroa parcial 3/4 — primeiro molar superior (16)',8],
  ]],
  ['Prótese Parcial Removível', [
    ['PPR01','V02','Classe I de Kennedy — arcadas superior e inferior',2],
    ['PPR02','V01','Classe II de Kennedy — arcadas superior e inferior',2],
    ['PPR03','V01','Classe III de Kennedy — arcadas superior e inferior',2],
    ['PPR03-M1','V01','Classe III de Kennedy — modificação 1',2],
    ['PPR03-M2','V01','Classe III de Kennedy — modificação 2',2],
    ['PPR04','V01','Classe IV de Kennedy — arcadas superior e inferior',2],
  ]],
  ['Dentística', [
    ['DE01-SUPERIOR','V02','Preparos cavitários Classe I — segmento posterior superior',12],
    ['DE01-INFERIOR','V01','Preparos cavitários Classe I — segmento posterior inferior',12],
    ['DE02-SUPERIOR','V01','Preparos cavitários Classe II — segmento posterior superior',22],
    ['DE02-INFERIOR','V01','Preparos cavitários Classe II — segmento posterior inferior',22],
    ['DE03-SUPERIOR','V01','Preparos cavitários Classe III — segmento anterior superior',19],
    ['DE03-INFERIOR','V01','Preparos cavitários Classe III — segmento anterior inferior',19],
  ]],
];

export const origoPlannedProducts = collections.flatMap(([specialty, entries]) =>
  entries.map(([code, version, name, count]) => ({
    id: code, code, version, name, slug: code.toLowerCase(), specialty,
    family: specialty, category: specialty, assetsPending: true, previewUrl: null,
    components: Array.from({length: count}, (_, index) => `${code.toLowerCase()}-pending-${index + 1}`),
  })));
