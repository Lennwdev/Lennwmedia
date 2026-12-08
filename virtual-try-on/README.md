# Probador virtual 3D: prueba técnica (web)

Una tienda simulada, **LNW Studio**, con un catálogo de 8 prendas. Al pulsar **Probar** se abre la cámara y la prenda aparece en 3D sobre el cuerpo en tiempo real. Sigue la postura y los brazos, tiene volumen, la mano tapa la tela cuando pasa por delante, y se adapta a la forma del torso.

**Las prendas salen de las fotos normales (2D) de la tienda.** No hace falta ningún modelo 3D: el escáner convierte cada foto de producto en una prenda 3D lista para el probador (opción B). En el catálogo, el botón **Prueba con la foto de una prenda** permite subir cualquier foto de producto y probársela al momento.

Todo el procesamiento de imagen ocurre **en el navegador**: ningún fotograma ni foto sale del dispositivo.

## Cómo ejecutarlo

```bash
cd virtual-try-on
npm install          # el postinstall copia el WASM de MediaPipe y descarga los modelos (~21 MB)
npm run dev          # http://localhost:5173 (localhost permite usar la cámara)
npm run dev:https    # HTTPS en la red local, para probar desde el móvil (acepta el certificado)
npm run build        # build de producción en dist/
npm run build:portable  # build para hostings que no sirven .task/.tflite (modelos en base64)
```

Parámetros de URL útiles para pruebas:

| Parámetro | Efecto |
|---|---|
| `?model=full` / `?model=lite` | Fuerza el modelo de pose (por defecto: `lite` en móvil, `full` en escritorio) |
| `?delegate=cpu` | Inferencia en CPU en lugar de GPU |
| `?autostart=camera` | Arranca la cámara sin la pantalla de permiso |

Si no hay cámara, el probador también acepta **una foto o un vídeo**.

## Arquitectura

```
src/
├── engine/                    Motor de prueba, independiente de React (el futuro SDK)
│   ├── tryOnSession.ts        Orquesta: fuente de vídeo → pose → cuerpo → prenda → render
│   ├── body.ts                BodyFrame: ejes del torso, medidas, brazos y cabeza
│   ├── tracking/
│   │   ├── poseTracker.ts     MediaPipe Pose Landmarker (33 puntos 3D + máscara), GPU con respaldo a CPU
│   │   ├── oneEuro.ts         Filtro One Euro contra el temblor
│   │   └── silhouette.ts      Mide el contorno real del torso en la máscara de segmentación
│   ├── scan/                  Foto de producto 2D → prenda 3D (opción B)
│   │   ├── segment.ts         Recorte: transparencia, color de fondo con barrera de bordes o IA
│   │   ├── objectSegmenter.ts Respaldo con IA (MediaPipe MagicTouch), solo si el recorte por color falla
│   │   ├── analyze.ts         Lectura del contorno: cuello, hombros, sisas, bajo, eje y ancho de cada manga
│   │   ├── atlas.ts           Textura: delantero (la foto con sangrado) + espalda (tela continuada)
│   │   └── scanGarment.ts     Medidas → GarmentSpec y mapeo UV de la foto sobre la malla
│   ├── garment/
│   │   ├── garment.ts         Garment = medidas + (opcional) foto mapeada
│   │   ├── mannequin.ts       Maniquí canónico (visor de producto y escáner)
│   │   ├── spec.ts            Definición paramétrica de una prenda
│   │   ├── geometry.ts        Superficie del torso F(u, σ) y barrido de tubos (mangas)
│   │   ├── garmentRig.ts      Malla de la prenda reconstruida cada fotograma + inercia en el bajo
│   │   ├── bodyProxy.ts       Cuerpo invisible que solo escribe profundidad (oclusión)
│   │   └── textures.ts        Texturas de tela procedurales (punto, denim, cuadros, rayas…)
│   └── render/
│       ├── lighting.ts        Iluminación de estudio + estimación de la luz ambiente del vídeo
│       └── productRenderer.ts Fotos de producto y visor 3D con el mismo motor ("ghost mannequin")
├── store/catalog.ts           Catálogo de la tienda simulada (fotos en public/catalog)
├── lab/lab.ts                 Laboratorio del escáner (solo desarrollo: /lab.html)
└── ui/                        React: catálogo, ficha (foto · 3D · cómo se escanea), probador
```

