/* Service worker de HD II.
   - Caché versionada: todo lo necesario se guarda en la primera carga (precaché).
   - Tus datos (historial) viven en localStorage y este archivo nunca los toca.
   - Para publicar una actualización cambia VERSION (tools/construir.py lo hace solo). */
'use strict';
importScripts('rutas.js');

const VERSION = '2026.12.13-dcb64cfd';
const CACHE = 'hd2-' + VERSION;
const BASE = self.registration.scope;

const ESTATICOS = [
  './', 'index.html', 'styles.css', 'app.js', 'rutas.js',
  'rutina.json', 'paleta.json', 'manifest.webmanifest',
  'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'
];
// Sin estos archivos la app no puede abrir: si fallan, la instalación del SW falla
// y se sigue usando la versión anterior. Las imágenes sueltas se pueden reparar después.
const CRITICOS = ['./', 'index.html', 'styles.css', 'app.js', 'rutas.js', 'rutina.json', 'manifest.webmanifest'];

const abs = (p) => new URL(p, BASE).href;

async function traer(cache, url) {
  const r = await fetch(url, { cache: 'reload' });
  if (!r.ok) throw new Error(url + ' ' + r.status);
  await cache.put(url, r);
}

async function cargarRutina(cache) {
  const r = await fetch(abs('rutina.json'), { cache: 'reload' });
  if (!r.ok) throw new Error('rutina.json ' + r.status);
  const copia = r.clone();
  const rutina = await r.json();
  await cache.put(abs('rutina.json'), copia);
  return rutina;
}

function listaCompleta(rutina) {
  const imgs = [];
  Object.keys(rutina.ejercicios).forEach((id) => {
    imgs.push(self.HD2_RUTAS.web(id), self.HD2_RUTAS.mini(id));
  });
  return ESTATICOS.concat(imgs).map(abs);
}

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const rutina = await cargarRutina(cache);
    const urls = listaCompleta(rutina).filter((u) => u !== abs('rutina.json'));
    const res = await Promise.allSettled(urls.map((u) => traer(cache, u)));
    const criticos = new Set(CRITICOS.map(abs));
    const falla = res.some((r, i) => r.status === 'rejected' && criticos.has(urls[i]));
    if (falla) throw new Error('No se pudieron guardar los archivos esenciales');
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const claves = await caches.keys();
    await Promise.all(claves.filter((k) => k.startsWith('hd2-') && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

async function navegacion(req) {
  const cache = await caches.open(CACHE);
  const hit = (await cache.match(abs('index.html'))) || (await cache.match(abs('./')));
  if (hit) return hit;
  try { return await fetch(req); } catch (err) {
    return new Response('<!doctype html><meta charset="utf-8"><title>HD II</title><p style="font:16px system-ui;padding:24px;background:#0B0B0B;color:#fff">Sin conexión y la app todavía no se guardó. Ábrela una vez con internet.</p>',
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
}

async function primeroCache(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit) return hit;
  try {
    const r = await fetch(req);
    if (r.ok && r.type === 'basic') cache.put(req, r.clone());
    return r;
  } catch (err) {
    return new Response('', { status: 504, statusText: 'Sin conexión' });
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin !== self.location.origin || !u.href.startsWith(BASE)) return;
  e.respondWith(req.mode === 'navigate' ? navegacion(req) : primeroCache(req));
});

/* Estado real de la caché: compara lo que debería haber con lo que hay. */
async function estado() {
  const cache = await caches.open(CACHE);
  let rutina = null;
  const r = await cache.match(abs('rutina.json'));
  if (r) { try { rutina = await r.clone().json(); } catch (err) { rutina = null; } }
  if (!rutina) return { version: VERSION, total: 0, ok: 0, faltan: ['rutina.json'], listo: false };
  const urls = listaCompleta(rutina);
  const faltan = [];
  for (const u of urls) {
    if (!(await cache.match(u))) faltan.push(u.slice(BASE.length) || './');
  }
  return { version: VERSION, total: urls.length, ok: urls.length - faltan.length, faltan, listo: faltan.length === 0 };
}

async function reparar() {
  const cache = await caches.open(CACHE);
  try { await cargarRutina(cache); } catch (err) { /* sin red: se informa abajo */ }
  const est = await estado();
  for (const rel of est.faltan) {
    if (rel === 'rutina.json') continue;
    try { await traer(cache, abs(rel)); } catch (err) { /* sigue faltando */ }
  }
  return estado();
}

self.addEventListener('message', (e) => {
  const tipo = e.data && e.data.tipo;
  const responder = (d) => { if (e.ports && e.ports[0]) e.ports[0].postMessage(d); };
  if (tipo === 'saltar') { self.skipWaiting(); return; }
  if (tipo === 'estado') e.waitUntil(estado().then(responder, () => responder(null)));
  if (tipo === 'reparar') e.waitUntil(reparar().then(responder, () => responder(null)));
});
