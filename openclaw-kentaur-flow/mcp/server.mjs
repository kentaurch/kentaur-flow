#!/usr/bin/env node
import { runFlowMcpServer } from '../../harness-runtime/mcp-server.mjs'

runFlowMcpServer({ harness: "OpenClaw", packageName: "openclaw-kentaur-flow", version: "0.1.0" })