### De la foto de la tienda a la prenda 3D

El escáner trabaja con la foto que ya tiene cualquier tienda online: una prenda superior de frente, plana o en maniquí invisible, sobre fondo liso. Tarda 0,2–1 s por foto en el dispositivo y el resultado se cachea.

1. **Recorte.** Si la foto es un PNG con transparencia se usa tal cual. Si no, el fondo se modela con los píxeles del borde y se inunda desde fuera: el relleno no cruza bordes marcados (Sobel). Los huecos grandes del color del fondo se respetan (p. ej. entre manga y cuerpo). Si la prenda es del color del fondo (camiseta blanca sobre blanco), se usa un segmentador de IA en el dispositivo, y solo si lo que añade no es fondo plano.
2. **Contorno.**
   - Eje central.
   - Axilas: el primer ensanche brusco al subir desde la cintura. Si el cuerpo se estrecha de golpe, es una prenda sin mangas.
   - Línea de hombros, cuello y bajo (recto o curvo de camisa).
   - Bordes del cuerpo fila a fila.
   - Cada manga: sólo los píxeles conectados con la sisa (descarta lazos o cinturones), su eje y su ancho a lo largo.
   - Mangas caídas sobre el cuerpo: se detectan porque cerca del bajo el ancho salta al separarse los puños.
3. **Medidas.** Largo de manga y de cuerpo, vuelo y bajo de camisa, en proporción al ancho de hombros. El corte (ajustado, regular, oversize), el escote o la capucha vienen de la ficha del producto (`hints`). Calibrado con prendas de receta conocida: error ≤ 0,07 en manga y largo.
4. **Textura y mapeo.**
   - La malla se evalúa sobre el maniquí canónico y cada vértice se proyecta en la foto fila a fila: cuello, hombros y bajo de la malla con los de la foto, y bordes con bordes.
   - Las mangas se mapean a lo largo de su eje en la foto.
   - La espalda, que la foto no enseña, se rellena con un parche de tela sin estampado repetido en espejo.
   - Las UV son fijas: en el probador la malla se deforma con el cuerpo y la foto va con ella.

La ficha de producto tiene una pestaña **Cómo se escanea** que muestra el recorte, las medidas detectadas y la textura generada.

Laboratorio (solo desarrollo): pon fotos en `lab-photos/` (no se versiona) y abre `/lab.html?images=1&imgs=_lab/foto1.jpg,_lab/foto2.jpg` para ver cada paso y la prenda resultante desde tres ángulos. `/lab.html?mode=photos` regenera las fotos de demo de `public/catalog/`.

### Pipeline de un fotograma

1. **Pose 3D.** MediaPipe devuelve 33 puntos en la imagen y en metros. La profundidad métrica se convierte a píxeles comparando las proporciones de hombros y torso en ambos espacios. Así la prenda gira cuando la persona se pone de perfil.
2. **Filtro One Euro.** Elimina el temblor sin añadir retraso en movimientos rápidos.
3. **BodyFrame.** Calcula los ejes del torso en hombros y caderas (con torsión), anchos, largo del torso (acotado a proporciones humanas si las caderas salen de cuadro), brazos, manos y cabeza.
4. **Contorno real.** Recorre la máscara de segmentación a 14 alturas para medir el ancho real del cuerpo (cintura, pecho, abdomen). Es el "relieve" que el esqueleto por sí solo no da.
5. **Prenda.**
   - El torso es una superficie superelíptica F(u, σ) que va del cuello al bajo.
   - El escote (redondo, pico, barco), las sisas y el bajo de camisa son cortes por columna.
   - Las mangas son tubos con marcos de transporte paralelo que siguen hombro → codo → muñeca, con arrugas en el codo según lo doblado que esté.
   - Opcionalmente hay cuello camisero y capucha.
   - Un muelle amortiguado da balanceo al bajo.
6. **Oclusión.** Un cuerpo 3D invisible escribe profundidad antes que la prenda. Por eso por el escote se ve la piel y no el interior de la espalda, y las manos y la barbilla quedan por delante.
7. **Render.** Three.js con cámara ortográfica alineada píxel a píxel con el vídeo, material de tela con brillo de tejido (sheen), relieve (bump), cara interior oscurecida y luz que se adapta al brillo y tono del vídeo.

