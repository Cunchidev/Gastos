// Gastos · hecha por Cunchidev. Toda la aplicación; el marcado está en index.html.
// Dentro de otra web no arranca (lo decide tema.js).
if (window.ENMARCADA) throw new Error('Gastos no funciona dentro de otra página.');

// Categorías, ámbitos y reglas con los que empieza un fichero nuevo (de-serie.js).
const SEMILLA = window.DE_SERIE;
const CACHE = 'gastos-cuenta-v2';
const CACHE_V1 = 'gastos-cuenta-v1';
const MESES = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const SIN_DECIDIR = 'Sin decidir';
// Por si un fichero de datos viene de antes de que los ámbitos fueran editables.
const AMBITOS_INICIALES = [
  { id: 'autonomo', nombre: 'Autónomo', color: '#7c3aed' },
  { id: 'familiar', nombre: 'Familiar', color: '#db2777' },
];
const CLASES = { gasto: 'Gasto', ingreso: 'Ingreso', fuera: 'No cuenta' };
const POR_PAGINA = 200;
const PUEDE_FICHERO = 'showSaveFilePicker' in window;
// El sobrio es el de serie: es el único que no pone data-tema.
const TEMAS = ['sobrio', 'oscuro', 'aurora', 'gatitos'];
const temaActual = () => (TEMAS.includes(document.documentElement.dataset.tema) ? document.documentElement.dataset.tema : 'sobrio');
// Las patitas solo en el tema gatitos.
const pata = () => (temaActual() === 'gatitos' ? ' 🐾' : '');

// ================= Leer los CSV del banco =================
const num = (s) => parseFloat(String(s).replace(/\./g, '').replace(',', '.'));

// FNV-1a sobre la línea del banco: el mismo movimiento da siempre el mismo id, venga del CSV que venga.
function hash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

// Lo que identifica al comercio para "aplicar a todos los iguales".
function comercio(desc) {
  let s = desc.replace(/^CRV\*/, '');
  s = s.split('\\')[0];
  s = s.replace(/\s(CURVE\.COM|AMSTERDAM)\b.*$/, '');
  s = s.replace(/\*.*$/, '*');
  // Fuera fechas, números de tarjeta y referencias; los números cortos (GAME 368, 4600) se quedan.
  s = s.replace(/\b\d{5,}\b/g, '').replace(/\b(?=[A-Z0-9]*\d)[A-Z0-9]{7,}\b/g, '').replace(/\b\d\d:\d\d\b/g, '');
  s = s.replace(/,?\s*TRF\.PER.*$/, '');
  return s.replace(/\s+/g, ' ').trim() || desc.trim();
}

// Devuelve { movs, cortado } o lanza un error con un mensaje para la persona.
function leerCSV(texto) {
  const lineas = texto.replace(/^\uFEFF/, '').split(/\r?\n/);
  const cab = lineas.findIndex((l) => l.startsWith('F. VALOR'));
  // Si no es el CSV del banco tal cual, se prueba con el formato simple de la plantilla.
  if (cab < 0) return leerCSVSimple(lineas);
  const cortado = lineas.slice(0, cab).some((l) => /primeros\s+\d+\s+movimientos/i.test(l));
  // La primera línea del CSV es el IBAN de la cuenta: sirve para no mezclar cuentas entre perfiles.
  const iban = lineas.slice(0, cab).map((l) => l.split(';')[0].replace(/\s/g, '').toUpperCase()).find((l) => /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(l)) || '';
  const movs = [];
  for (const l of lineas.slice(cab + 1)) {
    if (!/^\d{4}-\d\d-\d\d;/.test(l)) continue;
    const r = l.split(';');
    if (r.length < 8) continue;
    movs.push({
      id: hash(r.slice(0, 8).join(';')), f: /^\d{4}-\d\d-\d\d$/.test(r[2]) ? r[2] : r[0].slice(0, 10), t: r[3], d: r[4].replace(/\s+/g, ' ').trim(),
      i: num(r[6]), s: num(r[7]), k: comercio(r[4]),
    });
  }
  const ultima = movs.reduce((max, m) => (m.f > max ? m.f : max), '');
  return { movs, cortado: cortado ? ultima : null, iban, saltadas: 0 };
}

