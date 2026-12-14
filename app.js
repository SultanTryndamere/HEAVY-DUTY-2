/* HD II · Heavy Duty II — app.js
   Sin frameworks ni dependencias. Datos del usuario en localStorage (clave 'hd2.v1').
   La rutina sale SOLO de rutina.json. */
(() => {
'use strict';

/* ======================= Constantes ======================= */
const LS_KEY = 'hd2.v1';
const ZONA_INICIAL = 'America/Monterrey';
const ZONAS = [
  ['America/Monterrey', 'Monterrey (inicial)'],
  ['America/Mexico_City', 'Ciudad de México'],
  ['America/Tijuana', 'Tijuana'],
  ['America/Cancun', 'Cancún'],
  ['America/Hermosillo', 'Hermosillo'],
  ['dispositivo', 'Zona del dispositivo']
];
const DIAS = ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'];
const ABREV = { lunes: 'Lu', martes: 'Ma', miercoles: 'Mi', jueves: 'Ju', viernes: 'Vi', sabado: 'Sá', domingo: 'Do' };
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const RUTAS = self.HD2_RUTAS;

/* ======================= Utilidades ======================= */
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
const esObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const pct = (h, t) => (t ? Math.round((h * 100) / t) : 0);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const pad = (n) => (n < 10 ? '0' + n : '' + n);
const numTxt = (n) => String(Number(Number(n).toFixed(3)));
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

/* ---- fechas (siempre como 'YYYY-MM-DD'; aritmética en UTC para evitar saltos de zona) ---- */
function esIso(s) {
  if (typeof s !== 'string' || !ISO_RE.test(s)) return false;
  const d = new Date(s + 'T12:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
const aFecha = (s) => new Date(s + 'T12:00:00Z');
function sumarDias(s, n) { const d = aFecha(s); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
const indiceSemana = (s) => (aFecha(s).getUTCDay() + 6) % 7; // 0 = lunes
const inicioSemana = (s) => sumarDias(s, -indiceSemana(s));
const diaDe = (s) => DIAS[indiceSemana(s)];
const fmtLarga = new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
const fmtCorta = new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', day: 'numeric', month: 'short' });
const fechaLarga = (s) => cap(fmtLarga.format(aFecha(s)).replace(',', ''));
const fechaCorta = (s) => fmtCorta.format(aFecha(s)).replace(/\./g, '');

function zonaValida(z) {
  if (z === 'dispositivo') return true;
  if (typeof z !== 'string') return false;
  try { new Intl.DateTimeFormat('en-CA', { timeZone: z }); return true; } catch (e) { return false; }
}
function hoyIso() {
  const z = DATOS.ajustes.zona;
  try {
    const o = { year: 'numeric', month: '2-digit', day: '2-digit' };
    if (z !== 'dispositivo') o.timeZone = z;
    const p = new Intl.DateTimeFormat('en-CA', o).formatToParts(new Date());
    const g = (t) => p.find((x) => x.type === t).value;
    return g('year') + '-' + g('month') + '-' + g('day');
  } catch (e) {
    const d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
}

/* ======================= Estado ======================= */
let RUTINA = null;
let EJ = {};   // catálogo: id -> ejercicio (compartido entre días)
let DIA = {};  // id -> día de la rutina
const datosVacios = () => ({ v: 1, sesiones: {}, ajustes: { zona: ZONA_INICIAL, sonido: true, ultimoRespaldo: null } });
let DATOS = datosVacios();
let ALMACEN_OK = true;
let ALMACEN_CORRUPTO = false;
const SEL = { fecha: null, dia: null, manual: false, irA: null };
const HIST = { modo: 'sesiones', ej: null };
let HOY = null;
let MSG_IMPORT = null;

const main = $('#contenido');

/* ======================= Validación de datos (carga e importación) ======================= */
function validarAjustes(a, errs) {
  const out = { zona: ZONA_INICIAL, sonido: true, ultimoRespaldo: null };
  if (a === undefined) return out;
  if (!esObj(a)) { errs.push('Los ajustes tienen un formato inválido.'); return out; }
  if (a.zona !== undefined) { if (zonaValida(a.zona)) out.zona = a.zona; else errs.push('La zona horaria no es válida.'); }
  if (a.sonido !== undefined) { if (typeof a.sonido === 'boolean') out.sonido = a.sonido; else errs.push('El ajuste de sonido no es válido.'); }
  if (a.ultimoRespaldo !== undefined && a.ultimoRespaldo !== null) {
    if (Number.isFinite(a.ultimoRespaldo)) out.ultimoRespaldo = a.ultimoRespaldo; else errs.push('La fecha del último respaldo no es válida.');
  }
  return out;
}

function validarDatos(o) {
  const errs = [];
  if (!esObj(o)) return { ok: false, errs: ['No contiene un objeto de datos.'] };
  if (o.v !== 1) errs.push('Versión de datos no compatible (se esperaba 1).');
  if (!esObj(o.sesiones)) return { ok: false, errs: errs.concat(['Faltan las sesiones.']) };
  const claves = Object.keys(o.sesiones);
  if (claves.length > 5000) errs.push('Demasiadas sesiones (máximo 5000).');
  const out = datosVacios();
  for (const k of claves) {
    const s = o.sesiones[k];
    const p = 'Sesión «' + String(k).slice(0, 40) + '»';
    if (!esObj(s)) { errs.push(p + ': formato inválido.'); continue; }
    if (!esIso(s.fecha) || typeof s.dia !== 'string' || !DIA[s.dia] || !DIA[s.dia].ejercicios.length) {
      errs.push(p + ': fecha o día de rutina inválidos.'); continue;
    }
    if (k !== s.fecha + '|' + s.dia) { errs.push(p + ': la clave no coincide con fecha y día.'); continue; }
    if (!Number.isFinite(s.creada) || !Number.isFinite(s.actualizada) || s.creada < 0 || s.actualizada < 0) {
      errs.push(p + ': marcas de tiempo inválidas.'); continue;
    }
    const dia = DIA[s.dia];
    const ns = { fecha: s.fecha, dia: s.dia, series: {}, notas: {}, creada: s.creada, actualizada: s.actualizada };
    if (!esObj(s.series)) { errs.push(p + ': faltan las series.'); continue; }
    for (const sk of Object.keys(s.series)) {
      const m = /^([a-z0-9_]+)\|(\d{1,2})$/.exec(sk);
      const pe = m && dia.ejercicios.find((x) => x.id === m[1]);
      if (!pe || Number(m[2]) >= pe.series) { errs.push(p + ': la serie «' + sk.slice(0, 40) + '» no existe en la rutina.'); continue; }
      const v = s.series[sk];
      const kgOk = v && (v.kg === null || (Number.isFinite(v.kg) && v.kg >= 0 && v.kg <= 1000));
      const repsOk = v && (v.reps === null || (Number.isInteger(v.reps) && v.reps >= 0 && v.reps <= 999));
      if (!esObj(v) || typeof v.hecha !== 'boolean' || !kgOk || !repsOk) { errs.push(p + ': valores inválidos en «' + sk + '».'); continue; }
      ns.series[sk] = { hecha: v.hecha, kg: v.kg, reps: v.reps };
    }
    if (s.notas !== undefined) {
      if (!esObj(s.notas)) { errs.push(p + ': notas inválidas.'); continue; }
      for (const nk of Object.keys(s.notas)) {
        if (!dia.ejercicios.some((x) => x.id === nk) || typeof s.notas[nk] !== 'string' || s.notas[nk].length > 2000) {
          errs.push(p + ': nota inválida para «' + nk.slice(0, 40) + '».'); continue;
        }
        if (s.notas[nk]) ns.notas[nk] = s.notas[nk];
      }
    }
    out.sesiones[k] = ns;
  }
  out.ajustes = validarAjustes(o.ajustes, errs);
  return { ok: errs.length === 0, errs, datos: out };
}

/* ======================= Almacenamiento ======================= */
let guardarT = null;
function cargarAlmacen() {
  let raw = null;
  try { raw = localStorage.getItem(LS_KEY); } catch (e) { ALMACEN_OK = false; return; }
  if (!raw) return;
  try {
    const r = validarDatos(JSON.parse(raw));
    if (r.ok) { DATOS = r.datos; return; }
  } catch (e) { /* cae abajo */ }
  // Datos ilegibles: no se sobrescriben. Se conserva una copia aparte y se avisa.
  ALMACEN_CORRUPTO = true;
  try { localStorage.setItem(LS_KEY + '.corrupto.' + Date.now(), raw); } catch (e) { /* sin espacio */ }
}
function guardarYa() {
  clearTimeout(guardarT); guardarT = null;
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(DATOS));
    ALMACEN_OK = true;
    pedirPersistencia();
  } catch (e) { ALMACEN_OK = false; }
}
function guardarPronto() { clearTimeout(guardarT); guardarT = setTimeout(guardarYa, 250); }
function vaciarPendiente() { if (guardarT) guardarYa(); }
let PERSISTENTE = null;
let persistenciaPedida = false;
function pedirPersistencia() {
  if (persistenciaPedida || !navigator.storage || !navigator.storage.persist) return;
  persistenciaPedida = true;
  navigator.storage.persist().then((v) => { PERSISTENTE = v; }, () => {});
}

/* ======================= Cálculos de sesión y progreso ======================= */
const claveSes = (f, d) => f + '|' + d;
const ses = (f, d) => DATOS.sesiones[claveSes(f, d)] || null;
const ejDia = (d, id) => DIA[d].ejercicios.find((e) => e.id === id);
function asegurarSesion(f, d) {
  const k = claveSes(f, d);
  if (!DATOS.sesiones[k]) {
    const t = Date.now();
    DATOS.sesiones[k] = { fecha: f, dia: d, series: {}, notas: {}, creada: t, actualizada: t };
  }
  return DATOS.sesiones[k];
}
function limpiarSesion(f, d) {
  const k = claveSes(f, d);
  const s = DATOS.sesiones[k];
  if (!s) return;
  Object.keys(s.series).forEach((sk) => { const v = s.series[sk]; if (!v.hecha && v.kg === null && v.reps === null) delete s.series[sk]; });
  Object.keys(s.notas).forEach((nk) => { if (!s.notas[nk]) delete s.notas[nk]; });
  if (!Object.keys(s.series).length && !Object.keys(s.notas).length) delete DATOS.sesiones[k];
}
function hechasEj(s, pe) {
  let n = 0;
  if (!s) return 0;
  for (let i = 0; i < pe.series; i++) { const v = s.series[pe.id + '|' + i]; if (v && v.hecha) n++; }
  return n;
}
function conteoDia(f, d) {
  const dia = DIA[d]; const s = ses(f, d);
  let hechas = 0; let total = 0;
  dia.ejercicios.forEach((pe) => { total += pe.series; hechas += hechasEj(s, pe); });
  return { hechas, total };
}
/* Semana = lunes a domingo. Para cada día de la rutina cuenta la mejor sesión de esa semana
   (así repetir un día no pasa de las series previstas). */
function progresoSemana(inicio) {
  let hechas = 0; let total = 0;
  DIAS.forEach((id) => {
    if (!DIA[id].ejercicios.length) return;
    let mejor = 0; let prev = 0;
    for (let i = 0; i < 7; i++) {
      const c = conteoDia(sumarDias(inicio, i), id);
      prev = c.total;
      if (c.hechas > mejor) mejor = c.hechas;
    }
    total += prev; hechas += mejor;
  });
  return { hechas, total };
}
function primeraPendiente(f, d) {
  const s = ses(f, d);
  const pe = DIA[d].ejercicios.find((x) => hechasEj(s, x) < x.series);
  return pe ? pe.id : null;
}
function proximaRutina(f) {
  for (let i = 1; i <= 7; i++) {
    const g = sumarDias(f, i); const id = diaDe(g);
    if (DIA[id].ejercicios.length) return { fecha: g, dia: id, nombre: DIA[id].nombre };
  }
  return null;
}
const tienePrioridad = (dia) => dia.ejercicios.some((pe) => EJ[pe.id].prioridadGluteos);
const repsTxt = (pe) => (pe.repeticionesMin === pe.repeticionesMax ? String(pe.repeticionesMin) : pe.repeticionesMin + '–' + pe.repeticionesMax);
const descansoTxt = (seg) => { const m = Math.round(seg / 60); return m + '–' + (m + 1) + ' min'; };

/* ======================= Acciones sobre los datos ======================= */
function alternarEjercicio(f, d, ejId) {
  const pe = ejDia(d, ejId);
  const s = asegurarSesion(f, d);
  const antes = [];
  for (let i = 0; i < pe.series; i++) { const v = s.series[ejId + '|' + i]; antes[i] = v ? { hecha: v.hecha, kg: v.kg, reps: v.reps } : null; }
  const completar = hechasEj(s, pe) < pe.series;
  for (let i = 0; i < pe.series; i++) {
    const k = ejId + '|' + i;
    if (!s.series[k]) s.series[k] = { hecha: false, kg: null, reps: null };
    s.series[k].hecha = completar; // conserva kg y reps ya escritos; nunca inventa valores
  }
  s.actualizada = Date.now();
  limpiarSesion(f, d);
  guardarYa();
  return { completar, antes };
}
function restaurarEj(f, d, ejId, antes) {
  const pe = ejDia(d, ejId);
  const s = asegurarSesion(f, d);
  for (let i = 0; i < pe.series; i++) {
    const k = ejId + '|' + i;
    if (antes[i]) s.series[k] = { hecha: antes[i].hecha, kg: antes[i].kg, reps: antes[i].reps }; else delete s.series[k];
  }
  s.actualizada = Date.now();
  limpiarSesion(f, d);
  guardarYa();
}
function setSerie(f, d, ejId, i, campo, valor) {
  const s = asegurarSesion(f, d);
  const k = ejId + '|' + i;
  if (!s.series[k]) s.series[k] = { hecha: false, kg: null, reps: null };
  s.series[k][campo] = valor;
  s.actualizada = Date.now();
  limpiarSesion(f, d);
}
function parseKg(t) {
  t = t.trim().replace(',', '.');
  if (t === '') return { v: null };
  if (!/^\d{1,4}(\.\d{1,3})?$/.test(t)) return { err: 'El peso debe ser un número, por ejemplo 62.5' };
  const n = Number(t);
  if (n > 1000) return { err: 'El peso máximo es 1000 kg' };
  return { v: n };
}
function parseReps(t) {
  t = t.trim();
  if (t === '') return { v: null };
  if (!/^\d{1,3}$/.test(t)) return { err: 'Las repeticiones son un número entero, 0 o más' };
  return { v: Number(t) };
}
function previoEj(ejId, f, d) {
  let mejor = null;
  Object.keys(DATOS.sesiones).forEach((k) => {
    const s = DATOS.sesiones[k];
    if (s.fecha > f || (s.fecha === f && s.dia === d)) return;
    const filas = []; let hay = false;
    Object.keys(s.series).forEach((sk) => {
      const m = sk.split('|');
      if (m[0] !== ejId) return;
      const v = s.series[sk];
      if (v.kg !== null || v.reps !== null) { filas[Number(m[1])] = v; hay = true; }
    });
    if (hay && (!mejor || s.fecha > mejor.fecha || (s.fecha === mejor.fecha && s.actualizada > mejor.act))) {
      mejor = { fecha: s.fecha, dia: s.dia, filas, act: s.actualizada };
    }
  });
  return mejor;
}
function historialEj(ejId) {
  const out = [];
  Object.keys(DATOS.sesiones).forEach((k) => {
    const s = DATOS.sesiones[k]; const filas = [];
    Object.keys(s.series).forEach((sk) => {
      const m = sk.split('|');
      if (m[0] === ejId) filas[Number(m[1])] = s.series[sk];
    });
    if (filas.some(Boolean)) out.push({ fecha: s.fecha, dia: s.dia, filas });
  });
  out.sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0));
  return out;
}

/* ======================= Plantillas ======================= */
const ICO = {
  check: '<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" focusable="false"><path d="M5 12.5l4.5 4.5L19 7" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  checkS: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M5 12.5l4.5 4.5L19 7" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  x: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>',
  lupa: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M15.5 15.5L21 21M10.5 7.5v6M7.5 10.5h6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
  rayo: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M13 2L4 14h6l-1 8 9-12h-6z" fill="currentColor"/></svg>',
  aviso: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M12 3l10 18H2z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="M12 10v5M12 18v.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>'
};
const barra = (h, t, etq) =>
  '<div class="barra-prog" role="progressbar" aria-label="' + esc(etq) + '" aria-valuemin="0" aria-valuemax="' + t +
  '" aria-valuenow="' + h + '" aria-valuetext="' + h + ' de ' + t + ' series, ' + pct(h, t) + '%"><span style="width:' + pct(h, t) + '%"></span></div>';
const insigniaGluteos = () => '<span class="insignia">' + ICO.rayo + 'Prioridad glúteos</span>';
const hRutina = (f, d) => '#/rutina/' + f + '/' + d;
const hDetalle = (f, d, e) => '#/detalle/' + f + '/' + d + '/' + e;
const altImg = (e) => 'Ilustración de referencia de ' + e.nombre + '. Músculos: ' + e.musculos + '.';

function tiraSemana(ref) {
  const ini = inicioSemana(ref); const hoy = hoyIso();
  let li = '';
  for (let i = 0; i < 7; i++) {
    const f = sumarDias(ini, i); const id = DIAS[i]; const dia = DIA[id];
    const desc = !dia.ejercicios.length; const c = conteoDia(f, id); const sel = f === SEL.fecha;
    const etq = dia.nombre + ' ' + fechaCorta(f) + (f === hoy ? ', hoy' : '') + (desc ? ', descanso' : ', ' + c.hechas + ' de ' + c.total + ' series');
    li += '<li><button type="button" class="dia-chip" data-accion="elegir-fecha" data-fecha="' + f + '" data-foco="chip-' + f + '"' +
      (desc ? ' data-desc="1"' : '') + ' aria-pressed="' + sel + '" aria-label="' + esc(etq) + '">' +
      '<span class="dc-ab">' + ABREV[id] + '</span><span class="dc-num">' + Number(f.slice(8)) + '</span>' +
      '<span class="dc-bar"><span style="width:' + (desc ? 0 : pct(c.hechas, c.total)) + '%"></span></span>' +
      '<span class="dc-hoy">' + (f === hoy ? 'hoy' : '') + '</span></button></li>';
  }
  return '<ul class="tira" aria-label="Días de la semana">' + li + '</ul>';
}
function avisoAlmacen() {
  let h = '';
  if (!ALMACEN_OK) h += '<div class="card" role="alert"><h2>No se puede guardar en este navegador</h2><p>Tu avance se perderá al cerrar la app. Revisa que no estés en modo privado ni tengas el almacenamiento bloqueado.</p></div>';
  if (ALMACEN_CORRUPTO) h += '<div class="card" role="alert"><h2>Datos anteriores ilegibles</h2><p>No se pudieron leer los datos guardados. Se conservó una copia aparte y se empezó de cero.</p></div>';
  return h;
}

/* ======================= Vistas ======================= */
function vistaInicio() {
  const f = SEL.fecha; const id = SEL.dia; const dia = DIA[id]; const hoy = hoyIso();
  const descanso = !dia.ejercicios.length;
  const c = conteoDia(f, id); const ini = inicioSemana(f); const sem = progresoSemana(ini);
  let h = avisoAlmacen();
  h += '<div class="cab-pag"><p class="sobre">' + (f === hoy ? 'Hoy' : 'Día seleccionado') + '</p><h1>' + esc(fechaLarga(f)) + '</h1></div>';
  h += '<section class="card" aria-labelledby="t-dia">';
  if (descanso) {
    const prox = proximaRutina(f);
    h += '<h2 id="t-dia">Día de descanso</h2><p>No hay series previstas. Recuperarte también es parte del programa.</p>';
    if (prox) {
      h += '<p class="sub">Próxima rutina: ' + esc(prox.nombre) + ' ' + esc(fechaCorta(prox.fecha)) + ' · ' + esc(DIA[prox.dia].enfoque) + '</p>';
      h += '<button type="button" class="btn btn-pri btn-grande btn-bloque" data-accion="ver-prox">Ver rutina del ' + esc(prox.nombre.toLowerCase()) + '</button>';
    }
  } else {
    const completo = c.hechas === c.total;
    if (id !== diaDe(f)) h += '<p class="sobre">Rutina del ' + esc(dia.nombre.toLowerCase()) + ' en esta fecha</p>';
    h += '<h2 id="t-dia">' + esc(dia.enfoque) + '</h2>';
    if (tienePrioridad(dia)) h += '<p>' + insigniaGluteos() + '</p>';
    h += '<div class="prog-linea">' + barra(c.hechas, c.total, 'Progreso del día') + '<span class="prog-num">' + c.hechas + '/' + c.total + '</span></div>';
    h += '<p class="peq">' + pct(c.hechas, c.total) + '% del día (series completadas / series previstas)</p>';
    h += '<button type="button" class="btn btn-pri btn-grande btn-bloque" data-accion="continuar">' + (completo ? 'Revisar entrenamiento' : 'Continuar entrenamiento') + '</button>';
  }
  h += '</section>';
  h += '<section class="card" aria-labelledby="t-sem"><div class="semana-cab">' +
    '<button type="button" class="btn" data-accion="sem-prev" aria-label="Semana anterior">‹</button>' +
    '<h2 id="t-sem">Semana ' + esc(fechaCorta(ini)) + ' – ' + esc(fechaCorta(sumarDias(ini, 6))) + '</h2>' +
    '<button type="button" class="btn" data-accion="sem-next" aria-label="Semana siguiente">›</button></div>';
  h += '<div class="prog-linea"><span class="pct-grande" aria-label="' + pct(sem.hechas, sem.total) + ' por ciento de la semana">' + pct(sem.hechas, sem.total) + '%</span>' +
    '<div style="flex:1;min-width:0">' + barra(sem.hechas, sem.total, 'Progreso de la semana') + '<p class="peq" style="margin-top:6px">' + sem.hechas + ' de ' + sem.total + ' series previstas</p></div></div>';
  h += tiraSemana(f);
  h += '<div class="campo"><label for="f-fecha">Ir a otra fecha</label><input type="date" id="f-fecha" value="' + f + '"></div>';
  if (f !== hoy) h += '<button type="button" class="btn btn-bloque" data-accion="hoy">Volver a hoy</button>';
  h += '</section>';
  const nSes = Object.keys(DATOS.sesiones).length; const ur = DATOS.ajustes.ultimoRespaldo;
  if (nSes >= 3 && (!ur || Date.now() - ur > 30 * 86400000)) {
    h += '<p class="card peq">Tu historial vive solo en este dispositivo. <a href="#/ajustes">Haz una copia de seguridad</a>.</p>';
  }
  h += '<p class="peq">Adaptación híbrida, no es el programa Heavy Duty II original. El calentamiento va aparte y no cuenta en el progreso.</p>';
  return h;
}

function vistaRutina(r) {
  const f = r.fecha; const id = r.dia; const dia = DIA[id]; const hoy = hoyIso();
  const descanso = !dia.ejercicios.length; const s = ses(f, id);
  let h = avisoAlmacen();
  h += '<div class="cab-pag"><p class="sobre">' + (f === hoy ? 'Hoy · ' : '') + esc(dia.nombre) + ' ' + esc(fechaCorta(f)) + '</p><h1>' + esc(dia.enfoque) + '</h1></div>';
  h += tiraSemana(f);
  if (descanso) {
    const prox = proximaRutina(f);
    h += '<section class="card"><h2>Día de descanso</h2><p>No hay series previstas para este día.</p>' +
      (prox ? '<button type="button" class="btn btn-pri btn-bloque" data-accion="ver-prox">Ver rutina del ' + esc(prox.nombre.toLowerCase()) + '</button>' : '') + '</section>';
  } else {
    const c = conteoDia(f, id);
    if (tienePrioridad(dia)) h += '<p>' + insigniaGluteos() + '</p>';
    h += '<div class="prog-linea">' + barra(c.hechas, c.total, 'Progreso del día') + '<span class="prog-num">' + c.hechas + '/' + c.total + ' · ' + pct(c.hechas, c.total) + '%</span></div>';
    if (c.hechas === c.total) h += '<p class="dia-ok">' + ICO.checkS + ' Día completo</p>';
    h += '<ol class="lista-ej" aria-label="Ejercicios del día">';
    dia.ejercicios.forEach((pe) => {
      const e = EJ[pe.id]; const n = hechasEj(s, pe);
      const est = n === pe.series ? 'completo' : n > 0 ? 'parcial' : 'vacio';
      const etqChk = (est === 'completo' ? 'Desmarcar todas las series de ' : 'Marcar todas las series de ') + e.nombre + '. Llevas ' + n + ' de ' + pe.series;
      h += '<li class="ej' + (SEL.irA === pe.id ? ' resaltado' : '') + '" data-ej="' + pe.id + '">' +
        '<button type="button" class="miniatura" data-accion="ficha" data-ej="' + pe.id + '" data-foco="min-' + pe.id + '"><img src="' + esc(RUTAS.mini(pe.id)) + '" alt="Abrir ficha ampliada de ' + esc(e.nombre) + '" width="64" height="64" loading="lazy" decoding="async"></button>' +
        '<div class="ej-cuerpo"><a class="ej-nombre" href="' + hDetalle(f, id, pe.id) + '">' + esc(e.nombre) + '</a>' +
        '<p class="ej-meta">' + pe.series + ' series · ' + repsTxt(pe) + ' reps · RIR ' + esc(pe.rir) + (e.prioridadGluteos ? ' · <span class="tag-glut">glúteos</span>' : '') + '</p>' +
        '<div class="ej-prog">' + barra(n, pe.series, 'Series de ' + e.nombre) + '<span class="ej-cnt">' + n + '/' + pe.series + '</span></div></div>' +
        '<button type="button" class="chk" data-accion="alternar" data-ej="' + pe.id + '" data-estado="' + est + '" data-foco="chk-' + pe.id + '" aria-pressed="' + (est === 'completo') + '" aria-label="' + esc(etqChk) + '">' +
        (est === 'completo' ? ICO.check : est === 'parcial' ? n + '/' + pe.series : ICO.check.replace('stroke="currentColor"', 'stroke="currentColor" opacity=".45"')) + '</button></li>';
    });
    h += '</ol>';
    h += '<p class="peq">Toca el círculo para marcar o desmarcar todas las series. Para anotar peso y repeticiones, abre el ejercicio.</p>';
  }
  h += '<section class="card"><div class="campo"><label for="sel-rutina">Rutina para esta fecha</label><select id="sel-rutina">';
  DIAS.forEach((d) => { h += '<option value="' + d + '"' + (d === id ? ' selected' : '') + '>' + esc(DIA[d].nombre) + ' · ' + esc(DIA[d].enfoque) + '</option>'; });
  h += '</select></div><p class="peq">Úsalo para recuperar otra jornada en esta fecha. Cada fecha y rutina guarda su propio avance.</p></section>';
  return h;
}

function vistaDetalle(r) {
  const f = r.fecha; const id = r.dia; const ejId = r.ej; const dia = DIA[id];
  const pe = ejDia(id, ejId); const e = EJ[ejId]; const s = ses(f, id);
  const n = hechasEj(s, pe); const idx = dia.ejercicios.findIndex((x) => x.id === ejId);
  const prev = previoEj(ejId, f, id);
  const ant = dia.ejercicios[idx - 1]; const sig = dia.ejercicios[idx + 1];
  let h = avisoAlmacen();
  h += '<a class="volver" href="' + hRutina(f, id) + '">‹ Volver a ' + esc(dia.nombre) + ' ' + esc(fechaCorta(f)) + '</a>';
  h += '<div class="cab-pag"><h1>' + esc(e.nombre) + '</h1><p class="sub">' + esc(e.musculos) + '</p></div>';
  if (e.prioridadGluteos) h += '<p>' + insigniaGluteos() + '</p>';
  h += '<button type="button" class="img-grande" data-accion="ficha" data-ej="' + ejId + '" data-foco="img-grande"><img src="' + esc(RUTAS.web(ejId)) + '" alt="' + esc(altImg(e)) + '" decoding="async"><span class="lupa">' + ICO.lupa + 'Ampliar</span></button>';
  if (e.advertenciaImagen) h += '<p class="aviso-img" role="note"><b>Atención con la imagen.</b> ' + esc(e.advertenciaImagen) + '</p>';
  h += '<section class="card" aria-labelledby="t-dosis"><h2 id="t-dosis">Dosis de hoy</h2><div class="dosis"><span>' + pe.series + ' series</span><span>' + repsTxt(pe) + ' reps</span><span>RIR ' + esc(pe.rir) + '</span><span>Descanso ' + descansoTxt(pe.descansoSegundos) + '</span></div>' +
    '<p class="peq">RIR = repeticiones en reserva. Termina cada serie dejando ' + esc(pe.rir) + ' repeticiones; no hace falta llegar al fallo. El calentamiento va aparte.</p></section>';
  h += '<section class="card" aria-labelledby="t-reg"><h2 id="t-reg">Registro · ' + n + ' de ' + pe.series + ' series</h2>' +
    '<table class="reg"><caption class="vh">Registro de series de ' + esc(e.nombre) + '</caption><thead><tr><th scope="col">Serie</th><th scope="col">Peso (kg)</th><th scope="col">Reps</th><th scope="col">Hecha</th></tr></thead><tbody>';
  for (let i = 0; i < pe.series; i++) {
    const v = s && s.series[ejId + '|' + i]; const pv = prev && prev.filas[i];
    h += '<tr><td><span class="n-serie">' + (i + 1) + '</span></td>' +
      '<td><input class="in-num in-kg" type="text" inputmode="decimal" autocomplete="off" data-i="' + i + '" data-foco="kg-' + i + '" value="' + (v && v.kg !== null ? numTxt(v.kg) : '') + '" placeholder="' + (pv && pv.kg !== null ? numTxt(pv.kg) : '') + '" aria-label="Peso en kilogramos, serie ' + (i + 1) + '"></td>' +
      '<td><input class="in-num in-reps" type="text" inputmode="numeric" autocomplete="off" data-i="' + i + '" data-foco="reps-' + i + '" value="' + (v && v.reps !== null ? v.reps : '') + '" placeholder="' + (pv && pv.reps !== null ? pv.reps : '') + '" aria-label="Repeticiones, serie ' + (i + 1) + '"></td>' +
      '<td><input type="checkbox" class="chk-serie" data-i="' + i + '" data-foco="chk-' + i + '"' + (v && v.hecha ? ' checked' : '') + ' aria-label="Serie ' + (i + 1) + ' completada"></td></tr>';
  }
  h += '</tbody></table><p class="err" id="err-reg" role="alert"></p>';
  if (prev) {
    const txt = prev.filas.map((v, i) => v ? 'S' + (i + 1) + ' ' + (v.kg !== null ? numTxt(v.kg) + ' kg' : '— kg') + ' × ' + (v.reps !== null ? v.reps : '—') : '').filter(Boolean).join(' · ');
    h += '<p class="ant">Última vez (' + esc(fechaCorta(prev.fecha)) + '): ' + esc(txt) + '. Es solo una sugerencia: no se registra sola.</p>' +
      '<button type="button" class="btn btn-bloque" data-accion="copiar-prev">Copiar sugerencia a series vacías</button>';
  }
  h += '<button type="button" class="btn btn-pri btn-bloque btn-grande" data-accion="completar-ej" data-foco="completar">' +
    (n === pe.series ? 'Ejercicio completado · Desmarcar' : 'Marcar ejercicio completado') + '</button>';
  h += '<p class="peq">Puedes dejar peso y repeticiones vacíos. Usa 0 kg para peso corporal.</p></section>';
  h += '<section class="card" aria-labelledby="t-timer"><h2 id="t-timer">Descanso</h2>' + htmlTimer(f, id, ejId, pe) + '</section>';
  h += '<section class="card" aria-labelledby="t-tec"><h2 id="t-tec">Técnica</h2><p>' + esc(e.tecnica) + '</p><p class="peq">Las ilustraciones son referencias generadas: no validan tu técnica ni sustituyen a un instructor. Si dudas, consulta a un profesional.</p></section>';
  h += '<section class="card" aria-labelledby="t-nota"><h2 id="t-nota">Nota del ejercicio</h2><div class="campo"><label for="nota" class="vh">Nota</label><textarea id="nota" maxlength="2000" placeholder="Ajuste de máquina, sensaciones… (opcional)">' + esc(s && s.notas[ejId] ? s.notas[ejId] : '') + '</textarea></div></section>';
  h += '<nav class="prev-sig" aria-label="Ejercicios del día">' +
    (ant ? '<a href="' + hDetalle(f, id, ant.id) + '"><small>‹ Anterior</small>' + esc(EJ[ant.id].nombre) + '</a>' : '<span></span>') +
    (sig ? '<a href="' + hDetalle(f, id, sig.id) + '"><small>Siguiente ›</small>' + esc(EJ[sig.id].nombre) + '</a>' : '<span></span>') + '</nav>';
  return h;
}

function vistaHistorial() {
  const sesiones = Object.keys(DATOS.sesiones).map((k) => DATOS.sesiones[k]);
  sesiones.sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : b.actualizada - a.actualizada));
  let h = avisoAlmacen();
  h += '<div class="cab-pag"><h1>Historial</h1><p class="sub">Guardado solo en este dispositivo.</p></div>';
  h += '<div class="seg" role="group" aria-label="Vista del historial"><button type="button" data-accion="hist-modo" data-modo="sesiones" aria-pressed="' + (HIST.modo === 'sesiones') + '">Sesiones</button><button type="button" data-accion="hist-modo" data-modo="ejercicios" aria-pressed="' + (HIST.modo === 'ejercicios') + '">Ejercicios</button></div>';
  if (HIST.modo === 'sesiones') {
    if (!sesiones.length) return h + '<p class="vacio">Aún no hay sesiones. Marca una serie en la rutina y aparecerá aquí.</p>';
    const completas = sesiones.filter((s) => { const c = conteoDia(s.fecha, s.dia); return c.hechas === c.total; }).length;
    h += '<p class="sub">' + sesiones.length + ' sesiones · ' + completas + ' completas · ' + (sesiones.length - completas) + ' incompletas</p><ul class="hist-lista">';
    sesiones.forEach((s) => {
      const dia = DIA[s.dia]; const c = conteoDia(s.fecha, s.dia); const ok = c.hechas === c.total;
      h += '<li class="hist-item"><div class="fila"><div><h2>' + esc(fechaLarga(s.fecha)) + '</h2><p class="sub">' + esc(dia.nombre) + ' · ' + esc(dia.enfoque) + '</p></div>' +
        '<span class="etiqueta' + (ok ? ' etiqueta-ok' : '') + '">' + (ok ? ICO.checkS + 'Completa' : 'Incompleta') + '</span></div>' +
        '<div class="prog-linea">' + barra(c.hechas, c.total, 'Series de la sesión') + '<span class="prog-num">' + c.hechas + '/' + c.total + '</span></div>' +
        '<a class="abrir" href="' + hRutina(s.fecha, s.dia) + '">Abrir sesión ›</a></li>';
    });
    return h + '</ul>';
  }
  const ids = Object.keys(EJ).sort((a, b) => EJ[a].nombre.localeCompare(EJ[b].nombre, 'es'));
  if (!HIST.ej || !EJ[HIST.ej]) HIST.ej = ids[0];
  h += '<div class="campo"><label for="sel-ej">Ejercicio</label><select id="sel-ej">';
  ids.forEach((id) => { h += '<option value="' + id + '"' + (id === HIST.ej ? ' selected' : '') + '>' + esc(EJ[id].nombre) + '</option>'; });
  h += '</select></div>';
  const lista = historialEj(HIST.ej);
  const conDatos = lista.filter((en) => en.filas.some((v) => v && (v.kg !== null || v.reps !== null)));
  if (!lista.length) return h + '<p class="vacio">Todavía no hay registros de este ejercicio.</p>';
  let mejorC = null; let masR = null;
  conDatos.forEach((en) => en.filas.forEach((v) => {
    if (!v) return;
    if (v.kg !== null && v.kg > 0 && (!mejorC || v.kg > mejorC.kg || (v.kg === mejorC.kg && (v.reps || 0) > (mejorC.reps || 0)))) mejorC = { kg: v.kg, reps: v.reps, fecha: en.fecha };
    if (v.reps !== null && (!masR || v.reps > masR.reps || (v.reps === masR.reps && (v.kg || 0) > (masR.kg || 0)))) masR = { kg: v.kg, reps: v.reps, fecha: en.fecha };
  }));
  if (mejorC || masR) {
    h += '<div class="mejor"><div><span>Mejor carga</span><b>' + (mejorC ? numTxt(mejorC.kg) + ' kg' + (mejorC.reps !== null ? ' × ' + mejorC.reps : '') : '—') + '</b><span>' + (mejorC ? esc(fechaCorta(mejorC.fecha)) : 'sin cargas') + '</span></div>' +
      '<div><span>Más repeticiones</span><b>' + (masR ? masR.reps : '—') + '</b><span>' + (masR ? (masR.kg !== null && masR.kg > 0 ? numTxt(masR.kg) + ' kg · ' : '') + esc(fechaCorta(masR.fecha)) : '') + '</span></div></div>';
  }
  if (conDatos.length < 2) h += '<p class="peq">Con menos de dos sesiones con datos aún no hay comparación posible.</p>';
  h += '<ul class="hist-lista">';
  lista.forEach((en) => {
    const dia = DIA[en.dia];
    const txt = en.filas.map((v, i) => v ? 'S' + (i + 1) + ': ' + (v.kg !== null ? numTxt(v.kg) + ' kg' : '— kg') + ' × ' + (v.reps !== null ? v.reps : '—') + (v.hecha ? ' ✓' : '') : '').filter(Boolean).join('  ·  ');
    h += '<li class="hist-item"><div class="fila"><h2>' + esc(fechaLarga(en.fecha)) + '</h2><span class="etiqueta">' + esc(dia.nombre) + '</span></div><p class="series-txt">' + esc(txt) + '</p><a class="abrir" href="' + hDetalle(en.fecha, en.dia, HIST.ej) + '">Abrir ejercicio ›</a></li>';
  });
  return h + '</ul>';
}

