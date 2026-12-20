import assert from 'node:assert/strict';
import { limpiar, dividir } from './texto.js';

const pagina = (...lineas) => lineas.map((l, i) => (Array.isArray(l) ? { t: l[0], y: l[1] } : { t: l, y: 800 - i * 14 }));

// une guiones de fin de línea, también entre páginas, y quita números de página
assert.deepEqual(
  limpiar([pagina('La consti-', 'tución de 1980 fue modifi-', '12'), pagina('Página 13 de 40', 'cada varias veces.')]),
  ['La constitución de 1980 fue modificada varias veces.'],
);
// no toca guiones reales ni años que terminan un párrafo, ni números a mitad de página
assert.deepEqual(limpiar([pagina('El tratado chileno-', 'Argentino se firmó en', '1984.')]), ['El tratado chileno- Argentino se firmó en 1984.']);
assert.deepEqual(limpiar([pagina('Eran', '25', 'personas.')]), ['Eran 25 personas.']);
// un espacio vertical mayor separa párrafos
assert.deepEqual(
  limpiar([pagina(['Introducción', 800], ['Primera línea', 770], ['segunda línea', 756], ['tercera.', 742])]),
  ['Introducción', 'Primera línea segunda línea tercera.'],
);
assert.deepEqual(limpiar([[], pagina('7')]), []);

// abreviaturas no cortan la frase
assert.deepEqual(dividir(['El Dr. Pérez citó el art. 5 del código. Luego salió.']), [
  { t: 'El Dr. Pérez citó el art. 5 del código.', fin: false },
  { t: 'Luego salió.', fin: true },
]);
// frases larguísimas se cortan sin perder texto
const larga = 'palabra larga, '.repeat(100).trim();
const partes = dividir([larga]).map(f => f.t);
assert.ok(partes.every(p => p.length <= 200));
assert.equal(partes.join(' '), larga);
assert.equal(dividir(['x'.repeat(1000)]).map(f => f.t).join(''), 'x'.repeat(1000));

console.log('Todo bien');
