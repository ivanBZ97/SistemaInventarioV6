// Escribe los dibujos del widget de Android (fondos, iconos y el pasto mascota) a partir de
// src/app/ui/lawn-hero/widget-art.ts. Uso: npm run widget:art (una prueba avisa si quedaron desactualizados).
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { widgetDrawables } from '../src/app/ui/lawn-hero/widget-art.ts';

const res = join(process.cwd(), 'android/app/src/main/res');
for (const [file, xml] of Object.entries(widgetDrawables())) {
  const path = join(res, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, xml);
  console.log(`✓ res/${file}`);
}