function vistaAjustes() {
  const claveSel = claveSes(SEL.fecha, SEL.dia); const haySel = !!DATOS.sesiones[claveSel];
  const nSes = Object.keys(DATOS.sesiones).length; const ur = DATOS.ajustes.ultimoRespaldo;
  const standalone = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  let puedeCompartir = false;
  try { puedeCompartir = typeof navigator.canShare === 'function' && navigator.canShare({ files: [new File(['{}'], 'x.json', { type: 'application/json' })] }); } catch (e) { puedeCompartir = false; }
  const glut = RUTINA.dias.filter((d) => tienePrioridad(d));
  const glutSeries = glut.reduce((a, d) => a + d.ejercicios.filter((pe) => EJ[pe.id].prioridadGluteos).reduce((x, pe) => x + pe.series, 0), 0);
  let h = avisoAlmacen();
  h += '<div class="cab-pag"><h1>Ajustes</h1></div>';

  h += '<section class="card ajuste" aria-labelledby="a-off"><h2 id="a-off">Uso sin conexión</h2><p id="off-detalle">' + esc(textoOffDetalle()) + '</p>' +
    '<div class="fila-btn"><button type="button" class="btn" data-accion="verificar">Comprobar ahora</button>' +
    (OFF.estado === 'parcial' ? '<button type="button" class="btn btn-pri" data-accion="reparar">Reintentar descarga</button>' : '') +
    '<button type="button" class="btn" data-accion="buscar-act">Buscar actualización</button></div>' +
    '<p class="peq" id="msg-act" role="status"></p>' +
    (INSTALAR ? '<button type="button" class="btn btn-pri btn-bloque" data-accion="instalar">Instalar app</button>' : '') +
    '<p class="peq">' + (standalone ? 'Estás usando la app instalada.' : 'Aún la usas desde el navegador.') + ' Versión de la app: ' + esc(OFF.version || '—') + '</p></section>';

  h += '<section class="card ajuste" aria-labelledby="a-copia"><h2 id="a-copia">Copia de seguridad</h2>' +
    '<p>' + nSes + ' sesiones guardadas. Último respaldo: ' + (ur ? esc(new Date(ur).toLocaleDateString('es-MX')) : 'nunca') + '.</p>' +
    '<div class="fila-btn"><button type="button" class="btn btn-pri" data-accion="exportar">Exportar copia (JSON)</button>' +
    (puedeCompartir ? '<button type="button" class="btn" data-accion="compartir">Compartir copia…</button>' : '') + '</div>' +
    '<div class="campo"><label for="archivo-import">Importar copia</label><input type="file" id="archivo-import" accept="application/json,.json" class="in-num" style="text-align:left;padding:10px"></div>' +
    '<div id="msg-import" role="alert">' + (MSG_IMPORT ? '<p class="err">' + esc(MSG_IMPORT.titulo) + '</p>' + (MSG_IMPORT.lista || []).map((x) => '<p class="peq">• ' + esc(x) + '</p>').join('') : '') + '</div></section>';

  h += '<section class="card ajuste" aria-labelledby="a-zona"><h2 id="a-zona">Fecha y hora</h2><div class="campo"><label for="sel-zona">Zona horaria para «hoy»</label><select id="sel-zona">';
  ZONAS.forEach((z) => { h += '<option value="' + z[0] + '"' + (z[0] === DATOS.ajustes.zona ? ' selected' : '') + '>' + esc(z[1]) + '</option>'; });
  h += '</select></div><p class="peq">Hoy es ' + esc(fechaLarga(hoyIso())) + ' (' + hoyIso() + ').</p></section>';

  h += '<section class="card ajuste" aria-labelledby="a-desc"><h2 id="a-desc">Descanso</h2><label class="interruptor"><input type="checkbox" id="chk-sonido"' + (DATOS.ajustes.sonido ? ' checked' : '') + '> Sonido y vibración al terminar el descanso</label></section>';

  h += '<section class="card ajuste" aria-labelledby="a-borrar"><h2 id="a-borrar">Borrar datos</h2>' +
    '<button type="button" class="btn btn-bloque" data-accion="reiniciar-ses"' + (haySel ? '' : ' disabled') + '>Reiniciar sesión seleccionada</button>' +
    '<p class="peq">Sesión seleccionada: ' + esc(DIA[SEL.dia].nombre) + ' ' + esc(fechaCorta(SEL.fecha)) + (haySel ? '.' : ' (sin registros).') + ' No toca otras sesiones.</p>' +
    '<button type="button" class="btn btn-peligro btn-bloque" data-accion="borrar-todo"' + (nSes ? '' : ' disabled') + '>Borrar todo el historial</button></section>';

  h += '<section class="card ajuste" aria-labelledby="a-inst"><h2 id="a-inst">Instalar en el celular</h2>' +
    '<details class="ayuda"><summary>iPhone (Safari)</summary><div><ol class="lista-simple"><li>Abre la dirección de la app en Safari.</li><li>Toca Compartir.</li><li>Elige «Añadir a pantalla de inicio».</li><li>Ábrela desde el ícono nuevo.</li></ol></div></details>' +
    '<details class="ayuda"><summary>Android (Chrome o Edge)</summary><div><ol class="lista-simple"><li>Abre la dirección de la app.</li><li>Toca el menú ⋮.</li><li>Elige «Instalar aplicación» o «Añadir a pantalla de inicio».</li></ol></div></details>' +
    '<p class="peq">Necesita HTTPS (por ejemplo GitHub Pages o Netlify). Abrir el archivo suelto del teléfono no activa el modo sin conexión.</p></section>';

  h += '<section class="card ajuste" aria-labelledby="a-acerca"><h2 id="a-acerca">Acerca de</h2><ul class="lista-simple">' +
    '<li><b>' + esc(RUTINA.nombre) + '</b> · ' + esc(RUTINA.subtitulo) + '.</li>' +
    '<li>' + esc(RUTINA.nota) + '</li>' +
    '<li>Prioridad glúteos: ' + glut.map((d) => esc(d.nombre)).join(' y ') + '. Son ' + glutSeries + ' series entre ejercicios compuestos y abducción; no son series aisladas de glúteo.</li>' +
    '<li>Tus datos viven solo en este navegador o dispositivo. Borrar los datos del sitio, desinstalar la app o cambiar de teléfono puede eliminarlos: exporta una copia de vez en cuando. En iPhone, Safari puede borrar los datos de sitios que no abres en varios días; instalada en la pantalla de inicio es más segura.</li>' +
    '<li>Almacenamiento persistente: ' + (PERSISTENTE === true ? 'sí' : PERSISTENTE === false ? 'no garantizado' : 'sin confirmar') + '.</li>' +
    '<li>No es consejo médico ni sustituye la supervisión técnica de un profesional.</li></ul></section>';
  return h;
}

