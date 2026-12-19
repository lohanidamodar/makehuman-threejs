#!/usr/bin/env node
/**
 * MakeHuman Three.js — Local Stdio MCP Server CLI.
 *
 * Allows Claude Desktop, Cursor, Antigravity, Gemini CLI, and VS Code to run
 * MakeHuman HM08 MCP tools locally over stdio without a network server:
 *   node mcp/stdio.js
 */

import readline from "node:readline";
import { handleMcpPayload } from "./server.js";

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

const origin = process.env.MAKEHUMAN_STUDIO_URL || "https://makehuman-threejs.appwrite.network";

rl.on("line", async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const parsed = JSON.parse(trimmed);
    const response = await handleMcpPayload(parsed, { origin });
    if (response !== null) {
      process.stdout.write(JSON.stringify(response) + "\n");
    }
  } catch (err) {
    process.stdout.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: `Parse error: ${err.message}` },
      }) + "\n"
    );
  }
});