// ----- Formato simple: Fecha; Concepto; Importe; Saldo (opcional) -----
const sinTildes = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
// Parte una línea respetando las comillas ("1,50" no se parte aunque la coma separe columnas).
function partirLinea(l, sep) {
  const r = []; let campo = '', comillas = false;
  for (let i = 0; i < l.length; i++) {
    const ch = l[i];
    if (comillas) {
      if (ch === '"' && l[i + 1] === '"') { campo += '"'; i++; }
      else if (ch === '"') comillas = false;
      else campo += ch;
    } else if (ch === '"') comillas = true;
    else if (ch === sep) { r.push(campo); campo = ''; }
    else campo += ch;
  }
  r.push(campo);
  return r.map((x) => x.trim());
}
// 19/11/2026, 19-11-26, 2026-11-19 → 2026-11-19. Lo que no sea una fecha da ''.
function fechaISO(s) {
  const valida = (a, mes, d) => {
    const f = new Date(Date.UTC(a, mes - 1, d));
    return f.getUTCMonth() === mes - 1 && f.getUTCDate() === d ? f.toISOString().slice(0, 10) : '';
  };
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return valida(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/);
  if (m) return valida(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  return '';
}
// -12,50 · -12.50 · 1.234,56 · 1,234.56 · 12,50 € · (12,50) → número. Lo que no lo sea, NaN.
function importe(s) {
  let t = String(s).replace(/[€\s ]|EUR/gi, '');
  let neg = false;
  if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
  if (/-$/.test(t)) { neg = true; t = t.slice(0, -1); }
  const coma = t.lastIndexOf(','), punto = t.lastIndexOf('.');
  if (coma >= 0 && punto >= 0) t = coma > punto ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  else if (coma >= 0) t = t.replace(/\./g, '').replace(',', '.');
  // Solo puntos: «1.234» es mil doscientos treinta y cuatro (miles); «12.50», doce con cincuenta.
  else if (/^[-+]?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  if (!/^[-+]?\d+(\.\d+)?$/.test(t)) return NaN;
  const n = parseFloat(t);
  return neg ? -Math.abs(n) : n;
}
function leerCSVSimple(lineas) {
  const ayuda = 'no es un CSV del banco ni de la plantilla. La primera fila tiene que tener los títulos Fecha, Concepto e Importe (en Ayuda puedes descargar la plantilla para ver cómo va)';
  if (!lineas.some((l) => l.trim())) throw new Error('el fichero está vacío');
  // La fila de títulos es la primera que tenga «fecha» e «importe».
  const iCab = lineas.findIndex((l) => /fecha/.test(sinTildes(l)) && /importe|cantidad/.test(sinTildes(l)));
  if (iCab < 0) throw new Error(ayuda);
  const cabecera = lineas[iCab];
  const sep = [';', '\t', ','].map((c) => [c, cabecera.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const titulos = partirLinea(cabecera, sep).map(sinTildes);
  const col = (...nombres) => titulos.findIndex((t) => nombres.some((n) => t.startsWith(n)));
  const cF = col('fecha'), cC = col('concepto', 'descripcion'), cI = col('importe', 'cantidad'), cS = col('saldo');
  if (cF < 0 || cC < 0 || cI < 0) throw new Error(ayuda);
  const movs = []; const vistas = new Map(); let saltadas = 0;
  for (const l of lineas.slice(iCab + 1)) {
    if (!l.trim() || !l.replace(new RegExp(sep === '\t' ? '\t' : '\\' + sep, 'g'), '').trim()) continue;
    const r = partirLinea(l, sep);
    const f = fechaISO(r[cF] || ''), i = importe(r[cI] || ''), d = (r[cC] || '').replace(/\s+/g, ' ').trim();
    if (!f || Number.isNaN(i) || !d) { saltadas++; continue; }
    const s = cS >= 0 && r[cS] ? importe(r[cS]) : NaN;
    // Dos cafés iguales el mismo día son dos movimientos: el número de repetición entra en el id,
    // así al volver a subir el mismo periodo se reconocen los dos y no se duplican.
    const clave = [f, d, i.toFixed(2)].join('|');
    const n = (vistas.get(clave) || 0) + 1; vistas.set(clave, n);
    movs.push({ id: hash('simple|' + clave + '|' + n), f, t: '', d, i, s: Number.isNaN(s) ? null : s, k: comercio(d.toUpperCase()) });
  }
  if (!movs.length) throw new Error(saltadas ? `ninguna fila tiene fecha, concepto e importe válidos (${saltadas} revisadas)` : 'no tiene movimientos debajo de los títulos');
  return { movs, cortado: null, iban: '', saltadas };
}
// Solo los últimos números, que es como se reconoce una cuenta sin enseñarla entera.
const finCuenta = (iban) => (iban ? '…' + iban.slice(-4) : '');

// Mete los movimientos que no estén ya. Devuelve los nuevos.
function anadirMovs(s, movs) {
  const ids = new Set([...s.movimientos.map((m) => m.id), ...(s.borrados || [])]);
  const nuevos = [];
  for (const m of movs) {
    if (ids.has(m.id)) continue;
    ids.add(m.id);
    // n: orden de llegada, para que los del mismo día salgan como en el banco.
    const nm = { ...m, n: s.contador++ };
    s.movimientos.push(nm); nuevos.push(nm);
  }
  s.movimientos.sort((a, b) => (a.f < b.f ? 1 : a.f > b.f ? -1 : b.n - a.n));
  return nuevos;
}

// ================= Estado =================
// El fichero de datos es un «libro» con uno o varios perfiles (una cuenta del banco cada uno):
//   { tipo, version: 4, actualizado, activo, perfiles: [perfil] }
// y cada perfil lleva todo lo suyo: movimientos, ámbitos, categorías, reglas y asig.
// asig[id] = { c: categoría, a: ámbito, m: 1 si se cambió a mano }
// `estado` es siempre el perfil abierto, así el resto de la página no sabe de perfiles.
const PRIMER_PERFIL = 'Mi cuenta';
function perfilVacio(nombre, desde) {
  const base = desde || SEMILLA;
  const p = {
    id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), nombre, cuenta: '',
    version: 2, contador: 0, movimientos: [], borrados: [],
    ambitos: structuredClone(base.ambitos || AMBITOS_INICIALES),
    categorias: structuredClone(base.categorias), reglas: structuredClone(base.reglas), asig: {}, ultimaSubida: [],
  };
  migrarReglas(p);
  return p;
}
// La página no trae movimientos: se empieza vacío y se llena subiendo CSV.
const estadoInicial = () => perfilVacio(PRIMER_PERFIL);
// Los ficheros de antes de los perfiles no guardaban la cuenta; se apunta con el próximo CSV.
const cuentaSemilla = () => '';
const libroDe = (perfiles, actualizado = 0) =>
  ({ tipo: 'gastos-cuenta', version: 4, actualizado, activo: perfiles[0].id, perfiles });
const libroInicial = () => libroDe([estadoInicial()]);

// Ámbito de una regla: '=' es «el de la categoría», así al cambiar el ámbito por defecto de
// una categoría las reglas lo siguen. Las reglas que ya ponían el mismo que su categoría
// pasan a '=' (hoy dan lo mismo); las que ponían otro distinto lo conservan.
const AMB_CATEGORIA = '=';
function migrarReglas(s) {
  if (s.version >= 3) return;
  const cats = new Map(s.categorias.map((c) => [c.id, c]));
  for (const r of s.reglas) {
    const c = cats.get(r.categoria);
    if (c && (r.ambito || '') === (c.ambito || '')) r.ambito = AMB_CATEGORIA;
  }
  s.version = 3;
}

const perfilValido = (p) => p && Array.isArray(p.categorias) && Array.isArray(p.reglas) && p.asig && typeof p.asig === 'object';
function valido(s) {
  if (!s || s.tipo !== 'gastos-cuenta') return false;
  return Array.isArray(s.perfiles) ? s.perfiles.length > 0 && s.perfiles.every(perfilValido) : perfilValido(s);
}

// Copia de la primera versión (sin movimientos dentro): se le ponen los de la semilla.
function desdeV1(v1) {
  const s = estadoInicial();
  s.categorias = v1.categorias; s.reglas = v1.reglas; s.asig = v1.asig;
  s.version = 2; migrarReglas(s);
  aplicarReglas(s, s.movimientos.filter((m) => !(m.id in s.asig)), true);
  return s;
}

function normalizar(s) {
  if (!Array.isArray(s.movimientos)) return desdeV1(s);
  s.ultimaSubida = s.ultimaSubida || [];
  if (!Array.isArray(s.ambitos)) s.ambitos = structuredClone(AMBITOS_INICIALES);
  s.contador = s.contador || s.movimientos.length;
  migrarReglas(s);
  return limpiarPerfil(s);
}

// Un fichero de datos o una copia pueden venir de cualquiera: antes de usarlos, cada valor
// tiene que ser del tipo que se espera. Así nada de lo que traen puede acabar como código en
// la página, aunque el fichero esté preparado a propósito. Lo que no encaja se descarta.
const texto = (v, max = 300) => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, max);
const COLOR = /^#[0-9a-fA-F]{6}$/;
const color = (v) => (COLOR.test(v) ? v : '#94a3b8');
const ID = /^[\w-]{1,60}$/;
function limpiarPerfil(p) {
  p.id = ID.test(p.id) ? p.id : 'p' + Math.random().toString(36).slice(2, 9);
  p.nombre = texto(p.nombre, 80); p.cuenta = /^[A-Z0-9]{0,34}$/.test(p.cuenta) ? p.cuenta : '';
  p.version = +p.version || 3; p.contador = Number.isFinite(+p.contador) ? +p.contador : 0;
  p.movimientos = p.movimientos.filter((m) => m && ID.test(m.id) && /^\d{4}-\d\d-\d\d$/.test(m.f) && Number.isFinite(+m.i))
    .map((m) => ({ id: m.id, f: m.f, t: texto(m.t), d: texto(m.d, 500), i: +m.i,
      s: m.s == null || !Number.isFinite(+m.s) ? null : +m.s, k: texto(m.k, 500), n: Number.isFinite(+m.n) ? +m.n : 0,
      ...(m.mano ? { mano: 1 } : {}) }));
  // Ids de movimientos del banco que se borraron: no vuelven a entrar al subir otra vez el CSV.
  p.borrados = (Array.isArray(p.borrados) ? p.borrados : []).filter((id) => ID.test(id));
  p.ambitos = (Array.isArray(p.ambitos) ? p.ambitos : []).filter((a) => a && ID.test(a.id))
    .map((a) => ({ id: a.id, nombre: texto(a.nombre, 80), color: color(a.color) }));
  const ambs = new Set(p.ambitos.map((a) => a.id));
  p.categorias = p.categorias.filter((c) => c && ID.test(c.id))
    .map((c) => ({ id: c.id, nombre: texto(c.nombre, 80), color: color(c.color), ambito: ambs.has(c.ambito) ? c.ambito : '', clase: c.clase in CLASES ? c.clase : 'gasto' }));
  p.reglas = p.reglas.filter((r) => r && typeof r.texto === 'string')
    .map((r) => ({ texto: texto(r.texto, 120), categoria: texto(r.categoria, 60), ambito: r.ambito === AMB_CATEGORIA || ambs.has(r.ambito) ? r.ambito : '',
      signo: ['', '-', '+'].includes(r.signo) ? r.signo : '', campo: r.campo === 't' ? 't' : 'c' }));
  const asig = {};
  for (const [id, a] of Object.entries(p.asig || {})) {
    if (!ID.test(id) || !a || typeof a !== 'object') continue;
    asig[id] = { c: texto(a.c, 60), a: texto(a.a, 60), ...(a.m ? { m: 1 } : {}) };
  }
  p.asig = asig;
  p.ultimaSubida = (Array.isArray(p.ultimaSubida) ? p.ultimaSubida : []).filter((id) => ID.test(id));
  return p;
}

// Acepta el libro de ahora o un fichero de antes de los perfiles, que pasa a ser el primer perfil
// con todo lo que tenía.
function normalizarLibro(s) {
  if (!Array.isArray(s.perfiles)) {
    const p = normalizar(s);
    const actualizado = s.actualizado || 0;
    delete p.tipo; delete p.actualizado;
    p.id = p.id || 'p1'; p.nombre = p.nombre || PRIMER_PERFIL;
    if (p.cuenta === undefined) p.cuenta = cuentaSemilla();
    return libroDe([p], actualizado);
  }
  s.perfiles = s.perfiles.map((p) => {
    p = normalizar(p);
    p.nombre = p.nombre || PRIMER_PERFIL; p.cuenta = p.cuenta || '';
    return p;
  });
  if (!s.perfiles.some((p) => p.id === s.activo)) s.activo = s.perfiles[0].id;
  s.version = 4; s.actualizado = Number.isFinite(+s.actualizado) ? +s.actualizado : 0;
  s.tema = TEMAS.includes(s.tema) ? s.tema : s.tema ? 'sobrio' : undefined;
  return s;
}

function leerCache() {
  try {
    const s = JSON.parse(localStorage.getItem(CACHE));
    if (valido(s)) return normalizarLibro(s);
  } catch (e) { /* nada guardado o el navegador no deja */ }
  try {
    const v1 = JSON.parse(localStorage.getItem(CACHE_V1));
    if (v1 && v1.categorias && v1.reglas && v1.asig) return normalizarLibro(desdeV1({ tipo: 'gastos-cuenta', ...v1 }));
  } catch (e) { /* idem */ }
  return null;
}

let libro = leerCache() || libroInicial();
const perfilActivo = () => libro.perfiles.find((p) => p.id === libro.activo) || libro.perfiles[0];
let estado = perfilActivo();
let MOVS, PORID, NUEVOS;
function indexar() {
  MOVS = estado.movimientos;
  PORID = new Map(MOVS.map((m) => [m.id, m]));
  NUEVOS = new Set(estado.ultimaSubida);
}
indexar();

function reglaQueCasa(s, m) {
  for (let i = 0; i < s.reglas.length; i++) {
    const r = s.reglas[i];
    if (!r.texto) continue;
    if (r.signo === '-' && m.i >= 0) continue;
    if (r.signo === '+' && m.i < 0) continue;
    const donde = (r.campo === 't' ? m.t : m.d).toUpperCase();
    if (donde.includes(r.texto.toUpperCase())) return i;
  }
  return -1;
}
function ambitoDeRegla(r, cat) {
  return r.ambito === AMB_CATEGORIA ? (cat?.ambito || '') : (r.ambito || '');
}
function aplicarReglas(s, movs, todo) {
  const cats = new Map(s.categorias.map((c) => [c.id, c]));
  for (const m of movs) {
    const prev = s.asig[m.id];
    if (!todo && prev && prev.m) continue;
    const i = reglaQueCasa(s, m);
    const r = i >= 0 ? s.reglas[i] : null;
    if (r && cats.has(r.categoria)) s.asig[m.id] = { c: r.categoria, a: ambitoDeRegla(r, cats.get(r.categoria)) };
    else delete s.asig[m.id];
  }
}

const asig = (m) => estado.asig[m.id] || { c: '', a: '' };
const catPorId = () => new Map(estado.categorias.map((c) => [c.id, c]));
// Los ámbitos de la persona más «Sin decidir» (id ''), que siempre está y va el último.
const listaAmbitos = () => [...estado.ambitos, { id: '', nombre: SIN_DECIDIR, color: '#cbd5e1' }];
const nombreAmbito = (id) => (id && estado.ambitos.find((a) => a.id === id)?.nombre) || SIN_DECIDIR;

// ================= Guardar: fichero de datos + caché del navegador =================
// El fichero (File System Access, solo Chrome/Edge) es lo que manda. El localStorage es
// una caché por si se abre sin fichero; nunca la única copia si se puede evitar.
let ficheroHandle = null;   // FileSystemFileHandle
let ficheroListo = false;   // con permiso de escritura
let ultimoError = '';
let pendiente = null;
let escribiendo = Promise.resolve();
let horaGuardado = null;
let cambiosSinFichero = false;

const idb = () => new Promise((ok, mal) => {
  const r = indexedDB.open('gastos-cuenta', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error);
});
async function idbGet(k) {
  try { const db = await idb(); return await new Promise((ok) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => ok(q.result); q.onerror = () => ok(null); }); }
  catch (e) { return null; }
}
async function idbSet(k, v) {
  try { const db = await idb(); await new Promise((ok) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = ok; t.onerror = ok; }); }
  catch (e) { /* sin IndexedDB: tocará elegir el fichero cada vez */ }
}

function guardar() {
  libro.actualizado = Date.now();
  if (!ficheroListo) cambiosSinFichero = true;
  clearTimeout(pendiente);
  pendiente = setTimeout(guardarYa, 300);
}
function guardarYa() {
  pendiente = null;
  const json = JSON.stringify(libro);
  try { localStorage.setItem(CACHE, json); } catch (e) { /* la caché es opcional */ }
  if (ficheroListo) escribirFichero(json);
  pintarEstadoGuardado();
}
// Con el fichero en OneDrive o Drive se puede trabajar desde el ordenador y desde el móvil.
// Antes de escribir se mira si el fichero ha cambiado desde la última vez que se leyó o
// escribió aquí: si es así, no se pisa sin preguntar.
let ficheroModificado = 0;   // lastModified del fichero tal como lo dejamos/leímos aquí
let ultimoEscrito = 0;       // libro.actualizado de lo último que escribimos
let conflicto = false;
async function cambiadoFuera() {
  if (!ficheroModificado) return false;
  const f = await ficheroHandle.getFile();
  if (f.lastModified === ficheroModificado) return false;
  // La sincronización puede tocar la fecha sin cambiar nada: se mira el contenido.
  try {
    const s = JSON.parse(await f.text());
    if ((s.actualizado || 0) === ultimoEscrito) { ficheroModificado = f.lastModified; return false; }
  } catch (e) { /* ilegible: mejor preguntar */ }
  return true;
}
function escribirFichero(json, { forzar = false } = {}) {
  escribiendo = escribiendo.then(async () => {
    try {
      if (!forzar && (conflicto || await cambiadoFuera())) { conflicto = true; avisarConflicto(); pintarEstadoGuardado(); return; }
      const w = await ficheroHandle.createWritable();
      await w.write(json); await w.close();
      ficheroModificado = (await ficheroHandle.getFile()).lastModified;
      ultimoEscrito = JSON.parse(json).actualizado || 0;
      horaGuardado = new Date(); ultimoError = ''; cambiosSinFichero = false; conflicto = false;
    } catch (e) {
      ficheroListo = false;
      ultimoError = 'No se pudo escribir en el fichero (' + (e.message || e.name) + ').';
    }
    pintarEstadoGuardado();
  });
  return escribiendo;
}

