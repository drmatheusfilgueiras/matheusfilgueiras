// Restore pilot assets from a public, versioned GitHub Release.
import { mkdtemp, rm, mkdir, stat } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { execFileSync } from 'node:child_process';

const root = 'https://github.com/drmatheusfilgueiras/matheusfilgueiras/releases/download/origo-pilot-v1/';
const tmp = await mkdtemp(join(tmpdir(), 'origo-'));
try {
  for (const [code, start] of [['AN02-04', 1], ['AN02-05', 3]]) {
    const name = 'ORIGO_' + code + '_UPLOAD.zip';
    const response = await fetch(root + name, { signal: AbortSignal.timeout(120000) });
    if (response.status === 404) {
      console.warn('ORIGO pilot release not yet available: ' + name);
      await response.body?.cancel();
      continue;
    }
    if (!response.ok || !response.body) throw new Error(name + ': HTTP ' + response.status);
    const zip = join(tmp, name);
    await pipeline(Readable.fromWeb(response.body), createWriteStream(zip));
    const stage = join(tmp, code);
    await mkdir(stage);
    const expected = ['base.stl', 'preview.png'];
    for (let q = start; q <= start + 1; q++) for (let t = 1; t <= 8; t++) expected.push(String(q * 10 + t) + '.stl');
    for (const file of expected) {
      const member = 'origo-assets/v1/' + code + '/' + file;
      // Extract only exact expected paths, without accepting arbitrary archive paths.
      execFileSync('unzip', ['-j', '-o', zip, member, '-d', stage], {stdio:'ignore'});
      if (!(await stat(join(stage, file))).size) throw new Error('Empty asset: ' + member);
    }
    const dest = 'dist/origo-assets/v1/' + code;
    await mkdir('dist/origo-assets/v1', {recursive:true});
    await rm(dest, {recursive:true, force:true});
    // Copy across filesystems if the temporary directory is on a different volume.
    const { cp } = await import('node:fs/promises');
    await cp(stage, dest, {recursive:true});
    console.info('ORIGO restored: ' + code + ' (18 files)');
  }
} finally {
  await rm(tmp, {recursive:true, force:true});
}
