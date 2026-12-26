# Bio con la hoja original

En un PDF pulsa **Bio** en la barra superior. Si estás en la vista **Texto**, vuelve con **PDF**. La preferencia se comparte entre ambas vistas. Para ocultar los controles toca el centro al 100 %. Vuelve a tocarlo para salir.

| Antes, Texto + Bio | Ahora, PDF + Bio | PDF + Bio en Foco |
|---|---|---|
| ![La imagen falta y la división aparece en una línea](before.png) | ![Ilustración y fracción con la barra de controles](on.png) | ![La misma página con Bio y sin menús](focus.png) |

Las capturas muestran la primera página del [ejemplo sintético](../../../tests/fixtures/bio-waves.pdf) en WebKit a 414 × 720 píxeles CSS con escala 2. La primera usa la versión `305e886` y la ruta que entonces permitía activar Bio. Las dos siguientes usan la caché `267894963094`. La vista **Texto** sigue siendo una extracción para cambiar la letra, buscar o usar Quick Read. No reproduce la maquetación.

## Qué se comprobó

- En Chromium y WebKit se compararon los píxeles al activar Bio. El prefijo de «Observamos» cambió. El final de la palabra, la imagen y la fracción quedaron idénticos. Al desactivarlo se recuperó la página completa píxel por píxel.
- Se comprobó el subrayado por renglones, el paso a una página sin texto, la vuelta, la recarga, el zoom y el cambio entre vistas. En el EPUB de prueba se conservó el recurso local de la imagen al alternar Bio y se mantuvo la estructura de la fracción MathML.
- En una prueba local de actualización se abrió el PDF con la caché `4eb395671452`, se dibujó una marca y se activó Bio en Texto. Tras volver al PDF y actualizar el servicio offline, se detuvo el servidor. Al recargar se conservaron el dibujo, Bio, la imagen, la fórmula y una sola entrada en Recientes en ambos motores.
- Para repetir las pruebas de Bio ejecuta `npm run build:mobile-reader` y `npx playwright test -c playwright.mobile-reader.config.ts -g 'Bio '` desde la raíz.

La posición del resaltado se estima con los datos de PDF.js. Puede variar en fuentes especiales o texto fragmentado. Se omiten líneas con operadores matemáticos reconocidos, etiquetas aisladas y escritura rotada. No se hace OCR. El resaltado se dibuja en pantalla y se calcula solo para la página actual. No modifica los bytes del archivo ni crea copias de las páginas en la biblioteca.

Pendiente de comprobación en un iPhone físico.