async function conectarFichero(handle, { leer }) {
  const opts = { mode: 'readwrite' };
  let permiso = await handle.queryPermission(opts);
  if (permiso !== 'granted') permiso = await handle.requestPermission(opts);
  if (permiso !== 'granted') throw new Error('No has dado permiso para modificar el fichero.');
  ficheroModificado = 0; conflicto = false;
  if (leer) {
    const fich = await handle.getFile();
    const texto = await fich.text();
    ficheroModificado = fich.lastModified;
    let s = null;
    if (texto.trim()) {
      try { s = JSON.parse(texto); } catch (e) { throw new Error('El fichero «' + handle.name + '» no es un fichero de datos de esta página.'); }
      if (!valido(s)) throw new Error('El fichero «' + handle.name + '» no es un fichero de datos de esta página.');
      s = normalizarLibro(s);
      // Si en este navegador hay trabajo más nuevo que el del fichero (se trabajó sin él
      // conectado, hoy o en otra sesión), que decida ella.
      if (libro.actualizado > (s.actualizado || 0) &&
          confirm('En este navegador hay cambios más recientes que los del fichero «' + handle.name + '».\n\nAceptar: quedarse con los de este navegador (y guardarlos en el fichero).\nCancelar: usar los del fichero.')) {
        s = libro;
      }
      libro = s; estado = perfilActivo();
      libro.tema = libro.tema || temaActual(); ponerTema(libro.tema);
    }
  }
  pintarPerfiles();
  ficheroHandle = handle; ficheroListo = true;
  await idbSet('fichero', handle);
  indexar();
  await escribirFichero(JSON.stringify(libro));
  try { localStorage.setItem(CACHE, JSON.stringify(libro)); } catch (e) { /* opcional */ }
  $('avisoFichero').classList.add('oculto');
  repintarTodo();
}

async function crearFichero() {
  if (!PUEDE_FICHERO) { alert('Este navegador no puede guardar en un fichero. Abre la página con Google Chrome o Microsoft Edge.'); return; }
  try {
    const h = await showSaveFilePicker({ suggestedName: 'gastos-datos.json', types: [{ description: 'Datos de gastos', accept: { 'application/json': ['.json'] } }] });
    await conectarFichero(h, { leer: false });
    alert('Listo. A partir de ahora todo se guarda solo en «' + h.name + '». No borres ni muevas ese fichero.');
  } catch (e) { if (e.name !== 'AbortError') alert(e.message); }
}
async function abrirFichero() {
  if (!PUEDE_FICHERO) { alert('Este navegador no puede abrir el fichero de datos. Abre la página con Google Chrome o Microsoft Edge.'); return; }
  try {
    const [h] = await showOpenFilePicker({ types: [{ description: 'Datos de gastos', accept: { 'application/json': ['.json'] } }] });
    await conectarFichero(h, { leer: true });
  } catch (e) { if (e.name !== 'AbortError') alert(e.message); }
}

// Lee otra vez el fichero y se queda con lo que hay en él.
async function recargarFichero() {
  const fich = await ficheroHandle.getFile();
  const s = JSON.parse(await fich.text());
  if (!valido(s)) throw new Error('El fichero ya no es un fichero de datos de esta página.');
  libro = normalizarLibro(s); estado = perfilActivo();
  ficheroModificado = fich.lastModified; ultimoEscrito = libro.actualizado; conflicto = false;
  try { localStorage.setItem(CACHE, JSON.stringify(libro)); } catch (e) { /* opcional */ }
  if (libro.tema) ponerTema(libro.tema);
  indexar(); marcados.clear(); pintarPerfiles(); repintarTodo();
}
function avisarConflicto() {
  const aviso = $('avisoFichero');
  aviso.innerHTML = `<p><b>Tu fichero de datos ha cambiado desde otro sitio</b> (el móvil u otro ordenador) desde que lo abriste aquí. ` +
    `Para no borrar esos cambios, lo último que has hecho aquí <b>no se ha guardado</b> en el fichero.</p>` +
    `<p class="fila"><button class="btn primario grande" id="avRecargar">Cargar lo del fichero</button>` +
    `<button class="btn" id="avPisar">Guardar lo de aquí encima</button></p>` +
    `<p class="tipo">«Cargar lo del fichero» trae lo del otro sitio y pierdes lo que hiciste aquí desde entonces. «Guardar lo de aquí encima» hace lo contrario.</p>`;
  aviso.classList.remove('oculto');
  $('avRecargar').onclick = async () => {
    try { await recargarFichero(); aviso.classList.add('oculto'); } catch (e) { alert(e.message); }
  };
  $('avPisar').onclick = async () => {
    if (!confirm('Se perderá lo que se cambió en el otro sitio. ¿Guardar lo de aquí encima?')) return;
    conflicto = false; aviso.classList.add('oculto');
    await escribirFichero(JSON.stringify(libro), { forzar: true });
  };
}
// Al volver a la página (por ejemplo, después de usarla en el móvil), si el fichero ha
// cambiado y aquí no hay nada a medio guardar, se carga lo nuevo sin preguntar.
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !ficheroListo || conflicto) return;
  try {
    if (!(await cambiadoFuera())) return;
    if (pendiente) { conflicto = true; avisarConflicto(); pintarEstadoGuardado(); return; }
    await recargarFichero();
    const caja = $('resultadoSubida');
    caja.textContent = 'Se ha cargado lo último de tu fichero de datos: lo habías cambiado desde otro sitio.';
    caja.classList.remove('oculto');
  } catch (e) { /* sin acceso al fichero: ya avisará al guardar */ }
});

let modoConsulta = false;   // iPhone y navegadores sin ficheros: se ve una copia, no se guarda
function pintarEstadoGuardado() {
  const b = $('estadoGuardado');
  if (conflicto) {
    b.className = 'estado error'; b.textContent = '⚠ El fichero cambió en otro sitio: pulsa aquí';
  } else if (modoConsulta) {
    b.className = 'estado mal'; b.textContent = '👁 Solo consulta: no se guarda';
  } else if (ficheroListo && !ultimoError) {
    b.className = 'estado ok';
    b.textContent = '✓ Guardado en ' + ficheroHandle.name + (horaGuardado ? ' · ' + horaGuardado.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : '') + pata();
  } else if (ultimoError) {
    b.className = 'estado error'; b.textContent = '✗ No se está guardando: pulsa aquí';
  } else {
    b.className = 'estado mal'; b.textContent = '⚠ Sin fichero de datos: pulsa aquí';
  }
  const d = $('datosEstado');
  if (d) {
    d.innerHTML = ficheroListo && !ultimoError
      ? `✓ Todo se guarda solo en el fichero <b>${esc(ficheroHandle.name)}</b>, en la carpeta donde lo creaste. No hace falta hacer nada más.`
      : ultimoError ? `<span class="neg">✗ ${esc(ultimoError)}</span> Vuelve a abrir tu fichero de datos con el botón de abajo.`
      : !PUEDE_FICHERO ? '<span class="neg">Este navegador no puede guardar en un fichero.</span> Abre esta página con <b>Google Chrome</b> o <b>Microsoft Edge</b>. Mientras tanto, lo que hagas solo queda en este navegador: descarga copias a menudo.'
      : 'Ahora mismo lo que haces <b>solo se guarda en este navegador</b> y se podría perder. Crea tu fichero de datos (la primera vez) o abre el que ya tienes.';
  }
}
$('estadoGuardado').addEventListener('click', () => { if (conflicto) { avisarConflicto(); window.scrollTo(0, 0); } else verVista('datos'); });

const PRIVADO = '<p class="privado">🔒 Tus movimientos no salen de tu ordenador o tu móvil: esta página no los manda a ningún sitio. Se guardan en un fichero tuyo que eliges tú.</p>';
async function arrancarFichero() {
  const aviso = $('avisoFichero');
  if (!PUEDE_FICHERO) {
    aviso.innerHTML = '<div class="bienvenida"><h2>Te damos la bienvenida a Gastos</h2>' + PRIVADO +
      '<p><b>Este navegador no puede guardar tu fichero de datos.</b> Pasa en el iPhone (con cualquier navegador), en Safari y en Firefox. ' +
      'Para trabajar, usa <b>Chrome o Edge en el ordenador</b> o <b>Chrome en un móvil Android</b>.</p>' +
      '<p>Aquí sí puedes <b>consultar</b> tus datos: abre tu <b>gastos-datos.json</b> (o una copia) y verás tus movimientos y el resumen. Lo que cambies aquí no se guarda en tu fichero.</p>' +
      '<p class="fila"><button class="btn primario grande" id="avConsulta">Ver mis datos (solo consulta)</button><button class="btn" id="avInstr">Cómo funciona</button></p></div>';
    aviso.classList.remove('oculto');
    $('avConsulta').onclick = () => { modoConsulta = true; $('ficheroCopia').click(); };
    $('avInstr').onclick = () => verVista('instrucciones');
    pintarEstadoGuardado(); return;
  }
  const h = await idbGet('fichero');
  if (!h) {
    aviso.innerHTML = '<div class="bienvenida"><h2>Te damos la bienvenida a Gastos</h2>' + PRIVADO +
      '<p>Para empezar necesitas tu <b>fichero de datos</b>: es donde se guarda todo lo que hagas.</p>' +
      '<p class="fila"><button class="btn primario grande" id="avCrear">Crear mi fichero de datos</button><button class="btn grande" id="avAbrir">Abrir el que ya tengo</button><button class="btn" id="avInstr">Cómo empezar</button></p></div>';
    aviso.classList.remove('oculto');
    $('avCrear').onclick = crearFichero; $('avAbrir').onclick = abrirFichero; $('avInstr').onclick = () => verVista('instrucciones');
    pintarEstadoGuardado();
    return;
  }
  // Si el navegador recuerda el permiso, se conecta sin preguntar.
  try {
    if (await h.queryPermission({ mode: 'readwrite' }) === 'granted') { await conectarFichero(h, { leer: true }); return; }
  } catch (e) { /* el fichero ya no está: se pide abajo */ }
  aviso.innerHTML = `<p>Para seguir guardando en tu fichero de datos, pulsa el botón y acepta el permiso.</p>` +
    `<p class="fila"><button class="btn primario grande" id="avSeguir">Seguir con ${esc(h.name)}</button><button class="btn" id="avAbrir">Abrir otro fichero</button></p>`;
  aviso.classList.remove('oculto');
  $('avSeguir').onclick = async () => {
    try { await conectarFichero(h, { leer: true }); }
    catch (e) { alert(e.message + '\n\nSi has movido o borrado el fichero, usa «Abrir otro fichero» y búscalo.'); }
  };
  $('avAbrir').onclick = abrirFichero;
  pintarEstadoGuardado();
}

