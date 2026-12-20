// Convierte frases en MP3 con Piper, sin salir del teléfono.
import * as ort from './lib/ort.wasm.bundle.min.mjs';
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
  // Si no cabe en la caché se sigue igual: solo habrá que descargarla otra vez.
  await cache.put(VOZ, new Response(datos)).catch(console.warn);
  return datos;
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

onmessage = async ({ data: { frases, desde, hilos } }) => {
  try {
    ort.env.wasm.numThreads = hilos;
    ort.env.wasm.wasmPaths = { wasm: new URL('lib/ort-wasm-simd-threaded.wasm', import.meta.url).href };
    const voz = await cargarVoz();
    postMessage({ cargando: true });
    const sesion = await ort.InferenceSession.create(voz);

    for (let i = desde; i < frases.length;) {
      // Lotes de hasta 8000 letras: el fonemizador no admite mucho más de 16000.
      const lote = [];
      for (let letras = 0; i + lote.length < frases.length; ) {
        letras += frases[i + lote.length].t.length;
        if (lote.length && letras > 8000) break;
        lote.push(frases[i + lote.length].t);
      }
      for (const ids of await fonemas(lote)) {
        const entrada = new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]);
        const { output } = await sesion.run({
          input: entrada,
          input_lengths: new ort.Tensor('int64', [BigInt(ids.length)], [1]),
          scales: new ort.Tensor('float32', ESCALAS, [3]),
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
