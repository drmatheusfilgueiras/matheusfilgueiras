// ZIP store writer: preserves original STL bytes byte-for-byte and avoids
// an additional permanent copy of entire product bundles on the host.
const encoder = new TextEncoder();
const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  crcTable[i] = c >>> 0;
}
function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function header(size) { return new DataView(new ArrayBuffer(size)); }
function writeName(view, index, bytes) {
  return new Uint8Array(view.buffer, index, bytes.length).set(bytes);
}
export async function createOrigoZip(components, onProgress = () => {}) {
  if (!components.length) throw new Error('Selecione pelo menos um componente.');
  const parts = []; const central = []; let offset = 0;
  const files = [...components, {
    sourceName: 'LEIA-ME.txt',
    content: 'ORIGO 3D\nArquivos originais STL. As coordenadas não foram modificadas.\nUso educacional e científico; consulte os termos de utilização quando publicados.\n',
  }];
  for (let i = 0; i < files.length; i++) {
    const component = files[i];
    const name = encoder.encode(component.sourceName || component.name || 'componente.stl');
    let bytes;
    if (component.content !== undefined) {
      bytes = encoder.encode(component.content);
    } else {
      const response = await fetch(component.url);
      if (!response.ok) throw new Error('Não foi possível baixar ' + component.sourceName + '.');
      bytes = new Uint8Array(await response.arrayBuffer());
      if (component.size != null && component.size !== bytes.length) {
        throw new Error('Tamanho do arquivo diferente do registro: ' + component.sourceName);
      }
      if (component.sha256) {
        const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
          .map((v) => v.toString(16).padStart(2, '0')).join('');
        if (digest !== component.sha256) throw new Error('Falha na integridade do arquivo ' + component.sourceName);
      }
    }
    if (bytes.length > 0xffffffff || offset + bytes.length > 0xffffffff) {
      throw new Error('O conjunto excede o limite ZIP32. Divida o download.');
    }
    const crc = crc32(bytes);
    const local = header(30 + name.length);
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8 filenames
    local.setUint16(8, 0, true); // STORE: preserve original bytes
    local.setUint32(14, crc, true);
    local.setUint32(18, bytes.length, true);
    local.setUint32(22, bytes.length, true);
    local.setUint16(26, name.length, true);
    writeName(local, 30, name);
    parts.push(local.buffer, bytes);
    const entry = header(46 + name.length);
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint16(8, 0x0800, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, bytes.length, true);
    entry.setUint32(24, bytes.length, true);
    entry.setUint16(28, name.length, true);
    entry.setUint32(42, offset, true);
    writeName(entry, 46, name);
    central.push(entry.buffer);
    offset += local.byteLength + bytes.length;
    onProgress(i + 1, files.length);
  }
  const centralLength = central.reduce((total, item) => total + item.byteLength, 0);
  const end = header(22);
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralLength, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}
export function saveOrigoBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