window.addEventListener('beforeunload', (e) => {
  if (pendiente) guardarYa();
  if (cambiosSinFichero && !ficheroListo) { e.preventDefault(); e.returnValue = ''; }
});

$('btnCrearFichero').addEventListener('click', crearFichero);
$('btnAbrirFichero').addEventListener('click', abrirFichero);

// ================= Utilidades =================
const eur = (n) => n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const eur0 = (n) => Math.round(n).toLocaleString('es-ES') + ' €';
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fecha = (f) => f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(0, 4);
const nombreMes = (ym) => MESES[+ym.slice(5, 7) - 1] + ' ' + ym.slice(2, 4);
const nombreMesLargo = (ym) => MESES[+ym.slice(5, 7) - 1] + ' ' + ym.slice(0, 4);
function $(id) { return document.getElementById(id); }
const listaMeses = () => [...new Set(MOVS.map((m) => m.f.slice(0, 7)))].sort();

function opcionesCategoria(sel, conVacio = 'Sin clasificar') {
  const cats = [...estado.categorias].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  return (conVacio !== null ? `<option value=""${sel === '' ? ' selected' : ''}>${esc(conVacio)}</option>` : '') +
    cats.map((c) => `<option value="${esc(c.id)}"${c.id === sel ? ' selected' : ''}>${esc(c.nombre)}</option>`).join('');
}
function opcionesAmbito(sel, prefijo = '') {
  return listaAmbitos().map((a) => `<option value="${esc(a.id)}"${a.id === sel ? ' selected' : ''}>${esc(prefijo + a.nombre)}</option>`).join('');
}

// Rachas de 3 días o más sin un solo movimiento: casi seguro que faltan en las descargas.
function huecos() {
  if (!MOVS.length) return [];
  const dias = new Set(MOVS.map((m) => m.f));
  const DIA = 86400000;
  const ini = Date.parse(MOVS[MOVS.length - 1].f + 'T00:00:00Z'), fin = Date.parse(MOVS[0].f + 'T00:00:00Z');
  const res = [];
  let desde = null;
  for (let t = ini; t <= fin; t += DIA) {
    const f = new Date(t).toISOString().slice(0, 10);
    if (!dias.has(f)) { if (!desde) desde = f; continue; }
    if (desde) { const hasta = new Date(t - DIA).toISOString().slice(0, 10); if ((Date.parse(hasta) - Date.parse(desde)) / DIA >= 2) res.push([desde, hasta]); desde = null; }
  }
  return res;
}
function pintarAviso() {
  if (!MOVS.length) { $('aviso').textContent = 'Todavía no hay movimientos: añade un CSV del banco.'; return; }
  const h = huecos();
  $('aviso').textContent = `${MOVS.length} movimientos del ${fecha(MOVS[MOVS.length - 1].f)} al ${fecha(MOVS[0].f)}.` +
    (h.length ? ' Días sin ningún movimiento, seguramente sin descargar del banco: ' + h.map(([a, b]) => `del ${fecha(a)} al ${fecha(b)}`).join(', ') + '.' : '');
}

function pendienteDe(m, cats) {
  const a = asig(m);
  return !a.c || (!a.a && cats.get(a.c)?.clase !== 'fuera');
}
function pintarProgreso() {
  const cats = catPorId();
  let sinCat = 0, sinAmb = 0;
  for (const m of MOVS) { const a = asig(m); if (!a.c) sinCat++; else if (!a.a && cats.get(a.c)?.clase !== 'fuera') sinAmb++; }
  const ok = MOVS.length - sinCat - sinAmb;
  const pct = MOVS.length ? 100 * ok / MOVS.length : 0;
  const todo = MOVS.length > 0 && ok === MOVS.length;
  $('progreso').innerHTML = todo ? `<span class="fiesta">¡Todo clasificado!${pata()}</span>`
    : `${ok} de ${MOVS.length} completos · ${sinCat} sin categoría · ${sinAmb} sin ámbito`;
  $('barraProgreso').style.width = pct + '%';
  // Andando mientras queda trabajo; al acabar, sentado al final de la barra.
  const gato = $('gatoBarra');
  gato.classList.toggle('sentado', todo);
  gato.querySelector('use').setAttribute('href', todo ? '#gatoSentado' : '#gatoAndando');
  gato.setAttribute('viewBox', todo ? '0 0 32 36' : '0 0 40 28');
  gato.style.left = Math.max(6, pct) + '%';
}

// ================= Movimientos =================
let filtrados = [];
let mostrados = POR_PAGINA;
const marcados = new Set();

function pintarFiltros() {
  const v = $('fMes').value || '*';
  $('fMes').innerHTML = '<option value="*">Todos los meses</option>' + listaMeses().reverse().map((ym) => `<option value="${esc(ym)}">${esc(nombreMesLargo(ym))}</option>`).join('');
  $('fMes').value = [...$('fMes').options].some((o) => o.value === v) ? v : '*';
  pintarFiltroCategoria();
}
function pintarFiltroCategoria() {
  const v = $('fCategoria').value || '*';
  $('fCategoria').innerHTML = '<option value="*">Todas las categorías</option>' + opcionesCategoria(v);
  $('fCategoria').value = [...$('fCategoria').options].some((o) => o.value === v) ? v : '*';
  $('loteCategoria').innerHTML = '<option value="-">(categoría sin cambiar)</option>' + opcionesCategoria('-');
  pintarFiltroAmbito();
}
// '' es un valor válido (Sin decidir), así que el valor anterior solo se descarta si el
// select aún está vacío o si el ámbito ya no existe.
function rellenarSelect(sel, html, porDefecto) {
  const v = sel.options.length ? sel.value : porDefecto;
  sel.innerHTML = html;
  sel.value = [...sel.options].some((o) => o.value === v) ? v : porDefecto;
}
function pintarFiltroAmbito() {
  rellenarSelect($('fAmbito'), '<option value="*">Todos los ámbitos</option>' + opcionesAmbito(null), '*');
  rellenarSelect($('loteAmbito'), '<option value="-">(ámbito sin cambiar)</option>' + opcionesAmbito(null), '-');
  rellenarSelect($('rAmbito'), '<option value="*">Todos los ámbitos</option>' + opcionesAmbito(null, 'Solo '), '*');
}

function filtrar() {
  const txt = $('fTexto').value.trim().toUpperCase();
  const txtNum = txt.replace(/\./g, '').replace(',', '.');
  const mes = $('fMes').value, cat = $('fCategoria').value, amb = $('fAmbito').value;
  const signo = $('fSigno').value, origen = $('fOrigen').value;
  const cats = catPorId();
  filtrados = MOVS.filter((m) => {
    const a = asig(m);
    if (mes !== '*' && !m.f.startsWith(mes)) return false;
    if (cat !== '*' && a.c !== cat) return false;
    if (amb !== '*' && a.a !== amb) return false;
    if (signo === '-' && m.i >= 0) return false;
    if (signo === '+' && m.i < 0) return false;
    if (origen === 'manual' && !a.m) return false;
    if (origen === 'mano' && !m.mano) return false;
    if (origen === 'auto' && (a.m || !a.c)) return false;
    if (origen === 'nuevos' && !NUEVOS.has(m.id)) return false;
    if (origen === 'pendientes' && !pendienteDe(m, cats)) return false;
    if (txt && !m.d.toUpperCase().includes(txt) && !m.t.toUpperCase().includes(txt) && !String(Math.abs(m.i)).includes(txtNum)) return false;
    return true;
  });
  mostrados = POR_PAGINA;
  pintarMovs();
}

function filaMov(m, cats) {
  const a = asig(m);
  const c = cats.get(a.c);
  return `<tr data-id="${esc(m.id)}" class="${pendienteDe(m, cats) ? 'sin' : ''}">
    <td class="c-marca"><input type="checkbox" class="marca"${marcados.has(m.id) ? ' checked' : ''}></td>
    <td class="tipo c-fecha" style="white-space:nowrap">${fecha(m.f)}${NUEVOS.has(m.id) ? '<span class="nuevo">nuevo</span>' : ''}</td>
    <td class="concepto c-concepto">${esc(m.d)}<div class="tipo">${esc(m.t)}</div></td>
    <td class="num c-importe ${m.i < 0 ? 'neg' : 'pos'}">${eur(m.i)}</td>
    <td class="c-cat"><span class="punto" style="background:${c ? esc(c.color) : 'transparent'}"></span><select class="selCat">${opcionesCategoria(a.c)}</select>${a.m ? ' <span class="manual" title="Cambiado a mano">✎</span>' : ''}</td>
    <td class="c-amb"><select class="selAmb">${opcionesAmbito(a.a)}</select></td>
    <td class="acciones"><button class="btn igualar" title="Poner esta categoría y ámbito a todos los de «${esc(m.k)}»">⇊</button>${m.mano ? '<button class="btn editar" title="Corregir este movimiento">✎</button>' : ''}<button class="btn peligro borrar" title="Borrar este movimiento">🗑</button></td>
  </tr>`;
}

function pintarMovs() {
  const cats = catPorId();
  const vis = filtrados.slice(0, mostrados);
  $('tablaMovs').innerHTML = vis.length ? vis.map((m) => filaMov(m, cats)).join('') :
    '<tr><td colspan="7" class="vacio"><svg class="gatoVacio solo-gatitos" aria-hidden="true"><use href="#gatoDormido"/></svg>No hay movimientos con estos filtros.</td></tr>';
  const resto = filtrados.length - vis.length;
  $('masBox').classList.toggle('oculto', resto <= 0);
  $('btnMas').textContent = `Mostrar ${Math.min(resto, POR_PAGINA)} más (quedan ${resto})`;
  const suma = filtrados.reduce((s, m) => s + m.i, 0);
  $('totalFiltro').textContent = `${filtrados.length} movimientos · suma ${eur(suma)}`;
  $('marcarTodos').checked = $('marcarTodosMovil').checked = filtrados.length > 0 && filtrados.every((m) => marcados.has(m.id));
  pintarLote();
  pintarProgreso();
}

function repintarFila(id) {
  const tr = document.querySelector(`tr[data-id="${CSS.escape(id)}"]`);
  if (tr) tr.outerHTML = filaMov(PORID.get(id), catPorId());
}

function asignar(id, c, a) { estado.asig[id] = { c, a, m: 1 }; }

function pintarLote() {
  $('lote').classList.toggle('oculto', marcados.size === 0);
  const ocultos = marcados.size - filtrados.slice(0, mostrados).filter((m) => marcados.has(m.id)).length;
  $('loteN').textContent = (marcados.size === 1 ? '1 marcado' : `${marcados.size} marcados`) +
    (ocultos > 0 ? ` (${ocultos} más abajo, sin mostrar)` : '');
}

$('tablaMovs').addEventListener('change', (e) => {
  const tr = e.target.closest('tr'); if (!tr) return;
  const id = tr.dataset.id, a = asig(PORID.get(id));
  if (e.target.classList.contains('marca')) {
    e.target.checked ? marcados.add(id) : marcados.delete(id);
    pintarLote(); return;
  }
  if (e.target.classList.contains('selCat')) {
    const c = e.target.value;
    asignar(id, c, a.a || catPorId().get(c)?.ambito || '');
  } else if (e.target.classList.contains('selAmb')) {
    asignar(id, a.c, e.target.value);
  }
  guardar(); repintarFila(id); pintarProgreso();
});

