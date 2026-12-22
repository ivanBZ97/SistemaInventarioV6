// Escribe los dibujos de Android (widget, ícono de la app y pantalla de inicio) a partir de
// src/app/ui/mascot/android-art.ts. Uso: npm run android:art (una prueba avisa si quedaron desactualizados).
// Con `-- --png` además rehace los PNG: el ícono para Android 7 y la vista previa del widget para Android 11 o anterior.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { SKY_MID, androidDrawables, iconSvg, launcherSvg, mascotSvg, sceneSvg } from '../src/app/ui/mascot/android-art.ts';
import { SCENES } from '../src/app/ui/mascot/widget-scene.ts';

const res = join(process.cwd(), 'android/app/src/main/res');
const write = (file, content) => {
  const path = join(res, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  console.log(`✓ res/${file}`);
};

for (const [file, xml] of Object.entries(androidDrawables())) write(file, xml);

if (process.argv.includes('--png')) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  /** Dibuja un HTML de `size` × `size` píxeles, con el fondo transparente. */
  const png = async (size, html) => {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(`<body style="margin:0;width:${size}px;height:${size}px">${html}</body>`);
    const image = await page.screenshot({ omitBackground: true });
    await page.close();
    return image;
  };

  for (const [density, size] of Object.entries({ mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 })) {
    const icon = (radius) => `<div style="width:100%;height:100%;border-radius:${radius};overflow:hidden">${launcherSvg()}</div>`;
    write(`mipmap-${density}/ic_launcher.png`, await png(size, icon('22%')));
    write(`mipmap-${density}/ic_launcher_round.png`, await png(size, icon('50%')));
  }

  // El widget como se ve en la pantalla de inicio (medidas y textos de values/widget.xml), a 3 píxeles por dp.
  const { top, mid, low } = SCENES.water.sky;
  const sized = (svg, style) => svg.replace('<svg ', `<svg style="${style}" `);
  const layer = (name, bottom, height) =>
    sized(sceneSvg(name, 'water'), `position:absolute;left:0;width:100%;bottom:${bottom}px;height:${height}px`);
  const preview = `<div style="zoom:3;position:relative;width:170px;height:170px;border-radius:22px;overflow:hidden;color:#fff;text-align:center;font-family:Roboto,'Noto Sans',Arial,sans-serif;background:linear-gradient(${top},${mid} ${SKY_MID * 100}%,${low})">
    ${layer('sky', 27, 143)}${layer('land', 41, 58)}${layer('back', 30, 30)}
    <div style="position:absolute;inset:auto 0 31px;height:70px">${sized(mascotSvg('thirsty'), 'height:100%')}</div>
    ${layer('front', 27, 20)}${layer('soil', 0, 27)}
    <div style="position:absolute;inset:auto 14px 0;height:24px;display:flex;align-items:center;gap:8px;font-weight:700;font-size:13px">
      Suelo 38 %<div style="flex:1;height:10px;border-radius:5px;background:#0007"><div style="width:38%;height:100%;border-radius:5px;background:linear-gradient(90deg,#38a3f5,#7fd0ff)"></div></div>
    </div>
    <div style="position:relative;display:flex;justify-content:center;align-items:center;gap:5px;padding-top:6px;font-weight:700;font-size:40px;line-height:44px">
      ${sized(iconSvg('drop'), 'width:28px')}16<span style="font-size:17px;padding-top:12px">min</span>
    </div>
    <div style="position:relative;font-weight:500;font-size:14px">Tic tac.</div>
  </div>`;
  write('drawable-nodpi/widget_preview.png', await png(510, preview));
  await browser.close();
}