/* ======================= Temporizador de descanso ======================= */
const T = { ej: null, fecha: null, dia: null, total: 0, resta: 0, corre: false, fin: 0, id: null, listo: false };
let AUDIO = null;
const mmss = (s) => Math.floor(s / 60) + ':' + pad(s % 60);
function htmlTimer(f, d, ejId, pe) {
  const activo = T.ej === ejId && T.fecha === f && T.dia === d;
  const resta = activo ? T.resta : pe.descansoSegundos;
  const corre = activo && T.corre; const pausado = activo && !T.corre && T.resta < T.total && T.resta > 0;
  let otro = '';
  if (T.ej && !activo && (T.corre || T.resta > 0)) otro = '<p class="peq">Hay un descanso activo de otro ejercicio; iniciar este lo reemplaza.</p>';
  return '<div class="timer-cuenta' + (activo && T.listo ? ' fin' : '') + '" id="timer-tiempo" role="timer" aria-label="Tiempo de descanso">' + mmss(resta) + '</div>' +
    '<p class="peq" style="text-align:center">Recomendado: ' + descansoTxt(pe.descansoSegundos) + ' (empieza en ' + mmss(pe.descansoSegundos) + ')</p>' +
    '<div class="fila-btn"><button type="button" class="btn btn-pri" id="timer-boton" data-accion="timer-toggle">' + (corre ? 'Pausar' : pausado ? 'Reanudar' : 'Iniciar descanso') + '</button>' +
    '<button type="button" class="btn" data-accion="timer-reset">Reiniciar</button></div>' + otro +
    '<p class="peq" id="timer-fin" role="status">' + (activo && T.listo ? 'Descanso terminado.' : '') + '</p>';
}
function timerIniciar() {
  const r = parseRuta(); if (!r || r.v !== 'detalle') return;
  const pe = ejDia(r.dia, r.ej);
  const mismo = T.ej === r.ej && T.fecha === r.fecha && T.dia === r.dia;
  if (!mismo) { T.ej = r.ej; T.fecha = r.fecha; T.dia = r.dia; T.total = pe.descansoSegundos; T.resta = pe.descansoSegundos; T.listo = false; }
  if (T.resta <= 0) { T.resta = T.total; }
  T.listo = false; T.corre = true; T.fin = Date.now() + T.resta * 1000;
  clearInterval(T.id); T.id = setInterval(timerTick, 250);
  try { if (!AUDIO && (window.AudioContext || window.webkitAudioContext)) AUDIO = new (window.AudioContext || window.webkitAudioContext)(); if (AUDIO && AUDIO.resume) AUDIO.resume(); } catch (e) { /* sin audio */ }
  pintarTimer();
}
function timerPausar() { if (!T.corre) return; T.resta = Math.max(0, Math.ceil((T.fin - Date.now()) / 1000)); T.corre = false; clearInterval(T.id); pintarTimer(); }
function timerReiniciar() {
  clearInterval(T.id); T.corre = false; T.listo = false;
  const r = parseRuta();
  if (r && r.v === 'detalle' && T.ej === r.ej && T.fecha === r.fecha) T.resta = T.total; else { T.ej = null; T.resta = 0; }
  pintarTimer();
}
function timerTick() {
  if (!T.corre) return;
  T.resta = Math.max(0, Math.ceil((T.fin - Date.now()) / 1000));
  if (T.resta <= 0) {
    T.corre = false; T.listo = true; clearInterval(T.id);
    mostrarAviso('Descanso terminado: ' + (EJ[T.ej] ? EJ[T.ej].nombre : ''));
    avisarFin();
  }
  pintarTimer();
}
function avisarFin() {
  if (!DATOS.ajustes.sonido) return;
  try { if (navigator.vibrate) navigator.vibrate([250, 120, 250]); } catch (e) { /* sin vibración */ }
  try {
    if (!AUDIO) return;
    [0, 0.28, 0.56].forEach((t) => {
      const o = AUDIO.createOscillator(); const g = AUDIO.createGain();
      o.type = 'sine'; o.frequency.value = 880; g.gain.value = 0.18;
      o.connect(g); g.connect(AUDIO.destination);
      o.start(AUDIO.currentTime + t); o.stop(AUDIO.currentTime + t + 0.18);
    });
  } catch (e) { /* sin audio */ }
}
function pintarTimer() {
  const r = parseRuta();
  const enDetalle = r && r.v === 'detalle' && T.ej === r.ej && T.fecha === r.fecha && T.dia === r.dia;
  const t = $('#timer-tiempo');
  if (t) {
    const pe = r && r.v === 'detalle' ? ejDia(r.dia, r.ej) : null;
    t.textContent = mmss(enDetalle ? T.resta : (pe ? pe.descansoSegundos : 0));
    t.classList.toggle('fin', enDetalle && T.listo);
    const b = $('#timer-boton');
    if (b) b.textContent = enDetalle && T.corre ? 'Pausar' : (enDetalle && T.resta > 0 && T.resta < T.total ? 'Reanudar' : 'Iniciar descanso');
    const fin = $('#timer-fin'); if (fin) fin.textContent = enDetalle && T.listo ? 'Descanso terminado.' : '';
  }
  const p = $('#pildora');
  if (T.ej && (T.corre || (T.resta > 0 && T.resta < T.total)) && !enDetalle) {
    p.hidden = false;
    p.innerHTML = '<a href="' + hDetalle(T.fecha, T.dia, T.ej) + '" aria-label="Descanso ' + (T.corre ? 'en curso' : 'en pausa') + ', quedan ' + mmss(T.resta) + '. Volver a ' + esc(EJ[T.ej].nombre) + '">Descanso ' + mmss(T.resta) + (T.corre ? '' : ' · en pausa') + '</a>';
  } else { p.hidden = true; p.innerHTML = ''; }
}