$('tablaMovs').addEventListener('click', (e) => {
  const tr = e.target.closest('tr');
  if (tr && e.target.classList.contains('borrar')) { pedirBorrar([tr.dataset.id]); return; }
  if (tr && e.target.classList.contains('editar')) { abrirFormMano(PORID.get(tr.dataset.id)); return; }
  if (!e.target.classList.contains('igualar')) return;
  const m = PORID.get(e.target.closest('tr').dataset.id);
  const a = asig(m);
  const iguales = MOVS.filter((x) => x.k === m.k && x.id !== m.id);
  if (!iguales.length) { alert('No hay más movimientos de «' + m.k + '».'); return; }
  const cat = catPorId().get(a.c);
  if (!confirm(`¿Poner «${cat ? cat.nombre : 'Sin clasificar'}» y «${nombreAmbito(a.a)}» a los otros ${iguales.length} movimientos de «${m.k}»?`)) return;
  for (const x of iguales) asignar(x.id, a.c, a.a);
  asignar(m.id, a.c, a.a);
  guardar(); pintarMovs();
});

// En el móvil la cabecera de la tabla no se ve: la casilla de «Marcar todos» va en los filtros.
$('marcarTodosMovil').addEventListener('change', (e) => { $('marcarTodos').checked = e.target.checked; $('marcarTodos').dispatchEvent(new Event('change')); });
// Menú «⋯» y filtros plegados del móvil.
function plegable(boton, panel, clase) {
  $(boton).addEventListener('click', () => {
    const abierto = $(panel).classList.toggle(clase);
    $(boton).setAttribute('aria-expanded', abierto);
  });
}
plegable('btnMenu', 'herramientas', 'abierta');
plegable('btnFiltros', 'filtrosMas', 'abiertos');
$('herramientas').addEventListener('click', (e) => { if (e.target.closest('.btn')) $('herramientas').classList.remove('abierta'); });
$('marcarTodos').addEventListener('change', (e) => {
  // Todos los que pasan el filtro, también los que aún no se ven por la paginación.
  for (const m of filtrados) e.target.checked ? marcados.add(m.id) : marcados.delete(m.id);
  pintarMovs();
});
$('loteAplicar').addEventListener('click', () => {
  const c = $('loteCategoria').value, amb = $('loteAmbito').value;
  if (c === '-' && amb === '-') return;
  const cats = catPorId();
  for (const id of marcados) {
    const a = asig(PORID.get(id));
    const nc = c === '-' ? a.c : c;
    const na = amb !== '-' ? amb : (a.a || cats.get(nc)?.ambito || '');
    asignar(id, nc, na);
  }
  marcados.clear(); guardar(); filtrar();
});
$('loteQuitar').addEventListener('click', () => { marcados.clear(); pintarMovs(); });
$('loteBorrar').addEventListener('click', () => pedirBorrar([...marcados]));

// ================= Borrar movimientos =================
// Se puede borrar cualquiera. Los del banco se apuntan en `borrados` para que no vuelvan a
// entrar al subir otra vez el mismo CSV; desde Fichero de datos se puede deshacer eso.
function pedirBorrar(ids) {
  const movs = ids.map((id) => PORID.get(id)).filter(Boolean);
  if (!movs.length) return;
  const delBanco = movs.filter((m) => !m.mano).length;
  const msg = (movs.length === 1
    ? `¿Borrar «${movs[0].d}» (${fecha(movs[0].f)}, ${eur(movs[0].i)})?`
    : `¿Borrar los ${movs.length} movimientos marcados?`) +
    (delBanco ? `\n\n${delBanco === movs.length ? (movs.length === 1 ? 'Es del banco: no' : 'Son del banco: no') : `${delBanco === 1 ? '1 es' : delBanco + ' son'} del banco: no`} volverá${delBanco === 1 ? '' : 'n'} a entrar aunque subas otra vez el CSV (se puede deshacer en Fichero de datos).` : '') +
    '\n\nNo se puede deshacer, salvo con una copia.';
  if (!confirm(msg)) return;
  borrarMovs(movs.map((m) => m.id));
}
function borrarMovs(ids) {
  const quitar = new Set(ids);
  for (const m of estado.movimientos) if (quitar.has(m.id) && !m.mano && !estado.borrados.includes(m.id)) estado.borrados.push(m.id);
  estado.movimientos = estado.movimientos.filter((m) => !quitar.has(m.id));
  for (const id of quitar) { delete estado.asig[id]; marcados.delete(id); }
  estado.ultimaSubida = estado.ultimaSubida.filter((id) => !quitar.has(id));
  indexar(); guardar(); pintarFiltros(); pintarAviso(); filtrar();
}
function pintarBorrados() {
  const n = estado.borrados.length;
  $('datosBorrados').textContent = n
    ? `Has borrado ${n === 1 ? '1 movimiento' : n + ' movimientos'} del banco. No vuelven a entrar aunque subas otra vez su CSV. Si te equivocaste, pulsa el botón y vuelve a subir el CSV: entrarán como nuevos.`
    : 'No has borrado ningún movimiento del banco.';
  $('btnRecuperarBorrados').disabled = !n;
}
$('btnRecuperarBorrados').addEventListener('click', () => {
  if (!confirm('Los movimientos del banco que borraste volverán a entrar la próxima vez que subas su CSV. ¿Seguir?')) return;
  estado.borrados = []; guardar(); pintarBorrados();
});

// ================= Añadir y corregir a mano =================
// Para lo que no pasa por el banco (efectivo, mercadillo…). Llevan `mano: 1` y la categoría
// la pone la persona, así que las reglas no los tocan (asig con m: 1).
let editando = null;
function abrirFormMano(m = null) {
  editando = m;
  const a = m ? asig(m) : { c: '', a: '' };
  $('formManoTitulo').textContent = m ? 'Corregir movimiento' : 'Nuevo movimiento';
  $('mFecha').value = m ? m.f : hoy();
  $('mConcepto').value = m ? m.d : '';
  $('mTipo').value = m && m.i > 0 ? '+' : '-';
  $('mImporte').value = m ? Math.abs(m.i).toFixed(2).replace('.', ',') : '';
  $('mCategoria').innerHTML = opcionesCategoria(a.c);
  $('mAmbito').innerHTML = opcionesAmbito(a.a);
  $('formMano').classList.remove('oculto');
  $('mConcepto').focus();
}
function cerrarFormMano() { editando = null; $('formMano').reset(); $('formMano').classList.add('oculto'); }
$('btnAMano').addEventListener('click', () => abrirFormMano());
$('mCancelar').addEventListener('click', cerrarFormMano);
// Al elegir categoría se propone su ámbito por defecto.
$('mCategoria').addEventListener('change', () => {
  const c = catPorId().get($('mCategoria').value);
  if (c && c.ambito) $('mAmbito').value = c.ambito;
});
$('formMano').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = fechaISO($('mFecha').value), d = $('mConcepto').value.replace(/\s+/g, ' ').trim();
  const n = importe($('mImporte').value);
  if (!f) { alert('Pon una fecha.'); return; }
  if (!d) { alert('Pon un concepto.'); return; }
  if (Number.isNaN(n) || n === 0) { alert('El importe tiene que ser un número, por ejemplo 12,50.'); return; }
  const i = $('mTipo').value === '+' ? Math.abs(n) : -Math.abs(n);
  const c = $('mCategoria').value, amb = $('mAmbito').value;
  if (editando) {
    Object.assign(editando, { f, d, i, k: comercio(d.toUpperCase()) });
    estado.movimientos.sort((x, y) => (x.f < y.f ? 1 : x.f > y.f ? -1 : y.n - x.n));
    asignar(editando.id, c, amb);
  } else {
    const id = 'mano-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    anadirMovs(estado, [{ id, f, t: 'A mano', d, i, s: null, k: comercio(d.toUpperCase()), mano: 1 }]);
    asignar(id, c, amb);
  }
  cerrarFormMano();
  indexar(); guardar(); pintarFiltros(); pintarAviso(); filtrar();
});
$('btnMas').addEventListener('click', () => { mostrados += POR_PAGINA; pintarMovs(); });
for (const id of ['fMes', 'fCategoria', 'fAmbito', 'fSigno', 'fOrigen']) $(id).addEventListener('change', () => { marcados.clear(); filtrar(); });
let tTexto; $('fTexto').addEventListener('input', () => { clearTimeout(tTexto); tTexto = setTimeout(filtrar, 200); });
$('btnLimpiar').addEventListener('click', () => {
  $('fTexto').value = ''; for (const id of ['fMes', 'fCategoria', 'fAmbito', 'fSigno', 'fOrigen']) $(id).value = '*';
  marcados.clear(); filtrar();
});

function irAMovimientos({ cat = '*', mes = '*', amb = '*', signo = '*', texto = '', origen = '*' }) {
  $('fTexto').value = texto; $('fOrigen').value = origen;
  $('fCategoria').value = cat; $('fMes').value = mes; $('fAmbito').value = amb; $('fSigno').value = signo;
  marcados.clear(); filtrar(); verVista('movimientos'); window.scrollTo(0, 0);
}

