import occtImportJs from '@sunbox/occt-import-js';
import occtWasmUrl from '@sunbox/occt-import-js/dist/occt-import-js.wasm?url';

// STEP is converted entirely inside this worker. The uploaded file is never sent to a server.
let kernelPromise;

function getKernel() {
  if (!kernelPromise) {
    kernelPromise = occtImportJs({
      locateFile: (name) => name.endsWith('.wasm') ? occtWasmUrl : name,
    }).catch((error) => {
      kernelPromise = undefined;
      throw error;
    });
  }
  return kernelPromise;
}

self.onmessage = async ({ data }) => {
  const { id, bytes } = data || {};
  if (!id || !(bytes instanceof ArrayBuffer)) return;

  try {
    const kernel = await getKernel();
    const result = kernel.ReadStepFile(new Uint8Array(bytes), {
      linearUnit: 'millimeter',
      linearDeflectionType: 'bounding_box_ratio',
      linearDeflection: 0.002,
      angularDeflection: 0.35,
    });
    if (!result || !result.success || !Array.isArray(result.meshes)) {
      throw new Error('O arquivo STEP não pôde ser convertido em geometria 3D.');
    }
    self.postMessage({ id, success: true, result });
  } catch (error) {
    self.postMessage({
      id,
      success: false,
      error: error instanceof Error ? error.message : 'Falha ao interpretar o arquivo STEP.',
    });
  }
};
