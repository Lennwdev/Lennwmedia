# Probador virtual 3D: prueba técnica (web)

Una tienda simulada, **LNW Studio**, con un catálogo de 8 prendas. Al pulsar **Probar** se abre la cámara y la prenda aparece en 3D sobre el cuerpo en tiempo real. Sigue la postura y los brazos, tiene volumen, la mano tapa la tela cuando pasa por delante, y se adapta a la forma del torso.

Todo el procesamiento de imagen ocurre **en el navegador**: ningún fotograma sale del dispositivo.

## Cómo ejecutarlo

```bash
cd virtual-try-on
npm install          # el postinstall copia el WASM de MediaPipe y descarga los modelos (~15 MB)
npm run dev          # http://localhost:5173 (localhost permite usar la cámara)
npm run dev:https    # HTTPS en la red local, para probar desde el móvil (acepta el certificado)
npm run build        # build de producción en dist/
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
│   ├── garment/
│   │   ├── spec.ts            Definición paramétrica de una prenda
│   │   ├── geometry.ts        Superficie del torso F(u, σ) y barrido de tubos (mangas)
│   │   ├── garmentRig.ts      Malla de la prenda reconstruida cada fotograma + inercia en el bajo
│   │   ├── bodyProxy.ts       Cuerpo invisible que solo escribe profundidad (oclusión)
│   │   └── textures.ts        Texturas de tela procedurales (punto, denim, cuadros, rayas…)
│   └── render/
│       ├── lighting.ts        Iluminación de estudio + estimación de la luz ambiente del vídeo
│       └── productRenderer.ts Fotos de producto y visor 3D con el mismo motor ("ghost mannequin")
├── store/catalog.ts           Catálogo de la tienda simulada
└── ui/                        React: catálogo, ficha de producto, probador
```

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

**Lo que funciona bien:**
- La prenda sigue la postura y los brazos.
- Las manos ocluyen correctamente la prenda.
- Las 8 prendas cambian al instante sin reiniciar la cámara.
- El modelo de pose solo se carga una vez.

**Limitaciones conocidas:**

| Limitación | Causa | Camino en producción |
|---|---|---|
| Prendas paramétricas, no modelos reales | La prueba no tiene assets 3D | Pipeline de glTF con esqueleto exportados desde CLO3D / Marvelous Designer; la interfaz `update(BodyFrame)` se mantiene |
| En primeros planos sin caderas el ajuste empeora | El modelo de pose extrapola las caderas | Indicaciones en pantalla (ya incluidas) y ajuste con la máscara |
| El contorno real necesita leer la máscara de la GPU | Algunas GPU no permiten leer texturas float | Se detecta y se desactiva solo; alternativa: leer la máscara con un shader propio |
| Oclusión de manos con esferas | Aproximación geométrica | Usar la máscara de segmentación como mapa de oclusión por píxel |
| Sin simulación de tela real | Coste en móvil | Simulación por posiciones (PBD) en GPU solo para prendas sueltas |
| Pantalones y vestidos no incluidos | Alcance de la prueba | Misma técnica de superficie + piernas; los vestidos necesitan simulación |

**Rendimiento:** en el entorno de pruebas sin GPU real (SwiftShader) va a 5–9 FPS. Ahí no se puede medir el rendimiento real. El siguiente paso de la Fase 0 es medirlo en 3–4 móviles reales; el objetivo es ≥ 24 FPS en gama media con el modelo `lite`.

## Hoja de ruta

**Fase 0. Prueba técnica** (este repositorio):
- Pendiente: benchmark en dispositivos reales.
- Pendiente: decidir la estrategia de assets 3D.

**Fase 1. MVP:**
- Ingesta de prendas glTF (validación, compresión Draco/meshopt, texturas KTX2, CDN).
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
