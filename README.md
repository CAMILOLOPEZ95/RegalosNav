# Navidad en lista

Aplicación web para organizar personas, regalos y presupuesto. Puede funcionar localmente en un solo navegador o sincronizar los cambios en tiempo real entre colaboradores con Firebase Authentication y Cloud Firestore.

## Configurar Firebase

1. Crea un proyecto en [Firebase Console](https://console.firebase.google.com/) y registra una aplicación web.
2. Activa **Authentication > Proveedores de acceso > Google**.
3. Crea una base de datos **Cloud Firestore**.
4. Completa `apiKey`, `authDomain`, `projectId` y `appId` en `firebase-config.js` con la configuración web del proyecto. Esta configuración de cliente es pública; nunca pongas claves privadas de servidor en el navegador.
5. En Firestore, publica las reglas de `firestore.rules`. Están limitadas a las dos cuentas Google autorizadas.
6. En Authentication > Settings > Authorized domains, añade el dominio donde alojarás la página (por ejemplo, `usuario.github.io`).
7. Abre la página por HTTP/HTTPS, no directamente como `file://`. Por ejemplo, ejecuta `python -m http.server 8000` en esta carpeta y visita `http://localhost:8000`.

La configuración de Firebase para navegador es visible públicamente por diseño. Las reglas permiten datos solo a los dos correos verificados autorizados. No publiques reglas abiertas a todos los usuarios.

## Publicar en GitHub Pages

Sube los archivos a un repositorio GitHub y activa **Settings > Pages > Deploy from a branch**, seleccionando la rama principal y la carpeta `/ (root)`. La página necesita que `firebase-config.js` esté presente con la configuración pública del proyecto antes de abrirla. Los datos compartidos viven en Firestore, no en GitHub.

## Uso

Agrega personas, regalos, presupuesto y precio final. El resumen se recalcula automáticamente; puedes buscar, ordenar y filtrar por estado. Los cambios se guardan en el navegador mientras Firebase no esté configurado; con Firebase activo se sincronizan entre dispositivos.

