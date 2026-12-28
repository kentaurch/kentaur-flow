#!/usr/bin/env node
import { runFlowMcpServer } from '../../harness-runtime/mcp-server.mjs'

runFlowMcpServer({ harness: "Hermes Agent", packageName: "hermesagent-kentaur-flow", version: "0.1.0" })