Las capas técnicas del probador (icono de capas, arriba a la derecha) muestran cada paso:

- esqueleto coloreado por profundidad y contorno medido
- cuerpo 3D
- malla de la prenda
- relieve (normales)
- silueta
- métricas: FPS, ms de inferencia, GPU/CPU

## Resultados de la prueba técnica

**Probado:**
- Con imágenes de personas reales servidas como cámara falsa en Chromium.
- Escenarios: cuerpo entero, brazos extendidos (yoga), primer plano con brazos cruzados, y en móvil (emulación de iPhone 13) con foto subida y captura.
- El escáner con 15 fotos reales de producto de un dataset público de investigación (camisetas, blusas, polos, tirantes, manga larga; varias blancas sobre fondo blanco). No se incluyen en el repositorio por su licencia no comercial.

**Lo que funciona bien:**
- La prenda sigue la postura y los brazos.
- Las manos ocluyen correctamente la prenda.
- Las 8 prendas cambian al instante sin reiniciar la cámara.
- El modelo de pose solo se carga una vez.

**Limitaciones conocidas:**

| Limitación | Causa | Camino en producción |
|---|---|---|
| La espalda no es real | La foto solo enseña el delantero | Usar también la foto de espalda si la tienda la tiene (mismo método, mitad derecha del atlas) |
| Las fotos de demo son renders | No hay fotos con licencia para el repositorio | Sustituir `public/catalog/*.jpg` por las fotos reales de la tienda |
| Mangas pegadas al cuerpo en toda su longitud | No hay hueco que separe manga y cuerpo | Pedir la pose habitual de maniquí (brazos algo separados) o segmentación de partes con IA |
| Cuellos camiseros, capuchas y escotes no se detectan | No se distinguen en la silueta | Vienen de la ficha del producto (`hints`); en producción, un clasificador |
| Solo prendas superiores | Alcance de la prueba | Pantalones y faldas: misma técnica con la superficie de piernas |
| Para máxima fidelidad, modelos 3D reales | Una foto no tiene la caída real de la tela | glTF con esqueleto desde CLO3D / Marvelous Designer (opción C); la interfaz `update(BodyFrame)` se mantiene |
| En primeros planos sin caderas el ajuste empeora | El modelo de pose extrapola las caderas | Indicaciones en pantalla (ya incluidas) y ajuste con la máscara |
| El contorno real necesita leer la máscara de la GPU | Algunas GPU no permiten leer texturas float | Se detecta y se desactiva solo; alternativa: leer la máscara con un shader propio |
| Oclusión de manos con esferas | Aproximación geométrica | Usar la máscara de segmentación como mapa de oclusión por píxel |
| Sin simulación de tela real | Coste en móvil | Simulación por posiciones (PBD) en GPU solo para prendas sueltas |
| Pantalones y vestidos no incluidos | Alcance de la prueba | Misma técnica de superficie + piernas; los vestidos necesitan simulación |

**Rendimiento:** en el entorno de pruebas sin GPU real (SwiftShader) va a 5–9 FPS. Ahí no se puede medir el rendimiento real. El siguiente paso de la Fase 0 es medirlo en 3–4 móviles reales; el objetivo es ≥ 24 FPS en gama media con el modelo `lite`.

## Hoja de ruta

**Fase 0. Prueba técnica** (este repositorio):
- Hecho: prendas 3D a partir de las fotos 2D de la tienda (opción B).
- Pendiente: probar el escáner con las fotos reales de la tienda.
- Pendiente: benchmark en dispositivos reales.

**Fase 1. MVP:**
- Escaneo en backend al publicar un producto (mismo código, o segmentación con un modelo más grande) y caché del atlas en CDN.
- Revisión rápida en el panel de la tienda: aceptar o corregir hombros, sisas y bajo.
- Opcional: ingesta de prendas glTF para los productos estrella (validación, Draco/meshopt, KTX2).
- Catálogo y analítica en backend (NestJS + PostgreSQL).
- Widget embebible.

**Fase 2. Calidad:**
- Oclusión por máscara.
- Profundidad monocular (Depth Anything) para el relieve.
- Simulación de tela.
- Recomendación de talla.
- Pantalones y vestidos.

**Fase 3. Escala:**
- SaaS multitienda, SDK npm e integración con Shopify.
- Modo HD generativo en GPU de servidor.
- App nativa con LiDAR.
