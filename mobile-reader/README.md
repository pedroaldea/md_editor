# Md Reader para iPhone

Web instalable para leer artículos, libros y textos en el iPhone con lectura biónica, lectura rápida y modo lectura sin anuncios. Usa el mismo motor que la extensión de Chrome: `chrome-extension/content/{core,bionic,quickread,reader}.js` se copian tal cual al construir.

## Qué hace

- **Artículos**: pega un enlace (o usa el Atajo desde Chrome) y lo abre limpio, sin anuncios ni menús. Un Cloudflare Worker descarga la página porque una web no puede leer otras webs directamente.
- **Libros y archivos**: abre EPUB, PDF (incluidos escaneos en vista original), Markdown, HTML y texto desde la app Archivos (iCloud, OneDrive…). Los libros con DRM (Kindle, Apple Books) no se pueden abrir.
- **Texto pegado**: para lo que solo se ve con sesión iniciada.
- **Lectura**: Bionic, lectura rápida desde la palabra visible o guardada, temas (Auto, Claro, Sepia, Tenue, Oscuro), tamaño y tipografía.
- **Recientes**: guarda lo leído en el propio iPhone (IndexedDB) y vuelve al punto donde lo dejaste. Los archivos y el texto pegado en la app se procesan localmente. Los enlaces que pides descargar pasan por el Worker.

## Biblioteca y estadísticas

**Continúa leyendo** abre la última lectura guardada. El resto de los libros aparece debajo con su porcentaje. La biblioteca conserva hasta 60 lecturas en este navegador o instalación. Las portadas proceden del propio EPUB. Si una importación anterior conserva una primera página de imagen, el lector puede reutilizarla. Si no encuentra una cubierta, genera una con el título. Las miniaturas se crean bajo demanda en el dispositivo y se guardan en IndexedDB, separadas del texto y de las notas.

En **Estadísticas** puedes cambiar de mes y consultar tiempo, palabras, ritmo medio y días activos. El gráfico muestra el tiempo diario relativo al día más activo de cada mes. Los datos empiezan a acumularse con esta versión. Los totales son estimaciones, las relecturas pueden sumar de nuevo y el último fragmento de un libro puede quedar sin registrar.

El contador admite pasos hacia delante de al menos 15 palabras entre 5 y 240 segundos con un ritmo de 60 a 650 palabras por minuto. También suma intervalos de reproducción completados en Quick Read. Descarta los saltos del buscador, la vista continua y el tiempo en segundo plano. Guarda en localStorage totales diarios de segundos, palabras y palabras en Quick Read, sin texto ni identificadores de libros. El ritmo del mes divide las palabras totales entre el tiempo de ambas modalidades. Los totales se conservan al recargar, sin sincronización ni copia en el servidor.

## Objetivos y rachas

Abre **Estadísticas → Objetivos y rachas**. En **Editar objetivos** puedes cambiar los valores iniciales de 20 minutos diarios y dos libros mensuales. El tiempo y la racha usan el historial local existente. Se cuentan días consecutivos con lectura registrada, incluso si hoy todavía no has leído y ayer sí. El calendario empieza en lunes. Toca una fecha para ver el tiempo y las palabras. Las intensidades reflejan el objetivo actual.

Elige un mes y abre **Marcar libros terminados**. Marca o desmarca cada lectura a mano. Llegar a la última página desde el buscador no suma un libro automáticamente. Se guarda una huella por título y origen en el mes elegido. Los minutos se estiman con el modo de páginas de texto y Quick Read. El tiempo en el visor de PDF original no se contabiliza.

## PDF original y dibujo

Al abrir un PDF desde Archivos o un enlace verás la página original con su maquetación y colores, aunque antes lo hubieras leído como texto. Al reabrirlo desde la biblioteca o al recargar, se mantiene la vista elegida. Con la hoja al 100 % y el lápiz cerrado, toca el lado derecho para avanzar o el izquierdo para retroceder. También puedes usar las flechas, introducir el número o deslizar en horizontal. Toca dos veces el centro para ampliar o usa **−** y **+** hasta el 600 %. Toca el porcentaje para volver a la página completa. Se guarda la página y el zoom. Al recargar se vuelve a encuadrar la página.

Para leer con las ilustraciones y fórmulas en su sitio, pulsa **Bio** junto a **Foco** en la hoja original. Si estás en **Texto**, pulsa **PDF** para volver a la hoja. Bio se recuerda en ambas vistas. En el PDF se refuerza el comienzo de las palabras de texto horizontal reconocible. El ajuste es aproximado y depende de la fuente y del texto extraíble. Las páginas escaneadas sin texto se ven completas y no muestran el botón. [Ver el ejemplo con una fórmula y una ilustración](../docs/mobile-reader/bio/README.md).

