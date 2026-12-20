import { limpiar, dividir } from './texto.js';

const $ = id => document.getElementById(id);
const audio = $('audio');
// El iPad se presenta como Mac, pero con pantalla táctil.
const esIphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/* ---------- Base de datos ----------
   docs:     { id, titulo, creado, frases, hechas, dur, pos, listo }
   archivos: [id,'pdf'] [id,'texto'] [id,'seg',n] [id,'mp3']            */

let conexion;
function abrirBase() {
  conexion ??= new Promise((ok, mal) => {
    const r = indexedDB.open('estudio-por-voz', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('docs', { keyPath: 'id' });
      r.result.createObjectStore('archivos');
    };
    r.onsuccess = () => {
      r.result.onclose = () => { conexion = null; };
      ok(r.result);
    };
    r.onerror = () => { conexion = null; mal(r.error); };
  });
  return conexion;
}

async function base(modo, fn) {
  let t;
  try {
    t = (await abrirBase()).transaction(['docs', 'archivos'], modo);
  } catch {
    // iOS a veces corta la conexión mientras la app está en segundo plano: se abre otra vez.
    conexion = null;
    t = (await abrirBase()).transaction(['docs', 'archivos'], modo);
  }
  return new Promise((ok, mal) => {
    const pedido = fn(t.objectStore('docs'), t.objectStore('archivos'));
    t.oncomplete = () => ok(pedido?.result);
    t.onabort = () => mal(t.error);
  });
}

const leerDoc = id => base('readonly', docs => docs.get(id));
const leerDocs = () => base('readonly', docs => docs.getAll());
const leerArchivo = clave => base('readonly', (_, archivos) => archivos.get(clave));
const todoDe = (...clave) => IDBKeyRange.bound(clave, [...clave, []]);

function cambiarDoc(docs, id, cambio) {
  docs.get(id).onsuccess = e => {
    const doc = e.target.result;
    if (doc) { cambio(doc); docs.put(doc); } // si ya se borró, no revive
  };
}

/* ---------- Agregar PDF ---------- */

// No se usa getTextContent(): recorre el texto con "for await", que falla en Safari.
async function leerItems(pagina) {
  const items = [];
  const lector = pagina.streamTextContent().getReader();
  for (;;) {
    const { done, value } = await lector.read();
    if (done) return items;
    items.push(...value.items);
  }
}

async function leerPdf(archivo) {
  const pdfjs = await import('./lib/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('lib/pdf.worker.min.mjs', import.meta.url).href;
  const tarea = pdfjs.getDocument({ data: await archivo.arrayBuffer() });
  try {
    const pdf = await tarea.promise;
    const paginas = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const lineas = [];
      let t = '', y = null;
      for (const item of await leerItems(await pdf.getPage(n))) {
        if (item.str.trim()) y ??= item.transform[5];
        t += item.str;
        if (item.hasEOL) { lineas.push({ t, y }); t = ''; y = null; }
      }
      lineas.push({ t, y });
      paginas.push(lineas);
    }
    return dividir(limpiar(paginas));
  } finally {
    tarea.destroy();
  }
}

async function agregar(archivo) {
  avisar('Leyendo ' + archivo.name + '…');
  let frases;
  try {
    frases = await leerPdf(archivo);
  } catch (e) {
    console.error(e);
    return avisar(e.name === 'PasswordException'
      ? `“${archivo.name}” tiene contraseña. Guarda una copia sin contraseña y agrégala.`
      : e.name === 'InvalidPDFException'
      ? `“${archivo.name}” no es un PDF válido o está dañado.`
      : `La app no pudo leer “${archivo.name}”. Detalle del error: ${e.message}`);
  }
  if (!frases.length) return avisar(`“${archivo.name}” no tiene texto: parece un documento escaneado.`);

  const id = crypto.randomUUID();
  try {
    await base('readwrite', (docs, archivos) => {
      docs.put({ id, titulo: archivo.name.replace(/\.pdf$/i, ''), creado: Date.now(), frases: frases.length, hechas: 0, dur: 0, pos: 0, listo: false });
      archivos.put(archivo, [id, 'pdf']);
      archivos.put(frases, [id, 'texto']);
    });
  } catch (e) {
    return avisar(explicar(e));
  }
  navigator.storage?.persist?.();
  avisar('');
  encolar(id);
}

