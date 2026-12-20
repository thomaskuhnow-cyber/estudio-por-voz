// Limpieza del texto del PDF. Funciones puras: se prueban con "node texto.test.mjs".

const NUMERO_DE_PAGINA = /^[\s\-–—|]*(p[áa]g(ina|\.)?\s*)?\d{1,4}(\s*(de|\/)\s*\d{1,4})?[\s\-–—|]*$/i;
const TERMINA_ORACION = /[.!?:…]["”»')\]]*$/;
const ABREVIATURA = /(^|[\s(])(Dr|Dra|Sr|Sra|Srta|Prof|Arts?|Núm|Nro|Págs?|p|pp|Ej|vs|Cap|Fig|Vol|Ed|Inc|[A-ZÁÉÍÓÚÑ])\.\s*$/iu;
const MAX = 200; // frases más largas gastan demasiada memoria en el celular

// paginas: [[{ t: 'texto de la línea', y: altura }]]  →  ['párrafo', ...]
export function limpiar(paginas) {
  const parrafos = [];
  let actual = '';
  const cerrar = () => {
    const p = actual
      .replace(/\u00AD\n?/g, '')
      .replace(/(\p{L})[-‐]\n(?=\p{Ll})/gu, '$1')
      .replace(/\s+/g, ' ')
      .trim();
    if (p) parrafos.push(p);
    actual = '';
  };

  for (const pagina of paginas) {
    const lineas = pagina.map(l => ({ t: l.t.trim(), y: l.y })).filter(l => l.t);
    if (lineas.length && NUMERO_DE_PAGINA.test(lineas[0].t)) lineas.shift();
    if (lineas.length && NUMERO_DE_PAGINA.test(lineas.at(-1).t)) lineas.pop();

    const saltos = lineas.slice(1).map((l, i) => lineas[i].y - l.y);
    const normal = [...saltos].sort((a, b) => a - b)[saltos.length >> 1];
    lineas.forEach((l, i) => {
      const parrafoNuevo = i ? saltos[i - 1] > normal * 1.4 : TERMINA_ORACION.test(actual.trim());
      if (parrafoNuevo) cerrar();
      actual += l.t + '\n';
    });
  }
  cerrar();
  return parrafos;
}

// ['párrafo', ...]  →  [{ t: 'frase', fin: true si cierra el párrafo }]
export function dividir(parrafos) {
  const segmentador = new Intl.Segmenter('es', { granularity: 'sentence' });
  return parrafos.flatMap(parrafo => {
    const frases = [];
    for (const { segment } of segmentador.segment(parrafo)) {
      if (frases.length && ABREVIATURA.test(frases.at(-1))) frases[frases.length - 1] += segment;
      else frases.push(segment);
    }
    const cortas = frases.flatMap(cortar).filter(f => /[\p{L}\p{N}]/u.test(f));
    return cortas.map((t, i) => ({ t, fin: i === cortas.length - 1 }));
  });
}

function cortar(frase) {
  const partes = [];
  let resto = frase.trim();
  while (resto.length > MAX) {
    const trozo = resto.slice(0, MAX);
    const signo = Math.max(trozo.lastIndexOf(', '), trozo.lastIndexOf('; '), trozo.lastIndexOf(': '));
    const espacio = trozo.lastIndexOf(' ');
    const corte = signo > MAX / 3 ? signo + 1 : espacio > 0 ? espacio : MAX;
    partes.push(resto.slice(0, corte).trim());
    resto = resto.slice(corte).trim();
  }
  return [...partes, resto];
}