/* ======================= Avisos y diálogos ======================= */
let avisoT = null; let AVISO_UNDO = null;
function mostrarAviso(msg, opc) {
  const c = $('#avisos'); clearTimeout(avisoT);
  AVISO_UNDO = opc && opc.deshacer ? opc.deshacer : null;
  c.innerHTML = '<div class="aviso"><span>' + esc(msg) + '</span>' + (AVISO_UNDO ? '<button type="button" class="btn-aviso" data-aviso="deshacer">Deshacer</button>' : '') + '</div>';
  avisoT = setTimeout(() => { c.innerHTML = ''; AVISO_UNDO = null; }, (opc && opc.ms) || 6000);
}
$('#avisos').addEventListener('click', (ev) => {
  if (!ev.target.closest('[data-aviso="deshacer"]')) return;
  const fn = AVISO_UNDO; $('#avisos').innerHTML = ''; AVISO_UNDO = null; clearTimeout(avisoT);
  if (fn) { fn(); renderMantener(); mostrarAviso('Cambio deshecho'); }
});

function dialogo(o) {
  return new Promise((resolve) => {
    const d = $('#dlg-confirmar');
    d.innerHTML = '<form method="dialog"><h2 id="dlg-t">' + esc(o.titulo) + '</h2><p>' + esc(o.texto) + '</p><div class="dlg-botones">' +
      o.botones.map((b) => '<button class="btn ' + (b.clase || '') + '" value="' + b.id + '"' + (b.foco ? ' autofocus' : '') + '>' + esc(b.texto) + '</button>').join('') + '</div></form>';
    d.setAttribute('aria-labelledby', 'dlg-t');
    d.returnValue = '';
    d.addEventListener('close', () => resolve(d.returnValue || null), { once: true });
    d.showModal();
  });
}
const confirmarSimple = (titulo, texto, ok, peligro) => dialogo({
  titulo, texto,
  botones: [{ id: 'cancelar', texto: 'Cancelar', foco: true }, { id: 'ok', texto: ok, clase: peligro ? 'btn-peligro' : 'btn-pri' }]
}).then((r) => r === 'ok');

