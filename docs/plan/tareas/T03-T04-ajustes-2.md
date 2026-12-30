# T03 y T04 — Segunda pasada de ajustes

Implementa: Sonnet 5.6 (Neon sin cuota) · Origen: revisiones de Neon y Sonnet 5.6 · Última pasada prevista

Rigen `docs/plan/reglas-comunes.md`.

## Archivos permitidos

`.dependency-cruiser.mjs`, `tools/boundaries/**` y las entradas de T03 y T04 en `CHANGELOG.md`.

## Cambios

1. **Importante.** Un módulo no puede reexportar a otro desde su código (`export ... from`, con valores, tipos o `*`): así un tercero accede a un módulo que el mapa le prohíbe. Usarlo por dentro sigue permitido.
2. `domain/` no puede importar `pg` ni el `index.ts` de su propio módulo.
3. **El mapa se prueba completo.** Reemplazar los casos `invalid-map-*` por uno generado en una carpeta temporal con los 56 pares ordenados de módulos, comparado con una tabla escrita en `verify.mjs` a partir de `modulos.md`. La tabla no se importa de la configuración: si las dos difieren, falla.
4. **Ampliar los casos existentes** para que detecten estos debilitamientos:
   - ciclos dentro de `src/modules/`, además de `src/common/`;
   - `index.ts` internos, como `persistence/index.ts`, importados desde otro módulo o desde `app.module.ts`;
   - puentes en subcarpetas de `src/`, como `src/shared/x.ts`, y `app.module.ts` usado como puente por un módulo;
   - `domain/` en más de un módulo;
   - subcarpetas de `src/common/` que importan módulos.
5. **Simplificar `verify.mjs`**: quitar el conteo especial de imports de tipos si los conteos esperados ya lo cubren, y ejecutar cada caso una sola vez. Comprobar los mensajes con un único caso, usando la salida de `npm run lint:boundaries` tal como está en `package.json`.
6. **Changelog**: unir la entrada de ajustes con las de T03 y T04, como pide el propio archivo, y dejar las dos al día.

## Aceptado, no se corrige

- Puentes que pasan por `test/` o `tools/`: los frena la compilación.
- `app.module.ts` reexportando hacia otros archivos de composición: los módulos y `common` no pueden importarlos.
- Un `src/app.module.spec.ts` que importe módulos: esas pruebas van en `test/`.
- Debilitamientos de expresiones que no figuran arriba. El script protege contra errores probables, no contra cualquier edición.

## Criterios de aceptación

1. `lint:boundaries`, `test:boundaries`, `lint`, `format:check` y `typecheck` pasan.
2. Quitar cualquier regla, o agregar o quitar cualquier flecha del mapa, hace fallar `test:boundaries`.
3. Cada debilitamiento del punto 4 lo hace fallar.
4. Queda menos código y menos archivos que antes en `tools/boundaries/`. Informar las cifras.
