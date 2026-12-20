# Estudio por Voz

Convierte tus PDF en audio dentro del propio iPhone y los reproduce como un audiolibro, también sin señal. No tiene costo, ni cuentas, ni servidores: tus PDF nunca salen del teléfono.

Necesitas un iPhone con **iOS 17.5 o posterior** (Ajustes → General → Información) y un computador para publicarla una sola vez.

## 1. Publicarla en GitHub Pages (unos 10 minutos)

1. En el computador, entra a <https://github.com> y crea una cuenta gratis, o inicia sesión.
2. Arriba a la derecha, toca **+** y luego **New repository**.
3. En **Repository name** escribe `estudio-por-voz`. Deja marcado **Public** (el plan gratis lo exige; solo se ve el código de la app, nunca tus PDF). Toca **Create repository**.
4. En la página que aparece, toca el enlace **uploading an existing file**.
5. Abre en tu computador la carpeta `estudio-por-voz`. Selecciona **todo lo que hay dentro** (Ctrl + A), incluidas las carpetas `lib` e `iconos`, y arrástralo a la página. No arrastres la carpeta `estudio-por-voz` completa: `index.html` tiene que quedar en el primer nivel.
6. Espera a que suban todos los archivos (son unos 35 MB) y toca **Commit changes**.
7. Comprueba que en la lista se vean `index.html`, `lib` e `iconos`.
8. Ve a **Settings** (en la barra del repositorio) → **Pages** (menú de la izquierda).
9. En **Source** elige **Deploy from a branch**. En **Branch** elige **main** y **/ (root)**. Toca **Save**.
10. Espera un par de minutos y recarga. Arriba aparecerá tu dirección, parecida a `https://TU-USUARIO.github.io/estudio-por-voz/`.

## 2. Instalarla en el iPhone

1. Abre esa dirección en **Safari**, con wifi.
2. Toca **Compartir** → **Agregar a pantalla de inicio** → **Agregar**.
3. Abre la app desde su ícono, espera unos segundos, ciérrala por completo (desliza hacia arriba y quítala) y ábrela de nuevo. Desde esa segunda vez puede abrir sin señal y generar audio más rápido.

Agrega tus PDF siempre en la app instalada: lo que guardes en Safari no pasa a ella.

## 3. Lista de pruebas en el iPhone

### A. Pantalla bloqueada (haz esto primero)

Toca **Probar pantalla bloqueada** y luego reproducir. Es una grabación de dos minutos que usa el mismo reproductor que tus PDF y no descarga la voz.

- [ ] Bloqueo con el botón lateral y la voz **sigue hasta el final**.
- [ ] La pantalla de bloqueo muestra el título y los controles.
- [ ] Desde ahí puedo pausar y continuar.
- [ ] Desde ahí puedo retroceder y avanzar 15 segundos (el ícono puede mostrar otro número).
- [ ] El botón de los audífonos pausa y continúa.
- [ ] Suena con el interruptor de silencio activado.
- [ ] Sigue sonando al abrir otra app.
- [ ] Pauso con la pantalla bloqueada, espero 5 minutos y continúo desde ahí. Si iOS cerró la app, basta con abrirla: recuerda la posición.

**Si la voz se corta al bloquear, no sigas.** Anota el modelo, la versión de iOS y en qué segundo se cortó.

### B. Un PDF corto (2 o 3 páginas, con wifi)

- [ ] Agrego el PDF. La primera vez descarga la voz (63 MB).
- [ ] Veo avanzar el porcentaje y el tiempo restante.
- [ ] El audio se entiende y no lee los números de página.
- [ ] Anoto cuánto demoró y cuánto dura el audio, para calcular los PDF largos.
- [ ] Cierro la app a la mitad de otra generación, la abro, toco **Continuar** y sigue donde iba.

### C. Uso real

- [ ] Las velocidades de 0,75× a 2× funcionan, también con la pantalla bloqueada.
- [ ] Cierro la app por completo, la abro y cada audio recuerda su posición.
- [ ] En modo avión, la app abre y reproduce.
- [ ] Después de una llamada puedo continuar.
- [ ] Un PDF largo se genera completo.

## Consejos

- **Genera el audio en casa**, con el teléfono cargando y la app abierta. iOS congela la generación si bloqueas la pantalla o cambias de app; lo avanzado no se pierde.
- Una hora de audio ocupa unos 22 MB.
- Borrar la app borra también los audios. Conserva tus PDF originales.
- Los PDF escaneados (fotos de páginas) no tienen texto y no sirven.

## Para cambiar la app

Al reemplazar cualquier archivo en GitHub, edita también `sw.js` y sube el número de `app-v1` a `app-v2`, y así sucesivamente. Sin eso, el iPhone seguirá usando la versión anterior.

`node texto.test.mjs` prueba la limpieza del texto.

## Licencias de lo incluido

pdf.js (Apache 2.0), ONNX Runtime Web (MIT), lamejs (LGPL 3.0), piper-wasm (MIT, incluye espeak-ng, GPL 3.0). La voz `es_MX-ald-medium` es de dominio público y se descarga desde Hugging Face.