Pulsa **Foco** o toca una vez el centro de la hoja al 100 %. Se ocultan las dos barras y se aprovechan los márgenes blancos cuando es posible. Los laterales siguen pasando páginas. Otro toque en el centro o Escape recupera los controles. El doble toque central abre el zoom. Al recargar se conserva el foco de ese PDF. Si el PDF lleva columnas impresas, pulsa **Texto → Aa → Una página** para leer el texto extraíble en una columna.

Para subrayar una frase en la hoja original, pulsa **Lápiz → Aa** y arrastra desde la primera palabra hasta la última. También puedes hacerlo hacia atrás o tocar una palabra suelta. Se dibuja una franja recta por renglón y **Deshacer** quita el gesto entero. El lector estima los límites de las palabras a partir del texto horizontal que detecta PDF.js. En tipografías especiales y columnas muy próximas el ajuste puede ser impreciso. En un escaneo sin texto, Aa queda desactivado y sigue disponible el rotulador libre.

Pulsa el **lápiz** y dibuja con el dedo o el ratón. Hay tres tintas, rotulador amarillo y deshacer en la página actual. Pulsa **Listo** para volver a mover la página. Los trazos se guardan por separado en IndexedDB, vinculados a la lectura y a la página. La app conserva los trazos al quitar una lectura, como hace con las notas. Si cambias de edición con el mismo título y archivo, podrían quedar desplazados. El PDF original permanece intacto. Los dibujos se recuperan con la copia completa, no con la exportación del cuaderno.

Pulsa **Texto** para cambiar a la lectura adaptable, el buscador, las notas y Quick Read. Pulsa **PDF** para volver a la hoja correspondiente. El orden de lectura de las columnas depende del texto extraíble del archivo. En páginas sin texto disponible solo se muestra la hoja original. No hay reconocimiento óptico ni soporte para PDF con contraseña. La app conserva los PDF nuevos en el dispositivo y usa PDF.js localmente. Las importaciones antiguas solo guardaron texto. Para recuperar su maquetación abre el mismo archivo con el mismo nombre desde la biblioteca, sin borrar la lectura anterior.

## Copia completa y restauración

1. Pulsa **Copia → Preparar copia completa → Guardar archivo**. Conserva el archivo `.mdreader` en una ubicación privada fuera del dispositivo, por ejemplo Archivos → iCloud Drive. El archivo está **sin cifrar** y contiene documentos, notas, trazos, metadatos y direcciones de origen. No se envía al Worker. Es una copia manual, sin sincronización automática.
2. En la otra instalación abre **Copia → Restaurar desde archivo**, elige el archivo y revisa los recuentos. Solo activa la opción de usar los ajustes y objetivos de la copia si quieres sustituir los locales. Se selecciona por defecto si el dispositivo aún no tiene preferencias guardadas.
3. Pulsa **Confirmar restauración**. Se añaden las lecturas que faltan. Para una lectura ya existente se conserva su contenido y posición local. Los identificadores de notas y trazos se deduplican y los libros terminados se combinan. Cuando un día aparece en ambas estadísticas se toma el registro diario con más tiempo para evitar sumar dos veces la misma actividad.

Se incluyen los textos procesados, posiciones, ilustraciones conservadas, PDF originales disponibles, cuaderno guardado, dibujos, ritmo, historial, objetivos, ajustes y estado biónico. Guarda el EPUB y demás archivos fuente aparte. Se excluyen cachés, borradores sin guardar y miniaturas regenerables. El límite es de 60 lecturas tras combinar, 512 MiB por archivo de copia y 64 MiB por registro (incluida la cabecera con notas y trazos). Se necesita espacio temporal para la restauración. Si se supera el límite de lecturas, la operación se cancela sin expulsar libros.

El formato contiene una cabecera JSON seguida de registros de lectura, imágenes binarias y PDF. Cada registro lleva longitud de 32 bits y SHA-256 para detectar daños accidentales. Utiliza únicamente copias propias de confianza. Las lecturas se validan y preparan una por una antes de incorporarlas en una transacción de IndexedDB. Los ajustes e históricos se guardan en localStorage, que no comparte transacciones con IndexedDB. Mantén la app abierta hasta que termine y conserva el archivo de copia.

## Temas de lectura

Toca **Tema** en la biblioteca o en la barra superior del libro. Prueba **Claro**, **Sepia**, **Tenue** y **Oscuro** sobre la página actual. **Auto** sigue el aspecto del sistema. El cambio se guarda al elegirlo y se aplica también a la lectura rápida. Pulsa **Listo** para cerrar. En **Aa** tienes los mismos temas junto con la letra y la distribución de la página.

