/* Rutas de imágenes (variante PLANA: todos los archivos en la misma carpeta).
   Regla ID -> archivo. La usan app.js y sw.js; comprobable con imagenes-mapa.json. */
(function (g) {
  g.HD2_RUTAS = {
    web: function (id) { return id + '.webp'; },
    mini: function (id) { return 'mini-' + id + '.webp'; }
  };
})(self);
