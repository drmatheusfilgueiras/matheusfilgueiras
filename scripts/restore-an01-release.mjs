// Restore the verified AN01 source STL files into the static build output.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rename, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { execFileSync } from 'node:child_process';

const manifest = JSON.parse(await readFile(new URL('../data/AN01_ORIGO_manifest.json', import.meta.url), 'utf8'));
const tag = 'origo-an01-v1.0';
const releaseRoot = `https://github.com/drmatheusfilgueiras/matheusfilgueiras/releases/download/${tag}/`;
const packageDir = process.env.ORIGO_AN01_PACKAGES;
const output = resolve(process.env.ORIGO_AN01_OUTPUT || 'dist');
const tmp = await mkdtemp(join(tmpdir(), 'origo-an01-'));

async function hash(path) {
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(path)) digest.update(chunk);
  return digest.digest('hex');
}

try {
  const products = [];
  const components = {};
  for (const code of ['AN01-SUPERIOR', 'AN01-INFERIOR']) {
    const source = manifest.collections[code];
    const zip = packageDir ? resolve(packageDir, source.name) : join(tmp, source.name);
    if (!packageDir) {
      const response = await fetch(releaseRoot + source.name, { signal: AbortSignal.timeout(600000) });
      if (!response.ok || !response.body) throw new Error(`${source.name}: HTTP ${response.status}`);
      await pipeline(Readable.fromWeb(response.body), createWriteStream(zip));
    }
    if ((await stat(zip)).size !== source.size || await hash(zip) !== source.sha256) {
      throw new Error(`Archive integrity mismatch: ${source.name}`);
    }
    const stage = join(tmp, code);
    await mkdir(stage);
    const records = Object.values(manifest.components).filter(item => item.archive === source.name);
    if (records.length !== 16) throw new Error(`Expected 16 components: ${code}`);
    if (process.platform === 'win32') {
      execFileSync('tar', ['-xf', zip, '-C', stage], {stdio: 'ignore'});
    } else {
      for (const item of records) {
        execFileSync('unzip', ['-o', zip, item.archiveMember, '-d', stage], {stdio: 'ignore'});
      }
    }
    for (const item of records) {
      const file = join(stage, item.archiveMember);
      if ((await stat(file)).size !== item.size || await hash(file) !== item.sha256) {
        throw new Error(`STL integrity mismatch: ${item.archiveMember}`);
      }
      const destination = join(output, item.archiveMember);
      await mkdir(resolve(destination, '..'), {recursive: true});
      try { await rename(file, destination); }
      catch (error) {
        if (error.code !== 'EXDEV') throw error;
        await cp(file, destination);
      }
      components[item.id] = item;
    }
    const upper = code.endsWith('SUPERIOR');
    products.push({
      id: code, code, version: upper ? 'V01' : 'V02',
      name: upper ? 'Anatomia individual — dentes superiores' : 'Anatomia individual — dentes inferiores',
      slug: upper ? 'dentes-superiores-individuais' : 'dentes-inferiores-individuais',
      arch: upper ? 'superior' : 'inferior', specialty: 'Anatomia Dentária',
      family: 'Dentes individuais', category: 'Dentes individuais',
      assetsPending: false, previewUrl: null,
      archiveUrl: releaseRoot + source.name,
      components: records.map(item => item.id),
    });
    console.info(`ORIGO restored: ${code} (16 original STL files)`);
  }
  const catalogPath = join(output, 'origo-assets', 'v1', 'catalog.json');
  let catalog;
  try { catalog = JSON.parse(await readFile(catalogPath, 'utf8')); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    catalog = {schemaVersion: 1, catalogVersion: '1.0', publicationStatus: 'published', products: [], components: {}};
  }
  if (catalog.schemaVersion !== 1 || catalog.publicationStatus !== 'published') throw new Error('Incompatible catalog');
  const ids = new Set(products.map(item => item.id));
  catalog.products = [...catalog.products.filter(item => !ids.has(item.id)), ...products];
  catalog.components = {...catalog.components, ...components};
  await mkdir(resolve(catalogPath, '..'), {recursive: true});
  const {writeFile} = await import('node:fs/promises');
  await writeFile(catalogPath, JSON.stringify(catalog, null, 2) + '\n');
} finally {
  await rm(tmp, {recursive: true, force: true});
}
