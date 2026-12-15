import { TOOL_VERSION } from '../version.js';
import { ConfigError } from '../engine/config.js';

/** Consumer workflow. The tagged action installs from its own lockfile. */
export function ciRecipe(configPath: string): string {
  if (!/^[\w./-]+\.json$/i.test(configPath) || configPath.startsWith('/') || configPath.split('/').includes('..')) {
    throw new ConfigError('ci-recipe expects a relative JSON path without spaces or parent directories');
  }
  return `name: migration-rehearsal
on: pull_request
permissions:
  contents: read
jobs:
  rehearse:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7
        with:
          persist-credentials: false
      # Equivalent local command: rowwitness rehearse --config ${configPath}
      - uses: victorbarrera1/rowwitness@v${TOOL_VERSION}
        id: witness
        with:
          config: '${configPath}'
      - name: Save report and reproduction SQL
        if: always() && steps.witness.outputs.report-dir != ''
        uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7
        with:
          name: rowwitness-report
          path: \${{ steps.witness.outputs.report-dir }}
          retention-days: 5
`;
}