En **Tema → Modo cama**, el fondo pasa a negro y el texto a un tono cálido. Al abrir el libro se ocultan las barras. Toca el tercio inferior del texto con cualquiera de las manos para avanzar y el lateral izquierdo por encima de esa zona para retroceder. Toca el centro o la zona superior central para recuperar los controles. Las imágenes se siguen ampliando al tocarlas. Desactiva el modo para volver a la paleta anterior o elige otro tema.

## Libro abierto y ritmo

Por defecto se muestra una sola página en ambas orientaciones. Elige **Aa → Una página** para desactivar la doble página o **Aa → Doble** para ver dos hojas en horizontal cuando haya espacio (640 px útiles de ancho y 440 px de alto como mínimo). La elección se guarda para futuras lecturas. Al girar a vertical siempre verás una sola página. La aplicación anterior guardaba la doble página como valor predeterminado incluso al cambiar solo el tema, así que hay que activarla una vez tras actualizar si quieres usarla. En doble página, cada gesto o pulsación avanza el par. Los capítulos empiezan en una hoja nueva. La vista continua sigue disponible. El lector conserva la palabra de referencia al cambiar de tamaño, incluida la palabra elegida en lectura rápida. Si lees sin marcar nada, la referencia es el comienzo de la vista, no se detecta dónde miras.

Debajo del título aparece el tiempo aproximado hasta el fin del capítulo. Empieza en 220 palabras por minuto y aprende del paso de página hacia delante. Descarta los saltos rápidos y las pausas largas. El cálculo del tiempo restante usa un promedio y un número de muestras independientes de las estadísticas mensuales. En vista continua usa el avance de la barra y el ritmo ya aprendido. La velocidad de lectura rápida se ajusta por separado.

## Buscador y diccionario

Pulsa la **lupa** en la barra inferior y elige **En el libro**. También puedes usar Ctrl+F o ⌘F. Pulsa **Buscar** para buscar una palabra o frase en el texto de todos los capítulos, incluidas las páginas de PDF con texto extraíble. Se ignoran las mayúsculas y las tildes de las vocales y se distingue la ñ. Los resultados incluyen capítulo y contexto en tandas de 24. Toca una coincidencia para ir al pasaje. La lectura rápida arranca en la palabra encontrada. El resaltado temporal de búsqueda es independiente del cuaderno.

Para consultar una palabra, selecciónala y pulsa **Definir**, o escríbela en **Lupa → Diccionario**. El diccionario español se guarda con la app al completar la primera carga con conexión. Las búsquedas y consultas se procesan en el dispositivo. Si decides abrir la fuente pulsando **Wikcionario**, el navegador abrirá la entrada correspondiente en esa web. El diccionario es una selección de hasta cinco acepciones por entrada. Si falta una forma, prueba su singular o infinitivo.

### Datos abiertos del diccionario

