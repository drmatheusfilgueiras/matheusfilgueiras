// Restore the six verified AN03 STL archives during the production build.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { execFileSync } from 'node:child_process';
import { origoFallbackCatalog } from '../src/lib/origoFallback.js';

const manifest = JSON.parse(await readFile(new URL('../data/AN03_ORIGO_manifest.json', import.meta.url), 'utf8'));
const releaseRoot = 'https://github.com/drmatheusfilgueiras/matheusfilgueiras/releases/download/origo-an03-v1.0/';
const packageDir = process.env.ORIGO_AN03_PACKAGES;
const output = resolve(process.env.ORIGO_AN03_OUTPUT || 'dist');
const tmp = await mkdtemp(join(tmpdir(), 'origo-an03-'));

async function hash(path) {
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(path)) digest.update(chunk);
  return digest.digest('hex');
}

try {
  const products = [];
  const components = {};
  for (const code of Object.keys(manifest.collections).sort()) {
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
    if (process.platform === 'win32') {
      execFileSync('tar', ['-xf', zip, '-C', stage], {stdio: 'ignore'});
    } else {
      execFileSync('unzip', ['-o', zip, '-d', stage], {stdio: 'ignore'});
    }
    const paths = (await readdir(stage, {recursive: true})).filter(path => path.toLowerCase().endsWith('.stl'));
    const records = Object.values(manifest.components).filter(item => item.archive === source.name);
    if (paths.length !== 7 || records.length !== 7) throw new Error(`Expected seven STLs: ${code}`);
    const byHash = new Map(records.map(item => [item.sha256, item]));
    for (const path of paths) {
      const file = join(stage, path);
      const item = byHash.get(await hash(file));
      if (!item || (await stat(file)).size !== item.size) throw new Error(`STL integrity mismatch: ${code}/${path}`);
      const destination = join(output, item.url.slice(1));
      await mkdir(resolve(destination, '..'), {recursive: true});
      try { await rename(file, destination); }
      catch (error) {
        if (error.code !== 'EXDEV') throw error;
        await cp(file, destination);
      }
      components[item.id] = item;
      byHash.delete(item.sha256);
    }
    if (byHash.size) throw new Error(`Missing AN03 components: ${code}`);
    const product = origoFallbackCatalog.products.find(item => item.id === code);
    if (!product) throw new Error(`Missing catalog entry: ${code}`);
    products.push({...product, assetsPending: false, archiveUrl: releaseRoot + source.name,
      components: records.map(item => item.id)});
    console.info(`ORIGO restored: ${code} (7 original STL files)`);
  }

  const catalogPath = join(output, 'origo-assets', 'v1', 'catalog.json');
  const catalog = JSON.parse(await readFile(catalogPath, 'utf8'));
  if (catalog.schemaVersion !== 1 || catalog.publicationStatus !== 'published') throw new Error('Incompatible catalog');
  const ids = new Set(products.map(item => item.id));
  catalog.products = [...catalog.products.filter(item => !ids.has(item.id)), ...products];
  catalog.components = {...catalog.components, ...components};
  await writeFile(catalogPath, JSON.stringify(catalog, null, 2) + '\n');
} finally {
  await rm(tmp, {recursive: true, force: true});
}
