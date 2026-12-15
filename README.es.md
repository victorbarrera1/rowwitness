# RowWitness

**Ensaya migraciones de SQLite en bases desechables con datos sintéticos generados desde una semilla, y te devuelve el script SQL más pequeño que muestra qué fila o vínculo se perdió.**

RowWitness crea una base SQLite nueva en memoria, aplica tu esquema inicial, la
llena con filas sintéticas deterministas a partir de una semilla, ejecuta tu
migración y revisa que sobrevivan las filas, los vínculos con el padre y los campos
que declaraste. Si algo se rompe, reduce los datos a la menor cantidad de filas que
sigue fallando y escribe un script de reproducción autónomo. Nunca toca una base real.

Se usa como CLI (`rowwitness`) y como servidor MCP local por stdio
(`rowwitness-mcp`, herramienta `rehearse_migration`) para agentes de código.

> Estado: 0.1.0, todavía no publicado en npm. Se instala desde una copia del repositorio (ver abajo).

## Por qué

Reconstruir una tabla con `PRAGMA foreign_keys = ON` corre sin ningún error, pero
`DROP TABLE` hace un borrado implícito y `ON DELETE CASCADE` elimina todas las filas
hijas. Contar filas, usar un linter o mirar si hubo error no detecta todas las
variantes de este problema. RowWitness revisa los datos mismos:

| Categoría | Estado | Significado |
| --- | --- | --- |
| `preserved` | pass | sobrevivieron todas las filas, vínculos y campos declarados |
| `data_loss` | fail | desapareció una fila que debía conservarse |
| `link_changed` | fail | una fila hija apunta ahora a otro padre (los conteos pueden ser iguales) |
| `field_changed` | fail | un campo conservado cambió de valor |
| `dangling_link` | fail | `PRAGMA foreign_key_check` informa un vínculo roto |
| `sql_error` | fail | la migración lanzó un error |
| `schema_incompatible` | fail | falta una tabla o columna conservada y no se declaró el renombre |
| `unsupported_schema` | inconclusive | el esquema inicial usa algo que RowWitness aún no sabe poblar |
| `schema_error` / `seed_rejected` | inconclusive | el esquema inicial o las filas sintéticas fueron rechazados |

## Inicio rápido

Requiere Node.js 22.13 o superior (usa el módulo incluido `node:sqlite`, así que no
hay módulos nativos que compilar).

```sh
git clone https://github.com/victorbarrera1/rowwitness.git
cd rowwitness
npm ci
npm run build
node dist/src/bin/rowwitness.js rehearse --config examples/cascade.json --seed 42
```

Salida real de ese comando (código de salida 1):

```text
RowWitness 0.1.0 | case cascade | seed 42 | SQLite 3.54.1
migration: examples/blog/add-email.broken.sql

FAIL  data_loss
  migration ran without error but lost 6 preserved row(s)

  table    before  after
  authors       3      3
  posts         6      0

  findings (6):
   - posts #1 was lost (id=1, author_id=3, title='posts-title-1-257')
   ...

  smallest example: 9 -> 2 rows in 4 attempts
   kept rows: authors #3, posts #1
   - posts #1 was lost (id=1, author_id=3, title='posts-title-1-257')

  reproduction SQL: add --repro <file> to save it
```

Con `--repro repro.sql` se guarda la reproducción: el esquema, las dos filas que
quedaron, la migración y una consulta de verificación. Corre en una base vacía
(`sqlite3 :memory: < repro.sql`).

La migración corregida (claves foráneas apagadas durante la reconstrucción y luego
`PRAGMA foreign_key_check`) pasa con código 0:

```sh
node dist/src/bin/rowwitness.js rehearse -c examples/cascade.json -m examples/blog/add-email.fixed.sql
```

Para tener el comando `rowwitness` en cualquier carpeta, ejecuta `npm install -g .`
desde la copia (lo instala en tu equipo), o usa `npm pack` e instala el paquete en un proyecto.

## Escribir un caso

Un caso es un archivo JSON ([esquema](schema/case.schema.json), [referencia](docs/case-format.md)).
`preserve` revisa por defecto todos los campos que no son clave y todas las claves
foráneas de la tabla. Los renombres intencionales van en `renames`
(`"tables": {"authors": "writers"}`, `"columns": {"posts.title": "headline"}`): un
renombre declarado pasa y uno no declarado falla como `schema_incompatible`.