/* ======================= Ficha a pantalla completa con zoom ======================= */
const Z = { s: 1, x: 0, y: 0, p: new Map(), d0: 0, s0: 1, mov: 0, tap: 0 };
function zAplicar() {
  const img = $('#zoom-img'); const vp = $('#zoom-vp');
  if (!img || !vp) return;
  const mx = Math.max(0, (img.offsetWidth * Z.s - vp.clientWidth) / 2);
  const my = Math.max(0, (img.offsetHeight * Z.s - vp.clientHeight) / 2);
  Z.x = clamp(Z.x, -mx, mx); Z.y = clamp(Z.y, -my, my);
  if (Z.s <= 1) { Z.x = 0; Z.y = 0; }
  img.style.transform = 'translate(' + Z.x + 'px,' + Z.y + 'px) scale(' + Z.s + ')';
  const b = $('[data-zoom="reset"]'); if (b) b.textContent = Math.round(Z.s * 100) + ' %';
}
function zZoom(factor) { Z.s = clamp(Z.s * factor, 1, 5); zAplicar(); }
function abrirFicha(ejId) {
  const e = EJ[ejId]; const d = $('#dlg-ficha'); const r = parseRuta();
  const enDetalle = r && r.v === 'detalle' && r.ej === ejId;
  const ctxDia = r && (r.v === 'rutina' || r.v === 'detalle') ? r : { fecha: SEL.fecha, dia: SEL.dia };
  const enRutina = DIA[ctxDia.dia] && DIA[ctxDia.dia].ejercicios.some((x) => x.id === ejId);
  d.innerHTML = '<div class="ficha-cab"><h2 id="ficha-titulo">' + esc(e.nombre) + '</h2><button type="button" class="ficha-cerrar" data-ficha="cerrar" aria-label="Cerrar ficha">' + ICO.x + 'Cerrar</button></div>' +
    '<div class="zoom-vp" id="zoom-vp"><img id="zoom-img" src="' + esc(RUTAS.web(ejId)) + '" alt="' + esc(altImg(e)) + ' La técnica escrita aparece debajo." draggable="false"></div>' +
    '<div class="zoom-ctrl"><button type="button" class="btn" data-zoom="menos" aria-label="Alejar">−</button><button type="button" class="btn" data-zoom="reset" aria-label="Restablecer zoom">100 %</button><button type="button" class="btn" data-zoom="mas" aria-label="Acercar">+</button></div>' +
    '<div class="ficha-texto"><p class="sobre">Músculos</p><p>' + esc(e.musculos) + '</p><p class="sobre">Técnica escrita</p><p>' + esc(e.tecnica) + '</p>' +
    (e.advertenciaImagen ? '<p class="aviso-img" role="note"><b>Atención con la imagen.</b> ' + esc(e.advertenciaImagen) + '</p>' : '') +
    '<p class="peq">Imagen generada como referencia: no valida tu técnica. Pellizca o toca dos veces para acercar.</p>' +
    (!enDetalle && enRutina ? '<a class="btn btn-pri btn-bloque" data-ficha="detalle" href="' + hDetalle(ctxDia.fecha, ctxDia.dia, ejId) + '">Abrir detalle y registro</a>' : '') + '</div>';
  d.setAttribute('aria-labelledby', 'ficha-titulo');
  Z.s = 1; Z.x = 0; Z.y = 0; Z.p.clear();
  const vp = $('#zoom-vp', d);
  vp.addEventListener('pointerdown', (ev) => {
    try { vp.setPointerCapture(ev.pointerId); } catch (err) { /* sin captura */ }
    Z.p.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (Z.p.size === 2) { const a = Array.from(Z.p.values()); Z.d0 = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y); Z.s0 = Z.s; }
    if (Z.p.size === 1) Z.mov = 0;
  });
  vp.addEventListener('pointermove', (ev) => {
    const p = Z.p.get(ev.pointerId); if (!p) return;
    const dx = ev.clientX - p.x; const dy = ev.clientY - p.y; p.x = ev.clientX; p.y = ev.clientY; Z.mov += Math.abs(dx) + Math.abs(dy);
    if (Z.p.size === 2) {
      const a = Array.from(Z.p.values()); const dist = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
      if (Z.d0 > 0) { Z.s = clamp(Z.s0 * dist / Z.d0, 1, 5); zAplicar(); }
    } else if (Z.s > 1) { Z.x += dx; Z.y += dy; zAplicar(); }
  });
  const fin = (ev) => {
    const estaba = Z.p.delete(ev.pointerId);
    if (estaba && Z.p.size === 0 && Z.mov < 8 && ev.type === 'pointerup') {
      const t = Date.now();
      if (t - Z.tap < 320) { Z.s = Z.s > 1 ? 1 : 2.5; Z.x = 0; Z.y = 0; zAplicar(); Z.tap = 0; } else Z.tap = t;
    }
  };
  vp.addEventListener('pointerup', fin); vp.addEventListener('pointercancel', fin);
  vp.addEventListener('wheel', (ev) => { ev.preventDefault(); zZoom(ev.deltaY < 0 ? 1.15 : 1 / 1.15); }, { passive: false });
  d.showModal();
  zAplicar();
}
$('#dlg-ficha').addEventListener('click', (ev) => {
  const d = ev.currentTarget; const z = ev.target.closest('[data-zoom]'); const f = ev.target.closest('[data-ficha]');
  if (z) { const a = z.dataset.zoom; if (a === 'mas') zZoom(1.4); else if (a === 'menos') zZoom(1 / 1.4); else { Z.s = 1; zAplicar(); } return; }
  if (f && f.dataset.ficha === 'cerrar') d.close();
  if (f && f.dataset.ficha === 'detalle') d.close();
});
$('#dlg-ficha').addEventListener('keydown', (ev) => {
  if (ev.key === '+' || ev.key === '=') zZoom(1.4); else if (ev.key === '-') zZoom(1 / 1.4); else if (ev.key === '0') { Z.s = 1; zAplicar(); }
});
$('#dlg-ficha').addEventListener('close', () => { const d = $('#dlg-ficha'); d.innerHTML = ''; d.removeAttribute('aria-labelledby'); Z.p.clear(); });

