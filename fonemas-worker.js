// Convierte frases en los sonidos que entiende la voz. Va en un proceso aparte, que se cierra
// antes de cargar la voz, para no sumar la memoria de ambos en el iPhone.
import crearFonemizador from './lib/fonemas.js';

async function interpretar(textos) {
  const salida = [];
  const modulo = await crearFonemizador({
    print: linea => salida.push(JSON.parse(linea).phoneme_ids),
    printErr: console.warn,
    locateFile: f => new URL('lib/' + f.replace('piper_phonemize', 'fonemas'), import.meta.url).href,
  });
  modulo.callMain(['-l', 'es-419', '--input', JSON.stringify(textos.map(text => ({ text }))), '--espeak_data', '/espeak-ng-data']);
  if (salida.length !== textos.length) throw new Error('no se pudo interpretar el texto');
  return salida;
}

onmessage = async ({ data: textos }) => {
  try {
    const ids = [];
    while (ids.length < textos.length) {
      // Lotes de hasta 8000 letras: el fonemizador no admite mucho más de 16000.
      const lote = [];
      for (let letras = 0; ids.length + lote.length < textos.length;) {
        const t = textos[ids.length + lote.length];
        letras += t.length + 12; // cada frase ocupa algo más que sus letras
        if (lote.length && letras > 8000) break;
        lote.push(t);
      }
      ids.push(...await interpretar(lote));
    }
    postMessage({ ids });
  } catch (e) {
    postMessage({ error: e?.message ?? String(e) });
  }
};