El recurso `app/es.zip` es una adaptación del trabajo de los [colaboradores de Wikcionario en español](https://es.wiktionary.org/) publicado bajo [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.es). Se puede consultar la autoría de cada artículo en su historial. Datos de [Kaikki.org](https://kaikki.org/eswiktionary/Espa%C3%B1ol/index.html) extraídos con [Wiktextract](https://github.com/tatuylonen/wiktextract) el 18 de diciembre de 2026 a partir del volcado de 1 de diciembre de 2026. La adaptación del diccionario se distribuye bajo la misma licencia. Se han seleccionado y normalizado definiciones y formas de una palabra, omitido ejemplos y traducciones y comprimido el índice por bloques.

La compilación usa directamente el ZIP incluido. Para regenerarlo manualmente con Python 3, usa el [JSONL comprimido de Kaikki](https://kaikki.org/eswiktionary/Espa%C3%B1ol/kaikki.org-dictionary-Espa%C3%B1ol.jsonl.gz) como argumento de `python3 scripts/pack-spanish-dictionary.py` desde la raíz. El origen se actualiza periódicamente. La versión usada tiene SHA-256 `3afd13d9f8481c0919ff39fe220468dc3d381edbb3ab4a76c643513b474e01f2`. El ZIP resultante ocupa 7.661.258 bytes y contiene 97.703 lemas y 481.266 formas que remiten a un lema. Solo se descomprimen los bloques consultados.

## Al recargar

Al recargar la misma pestaña con un libro abierto se recupera la posición de lectura. La lectura rápida vuelve en pausa y una nota a medio escribir vuelve como borrador. Pulsa **Guardar** para incorporarla al cuaderno. Si vuelves a la biblioteca antes de recargar, seguirás en la biblioteca.

La pestaña usa una referencia temporal en sessionStorage para cubrir guardados pendientes en IndexedDB. No duplica libros ni imágenes. El borrador puede perderse al cerrar la pestaña o si el sistema termina la app sin avisar. La recuperación al recargar requiere conservar los datos del sitio en el mismo navegador o app instalada.

## Subrayados y recuperación

Selecciona texto, pulsa **Subrayar y anotar**, elige un color y añade una nota si quieres. El icono de marcador del libro permite volver a una cita. Los navegadores compatibles con CSS Custom Highlight muestran los colores sobre el texto. Las citas se asocian al libro, capítulo y fragmento. El acceso directo puede fallar si cambias la edición, el nombre del archivo o el contenido.

Las notas y citas se guardan en IndexedDB, separadas de los 60 elementos de Recientes. Quitar un libro conserva sus notas. El navegador, la app instalada u otro dispositivo pueden tener almacenes distintos. Borrar los datos del sitio o perder el teléfono puede borrar el cuaderno local. No se envía al servidor ni se sincroniza automáticamente.

1. En **Mis subrayados → Copias y exportación**, pulsa **Guardar copia JSON**. Conserva el archivo en un lugar privado fuera del dispositivo, por ejemplo iCloud Drive. Si aparecen varias partes, guarda cada una. Repite la copia después de añadir notas.
2. En otro dispositivo, usa **Restaurar copia** con cada JSON. Las copias se combinan sin sustituir ni duplicar entradas con el mismo identificador. Se admiten hasta 16 MiB por parte.
3. **Exportar Markdown** produce un documento legible y editable en MD Editor. Para restaurar las marcas en la app utiliza el JSON.

Los archivos de exportación están sin cifrar. Incluyen el texto seleccionado, las notas y datos identificativos de la lectura, que pueden incluir el nombre del archivo o la URL de origen. Guarda los libros originales aparte. La copia del cuaderno no incluye libros, imágenes, ajustes ni posición de lectura.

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

Desde Chrome o Safari, abre el artículo o el enlace público al PDF y pulsa **Compartir → Leer en Md Reader**. La primera vez Chrome puede pedir permiso. Mantén la acción **Codificar URL** para conservar consultas y fragmentos. La app también reconoce una URL codificada dos veces o una consulta sin codificar. Al recibir un enlace, lo abre antes de intentar reanudar la lectura anterior.

También puedes pegar un mensaje que contenga un enlace. En navegadores compatibles, la PWA instalada admite recibir enlaces mediante Web Share Target. En el iPhone conserva el Atajo. Para texto privado usa **Pegar texto** dentro de la app, ya que el texto compartido mediante URL puede llegar al servidor.

Los enlaces públicos a PDF de hasta 6 MiB servidos como `application/pdf` se abren en el visor original. Si pesan más, ábrelos desde Archivos (hasta 64 MiB). Si la descarga falla, puedes corregir el enlace y volver a intentarlo o pulsar **Abrir original**. Para enviar un artículo o PDF abierto desde la web, pulsa **Compartir enlace original**. La app comparte el enlace, con su consulta, y el título. Los trazos y notas quedan en tu biblioteca. Si el navegador no ofrece la hoja de compartir, puedes copiar la dirección.

[Capturas y pruebas de subrayado y enlaces](../docs/mobile-reader/lines/README.md)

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
- Las ilustraciones del EPUB deben estar dentro del archivo. Se admiten JPEG, PNG, GIF, WebP y AVIF si el navegador puede decodificarlos, también dentro de una envoltura SVG con una imagen. No se descargan imágenes remotas ni se ejecutan gráficos SVG. Los artículos siguen en vista de texto.
- iOS puede borrar datos de webs que llevan mucho tiempo sin usarse. La app pide almacenamiento persistente, pero Apple no lo garantiza: en el peor caso se pierde el punto de lectura, no el libro, que sigue en Archivos.

## Leer un libro

- La vista predeterminada es **Una página**. Toca una vez a la derecha para avanzar o a la izquierda para retroceder, incluso en los márgenes. También puedes usar las flechas inferiores, deslizar en horizontal o usar el teclado. Al llegar al extremo del capítulo, otro toque cambia de capítulo. La barra inferior indica la página dentro del capítulo y el porcentaje del libro. Las páginas se recalculan al girar y cambiar la letra. **Aa → Continua** recupera el desplazamiento vertical.
- Toca una ilustración para ampliarla. Las importaciones antiguas guardaron solo el texto. Para recuperar las imágenes, usa **Abrir libro o archivo** con el mismo EPUB original y el mismo nombre. Se actualiza la entrada de Recientes y se conserva la posición aunque aparezcan secciones nuevas con imágenes. No borres la entrada anterior.
- Toca el centro del texto o el botón de ampliar para esconder las barras. Para recuperarlas vuelve a tocar el centro, pulsa Escape o usa **Salir del modo foco**, que aparece unos segundos arriba a la derecha. Los enlaces, tablas, bloques de código y selecciones conservan sus gestos.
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
