# Md Reader para iPhone

Web instalable para leer artículos, libros y textos en el iPhone con lectura biónica, lectura rápida y modo lectura sin anuncios. Usa el mismo motor que la extensión de Chrome: `chrome-extension/content/{core,bionic,quickread,reader}.js` se copian tal cual al construir.

## Qué hace

- **Artículos**: pega un enlace (o usa el Atajo desde Chrome) y lo abre limpio, sin anuncios ni menús. Un Cloudflare Worker descarga la página porque una web no puede leer otras webs directamente.
- **Libros y archivos**: abre EPUB, PDF (con texto, no escaneados), Markdown, HTML y texto desde la app Archivos (iCloud, OneDrive…). Los libros con DRM (Kindle, Apple Books) no se pueden abrir.
- **Texto pegado**: para lo que solo se ve con sesión iniciada.
- **Lectura**: Bionic, lectura rápida desde la palabra visible o guardada, temas (Auto, Claro, Sepia, Tenue, Oscuro), tamaño y tipografía.
- **Recientes**: guarda lo leído en el propio iPhone (IndexedDB) y vuelve al punto donde lo dejaste. Los archivos y el texto pegado en la app se procesan localmente. Los enlaces que pides descargar pasan por el Worker.

## Temas de lectura

Toca **Tema** en la biblioteca o en la barra superior del libro. Prueba **Claro**, **Sepia**, **Tenue** y **Oscuro** sobre la página actual. **Auto** sigue el aspecto del sistema. El cambio se guarda al elegirlo y se aplica también a la lectura rápida. Pulsa **Listo** para cerrar. En **Aa** tienes los mismos temas junto con la letra y la distribución de la página.

## Instalar en el iPhone

1. Abre https://md-reader.pedro-aldea.workers.dev en Chrome (o Safari).
2. Compartir → **Añadir a pantalla de inicio**.
3. Ábrela desde su icono: se ve a pantalla completa, como una app.

## Atajo «Leer en Md Reader» (para enviar artículos desde Chrome)

En la app **Atajos**:

1. Pulsa **+** y llámalo `Leer en Md Reader`.
2. En los detalles del atajo, activa **Mostrar en hoja de compartir** y deja que reciba **URL** y **Texto**.
3. Añade la acción **Codificar URL** (entrada: *Entrada del atajo*).
4. Añade la acción **URL** con: `https://md-reader.pedro-aldea.workers.dev/?url=` seguido de la variable *URL codificada*.
5. Añade la acción **Abrir URL**.

Uso: en un artículo en Chrome → Compartir → **Leer en Md Reader**. La primera vez en cada web Chrome puede pedir permiso.

## Desarrollo

```bash
npm run build:mobile-reader      # dist-mobile-reader/
npm run dev:mobile-reader        # http://localhost:8787 con el Worker real
npm run deploy:mobile-reader     # publica en Cloudflare Workers
npx vitest run tests/unit/mobileReader.test.ts
npx playwright test -c playwright.mobile-reader.config.ts
```

Las pruebas de navegador usan WebKit a tamaño iPhone 15 y pantalla desplegada, además de Chromium de escritorio. La emulación no sustituye a un iPhone real. Si falta la versión de WebKit de Playwright, `PW_WEBKIT_PATH` apunta a otra instalada.

## Límites conocidos

- Las páginas que necesitan sesión iniciada o que bloquean descargas automáticas pueden llegar cortadas o fallar: en ese caso, copia el texto y usa **Pegar texto**.
- Las ilustraciones del EPUB deben estar dentro del archivo. Se admiten JPEG, PNG, GIF, WebP y AVIF si el navegador puede decodificarlos, también dentro de una envoltura SVG con una imagen. No se descargan imágenes remotas ni se ejecutan gráficos SVG. PDF y artículos siguen en vista de texto.
- iOS puede borrar datos de webs que llevan mucho tiempo sin usarse. La app pide almacenamiento persistente, pero Apple no lo garantiza: en el peor caso se pierde el punto de lectura, no el libro, que sigue en Archivos.

## Leer un libro

- La vista predeterminada es **Páginas**. Usa las flechas inferiores, desliza en horizontal, toca los laterales del texto o usa el teclado. Al llegar al extremo del capítulo, otro toque cambia de capítulo. La barra inferior indica la página dentro del capítulo y el porcentaje del libro. Las páginas se recalculan al girar y cambiar la letra. **Aa → Continua** recupera el desplazamiento vertical.
- Toca una ilustración para ampliarla. Las importaciones antiguas guardaron solo el texto. Para recuperar las imágenes, usa **Abrir libro o archivo** con el mismo EPUB original y el mismo nombre. Se actualiza la entrada de Recientes y se conserva la posición aunque aparezcan secciones nuevas con imágenes. No borres la entrada anterior.
- Toca el centro del texto o el botón de ampliar para esconder las barras. Vuelve a tocar el centro o pulsa Escape para recuperarlas. Los enlaces, tablas, bloques de código y selecciones conservan sus gestos.
- Abre **Aa** para elegir Literata o Sans, tamaño, márgenes, interlineado y tema. Literata latina normal y cursiva se sirve desde la propia app con su licencia OFL. Otros alfabetos usan fuentes del sistema.
- El índice resalta el capítulo actual. El porcentaje estima el avance por la longitud de texto de cada capítulo y el desplazamiento dentro de él. El marcador usa capítulo, bloque y palabra. Las posiciones antiguas sin palabra siguen abriendo en su bloque.
- **Rápida** parte de la palabra guardada o de la primera línea visible. Toca la palabra para iniciar o pausar y usa los controles de ppm para ajustar la velocidad. El total y la duración se completan al preparar el resto de capítulos. Al cerrar, el lector vuelve a la misma palabra y la marca si el navegador admite CSS Highlights. La reproducción se pausa al ocultar la página.

