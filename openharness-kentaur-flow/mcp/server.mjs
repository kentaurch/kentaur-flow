#!/usr/bin/env node
import { runFlowMcpServer } from '../../harness-runtime/mcp-server.mjs'

runFlowMcpServer({ harness: "OpenHarness", packageName: "openharness-kentaur-flow", version: "0.1.0" })