/* ======================= Sin conexión: service worker y estado real ======================= */
const OFF = { estado: 'verificando', ok: 0, total: 0, faltan: [], version: '', motivo: '' };
let REG = null; let INSTALAR = null; let REFRESCAR = false;
function textoChip() {
  const on = navigator.onLine;
  switch (OFF.estado) {
    case 'listo': return on ? 'Lista sin conexión ✓' : 'Sin red · lista ✓';
    case 'preparando': return 'Preparando sin conexión…';
    case 'parcial': return 'Sin conexión incompleta';
    case 'noSoportado': return 'Sin modo sin conexión';
    case 'error': return 'Sin conexión no lista';
    default: return 'Comprobando…';
  }
}
function textoOffDetalle() {
  const red = navigator.onLine ? 'Con conexión ahora.' : 'Sin conexión ahora.';
  switch (OFF.estado) {
    case 'listo': return 'Lista: ' + OFF.ok + ' de ' + OFF.total + ' archivos guardados en este dispositivo (HTML, estilos, código, rutina, iconos y las 27 imágenes). ' + red;
    case 'preparando': return 'Descargando los archivos para usarla sin internet. Espera a que diga «Lista». ' + red;
    case 'parcial': return 'Faltan ' + OFF.faltan.length + ' de ' + OFF.total + ' archivos (' + OFF.faltan.slice(0, 3).join(', ') + (OFF.faltan.length > 3 ? '…' : '') + '). Conéctate y pulsa «Reintentar descarga». ' + red;
    case 'noSoportado': return OFF.motivo + ' La app funciona, pero no se abrirá sin internet. ' + red;
    case 'error': return (OFF.motivo || 'No se pudo comprobar la caché.') + ' Abre la app una vez con internet y vuelve a comprobar. ' + red;
    default: return 'Comprobando el estado de la caché… ' + red;
  }
}
function actualizarChip() {
  const a = $('#estado-offline'); if (!a) return;
  a.dataset.estado = OFF.estado;
  $('#estado-texto').textContent = textoChip();
  a.setAttribute('aria-label', 'Estado sin conexión: ' + textoChip().replace('✓', 'lista') + '. Abrir ajustes.');
  const d = $('#off-detalle'); if (d) d.textContent = textoOffDetalle();
  // En Ajustes, el botón «Reintentar descarga» debe aparecer o desaparecer según el estado real.
  const r = parseRuta();
  if (r && r.v === 'ajustes' && !!$('[data-accion="reparar"]') !== (OFF.estado === 'parcial')) renderMantener();
}
function mensajeSW(sw, tipo, ms) {
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    const t = setTimeout(() => resolve(null), ms || 10000);
    ch.port1.onmessage = (e) => { clearTimeout(t); resolve(e.data); };
    try { sw.postMessage({ tipo }, [ch.port2]); } catch (err) { clearTimeout(t); resolve(null); }
  });
}
async function verificarOffline(tipo) {
  if (!('serviceWorker' in navigator)) { OFF.estado = 'noSoportado'; OFF.motivo = 'Este navegador no admite service workers.'; actualizarChip(); return; }
  if (!window.isSecureContext) { OFF.estado = 'noSoportado'; OFF.motivo = 'Necesita HTTPS (o localhost).'; actualizarChip(); return; }
  const reg = REG || (await navigator.serviceWorker.getRegistration());
  const sw = reg && reg.active;
  if (!sw) { OFF.estado = 'preparando'; actualizarChip(); return; }
  const r = await mensajeSW(sw, tipo || 'estado');
  if (!r) { OFF.estado = 'error'; OFF.motivo = 'El service worker no respondió.'; actualizarChip(); return; }
  OFF.version = r.version; OFF.ok = r.ok; OFF.total = r.total; OFF.faltan = r.faltan || [];
  OFF.estado = r.listo ? 'listo' : (r.ok > 0 ? 'parcial' : 'error');
  if (!r.listo && r.ok === 0) OFF.motivo = 'La caché está vacía.';
  actualizarChip();
}
function mostrarBannerActualizacion() {
  if ($('#banner-act')) return;
  const b = document.createElement('div');
  b.id = 'banner-act'; b.className = 'banner'; b.setAttribute('role', 'status');
  b.innerHTML = '<span>Hay una versión nueva de la app. Tu historial no se borra.</span><button type="button" class="btn btn-pri" data-accion="aplicar-act">Actualizar</button>';
  document.body.insertBefore(b, main);
}
async function iniciarSW() {
  if (!('serviceWorker' in navigator)) { verificarOffline(); return; }
  if (!window.isSecureContext) { verificarOffline(); return; }
  try {
    REG = await navigator.serviceWorker.register('sw.js', { scope: './', updateViaCache: 'none' });
  } catch (err) { OFF.estado = 'error'; OFF.motivo = 'No se pudo registrar el service worker.'; actualizarChip(); return; }
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (REFRESCAR) location.reload(); });
  const vigilar = (w) => w && w.addEventListener('statechange', () => {
    if (w.state === 'installed' && navigator.serviceWorker.controller) mostrarBannerActualizacion();
    if (w.state === 'activated') verificarOffline();
  });
  REG.addEventListener('updatefound', () => vigilar(REG.installing));
  if (REG.waiting && navigator.serviceWorker.controller) mostrarBannerActualizacion();
  vigilar(REG.installing);
  OFF.estado = 'preparando'; actualizarChip();
  await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(r, 30000))]);
  await verificarOffline();
}
window.addEventListener('online', () => { actualizarChip(); verificarOffline(); });
window.addEventListener('offline', actualizarChip);
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); INSTALAR = e; if (parseRuta() && parseRuta().v === 'ajustes') renderMantener(); });
window.addEventListener('appinstalled', () => { INSTALAR = null; });

