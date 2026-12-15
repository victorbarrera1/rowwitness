# Preparar la versión 0.2.0

La rama de trabajo se integra primero en `develop`. El flujo del repositorio usa una rama de versión hacia `main`. El paquete y la Action se distribuyen por separado. La primera requiere npm y la segunda usa un tag de GitHub.

## Antes de publicar

1. Revisa los cambios en [CHANGELOG.md](CHANGELOG.md) y comprueba que coincidan las versiones del manifiesto, lockfile y `src/version.ts`.
2. Usa una copia limpia con Node 24. Ejecuta la secuencia de abajo. El script de empaquetado instala el tarball en otra carpeta y prueba CLI, biblioteca, ejemplos y MCP.
3. Revisa la matriz de CI y la integración de `uses: ./` en GitHub. La prueba local del comentario usa una API simulada. Si quieres usar comentarios, comprueba esa opción en un PR de confianza.
4. Valida que la cuenta de npm tenga permiso para publicar el nombre y que el artefacto corresponda al commit de lanzamiento. Conserva el hash del archivo.

```sh
npm ci --ignore-scripts
npm test
npm run test:mcp
npm run demo
npm run demo:drizzle
npm run test:pack
npm pack
npm publish ./rowwitness-0.2.0.tgz --access public --dry-run
```

## Publicación manual

Una vez aprobada la versión e integrada en `main`, crea el tag `v0.2.0` en el commit verificado. La referencia de la Action se activa cuando el tag llega a GitHub. Para publicar en npm usa `npm publish ./rowwitness-0.2.0.tgz --access public` con la cuenta y el segundo factor del mantenedor. Comprueba la instalación con `npx --yes rowwitness@0.2.0 demo` en una carpeta vacía. Ningún workflow de este repositorio publica automáticamente.

Consulta la [referencia de npm publish](https://docs.npmjs.com/cli/v11/commands/npm-publish/) y la [guía de la Action](docs/github.md).