## CLI

```text
rowwitness rehearse --config <caso.json> [--seed n] [--migration archivo.sql]
                    [--format human|json|markdown] [--repro archivo.sql]
                    [--max-attempts n] [--no-reduce] [--allow-root carpeta]
rowwitness validate --config <caso.json>
rowwitness ci-recipe [--config <caso.json>]
```

Códigos de salida: `0` pasa, `1` falla, `2` no concluyente, `3` error de uso o de
configuración, `4` error interno. La salida JSON sigue el esquema versionado
`rowwitness.report/v1`. Detalles: [docs/cli.md](docs/cli.md).

## Servidor MCP

`rowwitness-mcp` habla MCP por stdio y escribe sus registros en stderr. Expone una
herramienta de solo lectura, `rehearse_migration`, que recibe la ruta de un caso o
un caso en línea, una migración de reemplazo opcional y una semilla, y devuelve el
informe legible y el informe JSON como contenido estructurado.

Solo lee archivos dentro de las carpetas de `ROWWITNESS_ALLOWED_ROOTS` (separadas por
`:` en macOS/Linux y `;` en Windows; por defecto, su carpeta de trabajo).

La configuración para Claude Code (`.mcp.json`), OpenAI Codex (`.codex/config.toml`),
Google Antigravity (`.agents/mcp_config.json`) y Cursor (`.cursor/mcp.json`) está en
[examples/clients](examples/clients/), con los mismos bloques que el
[README en inglés](README.md#mcp-server).

### Compatibilidad con clientes

| Cliente | Formato | Estado |
| --- | --- | --- |
| Claude Code | `.mcp.json` | pendiente: aún no se ejecutó en el cliente |
| OpenAI Codex | `.codex/config.toml` | pendiente: aún no se ejecutó en el cliente |
| Google Antigravity | `.agents/mcp_config.json` | pendiente: aún no se ejecutó en el cliente |
| Cursor | `.cursor/mcp.json` | pendiente: aún no se ejecutó en el cliente |

Lo verificado: el servidor pasa una prueba de protocolo MCP con el cliente oficial
del SDK (`npm run test:mcp`). Eso prueba el protocolo, no un cliente en particular.

## Comparación

Frente a RehearseDB (copia la base real), pytest-mrt (Python, enfocado en rollback)
y Atlas `migrate lint` (análisis estático), RowWitness usa solo datos sintéticos,
detecta hijos que cambian de padre aunque los conteos no cambien y reduce cada
fallo a la reproducción mínima. Detalle y fuentes: [docs/alternatives.md](docs/alternatives.md).

## Limitaciones

- Cada tabla poblada necesita una sola columna `INTEGER PRIMARY KEY`; claves
  compuestas, claves foráneas compuestas, `WITHOUT ROWID` y tablas virtuales se
  informan como `unsupported_schema` (no concluyente), nunca como aprobado.
- Los datos sintéticos siguen solo tipos de columna y claves foráneas. Restricciones
  `CHECK`, `UNIQUE` entre varias columnas y triggers pueden rechazar filas
  (`seed_rejected`); los grupos `values` del caso sirven para guiarlas.
- Solo SQLite, hasta 200 filas por tabla y 2.000 en total.
- El bloqueo de `ATTACH`, `VACUUM INTO` y `load_extension` es léxico, porque
  `node:sqlite` no tiene autorizador. Ensaya solo migraciones que estarías dispuesto a ejecutar.

## Desarrollo

```sh
npm ci
npm run build
npm test          # pruebas unitarias y de integración (node:test)
npm run demo      # migración rota -> reproducción de 2 filas -> la corregida pasa
npm run test:mcp  # prueba del protocolo MCP con el cliente oficial del SDK
```

Ver [CONTRIBUTING.md](CONTRIBUTING.md), [docs/architecture.md](docs/architecture.md) y el [roadmap](ROADMAP.md).

## Licencia

MIT (propuesta, ver [docs/license-proposal.md](docs/license-proposal.md)).