/* ======================= Rutas y render ======================= */
function parseRuta() {
  const p = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const v = p[0] || 'inicio';
  if (v === 'inicio' || v === 'historial' || v === 'ajustes') return { v: v, n: p.length };
  if (v === 'rutina') {
    if (p.length === 1) return { v: v, n: 1, fecha: SEL.fecha, dia: SEL.dia };
    if (esIso(p[1]) && DIA[p[2]]) return { v: v, n: p.length, fecha: p[1], dia: p[2] };
    return null;
  }
  if (v === 'detalle') {
    if (esIso(p[1]) && DIA[p[2]] && DIA[p[2]].ejercicios.some((x) => x.id === p[3])) return { v: v, n: p.length, fecha: p[1], dia: p[2], ej: p[3] };
    return null;
  }
  return null;
}
function actualizarNav(r) {
  const activo = r.v === 'detalle' ? 'rutina' : r.v;
  $$('.nav a').forEach((a) => {
    if (a.dataset.nav === 'rutina') a.setAttribute('href', hRutina(SEL.fecha, SEL.dia));
    if (a.dataset.nav === activo) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
}
function render(opc) {
  const mantener = !!(opc && opc.mantener);
  const r = parseRuta();
  if (!r) { history.replaceState(null, '', '#/inicio'); return render(opc); }
  if (r.v === 'rutina' || r.v === 'detalle') {
    SEL.fecha = r.fecha; SEL.dia = r.dia; SEL.manual = SEL.manual || r.fecha !== hoyIso();
    if (r.v === 'rutina' && r.n === 1) history.replaceState(null, '', hRutina(r.fecha, r.dia));
  }
  const act = document.activeElement;
  const foco = mantener && act && act.getAttribute ? act.getAttribute('data-foco') : null;
  const y = window.scrollY;
  let html = '';
  if (r.v === 'inicio') html = vistaInicio();
  else if (r.v === 'rutina') html = vistaRutina(r);
  else if (r.v === 'detalle') html = vistaDetalle(r);
  else if (r.v === 'historial') html = vistaHistorial();
  else html = vistaAjustes();
  main.innerHTML = html;
  document.title = (r.v === 'detalle' ? EJ[r.ej].nombre : r.v === 'rutina' ? 'Rutina' : cap(r.v)) + ' · HD II';
  actualizarNav(r); actualizarChip(); pintarTimer();
  if (mantener) {
    window.scrollTo(0, y);
    if (foco) { const el = main.querySelector('[data-foco="' + foco + '"]'); if (el) el.focus({ preventScroll: true }); }
  } else {
    window.scrollTo(0, 0);
    const h1 = $('h1', main);
    if (h1) { h1.setAttribute('tabindex', '-1'); h1.focus({ preventScroll: true }); }
  }
  if (r.v === 'rutina' && SEL.irA) {
    const el = main.querySelector('[data-ej="' + SEL.irA + '"]');
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' });
    SEL.irA = null;
  }
}
const renderMantener = () => render({ mantener: true });
window.addEventListener('hashchange', () => render());

function fijarFecha(f) {
  if (!esIso(f)) return;
  SEL.fecha = f; SEL.dia = diaDe(f); SEL.manual = f !== hoyIso();
  const r = parseRuta();
  if (r && r.v === 'rutina') history.replaceState(null, '', hRutina(SEL.fecha, SEL.dia));
  renderMantener();
}

/* ======================= Exportar / importar ======================= */
function construirRespaldo() {
  return { app: 'HD2', tipo: 'respaldo', version: 1, exportado: new Date().toISOString(), rutina: { nombre: RUTINA.nombre, schemaVersion: RUTINA.schemaVersion }, datos: DATOS };
}
function archivoRespaldo() {
  const texto = JSON.stringify(construirRespaldo(), null, 2);
  return { texto, nombre: 'hd2-respaldo-' + hoyIso() + '.json' };
}
function exportar() {
  const a = archivoRespaldo();
  const blob = new Blob([a.texto], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement('a');
  enlace.href = url; enlace.download = a.nombre; enlace.style.display = 'none';
  document.body.appendChild(enlace); enlace.click(); enlace.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
  DATOS.ajustes.ultimoRespaldo = Date.now(); guardarYa();
  mostrarAviso('Copia exportada: ' + a.nombre);
  renderMantener();
}
async function compartir() {
  const a = archivoRespaldo();
  try {
    const file = new File([a.texto], a.nombre, { type: 'application/json' });
    await navigator.share({ files: [file], title: 'Copia de HD II' });
    DATOS.ajustes.ultimoRespaldo = Date.now(); guardarYa(); renderMantener();
  } catch (e) { if (e && e.name !== 'AbortError') mostrarAviso('No se pudo compartir. Usa «Exportar copia».'); }
}
async function importarArchivo(file) {
  MSG_IMPORT = null;
  const falla = (titulo, lista) => { MSG_IMPORT = { titulo, lista }; renderMantener(); };
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) return falla('El archivo es demasiado grande (máximo 5 MB). No se importó nada.');
  let obj;
  try { obj = JSON.parse(await file.text()); } catch (e) { return falla('El archivo no es un JSON válido. No se importó nada.'); }
  if (!esObj(obj) || obj.app !== 'HD2' || obj.tipo !== 'respaldo') return falla('Este archivo no es una copia de respaldo de HD II. No se importó nada.');
  if (obj.version !== 1) return falla('La copia usa una versión no compatible (' + String(obj.version).slice(0, 10) + '). No se importó nada.');
  const r = validarDatos(obj.datos);
  if (!r.ok) return falla('La copia tiene errores y no se importó (' + r.errs.length + ').', r.errs.slice(0, 5));
  const claves = Object.keys(r.datos.sesiones); const fechas = claves.map((k) => r.datos.sesiones[k].fecha).sort();
  const op = await dialogo({
    titulo: 'Importar copia',
    texto: 'La copia tiene ' + claves.length + ' sesiones' + (fechas.length ? ' (del ' + fechas[0] + ' al ' + fechas[fechas.length - 1] + ')' : '') + '. Tienes ' + Object.keys(DATOS.sesiones).length + ' sesiones en este dispositivo. «Combinar» conserva lo más reciente de cada sesión; «Reemplazar» deja solo lo de la copia.',
    botones: [{ id: 'cancelar', texto: 'Cancelar', foco: true }, { id: 'combinar', texto: 'Combinar', clase: 'btn-pri' }, { id: 'reemplazar', texto: 'Reemplazar todo', clase: 'btn-peligro' }]
  });
  if (op !== 'combinar' && op !== 'reemplazar') { renderMantener(); return; }
  if (op === 'reemplazar') DATOS.sesiones = r.datos.sesiones;
  else claves.forEach((k) => { const n = r.datos.sesiones[k]; const a = DATOS.sesiones[k]; if (!a || n.actualizada > a.actualizada) DATOS.sesiones[k] = n; });
  guardarYa(); renderMantener();
  mostrarAviso('Copia importada (' + claves.length + ' sesiones)');
}

/* ======================= Eventos ======================= */
main.addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-accion]');
  if (!b || !main.contains(b)) return;
  const a = b.dataset.accion; const r = parseRuta();
  switch (a) {
    case 'elegir-fecha': fijarFecha(b.dataset.fecha); break;
    case 'sem-prev': fijarFecha(sumarDias(SEL.fecha, -7)); break;
    case 'sem-next': fijarFecha(sumarDias(SEL.fecha, 7)); break;
    case 'hoy': SEL.manual = false; fijarFecha(hoyIso()); break;
    case 'continuar': SEL.irA = primeraPendiente(SEL.fecha, SEL.dia); location.hash = hRutina(SEL.fecha, SEL.dia); break;
    case 'ver-prox': { const p = proximaRutina(SEL.fecha); if (p) { SEL.fecha = p.fecha; SEL.dia = p.dia; SEL.manual = true; location.hash = hRutina(p.fecha, p.dia); } break; }
    case 'ficha': abrirFicha(b.dataset.ej); break;
    case 'alternar': case 'completar-ej': {
      const ejId = a === 'alternar' ? b.dataset.ej : r.ej;
      const res = alternarEjercicio(SEL.fecha, SEL.dia, ejId);
      renderMantener();
      mostrarAviso(EJ[ejId].nombre + (res.completar ? ': completado' : ': series desmarcadas'), { deshacer: () => restaurarEj(r.fecha, r.dia, ejId, res.antes) });
      break;
    }
    case 'copiar-prev': {
      const prev = previoEj(r.ej, r.fecha, r.dia); const pe = ejDia(r.dia, r.ej); const s = ses(r.fecha, r.dia); let n = 0;
      if (prev) for (let i = 0; i < pe.series; i++) {
        const v = s && s.series[r.ej + '|' + i]; const pv = prev.filas[i];
        if (pv && (!v || (v.kg === null && v.reps === null))) { setSerie(r.fecha, r.dia, r.ej, i, 'kg', pv.kg); setSerie(r.fecha, r.dia, r.ej, i, 'reps', pv.reps); n++; }
      }
      guardarYa(); renderMantener(); mostrarAviso(n ? 'Sugerencia copiada a ' + n + ' series (sin marcarlas)' : 'No había series vacías que rellenar');
      break;
    }
    case 'timer-toggle': if (T.corre && T.ej === r.ej && T.fecha === r.fecha) timerPausar(); else timerIniciar(); break;
    case 'timer-reset': timerReiniciar(); break;
    case 'hist-modo': HIST.modo = b.dataset.modo; renderMantener(); break;
    case 'exportar': exportar(); break;
    case 'compartir': compartir(); break;
    case 'verificar': await verificarOffline('estado'); $('#msg-act').textContent = 'Comprobado: ' + textoChip().replace('✓', '').trim() + '.'; break;
    case 'reparar': OFF.estado = 'preparando'; actualizarChip(); await verificarOffline('reparar'); renderMantener(); break;
    case 'buscar-act': {
      const msg = $('#msg-act');
      if (!REG) { msg.textContent = 'El modo sin conexión no está activo en este navegador.'; break; }
      msg.textContent = 'Buscando…';
      try { await REG.update(); } catch (e) { msg.textContent = 'No se pudo buscar (¿sin conexión?).'; break; }
      if (REG.waiting || REG.installing) { msg.textContent = 'Hay una versión nueva. Pulsa «Actualizar» en el aviso superior.'; if (REG.waiting) mostrarBannerActualizacion(); }
      else msg.textContent = 'Ya tienes la versión más reciente.';
      break;
    }
    case 'instalar': if (INSTALAR) { INSTALAR.prompt(); INSTALAR = null; renderMantener(); } break;
    case 'reiniciar-ses': {
      const ok = await confirmarSimple('Reiniciar sesión', 'Se borrarán los registros de ' + DIA[SEL.dia].nombre + ' ' + fechaCorta(SEL.fecha) + '. Las demás sesiones no se tocan.', 'Reiniciar sesión', true);
      if (ok) { delete DATOS.sesiones[claveSes(SEL.fecha, SEL.dia)]; guardarYa(); renderMantener(); mostrarAviso('Sesión reiniciada'); }
      break;
    }
    case 'borrar-todo': {
      const n = Object.keys(DATOS.sesiones).length;
      if (!(await confirmarSimple('¿Borrar todo el historial?', 'Se eliminarán las ' + n + ' sesiones guardadas en este dispositivo.', 'Continuar', true))) break;
      if (!(await confirmarSimple('Última confirmación', 'Esto no se puede deshacer. ¿Seguro que quieres borrar las ' + n + ' sesiones? Exporta una copia antes si dudas.', 'Sí, borrar todo', true))) break;
      DATOS.sesiones = {}; guardarYa(); renderMantener(); mostrarAviso('Historial borrado');
      break;
    }
    default: break;
  }
});
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-accion="aplicar-act"]'); if (!b) return;
  if (REG && REG.waiting) { REFRESCAR = true; REG.waiting.postMessage({ tipo: 'saltar' }); } else location.reload();
});

