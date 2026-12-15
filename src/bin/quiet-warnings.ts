/**
 * node:sqlite prints an ExperimentalWarning on first use. It is noise for CLI
 * and MCP users, so drop that one warning and keep every other on stderr.
 * Must be imported before anything that loads node:sqlite.
 */
process.removeAllListeners('warning');
process.on('warning', (w) => {
  if (w.name === 'ExperimentalWarning' && /SQLite/i.test(w.message)) return;
  process.stderr.write(`${w.name}: ${w.message}\n`);
});
