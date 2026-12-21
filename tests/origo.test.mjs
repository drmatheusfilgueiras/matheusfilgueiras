import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createOrigoZip } from '../src/lib/origoZip.js';
const source = (path) => readFile(new URL('../' + path, import.meta.url),'utf8');

test('ORIGO has independent catalog and shareable product routes without changing viewer', async () => {
  const app=await source('src/App.jsx');
  const page=await source('src/pages/OrigoPage.jsx');
  assert.match(app,/path="\/origo"/);
  assert.match(app,/path="\/origo\/anatomia\/:slug"/);
  assert.match(app,/path="\/visualizador3d"/);
  assert.match(page,/ORIGO 3D/);
  assert.match(page,/Open Repository of Interactive Geometries in Odontology/);
  assert.match(page,/Making science tangible/);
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
  assert.match(page,/loader\.parse\(buffer\)/);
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
  assert.match(page, /Prévia oficial pendente de publicação/);
  assert.match(page, /!product \? [\s\S]*? !published \?/);
  assert.match(fallback, /publicationStatus: 'published'/);
  assert.match(fallback, /392875428/);
  assert.match(fallback, /460683328/);
  assert.match(fallback, /metadataOnly: false/);
});
