#!/usr/bin/env node
// Stdio entry the agent CLIs launch (claude --mcp-config, codex mcp_servers, opencode mcp). Runs as helios-agent.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createHeliosMcp } from '../src/mcp/server.ts';

await createHeliosMcp(process.env).connect(new StdioServerTransport());
