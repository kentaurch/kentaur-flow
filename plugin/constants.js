/**
 * Constants, role/tool policy lists and tool input errors for the KFlow
 * operations Host plugin. Imported by the split modules and re-exported by
 * plugin/index.js for compatibility.
 */

export const GATES = Object.freeze(['G0', 'G1', 'G2', 'G3', 'G4', 'G5', 'G_BUDGET', 'GN'])
export const STATUSES = Object.freeze(['PASS', 'FAIL', 'BLOCKED', 'N/A', 'WAIVED'])
export const VERDICTS = Object.freeze(['PASS', 'FAIL', 'BLOCKED'])
export const REQUIRED_FINAL_GATES = Object.freeze(['G1', 'G2', 'G3', 'G4', 'G5', 'G_BUDGET', 'GN'])
export const READ_ONLY_ROLES = Object.freeze(['kflow', 'orchestrator', 'designer', 'custodian', 'egm', 'tester', 'research', 'cybersecurity', 'teaching'])
/** Dedicated role presets whose new sessions are locked read-only at creation. */
export const START_LOCKED_PRESETS = Object.freeze(['kflow', 'orchestrator', 'designer', 'custodian', 'egm', 'tester', 'research', 'cybersecurity', 'teaching'])
/** The only agent preset allowed to use internet search/fetch tools. */
export const INTERNET_MODE_PRESET = 'research'
/** Presets allowed to use public internet tools: Researcher (deep research) and Leader (verification/model research). */
export const INTERNET_ALLOWED_PRESETS = Object.freeze(['research', 'kflow'])
/** Tool names that access the public internet; denied outside Researcher and Leader. */
export const INTERNET_ONLY_TOOLS = Object.freeze(['web_search', 'web_fetch', 'websearch', 'webfetch'])
/** Return true for internet-access tools or browser-style internet action names. */
export function isInternetOnlyToolName(toolName) {
  if (typeof toolName !== 'string' || toolName === '') return false
  return INTERNET_ONLY_TOOLS.includes(toolName) || toolName === 'browser' || toolName.startsWith('browser_') || toolName.startsWith('browser.')
}
/** QA/EGM presets allowed to use the mounted Playwright browser tools. */
export const QA_BROWSER_PRESETS = Object.freeze(['egm', 'tester'])
/** Namespaced prefix of the Playwright MCP tools mounted only in QA presets. */
export const PLAYWRIGHT_TOOL_PREFIX = 'mcp__playwright__'
/** Playwright tools denied in QA presets (arbitrary code or host file access). */
export const PLAYWRIGHT_DENIED_TOOLS = Object.freeze([
  'mcp__playwright__browser_run_code_unsafe',
  'mcp__playwright__browser_file_upload',
  'mcp__playwright__browser_drop',
  'mcp__playwright__browser_evaluate',
])
/** Global CLI delegation tools that must stay out of no-delegation role presets. */
export const EXTERNAL_SUBAGENT_TOOLS = Object.freeze([
  'subagent_commandcode_review',
])
/** KFlow-mode role presets that must not expose external CLI delegation tools. */
export const EXTERNAL_SUBAGENT_DENIED_PRESETS = Object.freeze([
  'kflow',
  'orchestrator',
  'designer',
  'custodian',
  'egm',
  'tester',
  'research',
  'cybersecurity',
  'teaching',
])
export const QA_EVIDENCE_PRESETS = Object.freeze(['egm', 'tester'])
/** Graphify command name registered by the profile's pinned dsh-graphify plugin. */
export const GRAPHIFY_COMMAND_NAME = 'graphify'
/** Codebase Editor presets: Deep Scan (Standard Mode) and Wide Scan (PTC Mode). */
export const EDITOR_PRESETS = Object.freeze(['deep-scan-editor', 'wide-scan-editor'])
/** Compact-mode Graphify query tools mounted globally by dsh-graphify (graphify_ prefix). */
export const GRAPHIFY_QUERY_TOOLS = Object.freeze([
  'graphify_query_graph',
  'graphify_get_node',
  'graphify_get_neighbors',
  'graphify_shortest_path',
  'graphify_status',
  'graphify_project_resource',
])
export const MAX_QA_EVIDENCE_FILENAME = 300
export const MAX_QA_EVIDENCE_BYTES = 524288
export const QA_EVIDENCE_FILENAME_RE = /^[A-Za-z0-9][A-Za-z0-9._@-]*(?:\/[A-Za-z0-9][A-Za-z0-9._@-]*)*$/u
export const RULEBOOK_FILES = Object.freeze(['taste', 'agent-rules'])
export const MAX_RUN_ID = 81
export const MAX_EVIDENCE_OUTPUT = 64000
export const MAX_EVIDENCE_ITEMS = 20
export const MAX_EXPECTED_EXIT_CODES = 20
export const MAX_WAIVER_REASON = 4000
export const MAX_REMAINING_RISK = 4000
export const MAX_FIX_ROUNDS = 3
export const MAX_RULEBOOK_PROMPT_CHARS = 24000
export const RUN_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/



/** Raised for invalid or refused tool input; reported as a normal tool failure. */
export class ToolInputError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ToolInputError'
  }
}

/** All tool names owned by this plugin. */
export const TOOL_NAMES = Object.freeze([
  'kflow_preflight',
  'designer_preflight',
  'kflow_run_init',
  'kflow_gate_set',
  'kflow_fix_round',
  'kflow_run_finalize',
  'kflow_run_show',
  'rulebook_read',
  'rulebook_search',
  'rulebook_add',
  'rulebook_update',
  'qa_evidence_write',
  'playwright_target_approve',
  'trainer_lesson_search',
  'trainer_lesson_add',
  'trainer_proposal_create',
  'trainer_proposal_approve',
])

