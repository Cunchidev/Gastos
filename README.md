# Gastos

Aplicación web para clasificar los movimientos de una cuenta del banco por categoría y
ámbito (autónomo, familiar…) y ver cuánto se va en cada cosa. Hecha por **Cunchidev**.

**Los datos no salen del ordenador de quien la usa.** La página no tiene servidor ni cuentas:
todo se guarda en un fichero `gastos-datos.json` que elige cada persona, mediante la File
System Access API (Chrome o Edge en ordenador). Instalada como aplicación, Chrome recuerda el
permiso de ese fichero y no lo vuelve a pedir.

Se usa en `https://cunchidev.github.io/Gastos/`.

## Qué hay

- `docs/`: la web tal cual, sin compilar. GitHub Pages la sirve desde ahí (rama `main`, carpeta `/docs`).
  - `index.html`: el marcado y los estilos.
  - `app.js`: toda la lógica. `tema.js`: lo que tiene que pasar antes de pintar (tema y no arrancar dentro de otra web).
  - `de-serie.js`: categorías, ámbitos y reglas con los que empieza un fichero nuevo. Nada personal.
  - `manifest.webmanifest`, `sw.js` e iconos: para instalarla y que abra sin conexión.
  - `plantilla-gastos.csv`: el formato simple (Fecha, Concepto, Importe, Saldo opcional) para bancos
    cuyo CSV no entiende.
- `scripts/iconos.py`: genera los PNG del icono (`python scripts/iconos.py`, necesita Pillow).

## Formatos de CSV que entiende

- El del banco con cabecera `F. VALOR;F. CONTABLE;F. OPERACIÓN;TIPO OPERACIÓN;DESCRIPCIÓN;…`,
  con el IBAN en la primera línea.
- El de la plantilla: columnas Fecha, Concepto (o Descripción), Importe y, si se quiere, Saldo.
  Separado por `;`, `,` o tabulador; fechas `dd/mm/aaaa` o `aaaa-mm-dd`; decimales con coma o punto.

Los movimientos repetidos (subir dos veces el mismo periodo) se reconocen y no se duplican.

## Seguridad

La web no debe poder usarse para atacar a quien la usa:

- **Sin servidor ni terceros**: no hay backend, ni librerías, fuentes o analítica de otros sitios.
- **CSP estricta** (en `index.html`): solo se ejecutan los `.js` de la propia página, ningún script
  en línea; `connect-src 'none'` (la página no hace ninguna petición), sin formularios, sin iframes.
  Por eso no puede volver a haber `<script>` en línea ni `onclick="..."` en el HTML.
- **No arranca dentro de otra web** (`tema.js`), para que nadie la disfrace en un iframe.
- **Todo dato de fuera se limpia al cargarlo** (`limpiarPerfil` en `app.js`): un fichero de datos o
  una copia preparados a propósito pierden lo que no sea del tipo esperado, y todo lo que se pinta
  pasa por `esc()`.
- Lo que queda fuera del código es la cuenta de GitHub: con verificación en dos pasos y la rama
  `main` protegida, nadie más puede publicar una versión.

## Publicar una versión nueva

1. Cambiar lo que sea en `docs/`.
2. Si cambian los ficheros que se guardan para usarla sin conexión, subir el nombre de la caché
   en `docs/sw.js` (`gastos-v1` → `gastos-v2`).
3. Commit y push a `main`. A quien la use le llega sola la próxima vez que la abra con conexión.

## Probarla en local

```
python -m http.server 4180 --directory docs
```

y abrir `http://localhost:4180`. Abierta como fichero (`file://`) también funciona, pero sin
instalación ni modo sin conexión.
