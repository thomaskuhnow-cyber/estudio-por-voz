// Convierte frases en MP3 con Piper, sin salir del teléfono.
import crearFonemizador from './lib/piper_phonemize.js';
import { Mp3Encoder } from './lib/lamejs.js';

// Voz es_MX "ald" (dominio público). El enlace apunta a una versión fija para que nunca cambie.
const VOZ = 'https://huggingface.co/rhasspy/piper-voices/resolve/c6f97394e50f7b497d4c739188a49a0f1b532767/es/es_MX/ald/medium/es_MX-ald-medium.onnx';
const VOZ_BYTES = 63221984;
const HZ = 22050;
const ESCALAS = [0.5, 1, 0.333]; // ajustes recomendados por el autor de la voz
const KBPS = 48; // unos 22 MB por hora

async function cargarVoz() {
  const cache = await caches.open('voz-ald-medium');
  const guardada = await cache.match(VOZ);
  if (guardada) return new Uint8Array(await guardada.arrayBuffer());

  const r = await fetch(VOZ);
  if (!r.ok) throw new Error('No se pudo descargar la voz (' + r.status + ')');
  postMessage({ etapa: 'descargar la voz' });
  const datos = new Uint8Array(VOZ_BYTES);
  let n = 0;
  for (const lector = r.body.getReader(); ;) {
    const { done, value } = await lector.read();
    if (done) break;
    datos.set(value, n);
    n += value.length;
    postMessage({ descarga: n / VOZ_BYTES });
  }
  if (n !== VOZ_BYTES) throw new Error('La descarga de la voz quedó incompleta');
  postMessage({ etapa: 'guardar la voz' });
  // Si no cabe en la caché se sigue igual: solo habrá que descargarla otra vez.
  await cache.put(VOZ, new Response(datos)).catch(console.warn);
  return datos;
}

// Safari puede agotar la memoria del iPhone al optimizar las funciones enormes de las versiones
// nuevas de este motor (WebKit 304810, onnxruntime 26827). Ahí se usa la 1.18, de un solo núcleo.
async function crearSesion(esIphone, hilos) {
  const ort = await (esIphone ? import('./lib/ort-iphone.min.mjs') : import('./lib/ort.wasm.bundle.min.mjs'));
  const lib = f => new URL('lib/' + f, import.meta.url).href;
  ort.env.wasm.numThreads = esIphone ? 1 : hilos;
  ort.env.wasm.wasmPaths = esIphone ? { 'ort-wasm-simd.wasm': lib('ort-wasm-simd.wasm') } : { wasm: lib('ort-wasm-simd-threaded.wasm') };
  const voz = await cargarVoz();
  postMessage({ etapa: 'cargar la voz' });
  return { ort, sesion: await ort.InferenceSession.create(voz) };
}

async function fonemas(textos) {
  const salida = [];
  // Una instancia por lote: al reutilizarla falla después de unas 90 llamadas.
  const modulo = await crearFonemizador({
    print: linea => salida.push(JSON.parse(linea).phoneme_ids),
    printErr: console.warn,
    locateFile: f => new URL('lib/' + f, import.meta.url).href,
  });
  modulo.callMain(['-l', 'es-419', '--input', JSON.stringify(textos.map(text => ({ text }))), '--espeak_data', '/espeak-ng-data']);
  if (salida.length !== textos.length) throw new Error('No se pudo interpretar el texto');
  return salida;
}

function aMp3(voz, pausa) {
  const pcm = new Int16Array(voz.length + Math.round(pausa * HZ));
  for (let i = 0; i < voz.length; i++) pcm[i] = Math.max(-1, Math.min(1, voz[i])) * 32767;
  const codificador = new Mp3Encoder(1, HZ, KBPS);
  const partes = [];
  for (let i = 0; i < pcm.length; i += 1152) partes.push(codificador.encodeBuffer(pcm.subarray(i, i + 1152)));
  partes.push(codificador.flush());
  return { mp3: new Blob(partes), segundos: pcm.length / HZ };
}

onmessage = async ({ data: { frases, desde, esIphone, hilos } }) => {
  try {
    const { ort, sesion } = await crearSesion(esIphone, hilos);

    for (let i = desde; i < frases.length;) {
      // Lotes de hasta 8000 letras: el fonemizador no admite mucho más de 16000.
      const lote = [];
      for (let letras = 0; i + lote.length < frases.length; ) {
        letras += frases[i + lote.length].t.length;
        if (lote.length && letras > 8000) break;
        lote.push(frases[i + lote.length].t);
      }
      postMessage({ etapa: 'interpretar el texto' });
      for (const ids of await fonemas(lote)) {
        postMessage({ etapa: `generar la frase ${i + 1} de ${frases.length}` });
        const entrada = new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]);
        const { output } = await sesion.run({
          input: entrada,
          input_lengths: new ort.Tensor('int64', BigInt64Array.of(BigInt(ids.length)), [1]),
          scales: new ort.Tensor('float32', Float32Array.from(ESCALAS), [3]),
        });
        const { mp3, segundos } = aMp3(output.data, frases[i].fin ? 0.6 : 0.25);
        postMessage({ i, mp3: await mp3.arrayBuffer(), segundos });
        i++;
      }
    }
    postMessage({ listo: true });
  } catch (e) {
    postMessage({ error: e?.message ?? String(e) });
  }
};
