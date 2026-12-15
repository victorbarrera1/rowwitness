# Client configurations

Each folder mirrors where the file goes in your project. Before copying, build
RowWitness (`npm ci && npm run build` in your checkout) and replace:

- `/path/to/rowwitness` with the absolute path of the checkout;
- `/path/to/your/project` with the folder that holds your cases and migrations.
  The server refuses files outside `ROWWITNESS_ALLOWED_ROOTS`.

On Windows, use paths like `C:\\Users\\you\\rowwitness\\dist\\src\\bin\\rowwitness-mcp.js`
in JSON and separate several folders in `ROWWITNESS_ALLOWED_ROOTS` with `;`.

| Client | Copy | To | Format checked against |
| --- | --- | --- | --- |
| Claude Code | `claude-code/.mcp.json` | project root, or run `claude mcp add --transport stdio --scope project rowwitness -- node /path/to/rowwitness/dist/src/bin/rowwitness-mcp.js` | Claude Code MCP docs (December 2026): `mcpServers` with `command`, `args`, `env`; no `type` means stdio; project servers ask for approval |
| OpenAI Codex | `codex/.codex/config.toml` | `.codex/config.toml` (trusted projects) or `~/.codex/config.toml` | Codex MCP docs (December 2026): `[mcp_servers.<name>]` with `command`, `args`, `cwd`, `startup_timeout_sec`, `tool_timeout_sec`, `[mcp_servers.<name>.env]` |
| Google Antigravity | `antigravity/.agents/mcp_config.json` | `<workspace>/.agents/mcp_config.json`, or `~/.gemini/config/mcp_config.json` for all projects | Antigravity MCP docs (stored copy dated December 2026): `mcpServers` with `command`, `args`, `env`, `cwd` |
| Cursor | `cursor/.cursor/mcp.json` | `.cursor/mcp.json`, or `~/.cursor/mcp.json` for all projects | Cursor's own docs page redirected elsewhere when checked; format taken from the FastMCP Cursor integration guide (`mcpServers` with `command`, `args`, `env`) |

Then ask the agent something like: *"Use rehearse_migration with config
examples/cascade.json and tell me which row was lost."*

## Verification record

A client counts as **verified** only when someone has run it and recorded the
evidence below. `npm run test:mcp` and `test/clients.test.ts` prove that the server
speaks MCP and that these files launch it; they do not prove that a client accepts them.

| Client | Version | System | Tool detected | Call result | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Claude Code | — | — | — | — | — | pending |
| OpenAI Codex | — | — | — | — | — | pending |
| Google Antigravity | — | — | — | — | — | pending |
| Cursor | — | — | — | — | — | pending |

To verify one: install the client, copy the file, restart it, confirm that
`rehearse_migration` appears in its tool list, run the prompt above, and save a
screenshot or transcript under `docs/evidence/<client>/`. Fill in the row with the
client version, the operating system, and `verified` or `failed`.