// ================= Subir CSV del banco =================
async function textoDe(fichero) {
  const buf = await fichero.arrayBuffer();
  // El banco lo da en UTF-8, pero si alguien lo abre y guarda con Excel sale en Windows-1252.
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch (e) { return new TextDecoder('windows-1252').decode(buf); }
}
$('btnSubirCSV').addEventListener('click', () => $('ficheroCSV').click());
$('ficheroCSV').addEventListener('change', async (e) => {
  const ficheros = [...e.target.files]; e.target.value = '';
  if (!ficheros.length) return;
  const lineas = [];
  const nuevos = [];
  for (const f of ficheros) {
    try {
      const { movs, cortado, iban, saltadas } = leerCSV(await textoDe(f));
      if (iban && iban !== estado.cuenta) {
        const otro = libro.perfiles.find((p) => p !== estado && p.cuenta === iban);
        if (estado.cuenta || otro) {
          const msg = `«${f.name}» es de la cuenta ${finCuenta(iban)}` +
            (estado.cuenta ? `, y el perfil «${estado.nombre}» es de la cuenta ${finCuenta(estado.cuenta)}.` : '.') +
            (otro ? `\nEsa cuenta es la del perfil «${otro.nombre}»: para añadirlo allí, cancela, cambia de perfil arriba y vuelve a subirlo.` : '') +
            `\n\nAceptar: añadirlo igualmente a «${estado.nombre}».\nCancelar: no añadir este fichero.`;
          if (!confirm(msg)) { lineas.push(`• ${f.name}: no se ha añadido, es de otra cuenta (${finCuenta(iban)}).`); continue; }
        }
        // La primera cuenta que se sube a un perfil queda como la suya.
        if (!estado.cuenta) { estado.cuenta = iban; pintarPerfiles(); }
      }
      const yaBorrados = new Set(estado.borrados);
      const nBorrados = movs.filter((m) => yaBorrados.has(m.id)).length;
      const n = anadirMovs(estado, movs);
      nuevos.push(...n);
      lineas.push(`• ${f.name}: ${movs.length === 1 ? '1 movimiento' : movs.length + ' movimientos'}, ${n.length === 1 ? '1 nuevo' : n.length + ' nuevos'}` + (n.length < movs.length ? ` (${movs.length - n.length === 1 ? 'el otro ya estaba' : `los otros ${movs.length - n.length} ya estaban`})` : '') + '.');
      if (nBorrados) lineas.push(`   (${nBorrados === 1 ? '1 no se ha añadido porque lo habías borrado' : nBorrados + ' no se han añadido porque los habías borrado'}.)`);
      if (saltadas) lineas.push(`   ⚠ ${saltadas === 1 ? '1 fila no se ha podido leer' : saltadas + ' filas no se han podido leer'} (sin fecha, concepto o importe válido): revisa el fichero.`);
      if (cortado) lineas.push(`   ⚠ Este fichero viene cortado: el banco solo da 500 movimientos por descarga y llega hasta el ${fecha(cortado)}. Descarga otro CSV desde el ${fecha(cortado)} y súbelo también.`);
    } catch (err) {
      lineas.push(`• ${f.name}: no se ha podido leer, ${err.message}.`);
    }
  }
  aplicarReglas(estado, nuevos, true);
  if (nuevos.length) estado.ultimaSubida = nuevos.map((m) => m.id);
  indexar(); guardar();
  const caja = $('resultadoSubida');
  caja.textContent = (nuevos.length ? `${nuevos.length === 1 ? 'Añadido 1 movimiento nuevo' : `Añadidos ${nuevos.length} movimientos nuevos`}. Ya están clasificados con tus reglas: revísalos con el filtro «Añadidos en la última subida».\n` : 'No había movimientos nuevos.\n') + lineas.join('\n');
  caja.classList.remove('oculto');
  pintarFiltros(); pintarAviso();
  if (nuevos.length) irAMovimientos({ origen: 'nuevos' }); else filtrar();
});
$('resultadoSubida').addEventListener('click', () => $('resultadoSubida').classList.add('oculto'));

// ================= Resumen =================
function pintarResumen() {
  const cats = catPorId();
  const meses = listaMeses();
  const amb = $('rAmbito').value;
  const clase = (m) => { const a = asig(m); return a.c ? cats.get(a.c)?.clase || 'gasto' : (m.i < 0 ? 'gasto' : 'ingreso'); };

  const ambs = listaAmbitos();
  const existe = new Set(estado.ambitos.map((a) => a.id));
  const ambDe = (m) => { const a = asig(m).a; return existe.has(a) ? a : ''; };

  const gastoAmb = Object.fromEntries(ambs.map((a) => [a.id, 0]));
  let ing = 0;
  for (const m of MOVS) {
    const k = clase(m);
    if (k === 'gasto') gastoAmb[ambDe(m)] -= m.i;
    else if (k === 'ingreso') ing += m.i;
  }
  $('tarjetas').innerHTML = ambs.map((a) => [`Gasto ${a.id ? a.nombre : 'sin decidir'}`, gastoAmb[a.id], a.color])
    .concat([['Ingresos', ing, '#15803d']])
    .map(([n, v, color]) => `<div class="tarjeta" style="border-top:3px solid ${esc(color)}"><span>${esc(n)}</span><b>${eur0(v)}</b></div>`).join('');

  const filas = new Map();
  const totMes = Object.fromEntries(meses.map((ym) => [ym, 0]));
  for (const m of MOVS) {
    if (clase(m) !== 'gasto') continue;
    const a = asig(m);
    if (amb !== '*' && ambDe(m) !== amb) continue;
    const ym = m.f.slice(0, 7);
    if (!filas.has(a.c)) filas.set(a.c, Object.fromEntries(meses.map((x) => [x, 0])));
    filas.get(a.c)[ym] -= m.i;
    totMes[ym] -= m.i;
  }
  const lista = [...filas.entries()].map(([c, porMes]) => ({ c, porMes, total: Object.values(porMes).reduce((s, v) => s + v, 0) }))
    .sort((x, y) => y.total - x.total);
  const max = Math.max(1, ...lista.map((f) => f.total));
  const total = Object.values(totMes).reduce((s, v) => s + v, 0);
  const nm = Math.max(1, meses.length);
  // Total y media delante, y los meses del más nuevo al más viejo: lo que más se mira cabe
  // en la pantalla sin mover la tabla. Los meses que se ven no cambian el total ni la media.
  const verMeses = $('rMeses').value;
  const vistos = [...meses].reverse().slice(0, verMeses === 'todos' ? meses.length : +verMeses);
  const titTotal = `Total (${meses.length === 1 ? '1 mes' : meses.length + ' meses'})`;
  const cab = `<tr><th>Categoría</th><th class="num destacada">${titTotal}</th><th class="num destacada">Media/mes</th>${vistos.map((ym) => `<th class="num">${nombreMes(ym)}</th>`).join('')}</tr>`;
  $('tablaResumen').innerHTML = lista.length ? cab + lista.map(({ c, porMes, total: t }) => {
    const cat = cats.get(c);
    const nombre = cat ? cat.nombre : 'Sin clasificar';
    const color = cat ? cat.color : '#f59e0b';
    return `<tr><td class="cat" data-cat="${esc(c)}"><span class="punto" style="background:${esc(color)}"></span>${esc(nombre)}</td>` +
      `<td class="num destacada" data-cat="${esc(c)}"><b>${eur0(t)}</b><span class="bar" style="width:${Math.max(0, 60 * t / max)}px;background:${esc(color)}"></span></td>` +
      `<td class="num destacada" data-cat="${esc(c)}">${eur0(t / nm)}</td>` +
      vistos.map((ym) => `<td class="num" data-cat="${esc(c)}" data-mes="${ym}">${porMes[ym] ? eur0(porMes[ym]) : '·'}</td>`).join('') + '</tr>';
  }).join('') + `<tr class="total"><td>Total</td><td class="num destacada">${eur0(total)}</td><td class="num destacada">${eur0(total / nm)}</td>${vistos.map((ym) => `<td class="num">${eur0(totMes[ym])}</td>`).join('')}</tr>`
    : '<tr><td class="vacio">No hay gastos con este filtro.</td></tr>';
  $('tablaResumen').dataset.amb = amb;

  const nombreFila = (a, k) => (k === 'gasto' ? 'Gasto ' : 'Ingresos ') + (a.id ? a.nombre : 'sin decidir');
  const filasA = [...ambs.map((a) => [a, 'gasto']), ...ambs.map((a) => [a, 'ingreso'])];
  const valores = filasA.map(([a, k]) => {
    const porMes = Object.fromEntries(meses.map((x) => [x, 0]));
    for (const m of MOVS) { if (clase(m) === k && ambDe(m) === a.id) porMes[m.f.slice(0, 7)] += k === 'gasto' ? -m.i : m.i; }
    return porMes;
  });
  $('tablaAmbito').innerHTML = `<tr><th></th><th class="num destacada">${titTotal}</th><th class="num destacada">Media/mes</th>${vistos.map((ym) => `<th class="num">${nombreMes(ym)}</th>`).join('')}</tr>` +
    filasA.map(([amb, k], i) => [esc(amb.id), `<span class="punto" style="background:${esc(amb.color)}"></span>${esc(nombreFila(amb, k))}`, k])
    .map(([a, n, k], i) => {
      const signo = k === 'gasto' ? '-' : '+';
      const t = Object.values(valores[i]).reduce((s, v) => s + v, 0);
      return `<tr><td class="cat" data-amb="${a}" data-signo="${signo}">${n}</td>` +
        `<td class="num destacada" data-amb="${a}" data-signo="${signo}"><b>${eur0(t)}</b></td><td class="num destacada" data-amb="${a}" data-signo="${signo}">${eur0(t / nm)}</td>` +
        vistos.map((ym) => `<td class="num" data-amb="${a}" data-mes="${ym}" data-signo="${signo}">${valores[i][ym] ? eur0(valores[i][ym]) : '·'}</td>`).join('') + '</tr>';
    }).join('');
}
$('rAmbito').addEventListener('change', pintarResumen);
// Cuántos meses ver se recuerda en este navegador: es cómo le gusta verlo, no un dato.
const MESES_VISTOS = 'gastos-cuenta-meses';
try {
  const v = localStorage.getItem(MESES_VISTOS);
  if (v && [...$('rMeses').options].some((o) => o.value === v)) $('rMeses').value = v;
  else if (matchMedia('(max-width: 720px)').matches) $('rMeses').value = '0';   // en el móvil no caben los meses
} catch (e) { /* sin localStorage */ }
$('rMeses').addEventListener('change', () => {
  try { localStorage.setItem(MESES_VISTOS, $('rMeses').value); } catch (e) { /* opcional */ }
  pintarResumen();
});
$('tablaResumen').addEventListener('click', (e) => {
  const td = e.target.closest('td'); if (!td || td.dataset.cat === undefined) return;
  irAMovimientos({ cat: td.dataset.cat, mes: td.dataset.mes || '*', amb: $('tablaResumen').dataset.amb });
});
$('tablaAmbito').addEventListener('click', (e) => {
  const td = e.target.closest('td'); if (!td || td.dataset.amb === undefined) return;
  irAMovimientos({ amb: td.dataset.amb, mes: td.dataset.mes || '*', signo: td.dataset.signo });
});

// ================= Categorías =================
function pintarCategorias() {
  const usos = {};
  for (const m of MOVS) { const c = asig(m).c; usos[c] = (usos[c] || 0) + 1; }
  const cats = [...estado.categorias].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  $('tablaCats').innerHTML = cats.map((c) => `<tr data-id="${esc(c.id)}">
    <td><input type="color" class="catColor" value="${esc(c.color)}"></td>
    <td><input type="text" class="catNombre" value="${esc(c.nombre)}" style="width:280px"></td>
    <td><select class="catAmb">${opcionesAmbito(c.ambito)}</select></td>
    <td><select class="catClase">${Object.entries(CLASES).map(([v, n]) => `<option value="${v}"${v === c.clase ? ' selected' : ''}>${n}</option>`).join('')}</select></td>
    <td class="num"><a href="#" class="catVer">${usos[c.id] || 0}</a></td>
    <td><button class="btn peligro catBorrar">Borrar</button></td>
  </tr>`).join('') + `<tr><td></td><td class="tipo">Sin clasificar</td><td></td><td></td><td class="num"><a href="#" class="catVer" data-sin="1">${usos[''] || 0}</a></td><td></td></tr>`;
  pintarAmbitos();
}
$('tablaCats').addEventListener('change', (e) => {
  const tr = e.target.closest('tr'); const c = estado.categorias.find((x) => x.id === tr.dataset.id); if (!c) return;
  if (e.target.classList.contains('catNombre')) c.nombre = e.target.value.trim() || c.nombre;
  if (e.target.classList.contains('catColor')) c.color = e.target.value;
  if (e.target.classList.contains('catAmb')) cambiarAmbitoCategoria(c, e.target.value);
  if (e.target.classList.contains('catClase')) c.clase = e.target.value;
  guardar(); pintarFiltroCategoria();
});

