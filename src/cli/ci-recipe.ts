/** GitHub Actions workflow that rehearses a migration case on pull requests. */
export function ciRecipe(configPath: string): string {
  const cfg = configPath.replace(/[^\w./-]/g, '');
  return `# .github/workflows/migration-rehearsal.yml
# Rehearses the SQLite migration case on every pull request.
# Exit code 1 (data loss) and 2 (inconclusive) fail the job.
name: migration-rehearsal
on:
  pull_request:
    paths:
      - "migrations/**"
permissions:
  contents: read
jobs:
  rehearse:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      # Until rowwitness is on npm, install it from a checkout or a tarball:
      #   npm install --no-save ./path/to/rowwitness-0.1.0.tgz
      - run: npm install --no-save rowwitness@0.1.0
      - name: Rehearse migration
        run: |
          npx rowwitness rehearse --config ${cfg} --format markdown --repro rowwitness-repro.sql >> "$GITHUB_STEP_SUMMARY"
      - name: Keep the reproduction SQL
        if: failure()
        uses: actions/upload-artifact@v4
        with:
          name: rowwitness-repro
          path: rowwitness-repro.sql
          if-no-files-found: ignore
`;
}
