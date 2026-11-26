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
  - `index.html`: toda la aplicación.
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