/* ---------- Generar audio ---------- */

const cola = [];
let enCurso = null; // { id, texto, cancelar }

async function encolar(id) {
  cola.push(id);
  await pintar();
  if (enCurso) return;
  while (cola.length) {
    const siguiente = cola.shift();
    enCurso = { id: siguiente, texto: 'Preparando la voz…' };
    await pintar();
    await noDormir();
    try {
      await generar(siguiente);
    } catch (e) {
      console.error(e);
      avisar(explicar(e));
    }
    enCurso = null;
  }
  bloqueo?.release();
  bloqueo = null;
  pintar();
}

function explicar(e) {
  if (e?.name === 'QuotaExceededError') return 'No queda espacio en el teléfono. Borra algún audio y toca Continuar.';
  if (!navigator.onLine) return 'Sin conexión. Para generar audio por primera vez hace falta internet; después toca Continuar.';
  return 'Se detuvo la generación: ' + (e?.message ?? e) + '. Lo avanzado quedó guardado; toca Continuar.';
}

function interpretar(textos) {
  const worker = new Worker(new URL('fonemas-worker.js', import.meta.url), { type: 'module' });
  return new Promise((ok, mal) => {
    worker.onerror = e => mal(new Error(e.message || 'no se pudo interpretar el texto'));
    worker.onmessage = ({ data }) => (data.error ? mal(new Error(data.error)) : ok(data.ids));
    worker.postMessage(textos);
  }).finally(() => worker.terminate());
}

async function generar(id) {
  const doc = await leerDoc(id);
  const frases = await leerArchivo([id, 'texto']);
  if (!doc || doc.listo || enCurso.cancelado) return;
  const pendientes = frases.slice(doc.hechas);
  localStorage.etapa = 'interpretar el texto'; // si iOS cierra la app, al volver se sabe en qué iba
  const ids = await interpretar(pendientes.map(f => f.t)).finally(() => localStorage.removeItem('etapa'));
  if (enCurso.cancelado) return;
  const worker = new Worker(new URL('voz-worker.js', import.meta.url), { type: 'module' });
  let inicio;
  try {
    await new Promise((ok, mal) => {
      enCurso.cancelar = ok;
      worker.onerror = e => mal(new Error(e.message || 'no se pudo iniciar la voz'));
      worker.onmessage = async ({ data: m }) => {
        try {
          if (m.error) throw new Error(m.error);
          if (m.descarga) progreso(`Descargando la voz (solo una vez): ${Math.floor(m.descarga * 100)} %`);
          if (m.etapa) {
            localStorage.etapa = m.etapa;
            if (m.etapa === 'cargar la voz') {
              progreso('Preparando la voz…');
              inicio = Date.now();
            }
          }
          if (m.mp3) {
            await base('readwrite', (docs, archivos) => {
              archivos.put(m.mp3, [id, 'seg', m.i]);
              // Si falló el trozo anterior no se avanza: así nunca queda un hueco en el audio.
              cambiarDoc(docs, id, d => { if (d.hechas === m.i) { d.hechas++; d.dur += m.segundos; } });
            });
            const hechas = m.i + 1;
            const falta = (Date.now() - inicio) / (hechas - doc.hechas) * (frases.length - hechas);
            progreso(`Generando audio: ${Math.floor(hechas / frases.length * 100)} %. Quedan ${minutos(falta / 1000)}. Deja la app abierta.`, hechas / frases.length);
          }
          if (m.listo) {
            await unir(id);
            ok();
          }
        } catch (e) { mal(e); }
      };
      worker.postMessage({ frases: pendientes.map((f, n) => ({ ids: ids[n], fin: f.fin })), desde: doc.hechas, esIphone, hilos: crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1 });
    });
  } finally {
    worker.terminate();
    localStorage.removeItem('etapa');
  }
}

