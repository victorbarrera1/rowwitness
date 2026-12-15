# RowWitness

**Detecta migraciones de SQLite que terminan sin error y aun así pierden datos.** RowWitness crea una base en memoria, genera filas de prueba y ejecuta SQL o migraciones de Drizzle. Revisa filas, campos, relaciones, índices y disparadores. Si encuentra un fallo, intenta reducirlo y generar un SQL que lo reproduzca.

[English](README.md) · [Drizzle](docs/drizzle.md) · [Configuración](docs/case-format.md) · [CLI](docs/cli.md) · [GitHub Actions](docs/github.md)

## Prueba el caso de Drizzle

Necesitas Node.js 22.13 o posterior. Desde el código fuente ejecuta lo siguiente.

```sh
npm ci
npm run demo:drizzle
```

Si tienes el paquete local, usa `npm install -D ./rowwitness-0.2.0.tgz` y luego `npx rowwitness demo`. Una vez publicada la versión, podrás usar `npx --yes rowwitness@0.2.0 demo`.

El [ejemplo](examples/drizzle.json) reconstruye una tabla de chats dentro de la transacción de Drizzle. SQLite ignora el cambio de `foreign_keys` dentro de esa transacción. Al borrar la tabla original, se eliminan las seis notas en cascada.

```text
FAIL  data_loss
  table  before  after
  chats       3      3
  notes       6      0

  reduced example: 9 -> 2 rows in 7 attempts
```

Bastan un chat y una nota para reproducir el problema. La [versión corregida](examples/drizzle-fixed.json) agrega la columna directamente y conserva las seis notas. La demo verifica los dos resultados.

## Úsalo en tu proyecto

Con RowWitness instalado, apunta a una carpeta de migraciones SQLite con `meta/_journal.json`. Hace falta al menos una migración anterior para crear el esquema inicial.

```sh
npx rowwitness drizzle --dir ./drizzle
npx rowwitness drizzle --dir ./drizzle --base origin/main --repro repro.sql
```

El primer comando prueba la última migración. El segundo prueba todas las nuevas respecto de una referencia de Git disponible localmente. Por defecto se usa el migrador síncrono real de `drizzle-orm@0.45.4` con una sesión sobre `node:sqlite`. En un proyecto de confianza, `--project-orm` permite usar la versión local 0.45.x.

Para SQL independiente, guarda este archivo en `db/check.json` junto a los dos archivos SQL.

```json
{
  "version": 1,
  "schema": "before.sql",
  "migration": "change.sql",
  "preserve": "all"
}
```

```sh
npx rowwitness validate -c db/check.json
npx rowwitness rehearse -c db/check.json --repro repro.sql
npx rowwitness rehearse -c db/check.json -m db/fixed.sql --format json
```

El archivo de reproducción incluye el SQL original y datos sintéticos. Revísalo y ejecútalo únicamente en una base vacía. RowWitness evita sobrescribir un archivo existente.

## Cuando el número de filas sigue igual

La [migración de posts](examples/editorial/add-published.broken.sql) intercambia el autor y el editor durante una copia. Sobreviven los seis posts y todas las claves foráneas siguen siendo válidas. RowWitness muestra qué relación cambió.

```sh
node dist/src/bin/rowwitness.js rehearse -c examples/reparent.json
```

```text
FAIL  link_changed
  posts #1: editor_id moved from authors #3 to #4
  posts #1: author_id moved from authors #4 to #3
```

También puedes probar [la corrección](examples/reparent-fixed.json) y [un caso que pierde un índice y un disparador](examples/objects.json).

## Automatización y límites

- `npx rowwitness ci-recipe --config db/check.json` genera un flujo de GitHub Actions con resumen y archivos descargables. La referencia a la Action necesita el tag de la versión. Los comentarios en PR son opcionales.
- Para MCP, inicia `rowwitness-mcp` por stdio en la raíz del proyecto. Llama a `rehearse_migration` con `{"config":"db/check.json"}`. Restringe el acceso con `ROWWITNESS_ALLOWED_ROOTS`.
- Los códigos de salida son 0 para éxito, 1 para fallo, 2 para resultado inconcluso, 3 para configuración o uso incorrecto y 4 para error interno.
- El generador admite claves primarias simples de tipo entero o texto, incluidos UUID. Si quedan padres sin probar, el informe muestra la cobertura incompleta. Las claves compuestas, las tablas virtuales, `WITHOUT ROWID` y los ciclos entre tablas quedan fuera del alcance.
- Los índices y disparadores se comparan por tipo, nombre y tabla. Un cambio en su definición bajo el mismo nombre puede pasar inadvertido.

Un resultado favorable se limita a las reglas y datos ensayados. Conserva copias de seguridad y usa también casos propios de tu aplicación. Ejecuta solo SQL de confianza. Consulta las [precauciones](SECURITY.md).

[Cómo contribuir](CONTRIBUTING.md) · [Cambios](CHANGELOG.md) · [Licencia MIT](LICENSE)
