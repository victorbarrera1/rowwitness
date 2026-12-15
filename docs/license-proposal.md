# License proposal

**Proposed: MIT.** The `LICENSE` file already contains it, but the choice is the
owner's to confirm before the repository is made public.

Why MIT:

- RowWitness is a developer tool that runs locally; a permissive license makes it
  easy to drop into any CI pipeline, private or public.
- Its only runtime dependencies (`@modelcontextprotocol/sdk`, `zod`) are MIT,
  so there is no license mixing to explain.
- It matches the license of most tools in the same space (MCP servers, migration
  linters), which lowers the bar for first contributions.

Alternative worth considering: **Apache-2.0**, if an explicit patent grant and a
NOTICE file matter more than brevity. Switching before the first public release
costs nothing; switching afterwards needs every contributor's agreement.