// Cambiar el ámbito por defecto ofrece llevarlo a los movimientos de la categoría que tenían
// el anterior o ninguno y, en una segunda pregunta, a los que tienen otro ámbito distinto.
function cambiarAmbitoCategoria(c, nuevo) {
  const viejo = c.ambito || '';
  c.ambito = nuevo;
  const deLaCat = MOVS.filter((m) => asig(m).c === c.id);
  const afectados = deLaCat.filter((m) => { const a = asig(m).a || ''; return a !== nuevo && (a === viejo || a === ''); });
  const otros = deLaCat.filter((m) => { const a = asig(m).a || ''; return a !== nuevo && a !== viejo && a !== ''; });
  const movs = (n) => (n === 1 ? '1 movimiento' : n + ' movimientos');
  if (afectados.length) {
    const de = viejo ? `«${nombreAmbito(viejo)}» o «${SIN_DECIDIR}»` : `«${SIN_DECIDIR}»`;
    const msg = `¿Poner «${nombreAmbito(nuevo)}» también a ${afectados.length === 1 ? 'el movimiento' : `los ${afectados.length} movimientos`} de «${c.nombre}» que tenían ${de}?` +
      '\n\nAceptar: cambiarlos ya.\nCancelar: dejarlos como están (el ámbito por defecto cambia igual, para los que clasifiques a partir de ahora).';
    if (confirm(msg)) for (const m of afectados) estado.asig[m.id] = { ...asig(m), a: nuevo };
  }
  // Los que tienen otro ámbito pueden estar puestos a propósito (un gasto familiar en una
  // categoría de la empresa), así que van aparte y diciendo cuántos hay de cada uno.
  if (otros.length) {
    const porAmbito = new Map();
    for (const m of otros) { const a = asig(m).a; porAmbito.set(a, (porAmbito.get(a) || 0) + 1); }
    const detalle = [...porAmbito].map(([a, n]) => `  · ${movs(n)} en «${nombreAmbito(a)}»`).join('\n');
    const msg = `«${c.nombre}» tiene además ${movs(otros.length)} con otro ámbito:\n${detalle}\n\n` +
      `¿Ponerles también «${nombreAmbito(nuevo)}»?\n\nAceptar: cambiarlos también.\nCancelar: dejarlos como están.` +
      `\n\nSi no sabes cuáles son, cancela y pulsa el número de movimientos de la categoría para verlos.`;
    if (confirm(msg)) for (const m of otros) estado.asig[m.id] = { ...asig(m), a: nuevo };
  }
  pintarCategorias(); pintarProgreso();
}
$('tablaCats').addEventListener('click', (e) => {
  const tr = e.target.closest('tr');
  if (e.target.classList.contains('catVer')) { e.preventDefault(); irAMovimientos({ cat: e.target.dataset.sin ? '' : tr.dataset.id }); return; }
  if (!e.target.classList.contains('catBorrar')) return;
  const c = estado.categorias.find((x) => x.id === tr.dataset.id);
  const n = MOVS.filter((m) => asig(m).c === c.id).length;
  const enReglas = estado.reglas.filter((r) => r.categoria === c.id).length;
  if (!confirm(`¿Borrar «${c.nombre}»?` + (n ? ` Sus ${n} movimientos se quedan sin clasificar.` : '') + (enReglas ? ` Se quitan también sus ${enReglas} reglas.` : ''))) return;
  estado.categorias = estado.categorias.filter((x) => x.id !== c.id);
  estado.reglas = estado.reglas.filter((r) => r.categoria !== c.id);
  for (const m of MOVS) if (asig(m).c === c.id) estado.asig[m.id] = { c: '', a: asig(m).a, m: 1 };
  guardar(); pintarFiltroCategoria(); pintarCategorias();
});
$('btnNuevaCat').addEventListener('click', () => {
  const nombre = prompt('Nombre de la nueva categoría:'); if (!nombre || !nombre.trim()) return;
  const id = 'c' + Date.now().toString(36);
  const colores = ['#0ea5e9', '#84cc16', '#f43f5e', '#8b5cf6', '#14b8a6', '#f59e0b', '#ec4899', '#22c55e'];
  estado.categorias.push({ id, nombre: nombre.trim(), color: colores[estado.categorias.length % colores.length], ambito: '', clase: 'gasto' });
  guardar(); pintarFiltroCategoria(); pintarCategorias();
});

// ================= Ámbitos =================
function pintarAmbitos() {
  const usos = {};
  const existe = new Set(estado.ambitos.map((a) => a.id));
  for (const m of MOVS) { const a = asig(m).a; const k = existe.has(a) ? a : ''; usos[k] = (usos[k] || 0) + 1; }
  $('tablaAmbitos').innerHTML = estado.ambitos.map((a) => `<tr data-id="${esc(a.id)}">
    <td><input type="color" class="ambColor" value="${esc(a.color)}"></td>
    <td><input type="text" class="ambNombre" value="${esc(a.nombre)}" style="width:280px"></td>
    <td class="num"><a href="#" class="ambVer">${usos[a.id] || 0}</a></td>
    <td><button class="btn peligro ambBorrar">Borrar</button></td>
  </tr>`).join('') + `<tr data-id=""><td></td><td class="tipo">${SIN_DECIDIR}</td><td class="num"><a href="#" class="ambVer">${usos[''] || 0}</a></td><td></td></tr>`;
}
// Al renombrar o borrar un ámbito cambian los desplegables de filas, categorías y reglas.
function repintarTrasAmbitos() {
  pintarFiltroAmbito(); pintarCategorias();
}
$('tablaAmbitos').addEventListener('change', (e) => {
  const a = estado.ambitos.find((x) => x.id === e.target.closest('tr').dataset.id); if (!a) return;
  if (e.target.classList.contains('ambNombre')) a.nombre = e.target.value.trim() || a.nombre;
  if (e.target.classList.contains('ambColor')) a.color = e.target.value;
  guardar(); repintarTrasAmbitos();
});
$('tablaAmbitos').addEventListener('click', (e) => {
  const id = e.target.closest('tr')?.dataset.id;
  if (e.target.classList.contains('ambVer')) { e.preventDefault(); irAMovimientos({ amb: id }); return; }
  if (!e.target.classList.contains('ambBorrar')) return;
  const a = estado.ambitos.find((x) => x.id === id);
  const movs = MOVS.filter((m) => asig(m).a === id);
  const cats = estado.categorias.filter((c) => c.ambito === id);
  const reglas = estado.reglas.filter((r) => r.ambito === id);
  const partes = [];
  const pl = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
  if (movs.length) partes.push(`${pl(movs.length, 'movimiento pasa', 'movimientos pasan')} a «${SIN_DECIDIR}»`);
  if (cats.length) partes.push(`${pl(cats.length, 'categoría se queda', 'categorías se quedan')} sin ámbito por defecto`);
  if (reglas.length) partes.push(`${pl(reglas.length, 'regla se queda', 'reglas se quedan')} sin ámbito`);
  if (!confirm(`¿Borrar el ámbito «${a.nombre}»?` + (partes.length ? '\n\n' + partes.join('; ') + '.' : ''))) return;
  estado.ambitos = estado.ambitos.filter((x) => x.id !== id);
  for (const m of movs) estado.asig[m.id] = { ...asig(m), a: '' };
  for (const c of cats) c.ambito = '';
  for (const r of reglas) r.ambito = '';
  guardar(); repintarTrasAmbitos();
});
$('btnNuevoAmbito').addEventListener('click', () => {
  const nombre = prompt('Nombre del nuevo ámbito (por ejemplo «Piso de alquiler»):'); if (!nombre || !nombre.trim()) return;
  if (estado.ambitos.some((a) => a.nombre.toLowerCase() === nombre.trim().toLowerCase())) { alert('Ya hay un ámbito con ese nombre.'); return; }
  const colores = ['#0891b2', '#16a34a', '#ea580c', '#4f46e5', '#ca8a04', '#0d9488'];
  estado.ambitos.push({ id: 'a' + Date.now().toString(36), nombre: nombre.trim(), color: colores[estado.ambitos.length % colores.length] });
  guardar(); repintarTrasAmbitos();
});

// ================= Reglas =================
function pintarReglas() {
  const casan = new Array(estado.reglas.length).fill(0);
  for (const m of MOVS) { const i = reglaQueCasa(estado, m); if (i >= 0) casan[i]++; }
  const cats = catPorId();
  $('tablaReglas').innerHTML = estado.reglas.map((r, i) => `<tr data-i="${i}">
    <td style="white-space:nowrap"><button class="btn subir" title="Subir"${i === 0 ? ' disabled' : ''}>↑</button><button class="btn bajar" title="Bajar"${i === estado.reglas.length - 1 ? ' disabled' : ''}>↓</button></td>
    <td><input type="text" class="rTexto" value="${esc(r.texto)}" style="width:220px"></td>
    <td><select class="rCampo"><option value="c"${r.campo !== 't' ? ' selected' : ''}>Concepto</option><option value="t"${r.campo === 't' ? ' selected' : ''}>Tipo de operación</option></select></td>
    <td><select class="rSigno"><option value="">Cargos y abonos</option><option value="-"${r.signo === '-' ? ' selected' : ''}>Cargos</option><option value="+"${r.signo === '+' ? ' selected' : ''}>Abonos</option></select></td>
    <td><select class="rCat">${opcionesCategoria(r.categoria, null)}</select></td>
    <td><select class="rAmb"><option value="${AMB_CATEGORIA}"${r.ambito === AMB_CATEGORIA ? ' selected' : ''}>El de la categoría (${esc(nombreAmbito(cats.get(r.categoria)?.ambito))})</option>${opcionesAmbito(r.ambito)}</select></td>
    <td class="num">${casan[i] ? `<a href="#" class="rVer">${casan[i]}</a>` : '<span class="tipo">0</span>'}</td>
    <td><button class="btn peligro rBorrar">Borrar</button></td>
  </tr>`).join('');
}
$('tablaReglas').addEventListener('change', (e) => {
  const r = estado.reglas[+e.target.closest('tr').dataset.i];
  const cls = e.target.className;
  if (cls === 'rTexto') r.texto = e.target.value.trim();
  if (cls === 'rCampo') r.campo = e.target.value;
  if (cls === 'rSigno') r.signo = e.target.value;
  if (cls === 'rCat') r.categoria = e.target.value;
  if (cls === 'rAmb') r.ambito = e.target.value;
  guardar(); pintarReglas();
});
$('tablaReglas').addEventListener('click', (e) => {
  const tr = e.target.closest('tr'); if (!tr) return;
  const i = +tr.dataset.i, rs = estado.reglas;
  if (e.target.classList.contains('subir')) [rs[i - 1], rs[i]] = [rs[i], rs[i - 1]];
  else if (e.target.classList.contains('bajar')) [rs[i + 1], rs[i]] = [rs[i], rs[i + 1]];
  else if (e.target.classList.contains('rBorrar')) rs.splice(i, 1);
  else if (e.target.classList.contains('rVer')) { e.preventDefault(); irAMovimientos({ signo: rs[i].signo || '*', texto: rs[i].texto }); return; }
  else return;
  guardar(); pintarReglas();
});
$('btnNuevaRegla').addEventListener('click', () => {
  const texto = prompt('Texto que tiene que aparecer en el concepto (por ejemplo GADIS):'); if (!texto || !texto.trim()) return;
  estado.reglas.unshift({ texto: texto.trim().toUpperCase(), categoria: estado.categorias[0].id, ambito: AMB_CATEGORIA, signo: '', campo: 'c' });
  guardar(); pintarReglas();
});
$('btnReaplicar').addEventListener('click', () => {
  const manuales = Object.values(estado.asig).filter((a) => a.m).length;
  if (!confirm(`Se vuelven a clasificar con las reglas todos los movimientos menos los ${manuales} que has cambiado a mano. ¿Seguir?`)) return;
  aplicarReglas(estado, MOVS, false); guardar(); pintarReglas(); pintarProgreso();
  alert('Hecho.');
});

