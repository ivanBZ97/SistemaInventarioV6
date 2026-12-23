# 💧 Riego Inteligente (Android)

App Ionic + Angular + Capacitor que lleva el balance hídrico diario de un césped residencial (ballica / festuca)
y avisa por notificación **cuándo** y **cuántos minutos** regar. Usa el pronóstico de
[Open-Meteo](https://open-meteo.com) (gratis, sin clave) y, si se configuran, la lluvia y la evapotranspiración
medidas por una estación de la Dirección Meteorológica de Chile y un sensor de humedad de suelo Tuya / Smart Life.

No tiene servidor: los datos y las claves se guardan en el teléfono.

## Qué hace

- **La respuesta de hoy en grande** sobre un jardín animado: el cielo sigue la hora y el clima, y bajo el pasto se ve el
  agua que le queda al suelo y dónde toca regar.
- **Balance hídrico** con ET0 FAO-56 × Kc estacional (× factor de sombra), lluvia efectiva y riegos registrados. Si
  después llega algo de un día pasado (la lluvia que midió la estación, un riego olvidado), se rehace desde ese día.
- **Pausa por lluvia con ~200 escenarios** (ensambles de Open-Meteo): solo si es probable que lluevan 4 mm o más.
- **Zonas**: el sol y la sombra se riegan por separado, cada parte con sus minutos.
- **El clima para el pasto**: mejor hora para regar, aviso de heladas y calor extremo, y riesgo de hongos.
- **Umbral automático** según el agua útil del suelo (elegido o detectado con SoilGrids) y las raíces del pasto.
- **Aviso de la mañana** (06:30–08:30, nunca de noche) con los minutos de riego, también con la app cerrada: siempre
  quedan programados los próximos siete días.
- **Riegos**: cronómetro que avisa cuándo cambiar de parte y cerrar la llave y se anota solo; registro de hoy o de un día
  pasado; pregunta a las 20:30 si tocaba regar y no se anotó nada; lista por mes con litros y costo, para copiar en CSV.
- **Cuidados del pasto**: cuándo toca cortar y abonar según la estación del año, con recordatorio en el aviso.
- **Lluvia medida casi en tiempo real** por la estación más cercana, con estación de respaldo si deja de publicar.
- **Sensor de suelo**: su lectura calibrada puede reemplazar al cálculo; se guarda un historial de un año.
- **Próximo riego** proyectado con el pronóstico, modo **Resiembra** y resumen de agua de los últimos 30 días.
- **Widget de la pantalla de inicio**: los minutos de riego de hoy en grande, una frase del pasto con tu nombre
  ("Tic tac, Camila.") y el pasto mascota con su ánimo; se mantiene al día con la app cerrada.
- **Racha y logros**: los días seguidos sin que el pasto pase sed hacen nacer flores nuevas en el jardín.
- **Un perrito** que pasea por el jardín, en la app y en el widget, y contesta al tocarlo. Su nombre y su color se eligen
  en Ajustes → Tu perrito, donde también se quita.
- **Copia de seguridad** en un archivo, para no perder los datos al cambiar de teléfono.

## Arquitectura

```
riego-inteligente/
├── capacitor.config.ts         # appId y worker en segundo plano (cada ~15 min)
├── runner/background.ts        # worker nativo (WorkManager): mismo motor que la app, empaquetado con esbuild
├── src/app/
│   ├── core/                   # lógica sin interfaz
│   │   ├── models.ts                    # tipos del dominio
│   │   ├── irrigation-core.ts           # ⭐ motor agronómico: reglas puras (cuándo y cuánto regar)
│   │   ├── water-balance.ts             # ⭐ balance día a día: consumo, lluvia útil y cómo se rehace
│   │   ├── alerts.ts                    # avisos: textos, horas y plan de los próximos siete días
│   │   ├── dates.ts · format.ts · geo.ts · parse.ts · http.ts   # utilidades puras
│   │   ├── fao56.ts                     # ET0 Penman-Monteith
│   │   ├── open-meteo.ts · agromet.ts   # clientes de pronóstico e INIA
│   │   ├── dmc.ts + dmc/                # estaciones de la DMC (api, estaciones, lluvia, ET0, almacén, diagnóstico)
│   │   ├── tuya.ts · sha256.ts          # nube de Tuya (firma HMAC propia)
│   │   ├── rain-chance.ts               # probabilidad de lluvia útil con los ensambles de Open-Meteo
│   │   ├── soil-water.ts                # umbral automático (FAO-56) y suelo de la zona (SoilGrids)
│   │   ├── soil-sensor.ts               # calibración del sensor y cuándo reemplaza al balance
│   │   ├── sensor-history.ts            # historial de mediciones
│   │   ├── measured-days.ts             # días medidos por la estación que junta el worker
│   │   ├── irrigation-log.ts · watering-timer.ts · lawn-care.ts   # registro de riegos, cronómetro, corte y abono
│   │   ├── backup.ts · files.ts         # copia de seguridad en un archivo
│   │   ├── runner-protocol.ts           # contrato app ↔ worker (eventos, claves, tipos)
│   │   ├── widget.ts                    # qué muestra el widget hoy y mañana (frases, número, color, ánimo)
│   │   ├── storage-keys.ts              # claves del almacenamiento local
│   │   └── *.service.ts                 # servicios Angular: motor, clima, avisos, worker, ubicación, sensor
│   ├── pages/
│   │   ├── dashboard/          # panel: dashboard.view.ts (textos y cifras, puro) + página, tarjetas y hoja de ajuste
│   │   ├── irrigations/        # lista de riegos por mes
│   │   ├── settings/           # settings-form.ts (borrador) + una sección por componente
│   │   └── sensor/             # historial del sensor: sensor-chart.ts (geometría, pura) + página
│   └── ui/                     # mascot/, landscape/, sky-backdrop/, soil-tank/ (jardín ilustrado), hojas, cronómetro, estilos
├── scripts/android-art.mjs     # genera los dibujos de Android: widget, ícono y pantalla de inicio (npm run android:art)
├── test/                       # pruebas unitarias (node:test) de todo lo puro
├── e2e/                        # pruebas de extremo a extremo (Playwright) sobre la app compilada
└── android/                    # proyecto nativo; en java/cl/riego/inteligente/: widget/, alerts/ (avisos del worker), files/ y update/
```

Principios:

- **Las reglas son funciones puras.** Lo que decide si se riega (`irrigation-core.ts`, `water-balance.ts`), lo que interpreta a la
  estación (`dmc/`) y al sensor (`soil-sensor.ts`), y los textos del panel (`dashboard.view.ts`) no dependen de
  Angular ni de Capacitor: se prueban solos y los comparte el worker en segundo plano.
- **Un solo dueño del estado.** `IrrigationEngineService` es la única clase que modifica el balance guardado, y
  ejecuta sus operaciones de a una (cada una lee, puede esperar a la red y escribe; en paralelo se pisarían).
- **La red puede fallar.** Toda consulta tiene tiempo límite (`http.ts`); sin conexión se usa lo último guardado
  y la interfaz lo dice. Las respuestas de servicios externos se leen de forma defensiva.
- **La app y el worker hablan por un contrato explícito** (`runner-protocol.ts`); cada uno tiene su almacén.

## Reglas implementadas (`irrigation-core.ts` y `water-balance.ts`)

| Regla                            | Implementación                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kc                               | Primavera (sep–nov) 0.80 · Verano (dic–feb) 0.85 · Otoño (mar–may) 0.70 · Invierno (jun–ago) 0.55                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ETc                              | `ET0 × Kc × factor de exposición` (Ajustes → Sol sobre el pasto: pleno sol 1 · media sombra 0,8 · sombra 0,65, factor de microclima de WUCOLS)                                                                                                                                                                                                                                                                                                                                                                                   |
| Balance                          | `Déficit_hoy = max(0, Déficit_ayer + ETc_ayer − Lluvia_efectiva_ayer − Riego_ayer)`; lluvia efectiva = 80 % si > 2 mm, si no 0. **Tope:** el agua útil del suelo en la zona de raíces (franco con pasto establecido: 22,5 mm); un suelo ya seco no pierde más, así que tras días sin anotar riegos no se pide regar de más. Cada día cerrado guarda con cuánto déficit empezó: cualquier corrección de los últimos 30 días rehace el balance desde ahí                                                                           |
| Días sin abrir la app            | se le piden al pronóstico todos los días que faltan (hasta 30), con la lluvia que cayó de verdad; los que solo se conocían como pronóstico quedan provisorios y se corrigen al volver a consultar                                                                                                                                                                                                                                                                                                                                |
| Umbral / minutos                 | `déficit ≥ umbral` → `round(déficit / tasa)` min (tasa por defecto 0.6 mm/min). Umbral fijo (8 mm por defecto, 6–12) o **automático** (FAO-56): `p × agua útil × raíces`, con el agua útil de la textura del suelo (tabla 19; o la de SoilGrids, acotada a ese rango), raíces de 10 cm (pasto nuevo) o 15 cm (establecido) y `p = 0,40 + 0,04 × (5 − ETc)` (tabla 22 y su corrección por consumo); entre 3 y 14 mm                                                                                                               |
| Bloqueo lluvia                   | con ensambles, si **≥ 50 % de los escenarios da ≥ 4 mm** ⇒ "Riego pausado por pronóstico de lluvia" (sin ensambles: prob. máx ≥ 50 % **o** ≥ 4 mm pronosticados); hoy, con estación, los escenarios se reducen a lo que falta del día según el reparto horario del pronóstico. Con estación, ≥ 4 mm ya medidos hoy ⇒ "Riego pausado por lluvia", y ≥ 0,5 mm en la última hora ⇒ "Riego pausado: está lloviendo"                                                                                                                  |
| Espera la lluvia de mañana       | si mañana es muy probable que llueva lo necesario para dejar el déficit (con el consumo de hoy) bajo la mitad del umbral, al menos 5 mm de lluvia: con ensambles, ≥ 70 % de los escenarios lo traen; sin ellos, prob. ≥ 70 % y la mediana alcanza. Entonces hoy no se riega ("🌧️ Hoy no riegues: mañana llueve"); solo si el déficit no pasa 3 mm sobre el umbral entretanto, y nunca con siembra de todo el jardín                                                                                                              |
| Pronóstico con el pasto muy seco | si el déficit ya supera en más de 3 mm el umbral, un pronóstico de lluvia ya no pausa el riego (la lluvia medida o que está cayendo sí); así esperar una lluvia que no llega nunca seca el pasto de más                                                                                                                                                                                                                                                                                                                          |
| Registrar riego                  | se indican los minutos regados (por defecto, los recomendados): repone minutos × tasa; si fue menos, queda déficit. Se puede anotar el de un día pasado (hasta 30), borrar uno de la lista y deshacer                                                                                                                                                                                                                                                                                                                            |
| Hora del riego                   | el consumo del día se reparte según el sol (`consumedShare`: 0 al amanecer, la mitad al mediodía solar, todo al anochecer, para la latitud de Chile central). Cada riego repone también lo gastado hasta su hora y después solo se descuenta el resto: uno de las 22:00 deja el suelo lleno al otro día. Los minutos, el déficit y la humedad en pantalla son los del momento; si toca regar se decide con lo que faltaba al amanecer, así que no cambia con la hora. Un riego antiguo anotado sin hora cuenta como de la mañana |
| Cronómetro                       | «Regar ahora»: cuenta los minutos, se puede pausar y, al regar a mano, avisa cuándo pasar a cada cuarto del pasto. Al terminar avisa que se cierre la llave y anota el riego (si se corta antes, solo lo regado; menos de 30 s no se anota). Sigue aunque Android cierre la app                                                                                                                                                                                                                                                  |
| Helada y calor extremo           | aviso a las 20:00 del día anterior (solo el primero de una racha): helada con mínima ≤ 3 °C a 2 m (el pasto queda más frío que el aire), calor con máxima ≥ 35 °C (se apaga en Ajustes)                                                                                                                                                                                                                                                                                                                                          |
| Mejor hora para regar            | de 06 a 18 h, la de menos viento y calor; nunca con < 4 °C, > 28 °C o > 20 km/h (`lawn-weather.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Riesgo de hongos                 | mancha dólar, modelo Smith-Kerns: `logit = −11,4041 + 0,0894·HR + 0,1932·T`, medias de 5 días, entre 10 y 35 °C; medio desde 20 %, alto desde 35 %                                                                                                                                                                                                                                                                                                                                                                               |
| Zonas (`zones.ts`)               | partes con distinto sol, regadas a mano una tras otra: el balance sigue a la que más consume (sol ×1, media sombra ×0,8, sombra ×0,65) y cada una recibe superficie × factor. Se ajustan los minutos y los litros; el cronómetro avisa cuándo pasar a la siguiente. Tras una lluvia, la sombra puede recibir algo más de lo justo                                                                                                                                                                                                |
| Racha y logros (`progress.ts`)   | días seguidos sin amanecer con más de 1,5 veces el umbral de déficit. Se deduce del balance: anotar después un riego que faltó la arregla. A los 3, 7, 14, 30 y 60 días nacen flores en el jardín; 11 logros por riegos, rachas y cuidados. Van en la copia de seguridad                                                                                                                                                                                                                                                         |
| Hora habitual (`usual-time.ts`)  | la que más se repite en los últimos 5 riegos con hora conocida (±90 min). Si es desde las 18:00, el recordatorio sale a esa hora con los minutos de ese momento («Es tu hora de regar»); es también la que se propone al anotar un riego de otro día y la que se usa si se anota sin hora desde un aviso. El botón «Regar» de los avisos empieza el cronómetro, que anota el riego solo                                                                                                                                          |
| Pregunta de la noche             | a las 20:30, si tocaba regar y no se anotó nada: «¿Regaste hoy?», con los botones «Ya regué» y «Posponer» (se apaga en Ajustes)                                                                                                                                                                                                                                                                                                                                                                                                  |
| Corte y abono                    | corte cada 7 días en primavera, 10 en verano, 14 en otoño y 21 en invierno; abono cada 8 semanas en otoño y primavera (o el intervalo que se elija). Lo que toca se suma al aviso de la mañana hasta anotarlo; en resiembra no se recuerda cortar                                                                                                                                                                                                                                                                                |
| Avisos sin sonido                | opción en Ajustes: el aviso de "Hoy no hace falta regar" llega por un canal silencioso                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Litros                           | con la superficie del pasto (Ajustes), 1 mm en 1 m² = 1 litro; resumen de los últimos 30 días en el panel. Con el precio del m³, cuánto costó el agua de cada mes                                                                                                                                                                                                                                                                                                                                                                |
| Lluvia de hoy (estación)         | lo medido hoy hasta la última lectura baja el déficit actual (80 % si > 2 mm; tras un riego o ajuste de hoy solo cuenta lo caído después); para mañana cuenta el máximo entre lo medido y lo pronosticado                                                                                                                                                                                                                                                                                                                        |
| Viento                           | > 25 km/h ⇒ aviso "riega temprano" en la alerta                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Sin riego nocturno               | toda alerta de riego se fuerza a 06:30–08:30 (`clampToIrrigationWindow`)                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Resiembra                        | 10 días; al activarlo se elige dónde se sembró. **Todo el jardín:** se riega al llegar a 2 mm de déficit (riego corto casi a diario, "🌱 Riego de siembra") y a las 13:00, si `tmax ≥ 20 °C`, un riego corto de todo el jardín. **Por sectores:** el pasto sigue su umbral, el aviso de la mañana recuerda rociar lo sembrado y a las 13:00 (`tmax ≥ 20 °C`) envía "🌱 Modo Resiembra: Rocía solo los parches…". Si la estación ya midió lluvia hoy, el aviso de las 13:00 dice que no hace falta regar                          |
| Humedad útil                     | 0 mm de déficit = 100 % y 0 % al gastar toda el agua útil del suelo y las raíces elegidos (sin elegir suelo, 15 mm)                                                                                                                                                                                                                                                                                                                                                                                                              |

Frecuencias de corte y abono: guías de jardinería chilenas y de extensión universitaria (Illinois, Maine, Ohio State,
Universidad de California), resumidas en `lawn-care.ts`.

## Alertas con la app cerrada

1. **Alarmas exactas** (`LocalNotifications`, `allowWhileIdle`): la app deja programados los avisos de los próximos
   siete días (`planNotifications`, en `core/alerts.ts`): el de la mañana, con los botones **✅ Ya regué** / **⏳ Posponer
   a mañana**, el de las 13:00 en modo Resiembra y la pregunta de las 20:30. «Ya regué» anota el agua que recomendó ese
   aviso en su día, aunque se toque después.
2. **Worker en segundo plano** (`@capacitor/background-runner`, WorkManager ~cada 15 min): baja el clima, junta los días
   que mide la estación y recalcula esos mismos avisos con el mismo motor, de modo que el contenido está fresco aunque
   no abras la app. Deja el plan en su almacén (`RUNNER_KV.alerts`) y el código nativo de la app
   (`alerts/RiegoAlerts.java`) lo programa con el mismo plugin que usa la app: mismos ids, así que unos reemplazan a
   otros, y se quitan los que ya no corresponden. No se usa el `CapacitorNotifications` del worker porque toma la hora
   como UTC (en Chile los avisos salían 3 h tarde) y no maneja canales ni botones.

Si el teléfono estuvo apagado y al encenderlo aún estamos entre la hora del aviso y las 08:30 sin uno programado para
hoy, sale al instante. Un aviso calculado hace dos días o más lo dice en su texto.

Limitaciones honestas: WorkManager no es exacto (por eso la alarma exacta es la vía principal) y algunos fabricantes
matan procesos en segundo plano: excluye la app del ahorro de batería (<https://dontkillmyapp.com>).

## Widget de la pantalla de inicio

**Agregarlo:** Ajustes → **Widget** → "Agregar a la pantalla de inicio" (si el launcher lo permite), o mantener
presionado un espacio libre de la pantalla de inicio → Widgets → Riego Inteligente → **Riego de hoy**. Se puede
estirar: alto, la mascota crece; ancho, queda a la derecha del texto. Un toque fuera de la mascota abre la app. En Ajustes → Widget →
"Tu nombre (opcional)" se elige cómo te llama el pasto.

**Se mueve y responde (Android 12+):** la mascota respira, pestañea y se mece con el pasto; pasan las nubes, cae la lluvia
o titilan las estrellas. Al tocar a la mascota salta o se ríe y contesta; dormida, un toque abre la app. Como un widget no
puede correr código en la pantalla de inicio, son dibujos que se animan solos (`ui/mascot/widget-motion.ts` genera los
`AnimatedVectorDrawable` y sus vistas; `WidgetMotion.java` los pone). Android los pausa cuando la pantalla de inicio no
se ve, y quedan quietos con el ahorro de batería o si se quitaron las animaciones en Accesibilidad.

**El perrito** (`core/dog.ts`, `ui/dog/`) es otro dibujo animado, detrás de la mascota: cada 24 s cruza el jardín, husmea,
se asoma y vuelve a su puesto. Al tocarlo salta o persigue su cola, alternando. Si el pasto
tiene sed se pone triste: no pasea ni juega, se queda a su lado y pide agua. Si no cabe (widgets muy bajos), no sale; en
Android 11 o anterior, tampoco. Con ahorro de batería se queda quieto.

**De noche** (21:00 a 6:30, como en la app) salen la luna y las estrellas y todos duermen; si el pasto tiene sed sigue
despierto y pide que lo rieguen temprano. `widget.ts` manda lo que cambia (`night`) y el widget lo pone según la hora.

**Regar sin abrir la app:** el día que toca, el botón «Regar» empieza el cronómetro. El widget muestra lo que falta y se
puede pausar y seguir; avisa cuándo cambiar de parte y cerrar la llave, y el riego se anota solo al abrir la app. Es el
mismo cronómetro: `WidgetTimer.java` guarda un `WateringTimer` donde lo lee la app, y el worker lo cuenta mientras tanto
(`withTimers`). Pausarlo antes de 30 s lo cancela. En Android 11 o anterior no aparece el botón.

Es el jardín de la app en chico: arriba el número y la frase; al fondo la cordillera; la mascota entre las hojas y,
abajo, la tierra con el agua que le queda al suelo (el mismo % de la pantalla principal). El color del cielo dice qué
toca:

| Cielo        | Cuándo                                     | Número grande                         |
| ------------ | ------------------------------------------ | ------------------------------------- |
| Frambuesa    | hoy toca regar ("Tic tac" desde las 12:00) | minutos de riego                      |
| Naranja      | el riego es mañana, o se pospuso           | 1 día / minutos pospuestos            |
| Azul         | todo bien                                  | días hasta el próximo riego           |
| Gris azulado | riego en pausa por lluvia                  | probabilidad (%) o lluvia medida (mm) |
| Azul noche   | sin datos recientes: el pasto duerme       | Zzz                                   |

Cómo se actualiza: `widgetData()` (`core/widget.ts`, puro) arma lo que se ve hoy y mañana. La app se lo entrega al
widget en cada cálculo del balance (plugin propio `RiegoWidget`, `widget.service.ts`) y el worker lo deja en su
almacén cada ~15 min (`RUNNER_KV.widget`); Android redibuja apenas cambia esa clave (`RiegoApplication`). El widget
usa lo más reciente y elige el cuadro de la fecha de hoy, así que a medianoche pasa solo al de mañana (se redibuja
cada 30 min); si no hay datos de hoy, muestra al pasto durmiendo.

## Diseño

- **El jardín.** La mascota es un solo dibujo (`ui/mascot/mascot-art.ts`) para la app, el widget, el ícono y la pantalla de
  inicio. Los colores del paisaje salen de las clases `phase-…` y `scene-…` de la pantalla (`_landscape-colors.scss`):
  detrás de los textos blancos, el contraste debe ser de 4,5 o más.
- **Animaciones** solo con `transform` y `opacity`, detenidas cuando no se ven y con "Quitar animaciones" del teléfono.
- **Tarjetas** claras u oscuras según el tema del teléfono; colores y tipografía (Nunito, licencia OFL, incluida en la
  app) en `global.scss`.
- **Dibujos de Android.** Son VectorDrawables generados: `npm run android:art` los reescribe en
  `android/app/src/main/res/drawable/` y una prueba avisa si quedaron desactualizados. Con `-- --png` rehace además el
  ícono para Android 7 y la vista previa del widget. Los iconos vienen de Ionicons (MIT).

## Desarrollo

Requisitos: Node 22, JDK 21 y Android SDK (Android Studio o `cmdline-tools`, con `ANDROID_HOME` definido).

```bash
cd riego-inteligente
npm install

npm start                # la interfaz en el navegador (avisos y worker solo funcionan en Android)
npm run check            # formato + lint + tipos + pruebas (lo mismo que exige CI)
npm run e2e              # compila y recorre la app en un navegador (Playwright)
npm run build            # worker (runner/dist) + Angular → www/
npm run apk:debug        # build + cap sync + gradle → android/app/build/outputs/apk/debug/app-debug.apk
```

| Comando                | Qué revisa                                                         |
| ---------------------- | ------------------------------------------------------------------ |
| `npm test`             | pruebas unitarias (`node:test`, empaquetadas con esbuild)          |
| `npm run lint`         | ESLint con reglas de tipos + angular-eslint (plantillas incluidas) |
| `npm run typecheck`    | `tsc` sobre la app, el worker y la configuración de Capacitor      |
| `npm run format:check` | Prettier (`npm run format` lo corrige)                             |

El código nativo tiene sus propias pruebas (Robolectric, sin teléfono ni emulador): en `android/`,
`./gradlew :app:testDebugUnitTest`. Comprueban la hora, el canal y los botones de los avisos del worker y el guardado
de archivos.

**Integración continua** (`.github/workflows/build-apk.yml`): cada push y cada pull request pasan por
`check` y por las pruebas de extremo a extremo (`e2e/`, con el reloj fijo y la red simulada). El APK de
depuración solo se compila y publica en el release `apk-latest` ("build N") si `check` y las pruebas nativas pasan; ese
release es el que la app revisa para avisar de una versión nueva. Cada APK lleva N como `versionCode`.

El APK se firma con `android/app/debug.keystore`, que está en el repositorio a propósito (contraseña `android`,
alias `androiddebugkey`): así cada APK compilado en GitHub se instala encima del anterior y conserva los datos.
Para publicar en Play Store se usaría otra clave, privada.

Si se regenera el proyecto nativo (`npx cap add android`) hay que volver a aplicar: los permisos y las reglas de copia
del manifiesto (abajo; `res/xml*/`), el `flatDir` del background-runner, los bloques `signingConfigs.debug`,
`versionCode`, `testOptions` y Robolectric de `android/app/build.gradle`, y el código propio (`RiegoApplication`, los
paquetes `widget/`, `alerts/`, `files/` y `update/`, los recursos `widget_*` e `ic_stat_riego`, el `receiver` y `android:name` del
manifiesto, y los `registerPlugin` de `MainActivity`).

### Permisos (`android/app/src/main/AndroidManifest.xml`, ya incluidos)

```xml
<uses-permission android:name="android.permission.INTERNET" />
<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
<uses-permission android:name="android.permission.USE_EXACT_ALARM" />
<uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" android:maxSdkVersion="32" />
<uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />
<uses-permission android:name="android.permission.WAKE_LOCK" />
<uses-permission android:name="android.permission.VIBRATE" />
<uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />
<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
```

En el primer arranque la app pide el permiso de notificaciones. Las alarmas exactas vienen concedidas
(`USE_EXACT_ALARM` desde Android 13); si en Android 12 se quitaron, **Ajustes → Alarmas exactas** abre la pantalla del
sistema para volver a permitir "Alarmas y recordatorios". `ACCESS_BACKGROUND_LOCATION`, que agrega el
background-runner, se quita del manifiesto: el worker no lee la ubicación.

## Ubicación

Primer arranque: la app pregunta dónde está el jardín (GPS aproximado ~1 km, GPS preciso ~10 m estando en el jardín, o búsqueda por ciudad con la API
de geocodificación de Open-Meteo). Muestra el nombre y la altitud en el Dashboard; con "Actualizar ubicación
automáticamente" la recalcula al volver a la app si te moviste más de 10 km (sin pedir permisos nuevos).

## Fuentes de clima

- **Open-Meteo multi-modelo:** pide ECMWF IFS, GFS e ICON en la misma consulta; promedia ET0, temperatura y
  viento, y usa la mediana para la lluvia (los modelos sin dato no cuentan). Si ningún modelo entrega probabilidad de lluvia, se
  estima como el % de modelos que pronostican ≥ 1 mm.
- **Probabilidad de lluvia útil (ensambles de Open-Meteo, sin clave):** la "probabilidad de lluvia" de los modelos
  es la de que caiga algo (> 0,1 mm) en alguna hora, y pausaba el riego por lloviznas que no reponían nada. La app
  pide además `ensemble-api.open-meteo.com` con `precipitation_sum` de cuatro sistemas (ECMWF IFS ENS, Google
  WeatherNext 2, ECMWF AIFS ENS y NOAA GEFS: ~200 escenarios, 10 días, ~3 KB comprimido) y cuenta qué parte de
  ellos trae 4 mm o más (o lo necesario para "esperar la lluvia de mañana"). Se pide cada 3 h junto con el
  pronóstico (app: `weatherCache.ensemble`; worker: CapacitorKV `ensemble`); sin red sirven los guardados de hasta
  un día y, si no hay, se usa la regla de los modelos.
- **Suelo de la zona (SoilGrids de ISRIC, sin clave):** con el umbral automático, "Detectar el suelo de mi zona"
  consulta `rest.isric.org/soilgrids/v2.0/properties/query` (arena, arcilla, limo y retención de agua a 33 y 1500
  kPa en 0–30 cm). Las zonas urbanas no tienen datos: entonces prueba cuatro puntos vecinos a ~2 km. La textura
  sale del triángulo USDA (agrupado como la tabla de FAO-56) y el agua útil de SoilGrids se acota al rango de esa
  textura. También se puede elegir el suelo a mano.
- **Lluvia observada sin clave (Dirección Meteorológica de Chile):** Ajustes → "Usar la estación más cercana"
  elige la estación automática (EMA) de la DMC más próxima (en Buin: El Milagro, código 330160) y lee el recurso
  JSON `…/datosRecientesEma/<código>` (últimas ~12 h, una lectura por minuto).
  La variante mensual (`…/<código>/<año>/<mes>`) hoy exige usuario y token (responde 404), por eso no se usa.
  Como cada consulta cubre ~12 h, las lecturas se guardan en un almacén local (app: Preferences `dmcStore`;
  worker: CapacitorKV) y con él se arman los días: `aguaCaida24Horas` es un acumulado que se
  reinicia a las 12:00 UTC, la lluvia diaria es la suma de incrementos y solo se usan días con ≥ 20 h cubiertas
  (sin contar huecos de más de 1 h). Tras un fallo se reintenta en 1 h (con la app abierta, en la siguiente consulta). "Probar" muestra un diagnóstico (estado
  HTTP, lecturas, campo de lluvia, lluvia de las últimas 24 h y días completos) que se puede copiar.
  Los días ya contabilizados con lluvia del modelo se corrigen solos cuando llega la medida.
  En octubre de 2026 todo `…/productos/…` responde 404: con **usuario y token** (registro gratuito en el portal;
  Ajustes → Lluvia observada) se usa el servicio oficial documentado
  `…/application/servicios/getDatosRecientesEma/<código>?usuario=…&token=…` (verificado en el teléfono: responde).
  Con token también se lee el resumen diario oficial (`getEmaResumenDiario`, bloque `aguaCaidaDiaria`: fecha +
  valor en mm), que completa los días que las lecturas no alcanzan a cubrir; las lecturas tienen prioridad. Las credenciales se guardan solo en el
  teléfono y el diagnóstico las oculta. "Probar" también informa el resumen diario oficial y el servicio público WIS2
  de la DMC (`wischile.meteochile.gob.cl/oapi`), para evaluar fuentes alternativas.
- **Estación de respaldo:** si la estación elegida lleva más de 3 h sin publicar, la app y el worker consultan también
  la siguiente más cercana dentro de 25 km (para El Milagro, Talagante) y usan su lluvia de hoy y los días cerrados
  que falten (también después de que la elegida vuelva). El sesgo del pronóstico de ET0 se sigue midiendo solo con la
  elegida. La tarjeta "Lluvia en tu sector" dice qué estación se está usando y por qué.
- **Elegir estación:** con usuario y token, "Conectar y ver estaciones" revisa las 6 estaciones DMC más cercanas
  (dentro de 40 km; la más cercana siempre) y muestra cuáles están al día (lectura de hace ≤ 90 min), atrasadas
  (≤ 24 h), sin datos o sin respuesta. Si aún no hay estación elegida, toma la más cercana al día; si la más
  cercana no publica, la siguiente que sí. Tocar una estación al día o atrasada la elige. Cada revisión trae las
  últimas ~12 h de cada estación. "Probar" avisa si la estación elegida lleva más de 3 h sin datos y revisa las
  dos siguientes más cercanas.
- **Lluvia de hoy casi en tiempo real:** la EMA publica una lectura por minuto con ~25 min de atraso. Con la app
  abierta se consulta cada 10 min (deslizar hacia abajo fuerza la consulta; cada consulta pesa ~0,5 MB) y la tarjeta "Lluvia en tu sector"
  muestra lo caído hoy hasta la última lectura ("hasta las 18:45"), la lluvia por hora y si está lloviendo
  (≥ 0,5 mm en la última hora, con una lectura de menos de 90 min). En segundo plano el worker consulta cada
  30 min si llueve, si se pronostica lluvia (≥ 1 mm o ≥ 30 %) o en la hora y media antes del aviso de la
  mañana; si no, cada 3 h. El resumen diario oficial se pide como máximo cada 3 h. "Probar" informa la lluvia
  de hoy, el atraso de la estación y el tamaño de cada consulta.
- **ET0 medida con la estación (FAO-56 Penman-Monteith):** con las lecturas por minuto de la EMA
  (`temperatura`, `humedadRelativa`, `radiacionGlobalInst`, `fuerzaDelVientoPromedio10Minutos` en nudos) se
  arman bloques de 10 min y, por día local con ≥ 21 h medidas, Tmáx/Tmín, presión de vapor real media (desde
  T y HR de cada bloque), radiación global (W/m² medio × 0,0864 = MJ/m²/día) y viento a 2 m (anemómetro a
  10 m × 0,748). La ET0 resultante reemplaza a la del modelo en los días pasados (y corrige los ya
  contabilizados). Para hoy y el pronóstico, la ET0 del modelo se multiplica por su sesgo reciente
  (Σ estación ÷ Σ modelo de los últimos 7 días, mín. 2 días, limitado a ±20 %). Validado contra el Ejemplo 18 de
  FAO-56 (3,9 mm/día). Latitud y altura: las de la estación (El Milagro: −33,754°, 460 m).
- **Lluvia observada (opcional, INIA Agromet):** con una clave personal de la API (`https://agromet.inia.cl/api/v2/`),
  Ajustes → "Buscar estación cercana" elige la estación más próxima que mida precipitación (la variable se
  busca por nombre, porque los IDs numéricos no son consistentes). Esa lluvia medida reemplaza a la del modelo
  en los días ya pasados, que es la que alimenta el balance. Si la estación falla, se usa el modelo.
  "Probar" muestra la lluvia por día que reporta la estación para contrastarla con la realidad.

Pendiente de validar con una clave real: formato exacto de `tiempo` (se asume hora local si no trae zona) y
la cadencia de las muestras. Se activa `CapacitorHttp` para evitar bloqueos CORS desde el WebView.

## Estado del sistema y actualizaciones

Ajustes → **Estado del sistema** muestra si el worker en segundo plano se está ejecutando (cada ejecución queda
registrada y la app la consulta con el evento `getStatus`), el próximo aviso, los permisos de notificaciones y
alarmas exactas, y la versión del APK. "Probar aviso" envía una notificación de prueba a los 5 s.

GitHub Actions escribe el commit y el número de build en `src/app/core/build-info.ts` y publica el release como
"build N" (versión 1.0.N). La app revisa ese release como máximo cada 12 h (1 h si falló) y, si hay uno más nuevo,
muestra un aviso. Al tocarlo baja el APK con su avance, comprueba que su sha256 sea el que informa GitHub y abre el
instalador de Android (`RiegoUpdatePlugin.java`, permiso `REQUEST_INSTALL_PACKAGES`: la primera vez Android pide
permitirlo y siempre pide confirmar). Se instala encima porque usa la misma clave. Si algo falla, queda el enlace para
bajarlo con el navegador.

**Novedades** (`src/app/core/changelog.ts`): en cada entrega se agrega arriba una edición con el número que sigue; la app
la muestra una vez al estrenarla y quedan todas en Ajustes → Estado del sistema → Novedades.

## Sensor de suelo (Tuya / Smart Life)

Ajustes → **Sensor de suelo** lee un sensor Tuya / Smart Life (WiFi o Zigbee) desde la nube de Tuya (OpenAPI,
`src/app/core/tuya.ts`): firma HMAC-SHA256 propia en JavaScript (`sha256.ts`, también en el worker), token
(`/v1.0/token`, se reutiliza mientras no vence) y estado del sensor (`/v1.0/devices/{id}`: `humidity`,
`temp_current`, `battery_percentage` y variantes). Requiere un proyecto gratuito en iot.tuya.com (Smart Home,
centro de datos de la cuenta; Chile = América oeste) con la API IoT Core y la cuenta de Smart Life vinculada.

Calibración en dos puntos: "Ahora está recién regado" (déficit 0) y "Ahora toca regar" (déficit = umbral); entre
ambos, proporcional. Con el sensor activado, una lectura de menos de 6 h y posterior al último riego/ajuste
reemplaza al déficit del balance (en la app cada 10 min como máximo y en el worker cada hora). Con un solo punto
marcado, el otro se estima a 30 puntos de distancia (calibración provisional). El panel muestra lo que marca el
sensor y si está en uso.

**Historial** (panel → etiqueta del sensor, o Ajustes → Ver historial): cada reporte queda guardado un año en el
teléfono. Se alimenta de las lecturas de la app, de las del worker (que la app recoge al abrirse) y, si el proyecto
de Tuya lo permite, de los reportes de los últimos 7 días que guarda su nube. Se ve por periodo (24 h, 7 y 30 días,
todo) en un gráfico en escalones con los niveles de calibración y los riegos, una tabla por día y copia en CSV.

## Copia de seguridad

Ajustes → **Copia de seguridad** guarda en un archivo JSON (`riego-inteligente-AAAA-MM-DD.json`), donde se elija, los
ajustes, el balance, los riegos, los cortes y abonos y las mediciones del sensor. **No incluye las claves** (DMC, INIA,
Tuya): el archivo puede terminar en un correo o en la nube. Al restaurar se conservan las que ya tenga el teléfono; en
uno nuevo hay que volver a escribirlas. La restauración pide confirmación y se puede deshacer.

## Privacidad y seguridad

- No hay servidor ni analítica: el estado, el historial, tu nombre para el widget y las claves (token de la DMC,
  clave de INIA, Access Secret de Tuya) se guardan en el almacenamiento privado de la app (Capacitor Preferences).
- La copia automática de Android a la cuenta de Google incluye ese almacenamiento **solo si va cifrada** de extremo a
  extremo con el bloqueo de pantalla (`res/xml*/data_extraction_rules.xml` y `backup_rules.xml`); sin bloqueo de
  pantalla no se sube nada.
- Las claves viajan únicamente al servicio al que pertenecen, por HTTPS. Los diagnósticos que se pueden copiar
  ocultan usuario y token (`redact`).
- A los ensambles de Open-Meteo y a SoilGrids se les envía la ubicación redondeada a dos decimales (~1 km): sus
  celdas son de 25 km y 250 m, así que la posición exacta del jardín no hace falta.
- El APK es de depuración y se instala fuera de Play Store: está pensado para uso personal.