main.addEventListener('input', (ev) => {
  const t = ev.target; const r = parseRuta();
  if (!r || r.v !== 'detalle') return;
  if (t.classList.contains('in-kg') || t.classList.contains('in-reps')) {
    const kg = t.classList.contains('in-kg');
    const res = kg ? parseKg(t.value) : parseReps(t.value);
    const err = $('#err-reg');
    if (res.err) { t.setAttribute('aria-invalid', 'true'); if (err) err.textContent = res.err; return; }
    t.removeAttribute('aria-invalid'); if (err) err.textContent = '';
    setSerie(r.fecha, r.dia, r.ej, Number(t.dataset.i), kg ? 'kg' : 'reps', res.v);
    guardarPronto();
  } else if (t.id === 'nota') {
    const s = asegurarSesion(r.fecha, r.dia); s.notas[r.ej] = t.value; s.actualizada = Date.now();
    if (!t.value) limpiarSesion(r.fecha, r.dia);
    guardarPronto();
  }
});
main.addEventListener('focusout', vaciarPendiente);
main.addEventListener('change', async (ev) => {
  const t = ev.target; const r = parseRuta();
  vaciarPendiente();
  if (t.id === 'f-fecha') { if (esIso(t.value)) fijarFecha(t.value); return; }
  if (t.id === 'sel-rutina') {
    SEL.dia = t.value; SEL.manual = true;
    if (r && r.v === 'rutina') history.replaceState(null, '', hRutina(SEL.fecha, SEL.dia));
    renderMantener(); return;
  }
  if (t.id === 'sel-ej') { HIST.ej = t.value; renderMantener(); return; }
  if (t.id === 'sel-zona') {
    if (zonaValida(t.value)) { DATOS.ajustes.zona = t.value; guardarYa(); HOY = hoyIso(); if (!SEL.manual) { SEL.fecha = HOY; SEL.dia = diaDe(HOY); } renderMantener(); }
    return;
  }
  if (t.id === 'chk-sonido') { DATOS.ajustes.sonido = t.checked; guardarYa(); return; }
  if (t.id === 'archivo-import') { const f = t.files && t.files[0]; await importarArchivo(f); t.value = ''; return; }
  if (t.classList.contains('chk-serie') && r && r.v === 'detalle') {
    setSerie(r.fecha, r.dia, r.ej, Number(t.dataset.i), 'hecha', t.checked);
    guardarYa(); renderMantener();
  }
});
window.addEventListener('pagehide', vaciarPendiente);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { vaciarPendiente(); return; }
  timerTick(); cambioDeDia(); verificarOffline();
});
function cambioDeDia() {
  const h = hoyIso();
  if (h !== HOY) { HOY = h; if (!SEL.manual) { SEL.fecha = h; SEL.dia = diaDe(h); } renderMantener(); }
}
setInterval(() => { if (document.visibilityState === 'visible') cambioDeDia(); }, 60000);

/* ======================= Inicio ======================= */
async function aplicarPaleta() {
  try {
    const r = await fetch('paleta.json'); if (!r.ok) return;
    const p = await r.json();
    const mapa = { background: '--bg', surface: '--card', surfaceRaised: '--raised', border: '--border', primary: '--primary', accent: '--accent', text: '--text', muted: '--muted', onPrimary: '--on-primary', completed: '--done' };
    Object.keys(mapa).forEach((k) => { if (typeof p[k] === 'string' && /^#[0-9a-fA-F]{6}$/.test(p[k])) document.documentElement.style.setProperty(mapa[k], p[k]); });
  } catch (e) { /* se usan los valores de styles.css */ }
}
function errorCarga(msg) {
  main.innerHTML = '<div class="card" role="alert"><h1>No se pudo cargar la rutina</h1><p>' + esc(msg) + '</p><button type="button" class="btn btn-pri btn-bloque" onclick="location.reload()">Reintentar</button></div>';
}
async function iniciar() {
  try {
    const r = await fetch('rutina.json');
    if (!r.ok) throw new Error('rutina.json respondió ' + r.status);
    RUTINA = await r.json();
    if (!esObj(RUTINA.ejercicios) || !Array.isArray(RUTINA.dias)) throw new Error('rutina.json tiene un formato inesperado.');
    EJ = RUTINA.ejercicios; DIA = {};
    RUTINA.dias.forEach((d) => { DIA[d.id] = d; });
    DIAS.forEach((d) => { if (!DIA[d]) throw new Error('Falta el día «' + d + '» en rutina.json.'); });
    RUTINA.dias.forEach((d) => d.ejercicios.forEach((pe) => { if (!EJ[pe.id]) throw new Error('El ejercicio «' + pe.id + '» no está en el catálogo.'); }));
  } catch (e) { errorCarga(String(e && e.message ? e.message : e) + ' Si estás sin conexión, abre la app una vez con internet.'); return; }
  cargarAlmacen();
  aplicarPaleta();
  HOY = hoyIso(); SEL.fecha = HOY; SEL.dia = diaDe(HOY);
  render();
  // Si ya hay un service worker controlando la página, el estado de la caché se consulta de inmediato.
  if ('serviceWorker' in navigator && navigator.serviceWorker.controller) verificarOffline();
  if (document.readyState === 'complete') iniciarSW(); else window.addEventListener('load', iniciarSW);
}
iniciar();
})();
