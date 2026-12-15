# Mi día

App personal (PWA) para ver la agenda del día, los pendientes y las pláticas. Es estática: HTML, CSS y JavaScript sin dependencias.

- Sitio: https://josegren2-hub.github.io/Mi-Dia/ (el nombre del repositorio es Mi-Dia; GitHub Pages distingue mayúsculas en la ruta)
- Los datos no están en este repositorio en claro: se publican como `datos.enc` (AES-GCM de 256 bits, clave derivada con PBKDF2-SHA256 de una frase) y solo se descifran en el navegador, en el teléfono.
- Funciona sin conexión (service worker con alcance de la carpeta del sitio) y se puede instalar en la pantalla de inicio.
- La navegación es interna: cada pestaña (Hoy, Pendientes, Pláticas) usa el historial del navegador y "atrás" no sale de la app.

Archivos: `index.html`, `estilos.css`, `app.js`, `crypto.js`, `sw.js`, `manifest.webmanifest`, iconos y `datos.enc` (lo escribe automáticamente un proceso aparte; no se edita a mano).
