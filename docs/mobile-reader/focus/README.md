# Leer un PDF sin menús

Pulsa **Foco** o toca el centro de la hoja al 100 %. Toca a la derecha para avanzar, a la izquierda para retroceder y en el centro para recuperar los controles. El doble toque central amplía la página. La aplicación recuerda el foco al volver al PDF.

| Antes | Con controles | En foco |
|---|---|---|
| ![Versión anterior](before.png) | ![Barra con Foco y Texto](normal.png) | ![Hoja sin menús](focus.png) |

Capturas de WebKit con el [PDF sintético](../../../tests/fixtures/reading-columns.pdf), ventana de 450 × 640 píxeles CSS, escala 2 y espacios reservados simulados de 54 y 16 píxeles. La versión anterior corresponde a `e4c0b58`. La nueva usa la caché `4eb395671452`. La escala del documento pasó de 363 a 497 píxeles CSS de ancho en este ejemplo. La mejora depende de los márgenes blancos, la forma de la hoja y el área disponible. Se mantienen los gráficos, el pie de la hoja y las marcas. El PDF original permanece intacto.

## Elegir una página

En los libros y en la vista **Texto** de un PDF, abre **Aa** y elige **Una página**, **Doble** o **Continua**. La doble página solo aparece en horizontal y con suficiente espacio. Las columnas impresas forman parte de la hoja original. La lectura adaptable requiere texto extraíble.

![Selector de vista en una pantalla de 320 píxeles](options.png)

## Validación

Para repetir las comprobaciones desde la raíz, ejecuta `npm run build:mobile-reader` y `npx playwright test -c playwright.mobile-reader.config.ts archive.spec.ts book.spec.ts`. Las pruebas cubren toque central, doble toque, salida con Escape, giro, recarga, paso de página, escaneos y marcas en el borde. Se utilizan Chromium y WebKit. Queda la validación en el iPhone físico.
