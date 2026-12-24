# Prueba de lectura de libros

[Ver la comparación para iPhone Duo a 382 px y la prueba de la PWA instalada](duo/README.md). Los 393 px de esta página corresponden al perfil anterior de iPhone 15. El commit `efce494` añadió pruebas documentadas y la muestra sobre la aplicación de `c401092`. El código de `53fa0e1` adapta los márgenes seguros en las cuatro direcciones.

La referencia es `1af43f8`, que tiene el mismo árbol que la PR #2. La comparación usa `84f8767`. La revisión posterior `c401092` optimiza los controles táctiles de reproducción. Esta carpeta recoge pruebas con texto sintético propio. No se usaron libros de terceros, cuentas de lectores ni documentos privados.

| WebKit, 393 × 659 CSS px | Antes | Después |
| --- | --- | --- |
| Apertura de capítulo | ![Vista anterior](before-book.png) | ![Nueva composición con Literata](after-book.png) |
| Ajustes | ![Ajustes anteriores](before-settings.png) | ![Ajustes de márgenes e interlineado](after-settings.png) |

| Sepia sin barras | Oscuro sin barras |
| --- | --- |
| ![Lectura sepia](after-sepia.png) | ![Lectura nocturna](after-dark.png) |

## Resultado

| Medida | Referencia | Nueva versión |
| --- | ---: | ---: |
| Índice del párrafo inicial | 80 | 80 |
| Tras ampliar la letra | 61 | 80 |
| Al volver a abrir | 61 | 80 |
| Abrir Quick Read, mediana | 872 ms | 31 ms |
| Avanzar una palabra, mediana | 577 ms | 3 ms |

Los tiempos de apertura fueron 2359, 872 y 489 ms antes, y 120, 23 y 31 ms después. Los del primer avance fueron 567, 1168 y 577 ms antes, y 3, 5 y 3 ms después. El primer avance mostró «otra» en las seis ejecuciones. El cambio permite mostrar la primera palabra sin esperar al resto del libro. Los siguientes capítulos se preparan entre fotogramas y el tiempo restante se calcula a partir de una tabla acumulada.

## Cómo repetir la comparación

Desde cada revisión, sirve el resultado de `npm run build:mobile-reader` en un puerto local. Usa una copia de trabajo separada para la referencia. La ruta raíz de cada servidor debe corresponder a su propio `dist-mobile-reader/`. El programa de medida se ejecuta desde la rama de la PR. Las capturas quedan en `tmp/`.

```sh
node docs/mobile-reader/measure.mjs http://127.0.0.1:8890 before
node docs/mobile-reader/measure.mjs http://127.0.0.1:8891 after
```

La [muestra](../../tests/fixtures/las-cartas.epub) repite cinco párrafos originales en 24 capítulos, con 89.353 palabras contando los encabezados. Se compara el primer párrafo visible al pasar de 20 a 24 px y abrir de nuevo desde Recientes. Para lectura rápida se mide el tiempo síncrono del controlador de apertura y del primer avance con flecha derecha, tres veces en la misma página. Quedan fuera de estos tiempos la carga del EPUB, el pintado de pantalla y la preparación posterior de capítulos. El texto repetido favorece la reutilización de cálculos. Las cifras describen este entorno y esta muestra.

## Pruebas funcionales

- [Recorrido sin red](../../tests/mobile-reader/offline.spec.ts) con un segundo EPUB generado al ejecutar la prueba. Tiene 22 capítulos con un prólogo corto y un párrafo de 4.200 palabras. Se instala el service worker, se apaga el origen temporal, se recarga y se importa el libro. Chromium además se pone en modo sin conexión. El recorrido incluye paso de pantalla, cambios de letra y tamaño, giro simulado, reproducción, pausa, cierre y regreso desde otra pestaña. Se compara la palabra y la frase completas.
- [Pruebas de lectura](../../tests/mobile-reader/reader.spec.ts) con el PDF sintético del proyecto, archivos locales, artículos simulados, biónica, cambio de capítulo, posición exacta, anchura de 320 px y una entrada EPUB que excede el límite al expandirse.
- [Instrucciones de validación en iPhone y Cloudflare](../../mobile-reader/README.md#verificación-y-cloudflare). WebKit en Linux y Chromium no validan la hoja de compartir nativa, VoiceOver, la gestión de almacenamiento de iOS ni el modo instalado de Safari o Chrome.
