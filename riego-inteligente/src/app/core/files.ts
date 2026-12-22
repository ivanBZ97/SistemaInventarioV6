import { Capacitor, registerPlugin } from '@capacitor/core';

/** Plugin propio (android/.../files/RiegoFilesPlugin.java): el diálogo "Guardar" de Android. */
interface RiegoFilesPlugin {
  save(options: { name: string; type: string; text: string }): Promise<{ saved: boolean }>;
}

const RiegoFiles = registerPlugin<RiegoFilesPlugin>('RiegoFiles');

/**
 * Guarda un texto como archivo donde el usuario elija (Descargas, Drive…). Devuelve false si se arrepintió. En el
 * navegador se descarga.
 */
export async function saveTextFile(name: string, type: string, text: string): Promise<boolean> {
  if (Capacitor.isNativePlatform()) return (await RiegoFiles.save({ name, type, text })).saved;
  const url = URL.createObjectURL(new Blob([text], { type }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  URL.revokeObjectURL(url);
  return true;
}
