# Subrayado sobre PDF y enlaces compartidos

Capturas iniciales de la revisión `24a3449` en WebKit a 382 × 650 píxeles CSS. El artículo, las cifras y [el PDF de dos columnas](../../../tests/fixtures/reading-columns.pdf) son ejemplos sintéticos. No se usaron documentos de la biblioteca de Pedro.

| Subrayado por renglones | Artículo con enlace | Modo oscuro |
|---|---|---|
| ![Selección amarilla de tres líneas en la columna izquierda](ink.png) | ![Cabecera, cita y enlace](article.png) | ![Artículo con tema oscuro](dark.png) |

| Inicio | Alternativa a compartir | Biblioteca |
|---|---|---|
| ![Abrir desde un enlace](home.png) | ![Opciones para copiar el enlace o abrirlo](dialog.png) | ![Biblioteca en modo oscuro](library.png) |

## Una página y navegación táctil

Estas capturas corresponden a la actualización de la misma PR a 669 × 867 píxeles CSS. El libro y el [informe de operaciones](../../../tests/fixtures/operations-synthetic.pdf) son sintéticos.

| Una página por defecto | Salir del foco |
|---|---|
| ![Lectura de libro en vertical](book.png) | ![Salida arriba a la derecha](focus.png) |

| Doble página opcional | PDF original compartido |
|---|---|
| ![Casilla de doble página desmarcada](settings.png) | ![Gráficos, colores y tablas del informe](paper.png) |

- En WebKit y Chromium se actualizó localmente la caché desde la versión publicada. La vista de texto de un PDF en vertical pasó de dos columnas a una con el tema oscuro, la lectura biónica y la referencia de Quick Read intactos. Se activó la doble página manualmente, se giró a horizontal y se comprobó su persistencia al recargar sin conexión. Al volver a vertical se recuperó la vista de una página.
- Se pasó a la segunda página de un EPUB y se abrió primero un artículo y luego un PDF con la URL que genera el Atajo. El navegador usó el service worker real y el manejador local de Cloudflare con respuestas externas simuladas. El EPUB conservó la página. Tras apagar el servidor, se volvió a abrir el PDF en la segunda hoja con su maquetación original.
- La prueba de enlaces también incluye una URL sin codificar con `+`, `&`, escapes y fragmento, y otra codificada dos veces. Las pruebas táctiles cubren márgenes, salida del foco y bloqueo del avance por toque durante el zoom y el dibujo.

## Comprobaciones locales

- Versión de caché anterior `6b815f78e65a` de `5214036`. Nueva versión `18c15291f738`. En una prueba adicional con la primera revisión de la PR (caché `5859eef85462`), en WebKit y Chromium se abrió el PDF, se guardó un trazo libre, se actualizó el servicio de caché y se subrayó una palabra. Tras apagar el servidor y recargar, las dos marcas conservaron las mismas coordenadas y había una sola entrada en la biblioteca.
- En la primera hoja, arrastrar de «marea» a «luz» en ambos sentidos genera las mismas tres franjas sin invadir la segunda columna. Se comprobó deshacer, zoom al 150 %, recarga y restauración en otro perfil. En la hoja sin texto queda disponible el rotulador libre.
- Enlaces por `?url=`, `?text=` y portapapeles. Se simularon respuestas de artículos y PDF, error de red y reintento, compartir con el sistema y copiar la URL. Se comprobó el destino de un enlace relativo, el punto de lectura al abrir de nuevo y la primera palabra de Quick Read. Las pruebas de Worker usan respuestas sintéticas y verifican el límite del PDF.
- Axe en Chromium sin infracciones detectadas en siete vistas para las reglas automáticas WCAG A y AA seleccionadas. No sustituye una revisión con VoiceOver.
- Para reproducir las pruebas principales, ejecutar `npm run build:mobile-reader`, `npx vitest run tests/unit/mobileReader.test.ts` y `npx playwright test -c playwright.mobile-reader.config.ts archive.spec.ts sharing.spec.ts shelf.spec.ts book.spec.ts` desde la raíz.

## Validación pendiente en iPhone

Probar en Safari, Chrome y desde el icono instalado. Enviar por el Atajo un artículo con parámetros y un PDF público, comprobar que el botón de compartir ofrece la URL original, ampliar la hoja y arrastrar el dedo por tres renglones. Girar el teléfono, cerrar, activar el modo avión y volver a abrir. Verificar los trazos anteriores y el nuevo subrayado. No hace falta borrar datos ni reinstalar.