## Almacenamiento y límites

La base IndexedDB sigue siendo `md-reader` versión 1. Se conservan hasta 60 lecturas y las mismas claves de archivo y enlace. El contenido se procesa en el navegador. El service worker almacena la aplicación y sus recursos por versión, nunca la respuesta de `/api/fetch`. Un enlace necesita red al importarlo. Los parámetros de una URL de compartir pueden llegar al servidor antes de que la app los retire de la barra de direcciones. Para leer texto privado, usa Archivos o Pegar texto dentro de la aplicación.

Se comprueba el tamaño antes de abrir archivos. El límite de EPUB y PDF es 64 MiB. Los otros archivos admiten hasta 6 MiB. El lector EPUB procesa como máximo 8 MiB por entrada descomprimida y 32 MiB acumulados de texto y otros 32 MiB de imágenes. Una imagen que exceda los límites se omite. Son límites de entrada, no garantías de memoria para cualquier dispositivo. El índice sigue el orden de lectura del EPUB y las cabeceras disponibles. No incorpora maquetación fija, DRM ni formatos Kindle.

## Verificación y Cloudflare

Consulta la [comparativa reproducible de lectura](../docs/mobile-reader/README.md) con las capturas de WebKit y los tiempos de Quick Read.

Desde la raíz del repositorio, con Node 26, npm y `zip` disponibles, ejecuta lo siguiente. Para una prueba local, Wrangler debe estar disponible por medio de `npx`. Las pruebas de artículos simulan las descargas. La prueba offline usa un origen local temporal que se apaga después de instalar la caché.

```sh
npm ci
npx playwright install chromium webkit
npm run build:mobile-reader
npm test
npx playwright test -c playwright.mobile-reader.config.ts --workers=2
npm run test:extension
npm run build
npm run test:e2e -- --workers=2
npx wrangler deploy --dry-run -c mobile-reader/wrangler.jsonc
```

Para verificar una actualización real, sirve en otro puerto la compilación anterior de `9337f2e` y ejecuta la prueba con su URL local. Se cambia de versión en el mismo origen, se vuelve a abrir el libro con ilustraciones y se apaga el servidor de prueba antes de volver a leer. Sin la variable de entorno se prueba la reimportación en la versión actual.

```sh
MD_PREVIOUS_URL=http://127.0.0.1:8892/ npx playwright test -c playwright.mobile-reader.config.ts pages.spec.ts
```

El script de construcción copia el motor compartido, las fuentes y la compatibilidad PDF de escritorio a `dist-mobile-reader/`. El Worker se define en `mobile-reader/wrangler.jsonc`, con `worker/index.js` como entrada y los recursos estáticos publicados en la raíz. Para probar una versión candidata, usa `npm run dev:mobile-reader` o una instancia de pruebas independiente. La biblioteca pertenece al origen de cada instalación. Un origen nuevo no tendrá los libros del anterior.

Después de la aprobación de publicación, el comando de producción es `npm run deploy:mobile-reader`. Verifica que `/sw.js` tenga la nueva versión, recarga y prueba la biblioteca existente antes de importar un libro. Para volver atrás, restaura la versión previa del Worker con sus recursos. No borres el almacenamiento del sitio.

### Validación manual pendiente en iPhone

1. En Safari y Chrome, abrir el lector desde la web y desde el icono instalado. Comprobar las zonas seguras, barras del navegador, orientación y VoiceOver.
2. Usar un EPUB propio con un párrafo de varias pantallas. Marcar una frase de referencia. Cambiar letra, girar, entrar en Rápida, pausar, cerrar y comprobar la palabra de retorno. Bloquear la pantalla durante la reproducción y verificar que no sigue avanzando.
3. Cerrar la app tras volver a Recientes. Activar modo avión y reabrir el mismo capítulo y frase. Confirmar que un PDF con texto sigue abriendo y que los archivos antiguos se conservan.
4. Con conexión, enviar un enlace público con parámetros mediante el Atajo de Compartir. Comprobar que se mantiene la consulta del artículo, desaparece de la barra al abrirlo y se puede retomar desde Recientes.