// Junta los trozos en un solo MP3. Todo en una transacción: o queda completo o no cambia nada.
const unir = id => base('readwrite', (docs, archivos) => {
  archivos.getAll(todoDe(id, 'seg')).onsuccess = e => {
    archivos.put(new Blob(e.target.result, { type: 'audio/mpeg' }), [id, 'mp3']);
    archivos.delete(todoDe(id, 'seg'));
    cambiarDoc(docs, id, d => { d.listo = true; });
  };
});

let bloqueo;
async function noDormir() {
  // Al bloquearse la pantalla, iOS congela la generación.
  bloqueo = await navigator.wakeLock?.request('screen').catch(() => null);
}

/* ---------- Biblioteca ---------- */

function avisar(texto) {
  $('aviso').textContent = texto;
  $('aviso').hidden = !texto;
}

function minutos(s) {
  return s < 60 ? 'menos de 1 min' : Math.round(s / 60) + ' min';
}

function reloj(s) {
  s = Math.floor(s || 0);
  const mm = Math.floor(s / 60) % 60, ss = String(s % 60).padStart(2, '0');
  return s >= 3600 ? `${Math.floor(s / 3600)}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
}

function progreso(texto, valor) {
  enCurso.texto = texto;
  const li = document.querySelector('li[data-activo]');
  if (!li) return;
  li.querySelector('p').textContent = texto;
  if (valor) li.querySelector('progress').value = valor;
}

function crear(etiqueta, clase, texto, alTocar) {
  const el = document.createElement(etiqueta);
  el.className = clase;
  el.textContent = texto;
  if (alTocar) el.onclick = alTocar;
  return el;
}

async function pintar() {
  const docs = (await leerDocs()).sort((a, b) => b.creado - a.creado);
  $('vacia').hidden = docs.length > 0;
  $('probar').hidden = docs.some(d => d.id === 'prueba');
  $('lista').replaceChildren(...docs.map(doc => {
    const li = document.createElement('li');
    const activo = enCurso?.id === doc.id;
    const estado = doc.listo
      ? (doc.pos > 1 ? `Vas en ${reloj(doc.pos)} de ${reloj(doc.dur)}` : `Dura ${reloj(doc.dur)}`)
      : activo ? enCurso.texto
      : cola.includes(doc.id) ? 'En espera'
      : `Sin terminar: ${Math.floor(doc.hechas / doc.frases * 100)} %`;
    li.append(crear('h2', '', doc.titulo), crear('p', '', estado));
    if (activo) {
      li.dataset.activo = '';
      const barra = document.createElement('progress');
      barra.value = doc.hechas / doc.frases;
      barra.setAttribute('aria-label', 'Progreso del audio');
      li.append(barra);
    }
    const botones = document.createElement('div');
    if (doc.listo) botones.append(crear('button', 'abrir', 'Escuchar', () => abrir(doc.id)));
    else if (!activo && !cola.includes(doc.id)) botones.append(crear('button', 'abrir', 'Continuar', () => { avisar(''); encolar(doc.id); }));
    const borrarlo = crear('button', 'borrar', 'Borrar', () => borrar(doc));
    borrarlo.setAttribute('aria-label', 'Borrar ' + doc.titulo);
    botones.append(borrarlo);
    li.append(botones);
    return li;
  }));
}

async function borrar(doc) {
  if (!confirm(`¿Borrar “${doc.titulo}” y su audio de este teléfono?`)) return;
  if (cola.includes(doc.id)) cola.splice(cola.indexOf(doc.id), 1);
  if (enCurso?.id === doc.id) { enCurso.cancelado = true; enCurso.cancelar?.(); }
  if (sonando?.id === doc.id) {
    sonando = null;
    audio.pause();
    audio.removeAttribute('src');
  }
  await base('readwrite', (docs, archivos) => { docs.delete(doc.id); archivos.delete(todoDe(doc.id)); });
  pintar();
}

// Audio corto ya grabado: pasa por el mismo camino que cualquier PDF, sin descargar la voz.
async function abrirPrueba() {
  try {
    const r = await fetch('prueba.mp3');
    if (!r.ok) throw new Error(r.status);
    const mp3 = new Blob([await r.arrayBuffer()], { type: 'audio/mpeg' });
    await base('readwrite', (docs, archivos) => {
      docs.put({ id: 'prueba', titulo: 'Prueba de pantalla bloqueada', creado: Date.now(), frases: 1, hechas: 1, dur: mp3.size * 8 / 48000, pos: 0, listo: true });
      archivos.put(mp3, ['prueba', 'mp3']);
    });
    await abrir('prueba');
  } catch (e) {
    console.error(e);
    avisar('No se pudo cargar la prueba. Revisa la conexión y vuelve a intentarlo.');
  }
}

/* ---------- Reproductor ---------- */

let sonando = null;   // doc abierto
let pendiente = null; // posición que se aplicará cuando el audio esté cargado
let fallo = false;

const posicion = () => pendiente ?? audio.currentTime;
const duracion = () => (Number.isFinite(audio.duration) ? audio.duration : sonando?.dur ?? 0);

async function cargar(id) {
  const [doc, mp3] = [await leerDoc(id), await leerArchivo([id, 'mp3'])];
  if (audio.src) URL.revokeObjectURL(audio.src);
  fallo = false;
  sonando = doc;
  pendiente = doc.pos;
  audio.src = URL.createObjectURL(mp3);
  fijarVelocidad(localStorage.velocidad || 1);
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: doc.titulo,
      artist: 'Estudio por Voz',
      artwork: [{ src: 'iconos/icono-512.png', sizes: '512x512', type: 'image/png' }],
    });
  }
}

async function abrir(id) {
  if (sonando?.id !== id) {
    await guardarPosicion();
    audio.pause();
    await cargar(id);
  }
  $('titulo').textContent = sonando.titulo;
  $('biblioteca').hidden = true;
  $('reproductor').hidden = false;
  scrollTo(0, 0);
  $('titulo').focus();
  pintarTiempo();
}

async function guardarPosicion() {
  if (!sonando) return;
  const { id } = sonando, pos = audio.ended ? 0 : posicion();
  await base('readwrite', docs => cambiarDoc(docs, id, d => { d.pos = pos; }));
}

async function reproducir() {
  try {
    if (fallo) await cargar(sonando.id);
    await audio.play();
  } catch (e) {
    if (e.name !== 'AbortError') console.error(e);
  }
}

function irA(t) {
  t = Math.max(0, Math.min(t, duracion()));
  if (audio.readyState) audio.currentTime = t;
  else pendiente = t;
  pintarTiempo();
}

function fijarVelocidad(v) {
  localStorage.velocidad = v;
  audio.defaultPlaybackRate = audio.playbackRate = Number(v);
  for (const b of $('velocidades').querySelectorAll('button')) b.setAttribute('aria-pressed', b.value === String(v));
}

let arrastrando = false;
function pintarTiempo() {
  const t = arrastrando ? Number($('barra').value) : posicion(), total = duracion();
  $('barra').max = Math.max(1, Math.floor(total));
  if (!arrastrando) $('barra').value = t;
  $('barra').setAttribute('aria-valuetext', `${reloj(t)} de ${reloj(total)}`);
  $('actual').textContent = reloj(t);
  $('total').textContent = reloj(total);
}

function avisarAlSistema() {
  if (!('mediaSession' in navigator)) return;
  navigator.mediaSession.playbackState = audio.paused ? 'paused' : 'playing';
  if (Number.isFinite(audio.duration)) {
    navigator.mediaSession.setPositionState?.({
      duration: audio.duration,
      playbackRate: audio.playbackRate,
      position: Math.min(audio.currentTime, audio.duration),
    });
  }
}

audio.onloadedmetadata = () => {
  if (pendiente !== null) audio.currentTime = pendiente;
  pendiente = null;
  pintarTiempo();
  avisarAlSistema();
};
let ultimoGuardado = 0;
audio.ontimeupdate = () => {
  if (!$('reproductor').hidden) pintarTiempo();
  if (!audio.paused && Date.now() - ultimoGuardado > 5000) {
    ultimoGuardado = Date.now();
    guardarPosicion();
  }
};
audio.onplay = audio.onpause = () => {
  $('play').setAttribute('aria-label', audio.paused ? 'Reproducir' : 'Pausar');
  $('dibujo').setAttribute('d', audio.paused ? 'M8 5v14l11-7z' : 'M6 5h4v14H6zM14 5h4v14h-4z');
  avisarAlSistema();
  if (audio.paused) guardarPosicion();
};
audio.onseeked = () => { avisarAlSistema(); guardarPosicion(); };
audio.onratechange = avisarAlSistema;
audio.onended = guardarPosicion;
audio.onerror = () => { if (sonando) fallo = true; }; // el próximo toque en reproducir lo recarga

if ('mediaSession' in navigator) {
  const acciones = {
    play: reproducir,
    pause: () => audio.pause(),
    seekbackward: () => irA(posicion() - 15),
    seekforward: () => irA(posicion() + 15),
    seekto: d => irA(d.seekTime),
  };
  for (const [nombre, accion] of Object.entries(acciones)) {
    try { navigator.mediaSession.setActionHandler(nombre, accion); } catch { /* el navegador no la conoce */ }
  }
}
// Suena aunque el interruptor de silencio esté activado.
if (navigator.audioSession) navigator.audioSession.type = 'playback';

/* ---------- Botones ---------- */

for (const v of ['0.75', '1', '1.25', '1.5', '1.75', '2']) {
  const b = crear('button', '', v.replace('.', ',') + '×', () => fijarVelocidad(v));
  b.value = v;
  $('velocidades').append(b);
}
$('play').onclick = () => (audio.paused ? reproducir() : audio.pause());
$('atras').onclick = () => irA(posicion() - 15);
$('adelante').onclick = () => irA(posicion() + 15);
$('barra').oninput = () => { arrastrando = true; pintarTiempo(); };
$('barra').onchange = () => { arrastrando = false; irA(Number($('barra').value)); };
$('volver').onclick = async () => {
  await guardarPosicion();
  await pintar();
  $('reproductor').hidden = true;
  $('biblioteca').hidden = false;
};
$('probar').onclick = abrirPrueba;
$('archivo').onchange = async e => {
  const elegidos = [...e.target.files];
  e.target.value = '';
  for (const archivo of elegidos) await agregar(archivo);
};

document.addEventListener('visibilitychange', () => {
  if (document.hidden) guardarPosicion();
  else if (enCurso) noDormir();
});

$('instalar').hidden = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true || !esIphone;
if (localStorage.etapa) {
  avisar(`La última vez la app se cerró al ${localStorage.etapa} (versión 4). Lo avanzado quedó guardado: toca Continuar.`);
  localStorage.removeItem('etapa');
}
// En la primera visita la voz usaría un solo núcleo: se recarga una vez, salvo que ya haya algo en marcha.
if (navigator.serviceWorker && !navigator.serviceWorker.controller) {
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!enCurso && $('aviso').hidden && $('reproductor').hidden) location.reload();
  }, { once: true });
}
navigator.serviceWorker?.register('sw.js').catch(console.error);
pintar().catch(e => { console.error(e); avisar('No se pudo abrir la biblioteca. Cierra la app y vuelve a abrirla.'); });
