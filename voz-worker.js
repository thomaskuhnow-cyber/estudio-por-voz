// Convierte frases en MP3 con Piper, sin salir del teléfono.
import { Mp3Encoder } from './lib/lamejs.js';

// Voz es_ES "davefx" (CC0). El enlace apunta a una versión fija para que nunca cambie.
const VOZ = 'https://huggingface.co/rhasspy/piper-voices/resolve/c6f97394e50f7b497d4c739188a49a0f1b532767/es/es_ES/davefx/medium/es_ES-davefx-medium.onnx';
const VOZ_BYTES = 63221984;
const HZ = 22050;
const ESCALAS = [0.5, 1, 0.333]; // ajustes recomendados por el autor de la voz
const KBPS = 48; // unos 22 MB por hora

async function cargarVoz() {
  await caches.delete('voz-ald-medium'); // la voz anterior: libera 63 MB
  const cache = await caches.open('voz-davefx-medium');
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
// nuevas de este motor (WebKit 304810, onnxruntime 26827). Ahí se usa la 1.18, de un solo núcleo
// y con esas funciones rellenadas hasta 160 000 bytes: Safari no optimiza las que pasan de 100 000.
async function crearSesion(esIphone, hilos) {
  const ort = await (esIphone ? import('./lib/ort-iphone.min.mjs') : import('./lib/ort.wasm.bundle.min.mjs'));
  const lib = f => new URL('lib/' + f, import.meta.url).href;
  ort.env.wasm.numThreads = esIphone ? 1 : hilos;
  ort.env.wasm.wasmPaths = esIphone ? { 'ort-wasm-simd.wasm': lib('ort-iphone.wasm') } : { wasm: lib('ort-wasm-simd-threaded.wasm') };
  const voz = await cargarVoz();
  postMessage({ etapa: 'cargar la voz' });
  return { ort, sesion: await ort.InferenceSession.create(voz) };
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

    for (const [n, { ids, fin }] of frases.entries()) {
      const i = desde + n;
      postMessage({ etapa: `generar la frase ${i + 1}` });
      const { output } = await sesion.run({
        input: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
        input_lengths: new ort.Tensor('int64', BigInt64Array.of(BigInt(ids.length)), [1]),
        scales: new ort.Tensor('float32', Float32Array.from(ESCALAS), [3]),
      });
      const { mp3, segundos } = aMp3(output.data, fin ? 0.6 : 0.25);
      postMessage({ i, mp3: await mp3.arrayBuffer(), segundos });
    }
    postMessage({ listo: true });
  } catch (e) {
    postMessage({ error: e?.message ?? String(e) });
  }
};
