# Md Reader para iPhone

Web instalable para leer artículos, libros y textos en el iPhone con lectura biónica, lectura rápida y modo lectura sin anuncios. Usa el mismo motor que la extensión de Chrome: `chrome-extension/content/{core,bionic,quickread,reader}.js` se copian tal cual al construir.

## Qué hace

- **Artículos**: pega un enlace (o usa el Atajo desde Chrome) y lo abre limpio, sin anuncios ni menús. Un Cloudflare Worker descarga la página porque una web no puede leer otras webs directamente.
- **Libros y archivos**: abre EPUB, PDF (con texto, no escaneados), Markdown, HTML y texto desde la app Archivos (iCloud, OneDrive…). Los libros con DRM (Kindle, Apple Books) no se pueden abrir.
- **Texto pegado**: para lo que solo se ve con sesión iniciada.
- **Lectura**: Bionic, lectura rápida desde el párrafo que tienes en pantalla, temas (Auto, Claro, Sepia, Tenue, Oscuro), tamaño y tipografía.
- **Recientes**: guarda lo leído en el propio iPhone (IndexedDB) y vuelve al punto donde lo dejaste. No se envía nada a ningún servidor salvo el enlace que pides descargar.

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

Las pruebas de navegador usan WebKit, que es el motor de Chrome en iOS, a tamaño iPhone 15 y a tamaño de pantalla desplegada. Si falta la versión de WebKit de Playwright, `PW_WEBKIT_PATH` apunta a otra instalada.

## Límites conocidos

- Las páginas que necesitan sesión iniciada o que bloquean descargas automáticas pueden llegar cortadas o fallar: en ese caso, copia el texto y usa **Pegar texto**.
- Los libros se muestran sin imágenes.
- iOS puede borrar datos de webs que llevan mucho tiempo sin usarse. La app pide almacenamiento persistente, pero Apple no lo garantiza: en el peor caso se pierde el punto de lectura, no el libro, que sigue en Archivos.
