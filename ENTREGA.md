# Entrega: RowWitness 0.1.0

## Estado

Listo para publicar, **sin publicar**. No hay repositorio en GitHub, no se hizo
`git push` ni se publicó en npm. Todo está en git local con `main`, `develop`, ramas
`feature/*`, `release/0.1.0` y la etiqueta local `v0.1.0`. Autor de todos los
commits: `victorbarrera1 <victorbarrera1@users.noreply.github.com>`.

RowWitness ensaya migraciones de SQLite en bases desechables con datos sintéticos
generados desde una semilla, detecta filas perdidas, vínculos que cambian de padre y
campos alterados, y reduce el fallo al script SQL más pequeño que lo reproduce.
CLI `rowwitness` y servidor MCP local `rowwitness-mcp` (herramienta `rehearse_migration`).

## Comandos usados y versiones

Entorno: Linux, Node.js v22.23.5, npm 10.9.9, SQLite 3.54.1 (incluido en `node:sqlite`).
Verificación hecha el 2026-12-15 sobre una copia limpia descomprimida desde
`entregas/rowwitness-0.1.0.zip` (sin `node_modules`, `dist` ni `.git`):

```sh
npm ci
npm run build
npm test
npm run demo
npm run test:mcp
node dist/src/bin/rowwitness.js rehearse --config examples/cascade.json --seed 42
```

## Resultados

| Comando | Resultado real |
| --- | --- |
| `npm ci` | instalado, 0 vulnerabilidades |
| `npm run build` | compila sin errores (TypeScript estricto) |
| `npm test` | **72 pruebas, 72 pasan, 0 fallan** (≈1,9 s) |
| `npm run demo` | `DEMO OK`, código 0 |
| `npm run test:mcp` | 8 de 8 verificaciones `ok`, "MCP smoke test passed", código 0 |
| `rehearse` cascade (rota) | FAIL `data_loss`, 6 posts perdidos, reducido de 9 a 2 filas en 4 intentos, código 1 |
| `rehearse` cascade con la migración corregida | PASS `preserved`, código 0 |
| `rehearse` rename (renombre declarado) | PASS, código 0 |
| `rehearse` reparent (conteos iguales, hijos movidos) | FAIL `link_changed`, reducido de 10 a 3 filas, código 1 |
| `rehearse` unsupported (clave compuesta) | INCONCLUSIVE `unsupported_schema`, código 2 |

Criterios de aceptación del encargo: migración correcta y renombre declarado pasan;
borrado en cascada sin error falla y se reduce a 1 padre + 1 hijo; el hijo reasignado
con conteos iguales se detecta; el esquema no soportado es no concluyente. Los cuatro
están cubiertos por pruebas en `test/rehearse.test.ts` y se comprobaron arriba.

No verificado: el flujo de GitHub Actions (`.github/workflows/ci.yml`) nunca se ha
ejecutado en GitHub, y Node 24 no se probó localmente. `sqlite3` no estaba instalado,
así que el script de reproducción se reprodujo con `node:sqlite` dentro de la demo,
no con el programa `sqlite3`.

## Evidencias

- Salida de la demo: `reports/demo/broken.json`, `reports/demo/repro.sql`,
  `reports/demo/fixed.json` (se generan con `npm run demo`; no van en el ZIP).
- Prueba de protocolo MCP: `scripts/mcp-smoke.ts`.
- Pruebas: `test/*.test.ts`, incluido `test/clients.test.ts`, que arranca el servidor
  con cada una de las 4 configuraciones de ejemplo.

## Compatibilidad con clientes

| Cliente | Archivo | Estado |
| --- | --- | --- |
| Claude Code | `examples/clients/claude-code/.mcp.json` | pendiente: no se ejecutó en el cliente |
| OpenAI Codex | `examples/clients/codex/.codex/config.toml` | pendiente: no se ejecutó en el cliente |
| Google Antigravity | `examples/clients/antigravity/.agents/mcp_config.json` | pendiente: no se ejecutó en el cliente |
| Cursor | `examples/clients/cursor/.cursor/mcp.json` | pendiente: no se ejecutó en el cliente |

Los formatos se revisaron contra la documentación de cada cliente en diciembre de
2026 (la de Cursor redirigía a otro sitio, así que se usó la guía de FastMCP para
Cursor). Que los archivos arranquen el servidor está probado; que cada cliente los
acepte, no. Registro para completar: `examples/clients/README.md`.

## Limitaciones

- Cada tabla con datos necesita una sola columna `INTEGER PRIMARY KEY`; claves y
  claves foráneas compuestas, `WITHOUT ROWID` y tablas virtuales salen como no concluyentes.
- Los datos sintéticos no entienden `CHECK` ni `UNIQUE` de varias columnas; hay que
  guiarlos con `values`.
- Solo SQLite; máximo 200 filas por tabla y 2.000 en total.
- El bloqueo de `ATTACH`, `VACUUM INTO` y `load_extension` es léxico, no un sandbox.
- No se pudo leer el repositorio `KanadeK/sqlite-rehearsal` durante la investigación;
  conviene revisarlo antes de publicar.
- La receta de CI instala `rowwitness@0.1.0` desde npm, que todavía no existe; hasta
  publicar hay que usar el paquete de `npm pack`.

## Siguiente tarea pendiente

Probar las 4 configuraciones en los clientes reales y completar el registro de
verificación. Después, ejecutar una carpeta de migraciones en orden (ver `ROADMAP.md`).

## Para GitHub

- **Descripción corta**: Rehearse SQLite migrations on throwaway databases with seeded synthetic data. Catches lost rows, moved parent links and changed fields, then shrinks the failure to the smallest SQL repro. CLI + local MCP server.
- **Temas**: ver `docs/github.md`.
- **Licencia propuesta**: MIT (`docs/license-proposal.md`).
- **Guion de demo de 20 segundos**: `docs/demo-script.md` (migración sin error junto a
  la fila perdida, reproducción con 2 registros, migración corregida que pasa).
- **Primera tarea para contribuir**: ejemplo de campo modificado con
  `UPDATE posts SET title = upper(title)` (detalle en `CONTRIBUTING.md`).

## Publicación (espera tu autorización)

```sh
gh repo create victorbarrera1/rowwitness --private --source . --remote origin
git push -u origin main develop
git push origin v0.1.0
# luego, si quieres: hacerlo público y npm publish
```
