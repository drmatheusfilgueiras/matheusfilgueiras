import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createOrigoZip } from '../src/lib/origoZip.js';
import { origoFallbackCatalog } from '../src/lib/origoFallback.js';
const source = (path) => readFile(new URL('../' + path, import.meta.url),'utf8');

test('ORIGO has independent catalog and shareable product routes without changing viewer', async () => {
  const app=await source('src/App.jsx');
  const page=await source('src/pages/OrigoPage.jsx');
  assert.match(app,/path="\/origo"/);
  assert.match(app,/path="\/origo\/anatomia\/:slug"/);
  assert.match(app,/path="\/visualizador3d"/);
  const prerender = await source('scripts/prerender.mjs');
  const rewrites = await source('public/.htaccess');
  assert.match(prerender,/dentes-superiores-individuais\.html/);
  assert.match(prerender,/dentes-inferiores-individuais\.html/);
  assert.match(rewrites,/dentes-superiores-individuais\|dentes-inferiores-individuais/);
  assert.match(page,/ORIGO 3D/);
  assert.match(page,/<OrigoLicense\/>/);
  assert.match(page,/creativecommons\.org\/licenses\/by\/4\.0\//);
  assert.match(page,/publicationStatus === 'published'/);
  assert.match(page,/origo-assets\/v1\/catalog.json/);
  assert.doesNotMatch(page,/setPrimitiveDrawType|setSculptMode|previewBooleanOperation|setTransformMode/);
});

test('ORIGO uses direct selection, FDI odontogram, inline contextual tools and original STL', async () => {
  const page=await source('src/pages/OrigoPage.jsx');
  assert.match(page,/\[18,17,16,15,14,13,12,11,21,22,23,24,25,26,27,28\]/);
  assert.match(page,/\[48,47,46,45,44,43,42,41,31,32,33,34,35,36,37,38\]/);
  assert.match(page,/engine\.selectParts/);
  assert.match(page,/event\.shiftKey \|\| multiMobile/);
  assert.match(page,/new STLLoader\(\)/);
  assert.match(page,/fetch\(component\.url, \{signal\}\)/);
  assert.match(page,/loader\.parse\(buffers\[j\]\)/);
  assert.match(page,/setLoadProgress/);
  assert.match(page,/pair\.some\(\(\[id\]\)=>id===activeTool\)/);
  assert.match(page,/selected\.map\(\(id\)=>catalog\.components\[id\]\)/);
  assert.match(page,/item\.previewUrl/);
  assert.doesNotMatch(page,/<select/);
});

test('On-demand ZIP holds original content verbatim with independent central directory', async () => {
  const blob=await createOrigoZip([{sourceName:'11.stl',content:'TESTE-STL'}]);
  const bytes=new Uint8Array(await blob.arrayBuffer());
  const view=new DataView(bytes.buffer);
  assert.equal(view.getUint32(0,true),0x04034b50);
  assert.equal(view.getUint16(8,true),0);
  const nameLength=view.getUint16(26,true);
  const bytesStart=30+nameLength;
  const name=new TextDecoder().decode(bytes.subarray(30,bytesStart));
  assert.equal(name,'11.stl');
  const content=new TextDecoder().decode(bytes.subarray(bytesStart,bytesStart+9));
  assert.equal(content,'TESTE-STL');
  assert.equal(view.getUint32(bytes.length-22,true),0x06054b50);
  assert.equal(view.getUint16(bytes.length-22+10,true),2);
});

test('missing hosted catalog uses the two pilot arches', async () => {
  const page = await source('src/pages/OrigoPage.jsx');
  const fallback = await source('src/lib/origoFallback.js');
  assert.match(page, /useState\(origoFallbackCatalog\)/);
  assert.match(page, /const products = catalog\?\.products \|\| \[\]/);
  assert.match(page, /!published && <div className="origo-catalog-status"/);
  assert.match(page, /Prévia em breve/);
  assert.match(page, /const fallback = origoFallbackCatalog\.products\.filter\(item=>!known\.has\(item\.id\)\)/);
  assert.match(page, /\(!published \|\| product\.assetsPending\)/);
  assert.match(fallback, /publicationStatus: 'published'/);
  assert.match(fallback, /392875428/);
  assert.match(fallback, /460683328/);
  assert.match(fallback, /metadataOnly: false/);
});

test('AN01 manifest identifies 32 distinct original STL assets and both FDI arches', async () => {
  const manifest = JSON.parse(await source('data/AN01_ORIGO_manifest.json'));
  const components = Object.values(manifest.components);
  assert.equal(components.length, 32);
  assert.equal(new Set(components.map(item => item.url)).size, 32);
  for (const [code, quadrants, version] of [
    ['AN01-SUPERIOR', [1, 2], 'V01'], ['AN01-INFERIOR', [3, 4], 'V02'],
  ]) {
    const group = components.filter(item => item.archiveMember.includes(`/${code}/`));
    assert.deepEqual(group.map(item => item.tooth).sort((a,b) => a-b),
      quadrants.flatMap(q => Array.from({length:8}, (_, i) => q*10+i+1)));
    assert.ok(group.every(item => item.version === version && item.format === 'STL' &&
      item.size > 84 && /^[0-9a-f]{64}$/.test(item.sha256) &&
      item.url === '/' + item.archiveMember));
  }
});

test('ORIGO lists 42 products in five collections and verifies the six AN03 archives', async () => {
  const products = origoFallbackCatalog.products;
  assert.equal(products.length, 42);
  assert.equal(new Set(products.map(item => item.code)).size, 42);
  assert.deepEqual(Object.fromEntries(['Anatomia Dentária','Prótese Fixa','Restaurações Indiretas',
    'Prótese Parcial Removível','Dentística'].map(specialty =>
    [specialty, products.filter(item => (item.specialty || 'Anatomia Dentária') === specialty).length])),
  {'Anatomia Dentária':10,'Prótese Fixa':9,'Restaurações Indiretas':11,
    'Prótese Parcial Removível':6,'Dentística':6});
  assert.ok(products.filter(item => !item.code.startsWith('AN')).every(item =>
    item.assetsPending && item.previewUrl === null));
  const manifest = JSON.parse(await source('data/AN03_ORIGO_manifest.json'));
  assert.equal(Object.keys(manifest.collections).length, 6);
  assert.equal(Object.keys(manifest.components).length, 42);
  for (const code of Object.keys(manifest.collections)) {
    assert.equal(products.find(item => item.code === code).components.length, 7);
    assert.equal(Object.values(manifest.components).filter(item => item.archive === manifest.collections[code].name).length, 7);
  }
  const page = await source('src/pages/OrigoPage.jsx');
  assert.match(page, /\{item\.components\.length\} componentes/);
});
