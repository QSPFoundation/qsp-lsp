// ── MCP server factory ───────────────────────────────────────────────
//
// Builds the McpServer with every QSP tool registered against a started
// QspHost. The stdio entry point (server.ts) and the tests share it.

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { T2gModule } from '../common/txt2gamCore';
import type { QspHost } from './qspHost';
import { registerBuildTool } from './tools/build';
import { registerEditTools } from './tools/edit';
import { registerReadTools } from './tools/read';

export interface QspMcpOptions {
  /** Load the txt2gam module; the bundle and the tests find it differently. */
  loadTxt2gam: () => Promise<T2gModule>;
}

// Clients put this into the model's context with every request, so it stays
// short: only the QSP rules models get wrong, written the way they read code.
// The assignment rules were checked by running the code on QSP 5.9.5 and 5.9.6.
const INSTRUCTIONS = [
  'Tools for a QSP (Quest Soft Player) text-game project: its locations, references, diagnostics and '
    + 'builtins, as the QSP language server sees them. Names of locations, variables and objects are '
    + 'case-insensitive. Line numbers are 1-based.',
  'QSP is not C: in SET, LET, LOCAL and a plain assignment, values go to the names by position. '
    + '`local i, j, k = 0, 0, 0` gives each a 0; `local i, j, k = 0` gives 0 to i only; '
    + '`local i, j, k` declares them without values. A `=` among the values is a comparison, not an '
    + 'assignment: `local i, j, k = 0, z = 1` gives j the result of `z = 1` and leaves k empty, and z '
    + 'isn\'t declared. To declare and set several variables write `local i, j, k, z = 0, 0, 0, 1`, '
    + 'or join statements with `&`: `local i, j, k = 0, 0, 0 & local z = 1`. `a, b = b, a` swaps two values.',
  'Before writing code into the project, run it through qsp_check_code; qsp_lookup_builtin describes a '
    + 'statement or function as the project\'s QSP version has it.',
].join('\n\n');

/** Every QSP tool and resource, answering for the project `host` holds. */
export function createQspMcpServer(host: QspHost, version: string, opts: QspMcpOptions): McpServer {
  const server = new McpServer(
    { name: 'qsp', version },
    {
      instructions: INSTRUCTIONS,
    },
  );
  registerReadTools(server, host);
  registerBuildTool(server, host, once(opts.loadTxt2gam));
  registerEditTools(server, host);
  return server;
}

// The txt2gam module is loaded on the first build and reused.
function once<T>(load: () => Promise<T>): () => Promise<T> {
  let promise: Promise<T> | undefined;
  return () => (promise ??= load());
}
