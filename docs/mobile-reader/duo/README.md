# iPhone Duo y lectura sin conexión

| WebKit a 382 × 580 px CSS | Antes · `1af43f8` | Después · `53fa0e1` |
| --- | --- | --- |
| Libro | ![Apertura original](before-book.png) | ![Capítulo en Literata](after-book.png) |
| Ajustes | ![Opciones originales](before-settings.png) | ![Nuevas opciones](after-settings.png) |

Con [Las cartas de la isla](../../../tests/fixtures/las-cartas.epub), al ampliar la letra y reabrir desde Recientes, el párrafo 80 pasó a ser el 61 en la referencia. La revisión de la derecha mantuvo el 80. El recorrido de prueba incluye un segundo EPUB de capítulos desiguales y un párrafo de 4.200 palabras en [offline.spec.ts](../../../tests/mobile-reader/offline.spec.ts).

## Pantallas y navegadores

[Apple](https://support.apple.com/es-es/148588) especifica una pantalla exterior de 5,4 pulgadas (1398 × 2034 píxeles físicos) y una interior de 7,6 (1878 × 2670). [WebKit](https://webkit.org/blog/18486/webkit-features-for-safari-27-1/) publica estas dimensiones del área de página de Safari 27.1 en píxeles CSS. La altura varía según la interfaz del navegador.

| Vista | Ancho | Altura pequeña | Altura grande |
| --- | ---: | ---: | ---: |
| Exterior vertical | 382 | 580 | 618 |
| Exterior horizontal | 594 | 368 | 406 |
| Interior vertical, una pestaña | 669 | 867 | 902 |
| Interior horizontal, una pestaña | 951 | 585 | 620 |
| Interior, cada ventana en paralelo | 385 | 571 | 609 |

WebKit 26.0 de Linux y Chromium 145 recorren los diez tamaños. Se cambia el área de página dentro de una sesión, sin simular el sensor de plegado. También se ensayan 466 × 678, 678 × 466, 669 × 951, 951 × 669, 678 × 340, 951 × 543, 669 × 825 y 466 × 498. No se atribuyen dimensiones exactas a Chrome en iOS o al icono de inicio en iOS.

Las [medidas de un tercero en el simulador Xcode 27.1](https://iphoneduobestpractices.com/web/safe-areas) indican, en orden superior/derecha/inferior/izquierda, 0/0/0/0 para Safari cerrado y 2/0/34/0 abierto. La columna de controles exterior ya está descontada en el ancho de Safari. Para una vista WKWebView a ventana completa, el mismo estudio da 0/84/34/0 en vertical cerrado y horizontal abierto, 0/0/34/84 en horizontal cerrado y 82/0/34/0 en vertical abierto. Se emplean como casos de estrés en Chromium mediante CDP. WebKit local usa ceros. La aplicación lee `env(safe-area-inset-*)` sin identificar el modelo.

En una ventana de 466 px con 84 px reservados a la derecha, el cierre de Quick Read ocupaba x = 410–454. Tras el ajuste ocupa x = 326–370, dentro de los 382 px disponibles. También se protege Inicio, los diálogos, los controles, los capítulos y la lectura sin barras.

## Repetición

Con las [dependencias instaladas](../../../mobile-reader/README.md#verificación-y-cloudflare), sirve las dos compilaciones en localhost, por ejemplo con `python -m http.server 8891 --bind 127.0.0.1 --directory dist-mobile-reader` desde la revisión nueva y con 8890 desde la referencia. Desde la raíz de esta rama ejecuta lo siguiente.

```sh
node docs/mobile-reader/measure.mjs http://127.0.0.1:8890/ before duo
node docs/mobile-reader/measure.mjs http://127.0.0.1:8891/ after duo
node docs/mobile-reader/duo.mjs http://127.0.0.1:8891/
```

Las capturas se guardan en `tmp/duo/`. El último programa requiere Chromium completo. Instala la PWA en un perfil temporal, la abre en ventana independiente y verifica `display-mode: standalone`. Repite las cuatro configuraciones de ventana completa, desactiva la red del perfil, recarga, reabre Recientes y compara palabra y frase. Al finalizar desinstala esa copia de prueba.

Pendiente en un Duo físico con Safari, Chrome y el icono instalado: medir los cuatro márgenes y el área visible al abrir y cerrar el dispositivo, cambiar las barras y dividir la ventana. Probar VoiceOver, el Atajo de Compartir, el bloqueo y un reinicio en modo avión según la [guía manual](../../../mobile-reader/README.md#validación-manual-pendiente-en-iphone). No se ha desplegado en Cloudflare.