// ================= Fichero de datos: copias y meses =================
function descargar(nombre, contenido, tipo) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([contenido], { type: tipo }));
  a.download = nombre; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const hoy = () => new Date().toISOString().slice(0, 10);
$('btnExportar').addEventListener('click', () => {
  const cats = catPorId();
  const celda = (s) => /[;"\n]/.test(s) ? '"' + String(s).replace(/"/g, '""') + '"' : s;
  const n2 = (n) => n.toFixed(2).replace('.', ',');
  const lineas = [['Fecha', 'Mes', 'Tipo de operación', 'Concepto', 'Importe', 'Saldo', 'Categoría', 'Ámbito', 'Cuenta como'].join(';')];
  for (const m of [...MOVS].reverse()) {
    const a = asig(m), c = cats.get(a.c);
    lineas.push([fecha(m.f), m.f.slice(0, 7), m.t, m.d, n2(m.i), m.s == null ? '' : n2(m.s), c ? c.nombre : 'Sin clasificar', nombreAmbito(a.a),
      c ? CLASES[c.clase] : ''].map(celda).join(';'));
  }
  const nombre = estado.nombre.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
  descargar(`gastos-${nombre ? nombre + '-' : ''}${hoy()}.csv`, '\uFEFF' + lineas.join('\r\n'), 'text/csv;charset=utf-8');
});
$('btnCopia').addEventListener('click', () => {
  descargar(`gastos-copia-${hoy()}.json`, JSON.stringify(libro), 'application/json');
});
$('btnCargar').addEventListener('click', () => $('ficheroCopia').click());
$('ficheroCopia').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const s = JSON.parse(await f.text());
    if (!valido(s)) throw new Error();
    // En modo consulta no hay nada que perder: se abre sin preguntar.
    if (!modoConsulta && !confirm('Esto sustituye todo lo que hay ahora (todos los perfiles) por lo de la copia «' + f.name + '». ¿Seguir?')) return;
    libro = normalizarLibro(s); estado = perfilActivo();
    if (!PUEDE_FICHERO) { modoConsulta = true; $('avisoFichero').classList.add('oculto'); }
    if (libro.tema) ponerTema(libro.tema);
    indexar(); guardar(); pintarPerfiles(); repintarTodo(); verVista('movimientos');
  } catch { alert('Ese fichero no es una copia de esta página.'); }
});

function pintarMeses() {
  const porMes = {};
  for (const m of MOVS) { const ym = m.f.slice(0, 7); porMes[ym] = (porMes[ym] || 0) + 1; }
  const meses = listaMeses();
  const media = MOVS.length / Math.max(1, meses.length);
  $('tablaMeses').innerHTML = '<tr><th>Mes</th><th class="num">Movimientos</th><th></th></tr>' + meses.reverse().map((ym) =>
    `<tr><td>${nombreMesLargo(ym)}</td><td class="num">${porMes[ym]}</td><td>${porMes[ym] < media / 2 ? '<span class="neg">Pocos: puede faltar parte del mes</span>' : ''}</td></tr>`).join('');
}

// ================= Perfiles =================
const ACCION_NUEVO = '+nuevo', ACCION_RENOMBRAR = '+renombrar', ACCION_BORRAR = '+borrar';
function pintarPerfiles() {
  const sel = $('perfil');
  sel.innerHTML = libro.perfiles.map((p) =>
    `<option value="${esc(p.id)}">${esc(p.nombre)}${p.cuenta ? ' (' + finCuenta(p.cuenta) + ')' : ''}</option>`).join('') +
    `<option disabled>──────────</option><option value="${ACCION_NUEVO}">+ Nuevo perfil…</option>` +
    `<option value="${ACCION_RENOMBRAR}">✎ Cambiar el nombre de este perfil…</option>` +
    (libro.perfiles.length > 1 ? `<option value="${ACCION_BORRAR}">🗑 Borrar este perfil…</option>` : '');
  sel.value = estado.id;
}
function abrirPerfil(id) {
  libro.activo = id; estado = perfilActivo();
  indexar(); marcados.clear();
  $('fTexto').value = ''; for (const f of ['fMes', 'fCategoria', 'fAmbito', 'fSigno', 'fOrigen']) $(f).value = '*';
  $('resultadoSubida').classList.add('oculto');
  pintarPerfiles(); repintarTodo();
}
function pedirNombrePerfil(texto, actual) {
  const nombre = (prompt(texto, actual) || '').trim();
  if (!nombre) return null;
  if (libro.perfiles.some((p) => p !== estado && p.nombre.toLowerCase() === nombre.toLowerCase())) { alert('Ya hay un perfil con ese nombre.'); return null; }
  return nombre;
}
$('perfil').addEventListener('change', (e) => {
  const v = e.target.value;
  e.target.value = estado.id;   // las acciones no se quedan elegidas en el desplegable
  if (v === ACCION_NUEVO) {
    const nombre = (prompt('Nombre del perfil nuevo (por ejemplo, «Cuenta de Juan»):') || '').trim();
    if (!nombre) return;
    if (libro.perfiles.some((p) => p.nombre.toLowerCase() === nombre.toLowerCase())) { alert('Ya hay un perfil con ese nombre.'); return; }
    const copiar = confirm(`¿Copiar en «${nombre}» las categorías, ámbitos y reglas de «${estado.nombre}»?\n\n` +
      `Aceptar: copiarlas (lo que clasificas aquí no se copia, solo cómo clasificar).\nCancelar: empezar con las de serie.`);
    const p = perfilVacio(nombre, copiar ? estado : null);
    libro.perfiles.push(p); guardar(); abrirPerfil(p.id);
    const caja = $('resultadoSubida');
    caja.textContent = `Perfil «${nombre}» creado, todavía sin movimientos. Pulsa «+ Añadir CSV del banco» y elige los CSV de esa cuenta.\nPara volver a otro perfil, usa el desplegable de arriba, al lado del título.`;
    caja.classList.remove('oculto');
  } else if (v === ACCION_RENOMBRAR) {
    const nombre = pedirNombrePerfil('Nuevo nombre para este perfil:', estado.nombre);
    if (!nombre) return;
    estado.nombre = nombre; guardar(); pintarPerfiles();
  } else if (v === ACCION_BORRAR) {
    const n = estado.movimientos.length;
    if (!confirm(`¿Borrar el perfil «${estado.nombre}»? Se borran sus ${n === 1 ? '1 movimiento' : n + ' movimientos'}, sus categorías, ámbitos y reglas.\n\n` +
      `No se puede deshacer, salvo que tengas una copia (Fichero de datos → Descargar una copia).`)) return;
    libro.perfiles = libro.perfiles.filter((p) => p !== estado);
    guardar(); abrirPerfil(libro.perfiles[0].id);
  } else if (v && v !== libro.activo) {
    guardar(); abrirPerfil(v);
  }
});

// ================= Tema =================
// Se guarda en el fichero (va con sus datos a cualquier ordenador) y en el navegador, para
// que al abrir la página salga ya con su tema antes de leer el fichero.
function ponerTema(t, { guardarlo = false } = {}) {
  t = TEMAS.includes(t) ? t : 'sobrio';
  if (t !== 'sobrio') document.documentElement.dataset.tema = t; else delete document.documentElement.dataset.tema;
  $('tema').value = t;
  try { localStorage.setItem('gastos-tema', t); } catch (e) { /* sin localStorage */ }
  if (guardarlo) { libro.tema = t; guardar(); }
  pintarEstadoGuardado(); pintarProgreso();
}
$('tema').addEventListener('change', (e) => ponerTema(e.target.value, { guardarlo: true }));

// ================= Instalar como aplicación =================
// Instalada, Chrome recuerda el permiso del fichero y no vuelve a pedirlo cada vez.
let avisoInstalar = null;
const instalada = () => matchMedia('(display-mode: standalone)').matches;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); avisoInstalar = e;
  if (!instalada()) $('btnInstalar').classList.remove('oculto');
});
window.addEventListener('appinstalled', () => { avisoInstalar = null; $('btnInstalar').classList.add('oculto'); });
$('btnInstalar').addEventListener('click', async () => {
  if (!avisoInstalar) { verVista('instrucciones'); return; }
  avisoInstalar.prompt();
  await avisoInstalar.userChoice.catch(() => null);
  avisoInstalar = null; $('btnInstalar').classList.add('oculto');
});
// Sin conexión también abre; solo tiene sentido servida por web (no abierta como fichero).
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* sin caché sin conexión, sigue funcionando */ });
}

// Botones de la Ayuda que llevan a otra pantalla o hacen algo.
$('vista-instrucciones').addEventListener('click', (e) => {
  const b = e.target.closest('[data-ir], [data-accion]'); if (!b) return;
  if (b.dataset.ir) { verVista(b.dataset.ir); window.scrollTo(0, 0); }
  if (b.dataset.accion === 'instalar') {
    if (instalada()) alert('Ya la estás usando como aplicación instalada.');
    else if (avisoInstalar) $('btnInstalar').click();
    else alert('Para instalarla, abre esta página en Chrome o Edge desde su dirección de internet y pulsa el icono de instalar que sale a la derecha de la barra de direcciones (o menú ⋮ → Enviar, guardar y compartir → Instalar página como aplicación).');
  }
});

// ================= Vistas =================
function verVista(v) {
  for (const b of document.querySelectorAll('nav button')) b.classList.toggle('activa', b.dataset.vista === v);
  for (const s of document.querySelectorAll('main > section')) s.classList.toggle('oculto', s.id !== 'vista-' + v);
  if (v === 'resumen') pintarResumen();
  if (v === 'categorias') pintarCategorias();
  if (v === 'reglas') pintarReglas();
  if (v === 'movimientos') pintarMovs();
  if (v === 'datos') { pintarEstadoGuardado(); pintarMeses(); pintarBorrados(); }
}
document.querySelector('nav').addEventListener('click', (e) => { if (e.target.dataset.vista) verVista(e.target.dataset.vista); });

function repintarTodo() {
  pintarFiltros(); pintarAviso(); filtrar(); pintarEstadoGuardado();
  const activa = document.querySelector('nav button.activa')?.dataset.vista;
  if (activa && activa !== 'movimientos') verVista(activa);
}

ponerTema(libro.tema || temaActual());
pintarPerfiles();
repintarTodo();
arrancarFichero();
