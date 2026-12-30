#!/usr/bin/env node
/**
 * Offline package validator for dsh-kentaur-flow.
 * Checks structure, required preset/plugin rows, skill budget, wrapper,
 * blank rulebook templates, and absence of secrets/personal host paths.
 */

import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { SECRET_PATTERN_RULES } from '../opencode-kentaur-flow/src/secret-patterns.js'
import { checkOpenCodeSkills } from './generate-opencode-skills.mjs'
import { checkAiModelFlow } from './generate-ai-model-flow.mjs'
import { checkCordisPatch } from './build-cordis-patch.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

const SECRET_PATTERNS = SECRET_PATTERN_RULES.map((rule) => [rule.label, rule.pattern])
const FORBIDDEN_PATTERNS = [
  ['personal home absolute path', /\/home\/[A-Za-z0-9._-]+\//],
  ['var-lib absolute path', /\/var\/lib\/[A-Za-z0-9._-]+\//],
  ['session identifier', /\bsession-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/],
  ['legacy local-scope package name', /@local\/dsh-/],
]

const REQUIRED_PRESET_IDS = [
  'preset-kflow',
  'preset-orchestrator',
  'preset-designer',
  'preset-deep-scan-editor',
  'preset-wide-scan-editor',
  'preset-custodian',
  'preset-tester',
  'preset-egm',
  'preset-research',
  'preset-cybersecurity',
  'preset-teaching',
]
const REQUIRED_SKILLS = [
  'dsh-agent-rules',
  'dsh-coordinator',
  'dsh-keeper',
  'dsh-delivery-contract',
  'dsh-designer',
  'dsh-deep-scan-editor',
  'dsh-researcher',
  'dsh-qa-egm',
  'dsh-leader',
  'dsh-taste',
  'dsh-tester',
  'dsh-trainer',
  'dsh-pentester',
  'dsh-ui-audit',
  'dsh-wide-scan-editor',
]

async function walk(dir, skip = new Set()) {
  const files = []
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) files.push(...await walk(full, skip))
    else if (entry.isFile()) files.push(full)
  }
  return files
}

export async function verifyPackage() {
  const problems = []
  const passes = []
  const check = (label, condition, detail) => {
    if (condition) passes.push(label)
    else problems.push(`${label}: ${detail}`)
  }

  let pkg
  try {
    pkg = JSON.parse(await fs.readFile(path.join(ROOT, 'package.json'), 'utf8'))
  } catch (error) {
    return { passes, problems: [`package.json unreadable: ${error.message}`] }
  }
  check('package metadata', pkg.name === 'dsh-kentaur-flow' && pkg.license === 'MIT' && pkg.dsh?.bundle?.patch === './cordis.patch.yml', 'expected dsh-kentaur-flow, MIT, bundle patch')
  for (const key of ['kflow-ops', 'session-bridge', 'flow-graph']) {
    check(`export ${key}`, typeof pkg.exports?.[`./${key}`] === 'string' && pkg.exports[`./${key}`].startsWith('./'), `missing ./${key}`)
  }
  check('installer', await fs.stat(path.join(ROOT, 'bin', 'install.mjs')).then(() => true, () => false), 'missing bin/install.mjs')
  check('uninstaller', await fs.stat(path.join(ROOT, 'bin', 'uninstall.mjs')).then(() => true, () => false), 'missing bin/uninstall.mjs')
  check('license file', await fs.stat(path.join(ROOT, 'LICENSE')).then(() => true, () => false), 'missing LICENSE')

  const patch = await fs.readFile(path.join(ROOT, 'cordis.patch.yml'), 'utf8')
  for (const id of [...REQUIRED_PRESET_IDS, 'dsh-kflow-ops', 'dsh-flow-graph', 'dsh-session-bridge']) {
    check(`row ${id}`, new RegExp(`^\\s*- id: ${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'm').test(patch), 'missing row in cordis.patch.yml')
  }
  check('ops row package export', patch.includes("name: 'dsh-kentaur-flow/kflow-ops'"), 'ops row must use dsh-kentaur-flow/kflow-ops')
  check('session bridge row export', patch.includes("name: 'dsh-kentaur-flow/session-bridge'"), 'session bridge row must use dsh-kentaur-flow/session-bridge')
  check('egm preset id', /id: preset-egm[\s\S]*?\n\s+id: egm\n/.test(patch), 'preset-egm must declare id egm')
  check('no legacy egr preset', !/preset-egr\b|\begr-readonly\b|id: egr\b/.test(patch), 'legacy egr/egr-readonly preset rows must be absent')
  check('native flow graph row', patch.includes("name: 'dsh-kentaur-flow/flow-graph'"), 'flow-graph row must use dsh-kentaur-flow/flow-graph')
  check('research preset id', /id: preset-research[\s\S]*?\n\s+id: research\n/.test(patch), 'preset-research must declare id research')
  check('web tool only for Leader and Researcher', (patch.match(/name: '@deepseek-ai\/dsh-tool-web'/g) ?? []).length === 2, 'only Leader (kflow) and Researcher (research) may mount the web tool')
  check('research same-preset subagents', /id: preset-research[\s\S]*?agentPreset: research[\s\S]*?- research/.test(patch), 'Research Mode subagents must be restricted to research')
  check('pentester same-preset subagents', /id: preset-cybersecurity[\s\S]*?agentPreset: cybersecurity[\s\S]*?- cybersecurity/.test(patch), 'Cybersecurity Mode subagents must be restricted to cybersecurity')
  const presetRows = [...patch.matchAll(/^    - id: (preset-[a-z0-9-]+)\s*$/gm)].map((match) => match.index)
  const presetBlock = (name) => {
    const token = `    - id: preset-${name}`
    const start = patch.indexOf(token)
    if (start < 0) return ''
    const end = presetRows.find((index) => index > start) ?? patch.length
    return patch.slice(start, end)
  }
  const kflowBlock = presetBlock('kflow')
  const researchBlock = presetBlock('research')
  check('leader web tool', kflowBlock.includes("@deepseek-ai/dsh-tool-web"), 'preset-kflow must mount the web tool')
  check('research web tool', researchBlock.includes("@deepseek-ai/dsh-tool-web"), 'preset-research must mount the web tool')
  const webMountPresets = ['orchestrator', 'designer', 'deep-scan-editor', 'wide-scan-editor', 'cybersecurity', 'egm', 'tester', 'custodian', 'teaching']
  check('other presets deny web', webMountPresets.every((name) => !presetBlock(name).includes('dsh-tool-web')), 'non-Leader/Researcher presets must not mount the web tool')
  check('cybersecurity preset identity', /id: preset-cybersecurity[\s\S]*?\n\s+id: cybersecurity\n\s+name: Cybersecurity Mode/.test(patch), 'preset-cybersecurity must declare id cybersecurity and name Cybersecurity Mode')
  check('teaching preset identity', /id: preset-teaching[\s\S]*?\n\s+id: teaching\n\s+name: Teaching Mode/.test(patch), 'preset-teaching must declare id teaching and name Teaching Mode')
  check('bootstrap provisioning prompt', kflowBlock.includes('session_bridge_bootstrap_roles'), 'Leader prompt must document session_bridge_bootstrap_roles')
  const kflowPrompt = await fs.readFile(path.join(ROOT, 'prompts', 'kflow.md'), 'utf8')
  check('only Leader mounts ask-user tool', (patch.match(/name: '@deepseek-ai\/dsh-tool-ask-user'/g) ?? []).length === 1 && kflowBlock.includes('@deepseek-ai/dsh-tool-ask-user'), 'only preset-kflow may mount the user-question tool')
  check('Leader-only human interface prompt', kflowPrompt.includes('Only you may talk to the human') && kflowPrompt.includes('allowed to call `ask_user_question`') && kflowPrompt.includes('Non-Leader roles must never ask the human') && kflowPrompt.includes('structured `DECISION REQUEST`'), 'Leader prompt must make Leader the sole human interface and route non-Leader decisions through DECISION REQUEST')
  const startMarker = '## Session start protocol'
  const startAt = kflowPrompt.indexOf(startMarker)
  const startSection = startAt >= 0 ? kflowPrompt.slice(startAt) : ''
  check('workspace startup review prompt', kflowBlock.includes('kflow_workspace_context') && startSection.includes('kflow_workspace_context') && startSection.indexOf('kflow_workspace_context') < startSection.indexOf('session_bridge_bootstrap_roles') && startSection.indexOf('session_bridge_bootstrap_roles') < startSection.indexOf('session_bridge_verify_roles'), 'Leader prompt must order workspace review, role provisioning and role verification')
  const runToolsSource = await fs.readFile(path.join(ROOT, 'plugin', 'tools-run.js'), 'utf8')
  const opsConstantsSource = await fs.readFile(path.join(ROOT, 'plugin', 'constants.js'), 'utf8')
  check('workspace context host tool', runToolsSource.includes("name: 'kflow_workspace_context'") && opsConstantsSource.includes("'kflow_workspace_context'") && runToolsSource.includes('inferProjectCode'), 'Host must expose Leader kflow_workspace_context with project code inference')
  check('pentester prompt skill', patch.includes('dsh-pentester') && patch.includes('Cybersecurity Mode'), 'pentester prompt/skill must be referenced in cordis patch')
  check('trainer prompt skill', patch.includes('dsh-trainer') && patch.includes('Teaching Mode'), 'trainer prompt/skill must be referenced in cordis patch')
  check('keeper markdown doc', patch.includes('.kentaur-flow/keeper/'), 'cordis must document project Keeper Markdown knowledge base')
  const deepEditor = presetBlock('deep-scan-editor')
  const wideEditor = presetBlock('wide-scan-editor')
  check('deep-scan-editor preset id/name', /^        id: deep-scan-editor\s*$/m.test(deepEditor) && /^        name: Deep Scan Editor Agent\s*$/m.test(deepEditor), 'deep-scan-editor preset must declare id and name')
  check('wide-scan-editor preset id/name', /^        id: wide-scan-editor\s*$/m.test(wideEditor) && /^        name: Wide Scan Editor Agent\s*$/m.test(wideEditor), 'wide-scan-editor preset must declare id and name')
  check('deep scan standard mode toolset', deepEditor.includes("@deepseek-ai/dsh-tool-bash") && deepEditor.includes("@deepseek-ai/dsh-tool-fs") && deepEditor.includes('agentPreset: deep-scan-editor') && deepEditor.includes('- deep-scan-editor') && !deepEditor.includes('dsh-tool-executor-ptc') && !deepEditor.includes('dsh-tool-web'), 'Deep Scan Editor must use Standard Mode tools, same-role subagents, and no web/PTC executor')
  check('wide scan ptc mode toolset', wideEditor.includes("@deepseek-ai/dsh-tool-bash") && wideEditor.includes("@deepseek-ai/dsh-tool-fs") && wideEditor.includes("@deepseek-ai/dsh-tool-executor-ptc") && wideEditor.includes('agentPreset: wide-scan-editor') && wideEditor.includes('- wide-scan-editor') && !wideEditor.includes('dsh-tool-web'), 'Wide Scan Editor must use PTC Mode tools, same-role subagents, and no web tool')
  check('editor modes skill', await fs.stat(path.join(ROOT, 'skills', 'dsh-delivery-contract', 'references', 'editor-modes.md')).then(() => true, () => false), 'missing Standard/PTC editor-modes reference')
  check('flow graph env docs', patch.includes('DSH_FLOW_GRAPH_DIR') && patch.includes('DSH_FLOW_KEEPER_DIR'), 'native engine env variables must be documented')
  check('no hidden reviewer references', !/egm[_-]reviewer|egr[_-]reviewer/iu.test(patch), 'reviewer tooling references must be absent from the patch')
  check('kflow preset id/name', /id: preset-kflow[\s\S]*?\n\s+id: kflow\n/.test(patch) && /id: preset-kflow[\s\S]*?\n\s+name: KFlow Mode\n/.test(patch), 'preset-kflow must declare id kflow and name KFlow Mode')
  check('no legacy preset ids', !/preset-evaluator|preset-user-tester|preset-internet-mode|\n\s+id: evaluator\n|\n\s+id: user-tester\n|\n\s+id: internet-mode\n/.test(patch), 'legacy evaluator/user-tester/internet-mode preset ids must be absent')
  check('tester subagent preset', /id: preset-tester[\s\S]*?\n\s+id: tester\n\s+name: Tester\n/.test(patch) && patch.includes('toolName: tester') && patch.includes('agentPreset: tester'), 'Tester must be a QA subagent preset/tool')
  check('keeper role in custodian preset', /id: preset-custodian[\s\S]*?\n\s+name: Custodian Mode\n[\s\S]*?Keeper Agent/.test(patch), 'Custodian Mode preset role must be Keeper Agent')
  check('Leader model routing authority', kflowPrompt.includes('Hard default-deny rule') && kflowPrompt.includes('Western commercial vendors') && kflowPrompt.includes('three consecutive fresh UI approval cards') && kflowPrompt.includes('opencode-go/beam-contributor') && kflowPrompt.includes('opencode-zen-free') && kflowPrompt.includes('$100 remaining per-model budget') && kflowPrompt.includes('$60') && kflowPrompt.includes('model-budget-ledger.json') && kflowPrompt.includes('model-discovery-proposals.json') && kflowPrompt.includes('model-approval-ledger.json') && kflowPrompt.includes('model-routing-audit.jsonl'), 'Leader prompt must document tiered default-deny allowlist, western/banned/excluded routes, budget/discovery ledgers, Leader-only triple approval and audit')
  let publicCatalog = null
  try { publicCatalog = JSON.parse(await fs.readFile(path.join(ROOT, 'capabilities', 'public-apis-catalog.json'), 'utf8')) } catch { publicCatalog = null }
  check('public-apis catalog snapshot', publicCatalog?.source?.repo === 'https://github.com/public-apis/public-apis' && /^[0-9a-f]{40}$/u.test(publicCatalog?.source?.commit ?? '') && publicCatalog?.source?.license === 'MIT' && publicCatalog?.entryCount === publicCatalog?.entries?.length && publicCatalog.entryCount > 2500 && publicCatalog.categories?.includes('Weather') && publicCatalog.authValues?.includes('No'), 'capabilities/public-apis-catalog.json must be a pinned MIT snapshot with substantial entries')
  const publicApiToolsSource = await fs.readFile(path.join(ROOT, 'plugin', 'tools-public-apis.js'), 'utf8')
  const pluginIndexSource = await fs.readFile(path.join(ROOT, 'plugin', 'index.js'), 'utf8')
  check('public-apis Host lookup tool', opsConstantsSource.includes("'kflow_public_api_lookup'") && publicApiToolsSource.includes("name: 'kflow_public_api_lookup'") && pluginIndexSource.includes('createPublicApiTools') && pluginIndexSource.includes('public-apis:mandatory-network-catalog-check'), 'Host must expose kflow_public_api_lookup and its mandatory prompt section')
  const promptFiles = (await fs.readdir(path.join(ROOT, 'prompts'))).filter((name) => name.endsWith('.md'))
  const allPromptsMentionCatalog = promptFiles.length > 0 && (await Promise.all(promptFiles.map((name) => fs.readFile(path.join(ROOT, 'prompts', name), 'utf8')))).every((text) => text.includes('kflow_public_api_lookup'))
  const contractText = await fs.readFile(path.join(ROOT, 'skills', 'dsh-delivery-contract', 'SKILL.md'), 'utf8')
  const publicApiRefExists = await fs.stat(path.join(ROOT, 'skills', 'dsh-delivery-contract', 'references', 'public-apis-routing.md')).then(() => true, () => false)
  check('mandatory public-apis rule', allPromptsMentionCatalog && contractText.includes('kflow_public_api_lookup') && contractText.includes('public-apis-routing.md') && publicApiRefExists && publicApiToolsSource.includes('Local tools') && publicApiToolsSource.includes('never invent endpoints'), 'all prompts and the shared contract must require the public-apis catalog check')
  check('public-apis refresh script', await fs.stat(path.join(ROOT, 'scripts', 'sync-public-apis.mjs')).then(() => true, () => false), 'missing scripts/sync-public-apis.mjs')
  const webSearchSource = await fs.readFile(path.join(ROOT, 'plugin', 'web-search.js'), 'utf8')
  check('keyless web search provider', patch.includes('id: dsh-kflow-web-search') && webSearchSource.includes("const PROVIDER_ID = 'kflow-public-search'") && webSearchSource.includes('parseSeznamResults') && webSearchSource.includes('maxResults'), 'bundle must mount the keyless kflow-public-search provider')
  check('Playwright Leader-only approval prompt', kflowPrompt.includes('playwright_target_approve({ target, sessionId })') && kflowPrompt.includes('no human card') && kflowPrompt.includes('denied/unavailable means QA records UI/smoke `BLOCKED`'), 'Leader prompt must document direct Leader-only Playwright target approval and BLOCKED fallback')
  check('session naming convention', patch.includes('(Harness Code) - (Project Code): (Role)'), 'cordis must document role-session naming convention')
  let registryCodes = []
  try {
    const reg = JSON.parse(await fs.readFile(path.join(ROOT, 'capabilities', 'harnesses.json'), 'utf8'))
    registryCodes = Object.values(reg.harnesses ?? {}).map((h) => h.code).sort()
  } catch {
    registryCodes = []
  }
  check('capability registry codes', JSON.stringify(registryCodes) === JSON.stringify(['CLN', 'CLW', 'DSH', 'GOO', 'HMA', 'OHD', 'OHR', 'OPD']), 'capabilities/harnesses.json must declare all eight harness codes')
  const bridgeSource = (await Promise.all([
    'index.js', 'tools.js', 'tool-shared.js', 'bridge-context.js', 'tools-discovery.js', 'tools-messaging.js', 'tools-bootstrap.js', 'tools-verify.js', 'role-audit.js', 'naming.js', 'model-policy.js', 'model-budget.js', 'model-discovery.js', 'model-routing-audit.js', 'model-approval-ledger.js', 'model-stream-guard.js',
  ].map((name) => fs.readFile(path.join(ROOT, 'session-bridge', name), 'utf8')))).join('\n')
  check('cross-harness bridge tools', bridgeSource.includes("'session_bridge_harnesses'") && bridgeSource.includes('createExternalAdapters') && bridgeSource.includes('autoCreatedSessions'), 'session bridge must expose harness listing, adapters and auto-created session tracking')
  const guardsSource = await fs.readFile(path.join(ROOT, 'plugin', 'guards.js'), 'utf8')
  const humanRoutingSource = await fs.readFile(path.join(ROOT, 'plugin', 'human-routing.js'), 'utf8')
  const playwrightToolsSource = await fs.readFile(path.join(ROOT, 'plugin', 'tools-playwright.js'), 'utf8')
  const bridgeContextSource = await fs.readFile(path.join(ROOT, 'session-bridge', 'bridge-context.js'), 'utf8')
  check('Leader-only human question guard', guardsSource.includes('HUMAN_QUESTION_TOOLS') && guardsSource.includes('Only Leader (kflow) may ask') && guardsSource.includes('return preset !== \'kflow\''), 'Host guard must hide and refuse ask_user_question outside kflow')
  check('Leader-session card routing', humanRoutingSource.includes('resolveLeaderQuestionAgent') && humanRoutingSource.includes('expected exactly one live Leader session') && bridgeContextSource.includes('no unique live Leader session was found') && bridgeSource.includes('no unique live Leader session was found'), 'non-Leader approvals/questions must route only to a unique live Leader session or fail closed')
  check('Leader-only direct Playwright approval', playwrightToolsSource.includes("preset !== 'kflow'") && playwrightToolsSource.includes('sessionId') && playwrightToolsSource.includes('target session must be QA/EGM (egm)') && !playwrightToolsSource.includes('userQuestions.ask'), 'Playwright target approval must be Leader-only direct for QA/Tester with no human card')
  check('leader bootstrap tool', bridgeSource.includes("'session_bridge_bootstrap_roles'") && bridgeSource.includes('session_bridge_bootstrap_roles'), 'session bridge must expose Leader role bootstrap provisioning')
  check('role verification and quarantine tool', bridgeSource.includes("'session_bridge_verify_roles'") && bridgeSource.includes('archiveSession') && bridgeSource.includes('workspaceRegistry') && bridgeSource.includes('quarantineMismatches'), 'session bridge must expose Leader role verification with archive/rename quarantine')
  check('role verification audit ledger', bridgeSource.includes('appendRoleVerificationAudit') && bridgeSource.includes('role-verification-audit.jsonl') && bridgeSource.includes('audit.recorded'), 'session bridge must append durable role-verification/quarantine audit records')
  check('inferred project code', bridgeSource.includes('inferProjectCode') && bridgeSource.includes("source: 'inferred'"), 'session bridge must infer project code from workspace folder for approval cards')
  check('leader title auto-rename', bridgeSource.includes('leaderTitle') && bridgeSource.includes('Leader session rename read-back mismatch') && kflowPrompt.includes('(Harness Code) - (Project Code): Leader'), 'Leader bootstrap must always canonicalize the Leader session title with read-back verification')
  check('DSH workspace grouping', bridgeSource.includes('registry.resolveByPath') && bridgeSource.includes('workspaceId: workspace.id') && bridgeSource.includes('workspaceMembership') && bridgeSource.includes('ensureSessionWorkspace') && kflowPrompt.includes('Ungrouped'), 'DSH bridge must create sessions via workspaceId, auto-create missing workspace, verify and repair membership')
  let modelPolicyFile = {}
  try { modelPolicyFile = JSON.parse(await fs.readFile(path.join(ROOT, 'capabilities', 'model-routing.json'), 'utf8')) } catch { modelPolicyFile = {} }
  const policyAllowlist = (modelPolicyFile.allowlist ?? []).map((entry) => `${entry.provider}/${entry.model}`).sort()
  const bannedIds = (modelPolicyFile.bannedVendors ?? []).map((entry) => entry.id)
  const easternIds = (modelPolicyFile.easternVendors ?? []).map((entry) => entry.id)
  check('tiered default-deny model policy', modelPolicyFile.version === 3 && JSON.stringify(policyAllowlist) === JSON.stringify(['opencode-go/beam-contributor', 'opencode-go/deepseek-v4.1-flash', 'opencode-go/hy4-flash', 'opencode-go/iceman-contributor-free']) && ['anthropic', 'google', 'openai', 'microsoft', 'mistral', 'xai'].every((id) => bannedIds.includes(id)) && easternIds.includes('deepseek') && easternIds.includes('qwen') && easternIds.includes('zhipu') && Object.keys(modelPolicyFile.excludedProviders ?? {}).join(',') === 'opencode-zen-free' && modelPolicyFile.approval?.approverPreset === 'kflow' && modelPolicyFile.approval?.confirmations === 3 && modelPolicyFile.approval?.ttlMinutes === 30 && modelPolicyFile.approval?.westernVendorException === 'hard-task-byok-only' && modelPolicyFile.budgetRules?.normalMinRemainingUsd === 100 && modelPolicyFile.budgetRules?.hardMinRemainingUsd === 60 && modelPolicyFile.priceCaps?.normal?.inputPerMillionUsd === 0.5 && modelPolicyFile.priceCaps?.normal?.outputPerMillionUsd === 1 && modelPolicyFile.priceCaps?.hard?.inputPerMillionUsd === 2 && modelPolicyFile.priceCaps?.hard?.outputPerMillionUsd === 5 && modelPolicyFile.priceCaps?.perTaskUsd === 1 && modelPolicyFile.taskTiers?.easy?.freeFirst === true && modelPolicyFile.taskTiers?.normal?.freeBenchmarkMinScore === 75 && modelPolicyFile.taskTiers?.normal?.allowByokException === false && modelPolicyFile.taskTiers?.hard?.allowByokException === true && modelPolicyFile.discountRules?.canPromoteEligibility === false && modelPolicyFile.discovery?.autoApplyPolicyChanges === false && modelPolicyFile.discovery?.proposalsRequireOwnerApproval === true && modelPolicyFile.allowlist.every((entry) => entry.ownerApproved === true && ['free', 'plan'].includes(entry.billingClass)), 'model-routing.json must declare the version 3 tiered eastern/open-weight allowlist, western banned vendors, budget thresholds, price caps, discount rule, discovery policy and Leader-only hard-task exception')
  check('tiered model policy enforcement', bridgeSource.includes('DEFAULT_MODEL_ROUTING_POLICY') && bridgeSource.includes('classifyModelRoute') && bridgeSource.includes("status: 'approval-required'") && bridgeSource.includes('bannedVendorFor') && bridgeSource.includes('easternVendorFor') && bridgeSource.includes('isExcludedProvider') && bridgeSource.includes('normalizeBudgetRules') && bridgeSource.includes('normalizePriceCaps') && bridgeSource.includes('normalizeTaskTiers') && bridgeSource.includes('evaluateTaskModelPolicy') && bridgeSource.includes('evaluateModelBudget') && bridgeSource.includes('normalMinRemainingUsd') && bridgeSource.includes('hardMinRemainingUsd') && bridgeSource.includes('perTaskUsd') && bridgeSource.includes('maxRankingDiscountPercent') && bridgeSource.includes('western commercial vendor') && bridgeSource.includes('hardOnly') && bridgeSource.includes("approverPreset: 'kflow'") && !bridgeSource.includes('MODEL_COST_CAP_USD_PER_MILLION = 1') && !bridgeSource.includes('subscriptionCovered'), 'model policy must enforce eastern/western classification, tier budgets, price caps, ranking-only discounts and remove subscription/cap bypass heuristics')
  check('model routing audit/evidence ledger', bridgeSource.includes('model-routing-audit.jsonl') && bridgeSource.includes('model-routing-evidence.json') && bridgeSource.includes('appendModelRoutingAudit') && bridgeSource.includes('normalizeBenchmarkEvidence') && bridgeSource.includes('providerDocSources'), 'model routing must audit decisions and cache cited benchmark/provider-doc evidence')
  check('model budget ledger and monitoring', bridgeSource.includes('model-budget-ledger.json') && bridgeSource.includes('model-budget-audit.jsonl') && bridgeSource.includes('setModelBudgetEntry') && bridgeSource.includes('recordModelUsage') && bridgeSource.includes('modelBudgetSnapshot') && bridgeSource.includes('modelBudgetStatus') && bridgeSource.includes('owner-configured') && bridgeSource.includes('provider-api') && bridgeSource.includes('browser-dashboard') && bridgeSource.includes('unknown-budget') && bridgeSource.includes('stale-budget'), 'model budget module must enforce fail-closed per-model budgets, freshness and usage deduction with provider/manual fallback sources')
  check('automatic model discovery and proposals', bridgeSource.includes('model-discovery.js') && bridgeSource.includes('refreshModelDiscovery') && bridgeSource.includes('searchLatestFreeEasternModels') && bridgeSource.includes('parseOpenRouterModels') && bridgeSource.includes('publicApiLookupForDiscovery') && bridgeSource.includes('model-discovery-snapshot.json') && bridgeSource.includes('model-discovery-proposals.json') && bridgeSource.includes('model-discovery-audit.jsonl') && bridgeSource.includes('autoApplyPolicyChanges: false') && bridgeSource.includes('proposalsRequireOwnerApproval: true') && bridgeSource.includes('setTimeout') && bridgeSource.includes('ctx.effect'), 'discovery module and host monitor must refresh free-model catalog evidence and budget warnings without auto-changing policy')
  check('model approval ledger and stream guard', bridgeSource.includes('model-approval-ledger.json') && bridgeSource.includes('model-approval-audit.jsonl') && bridgeSource.includes('issueModelApprovalGrantSync') && bridgeSource.includes('activateModelApprovalGrantSync') && bridgeSource.includes('consumeModelApprovalForStreamSync') && bridgeSource.includes('createModelStreamGuard') && bridgeSource.includes("ctx.on('llm/stream'") && bridgeSource.includes('prepend: true') && bridgeSource.includes('fail closed') && bridgeSource.includes("status !== 'approval-required'") && bridgeSource.includes('MODEL_POLICY_BUDGET') && bridgeSource.includes('MODEL_POLICY_EXCLUDED'), 'model exceptions must use a shared expiring single-use ledger/audit and a synchronous host llm/stream guard that enforces budget and fails closed')
  check('Leader-only triple model approval flow', bridgeSource.includes('requestTripleModelApproval') && bridgeSource.includes('three consecutive fresh') && bridgeSource.includes('Approve non-allowlisted model exception') && bridgeSource.includes("{ label: 'No'") && bridgeSource.includes('taskId is required for a non-allowlisted model exception') && bridgeSource.includes('hard-task BYOK exception') && bridgeSource.includes('taskTier') && bridgeSource.includes('Budget/price check') && bridgeSource.includes('grantId') && bridgeSource.includes('activateModelApprovalGrantSync') && bridgeSource.includes('revokeModelApprovalGrantSync'), 'select_model must require three fresh Leader UI confirmations, exact Approve, hard task tier, bound taskId/budget check and single-use grant activation/rollback')
  check('Leader/Coordinator tiered model switching', bridgeSource.includes('actorPreset !== LEADER_PRESET && actorPreset !== COORDINATOR_PRESET') && bridgeSource.includes('benchmarkEvidence with at least one cited trusted benchmark or provider-doc source') && bridgeSource.includes('may request the triple human approval exception') && bridgeSource.includes('Coordinator cannot approve or create model exceptions') && bridgeSource.includes('evaluateTaskModelPolicy') && bridgeSource.includes('discountPercent') && bridgeSource.includes('estimatedTaskCostUsd'), 'select_model must allow Leader+Coordinator allowlisted tiered switching with benchmark/budget/price checks and restrict exceptions to Leader only')
  let registry = {}
  try { registry = JSON.parse(await fs.readFile(path.join(ROOT, 'capabilities', 'harnesses.json'), 'utf8')) } catch { registry = {} }
  for (const [harness, code, pkgName] of [
    ['openhands', 'OHD', 'openhands-kentaur-flow'],
    ['openharness', 'OHR', 'openharness-kentaur-flow'],
    ['goose', 'GOO', 'goose-kentaur-flow'],
    ['hermesagent', 'HMA', 'hermesagent-kentaur-flow'],
    ['openclaw', 'CLW', 'openclaw-kentaur-flow'],
    ['cline', 'CLN', 'cline-kentaur-flow'],
  ]) {
    check(`registry ${harness}`, registry.harnesses?.[harness]?.code === code && registry.harnesses?.[harness]?.package === pkgName, `capability registry must map ${harness} to ${code}/${pkgName}`)
    const pkgDir = path.join(ROOT, pkgName)
    const pkgFile = path.join(pkgDir, 'package.json')
    let harnessPkg = null
    try { harnessPkg = JSON.parse(await fs.readFile(pkgFile, 'utf8')) } catch { harnessPkg = null }
    check(`package ${pkgName}`, harnessPkg?.name === pkgName && harnessPkg?.license === 'MIT' && harnessPkg?.bin?.[`${pkgName}-install`] === './bin/install.mjs', `${pkgName} package metadata missing`)
    for (const rel of ['README.md', 'mcp/server.mjs', 'bin/install.mjs', 'skills/kentaur-flow/SKILL.md', 'test/package.test.mjs']) {
      check(`${pkgName} ${rel}`, await fs.stat(path.join(pkgDir, rel)).then(() => true, () => false), `missing ${pkgName}/${rel}`)
    }
    try {
      const readme = await fs.readFile(path.join(pkgDir, 'README.md'), 'utf8')
      check(`${pkgName} honest install guide`, readme.includes('NOT VERIFIED') && readme.includes('kentaur_flow_keeper_add') && readme.includes('https://github.com/'), `${pkgName} README must include upstream link, MCP docs and NOT VERIFIED labels`)
    } catch { /* reported above */ }
  }
  check('configurable guard port', patch.includes('KENTAUR_FLOW_GUARD_PORT'), 'guard port must be configurable by environment')
  check('configurable Playwright CLI', patch.includes('DSH_PLAYWRIGHT_MCP_CLI'), 'Playwright MCP command must be configurable')

  for (const file of ['plugin/index.js', 'plugin/playwright-guard.js', 'plugin/approvals.js', 'plugin/guards.js', 'plugin/human-routing.js', 'plugin/tools-training.js', 'session-bridge/index.js', 'session-bridge/tools.js', 'session-bridge/naming.js', 'session-bridge/harnesses.js', 'session-bridge/tool-shared.js', 'session-bridge/bridge-context.js', 'session-bridge/tools-discovery.js', 'session-bridge/tools-messaging.js', 'session-bridge/tools-bootstrap.js', 'session-bridge/model-policy.js', 'session-bridge/model-budget.js', 'session-bridge/model-discovery.js', 'session-bridge/model-routing-audit.js', 'session-bridge/model-approval-ledger.js', 'session-bridge/model-stream-guard.js', 'capabilities/model-routing.json', 'plugin/constants.js', 'plugin/runtime.js', 'plugin/guards.js', 'plugin/rulebook.js', 'plugin/approvals.js', 'plugin/ledger.js', 'plugin/tools-run.js', 'plugin/tools-rulebook.js', 'plugin/tools-playwright.js', 'capabilities/harnesses.json', 'flow-graph/index.js', 'flow-graph/engine.js', 'opencode-kentaur-flow/src/training.js', 'cordis.patch.template.yml', 'prompts/kflow.md', 'prompts/cybersecurity.md', 'prompts/teaching.md', 'harness-runtime/mcp-server.mjs', 'harness-runtime/install.mjs', 'scripts/build-cordis-patch.mjs', 'scripts/generate-opencode-skills.mjs', 'scripts/model-policy-refresh.mjs', 'scripts/benchmark-flow-graph.mjs', 'scripts/verify-harness-matrix.mjs', 'scripts/generate-ai-model-flow.mjs', 'capabilities/model-discovery-proposals.json', 'docs/assets/logos/models/registry.json', 'docs/assets/diagrams/ai-model-routing-flow.svg', 'docs/benchmarks.md', 'docs/harnesses.md', 'docs/guides/dsh.md']) {
    check(`module ${file}`, await fs.stat(path.join(ROOT, file)).then(() => true, () => false), 'missing')
  }
  check('compat patch removed', !(await fs.stat(path.join(ROOT, 'compat', 'apply-dsh-egm-compat.mjs')).then(() => true, () => false)), 'compat patch must be removed')
  const flowIndex = await fs.readFile(path.join(ROOT, 'flow-graph', 'index.js'), 'utf8')
  const flowEngine = await fs.readFile(path.join(ROOT, 'opencode-kentaur-flow', 'src', 'engine.js'), 'utf8')
  check('native flow graph tools', ['flow_graph_index', 'flow_graph_query', 'flow_graph_node', 'flow_graph_neighbors', 'flow_graph_path', 'flow_graph_summary', 'flow_memory_brief', 'flow_keeper_add', 'flow_keeper_search', 'flow_keeper_get'].every((name) => flowIndex.includes(`name: '${name}'`)), 'missing native Flow Graph/Keeper tool definition')
  check('keeper role access', flowIndex.includes("'research'") && flowIndex.includes("'custodian'") && flowIndex.includes("'deep-scan-editor'") && flowIndex.includes("'wide-scan-editor'"), 'flow_keeper_add must allow Research Mode, Keeper Agent and both Editors')
  check('flow graph editor presets', flowIndex.includes("EDITOR_PRESETS = Object.freeze(['deep-scan-editor', 'wide-scan-editor'])"), 'flow_graph_index must be limited to both Editor presets')
  check('research record kind', flowIndex.includes("'research'") && flowEngine.includes("'research'"), 'Keeper research kind missing')
  check('native flow graph engine', flowEngine.includes('parseSourceFile') && flowEngine.includes('indexWorkspace') && flowEngine.includes('addKeeperRecord'), 'native Flow Graph/Keeper engine exports missing')
  check('native flow graph no external runtime', !/GRAPHIFY|graphify/i.test(flowEngine), 'native engine must not depend on Graphify')
  check('keeper project markdown engine', flowEngine.includes('keeperMarkdownDir') && flowEngine.includes('writeKeeperMarkdownRecord') && flowEngine.includes('.kentaur-flow') && flowEngine.includes('symlinks are refused'), 'engine must write safe project-local Keeper Markdown')
  const trainingSource = await fs.readFile(path.join(ROOT, 'opencode-kentaur-flow', 'src', 'training.js'), 'utf8')
  check('trainer versioned store', ['addTrainingLesson', 'createTrainingProposal', 'approveTrainingProposal', 'buildTrainingPrompt', 'TRAINABLE_ROLES'].every((name) => trainingSource.includes(name)) && trainingSource.includes('cybersecurity') && trainingSource.includes('teaching'), 'trainer store missing exports/roles')
  check('trainer versioning', trainingSource.includes('version') && trainingSource.includes('overrides') && trainingSource.includes('history'), 'trainer store must version lessons/proposals and record history/overrides')
  const trainingTools = await fs.readFile(path.join(ROOT, 'plugin', 'tools-training.js'), 'utf8')
  check('trainer host tools', ['trainer_lesson_search', 'trainer_lesson_add', 'trainer_proposal_create', 'trainer_proposal_approve'].every((name) => trainingTools.includes(name)), 'host training tool definitions missing')
  check('host trainer prompt', (await fs.readFile(path.join(ROOT, 'plugin', 'index.js'), 'utf8')).includes('training:approved-lessons'), 'Host must inject training prompt section')
  check('pentester skill boundaries', /non-destructive/.test(await fs.readFile(path.join(ROOT, 'skills', 'dsh-pentester', 'SKILL.md'), 'utf8')) && /public internet/i.test(await fs.readFile(path.join(ROOT, 'prompts', 'cybersecurity.md'), 'utf8')), 'Pentester must be read-only/non-destructive/local-only')
  check('trainer skill boundaries', /Leader session/.test(await fs.readFile(path.join(ROOT, 'skills', 'dsh-trainer', 'SKILL.md'), 'utf8')) && /exact \*\*Approve\*\*/.test(await fs.readFile(path.join(ROOT, 'skills', 'dsh-trainer', 'SKILL.md'), 'utf8')), 'Trainer must require exact Leader-session approval for prompt/skill updates')

  const generatedSkills = await checkOpenCodeSkills()
  check('opencode skills generated', generatedSkills.problems.length === 0, generatedSkills.problems.join('; '))
  const generatedPatch = await checkCordisPatch()
  check('cordis patch generated from prompts', generatedPatch.ok === true, generatedPatch.reason)

  const skillDirs = (await fs.readdir(path.join(ROOT, 'skills'), { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()
  check('fifteen skills', JSON.stringify(skillDirs) === JSON.stringify([...REQUIRED_SKILLS].sort()), `found ${skillDirs.join(', ')}`)
  for (const name of REQUIRED_SKILLS) {
    const skillFile = path.join(ROOT, 'skills', name, 'SKILL.md')
    try {
      const text = await fs.readFile(skillFile, 'utf8')
      check(`skill ${name} size`, Buffer.byteLength(text) <= 8192, `${Buffer.byteLength(text)} bytes`)
      check(`skill ${name} frontmatter`, text.startsWith('---\n') && text.includes(`name: ${name}`), 'missing frontmatter/name')
    } catch {
      check(`skill ${name}`, false, 'missing SKILL.md')
    }
  }

  const rulebookNames = (await fs.readdir(path.join(ROOT, 'rulebook'))).sort()
  check('blank rulebook templates', JSON.stringify(rulebookNames) === JSON.stringify(['agent-rules.md', 'taste.md']), `found ${rulebookNames.join(', ')}`)
  for (const name of rulebookNames) {
    const text = await fs.readFile(path.join(ROOT, 'rulebook', name), 'utf8')
    check(`blank rulebook ${name}`, !/\[[TA]-\d{4}\]/.test(text) && text.trim() !== '', 'must be a non-empty template without recorded rule IDs')
  }

  const readmePath = path.join(ROOT, 'README.md')
  const readme = await fs.readFile(readmePath, 'utf8')
  const harnessGuide = await fs.readFile(path.join(ROOT, 'docs', 'harnesses.md'), 'utf8')
  const dshGuide = await fs.readFile(path.join(ROOT, 'docs', 'guides', 'dsh.md'), 'utf8')
  const benchmarksDoc = await fs.readFile(path.join(ROOT, 'docs', 'benchmarks.md'), 'utf8')
  check('README title', /^# Kentaur Flow\s*$/m.test(readme), 'README H1 must be Kentaur Flow')
  check('README branding logo', readme.includes('docs/assets/branding/kentaur-flow-mark-dark.svg'), 'README must show the Kentaur Flow ocean-wave branding mark')
  check('README flowchart', (readme.match(/```mermaid\b/g) ?? []).length >= 3 && readme.includes('classDef'), 'README must include colored Mermaid architecture, data-flow and lifecycle diagrams')
  check('README data graph', readme.includes('Flow Graph') && readme.includes('.kentaur-flow/keeper') && readme.includes('session bridge'), 'README must document the data graph across graph/Keeper/bridge')
  check('README native graph', readme.includes('flow_graph_index') && readme.includes('flow_keeper_add'), 'README must document native Flow Graph/Keeper tools')
  check('README AI Studio repo', readme.includes('https://github.com/kentaurch/kentaur-ai-studio'), 'README must link kentaur-ai-studio repository')
  check('README OpenCode plugin location', readme.includes('https://github.com/kentaurch/kentaur-flow/tree/main/opencode-kentaur-flow') || readme.includes('(opencode-kentaur-flow/README.md)'), 'README must link the in-repo opencode-kentaur-flow guide')
  check('README no separate OpenCode repo link', !readme.includes('github.com/kentaurch/opencode-kentaur-flow'), 'README must not link a separate opencode-kentaur-flow repository')
  check('README roles', ['Leader', 'Keeper Agent', 'Tester', 'Research Mode', 'Researcher', 'Deep Scan Editor', 'Wide Scan Editor', 'Standard Mode', 'PTC Mode', 'Pentester', 'Cybersecurity Mode', 'Trainer', 'Teaching Mode'].every((word) => readme.includes(word)), 'README must document all roles/modes including Pentester and Trainer')
  check('README keeper markdown', readme.includes('.kentaur-flow/keeper/') && readme.includes('decisions.md') && readme.includes('research.md'), 'README must document project Keeper Markdown KB')
  check('README internet boundary', readme.includes('Leader (`kflow`) and Researcher (`research`)') || readme.includes('Leader (`kflow`) + Researcher (`research`)') || readme.includes('Leader (`kflow`) and Researcher (`research`) may'), 'README must document Leader+Researcher-only internet')
  check('README workspace grouping', readme.includes('DSH - KE01: Leader') && readme.includes('Ungrouped') && readme.includes('attached/repaired') && readme.includes('auto-created'), 'README must document Leader title canonicalization, workspaceId grouping and repair')
  check('README local verification', readme.includes('scripts/verify-harness-matrix.mjs') && readme.includes('docs/data/harness-comparison.json') && readme.includes('docs/assets/charts/harness-comparison.svg') && readme.includes('VERIFIED') && readme.includes('NOT VERIFIED'), 'README must document local verification data/chart and honest NOT VERIFIED scope')
  check('README no DSH-only install block', !readme.includes('Installation for DeepSeek Harness') && !readme.includes('dsh plugin --profile') && !readme.includes('DSH_HOME='), 'DSH-specific installation must live in docs/guides/dsh.md, not the general README')
  check('README legacy names', !readme.includes('kentaur-editor') && !readme.includes('kentaur-reviewer') && !readme.includes('kentaur-custodian') && !readme.includes('dsh-editor-implementer') && !readme.includes('`evaluator`') && !readme.includes('`user-tester`') && !readme.includes('`internet-mode`') && !readme.includes('egr-readonly'), 'README still references legacy role/preset names')
  check('README cross-harness', readme.includes('GUI') && readme.includes('CLI') && readme.includes('portable'), 'README must document cross-harness GUI/CLI support')
  check('README tiered model policy and human interface', readme.includes('Tiered default-deny model policy') && readme.includes('opencode-go/beam-contributor') && readme.includes('opencode-zen-free') && readme.includes('Western commercial vendors') && readme.includes('Leader-only triple-approved hard-task exceptions') && readme.includes('three consecutive fresh UI confirmation cards') && readme.includes('$100') && readme.includes('$60') && readme.includes('model-budget-ledger.json') && readme.includes('model-discovery-proposals.json') && readme.includes('model-approval-ledger.json') && readme.includes('model-routing-audit.jsonl') && readme.includes('llm/stream') && readme.includes('DECISION REQUEST') && /sole human interface/i.test(readme), 'README must document tiered default-denyallowlist, budget/discovery, Leader-only hard-task triple approval/ledger/stream guard, audit and sole human interface')
  for (const client of ['DeepSeek Harness', 'OpenCode', 'OpenHands', 'OpenHarness', 'Goose', 'Hermes Agent', 'OpenClaw', 'Cline', 'Kentaur AI Studio']) {
    check(`README install ${client}`, readme.toLowerCase().includes(client.toLowerCase()), `README missing harness entry for ${client}`)
  }

  const guideLinks = [
    ['dsh-kentaur-flow', 'docs/guides/dsh.md'],
    ['opencode-kentaur-flow', 'opencode-kentaur-flow/README.md'],
    ['openhands-kentaur-flow', 'openhands-kentaur-flow/README.md'],
    ['openharness-kentaur-flow', 'openharness-kentaur-flow/README.md'],
    ['goose-kentaur-flow', 'goose-kentaur-flow/README.md'],
    ['hermesagent-kentaur-flow', 'hermesagent-kentaur-flow/README.md'],
    ['openclaw-kentaur-flow', 'openclaw-kentaur-flow/README.md'],
    ['cline-kentaur-flow', 'cline-kentaur-flow/README.md'],
  ]
  for (const [pkg, target] of guideLinks) {
    const pattern = `\`${pkg}\` ([guide](${target}))`
    check(`README guide link ${pkg}`, readme.includes(pattern), `README must show ${pkg} (guide) with guide hyperlinked to ${target}`)
    check(`guide exists ${pkg}`, await fs.stat(path.join(ROOT, target)).then(() => true, () => false), `missing guide ${target}`)
    check(`docs/harnesses index ${pkg}`, harnessGuide.includes(pkg) && harnessGuide.includes(target.replace(/^docs\//, '').replace(/^\.\.\//, '') ) || harnessGuide.includes(pkg), `docs/harnesses.md missing ${pkg} guide entry`)
  }
  check('DSH install guide', dshGuide.includes('## Requirements') && dshGuide.includes('bin/install.mjs') && dshGuide.includes('dsh plugin --profile') && dshGuide.includes('## Uninstall') && dshGuide.includes('DSH_HOME='), 'docs/guides/dsh.md must be a complete DSH installation guide')
  check('docs guide index', harnessGuide.includes('Harness guide index') && harnessGuide.includes('mcp/server.mjs') && harnessGuide.includes('KENTAUR_FLOW_ROLE'), 'docs/harnesses.md must be a concise guide index with shared MCP notes')

  const logos = [
    'deepseek-harness.svg', 'opencode.svg', 'openhands.svg', 'openharness.svg', 'goose.svg',
    'hermes-agent.svg', 'openclaw.svg', 'cline.svg', 'kentaur-ai-studio.svg',
  ]
  for (const logo of logos) {
    const rel = `docs/assets/logos/${logo}`
    const logoPath = path.join(ROOT, rel)
    const exists = await fs.stat(logoPath).then(() => true, () => false)
    check(`logo file ${logo}`, exists, `missing ${rel}`)
    if (exists) {
      const text = await fs.readFile(logoPath, 'utf8')
      check(`logo svg ${logo}`, /^(?:<\?xml[^>]*>\s*)?<svg\b/i.test(text.trimStart()) && !/<script\b/i.test(text) && !/\son\w+\s*=/i.test(text) && !/href="https?:/i.test(text), `${rel} must be a self-contained safe SVG`)
      check(`README logo ${logo}`, readme.includes(rel), `README must display ${logo}`)
    }
  }
  for (const asset of ['kentaur-flow-mark-dark.svg', 'kentaur-flow-mark-light.svg', 'kentaur-flow-wordmark-dark.svg', 'kentaur-flow-wordmark-light.svg']) {
    const rel = `docs/assets/branding/${asset}`
    const file = path.join(ROOT, rel)
    const exists = await fs.stat(file).then(() => true, () => false)
    check(`branding ${asset}`, exists, `missing ${rel}`)
    if (exists) {
      const text = await fs.readFile(file, 'utf8')
      check(`branding svg ${asset}`, text.trimStart().startsWith('<svg') && !/<script\b/i.test(text) && !/\son\w+\s*=/i.test(text), `${rel} must be a safe SVG`)
    }
  }

  const matrixPath = path.join(ROOT, 'docs', 'data', 'harness-comparison.json')
  const chartPath = path.join(ROOT, 'docs', 'assets', 'charts', 'harness-comparison.svg')
  const matrixExists = await fs.stat(matrixPath).then(() => true, () => false)
  const chartExists = await fs.stat(chartPath).then(() => true, () => false)
  check('matrix data exists', matrixExists, 'missing docs/data/harness-comparison.json')
  check('matrix chart exists', chartExists, 'missing docs/assets/charts/harness-comparison.svg')
  if (matrixExists) {
    let matrix = null
    try { matrix = JSON.parse(await fs.readFile(matrixPath, 'utf8')) } catch { matrix = null }
    check('matrix data schema', matrix?.schemaVersion === 1 && matrix?.status === 'VERIFIED' && Array.isArray(matrix?.harnesses) && matrix.harnesses.length === 8, 'harness-comparison.json must contain 8 VERIFIED harness rows')
    if (matrix?.harnesses?.length === 8) {
      check('matrix rows verified', matrix.harnesses.every((row) => row.status === 'VERIFIED' && row.checks?.passed === row.checks?.total && row.checks?.total > 0), 'every harness row must have VERIFIED checks with passed=total')
      check('matrix guides/logos', matrix.harnesses.every((row) => row.logo && row.guide), 'every harness row must reference its logo and guide')
      check('matrix benchmark', Number.isFinite(matrix.benchmarks?.flowGraph?.indexMs) && matrix.benchmarks.flowGraph.indexMs > 0 && matrix.benchmarks?.flowGraphStatus === 'VERIFIED_LOCAL_MEASUREMENT', 'matrix must include real Flow Graph benchmark measurements')
      check('matrix honest live runtime', matrix.harnesses.every((row) => row.liveExternalRuntime === 'NOT VERIFIED'), 'live external runtime must remain honestly NOT VERIFIED')
    }
  }
  if (chartExists) {
    const chart = await fs.readFile(chartPath, 'utf8')
    check('matrix chart svg', chart.trimStart().startsWith('<svg') && chart.includes('Kentaur Flow') && chart.includes('VERIFIED') && chart.includes('#') && !/<script\b/i.test(chart) && !/href="https?:/i.test(chart), 'harness-comparison.svg must be a colored self-contained SVG chart')
  }
  check('docs benchmarks honest', benchmarksDoc.includes('NOT VERIFIED') && benchmarksDoc.includes('node scripts/verify-harness-matrix.mjs') && benchmarksDoc.includes('node scripts/benchmark-flow-graph.mjs') && benchmarksDoc.includes('docs/data/harness-comparison.json') && benchmarksDoc.includes('VERIFIED'), 'docs/benchmarks.md must document reproducibility, data links and VERIFIED/NOT VERIFIED labels')
  check('docs brand attribution', (await fs.readFile(path.join(ROOT, 'THIRD_PARTY_NOTICES.md'), 'utf8')).includes('Brand marks and logos') && (await fs.readFile(path.join(ROOT, 'THIRD_PARTY_NOTICES.md'), 'utf8')).includes('openharness.svg'), 'THIRD_PARTY_NOTICES.md must attribute logos and sources')

  const noticesText = await fs.readFile(path.join(ROOT, 'THIRD_PARTY_NOTICES.md'), 'utf8')
  const modelLogoDir = path.join(ROOT, 'docs', 'assets', 'logos', 'models')
  let modelLogoRegistry = null
  let modelProposalsFile = null
  try { modelLogoRegistry = JSON.parse(await fs.readFile(path.join(modelLogoDir, 'registry.json'), 'utf8')) } catch { modelLogoRegistry = null }
  try { modelProposalsFile = JSON.parse(await fs.readFile(path.join(ROOT, 'capabilities', 'model-discovery-proposals.json'), 'utf8')) } catch { modelProposalsFile = null }
  check('model discovery proposals snapshot', modelProposalsFile?.version === 1 && modelProposalsFile?.autoApplyPolicyChanges === false && modelProposalsFile?.proposalsRequireOwnerApproval === true && Array.isArray(modelProposalsFile?.addFreeModels) && modelProposalsFile.addFreeModels.every((proposal) => proposal.requiresOwnerApproval === true && proposal.billingClass === 'free' && proposal.tier === 'free' && proposal.inputPricePerMillion === 0 && proposal.outputPricePerMillion === 0 && typeof proposal.provider === 'string' && typeof proposal.model === 'string' && typeof proposal.easternVendor === 'string' && typeof proposal.sourceUrl === 'string' && proposal.sourceUrl.startsWith('https://')), 'capabilities/model-discovery-proposals.json must be a valid pending-owner-approval free-model snapshot')
  const approvedModelKeys = (modelPolicyFile.allowlist ?? []).map((entry) => `${entry.provider}/${entry.model}`)
  const blockedVendorIds = (modelPolicyFile.bannedVendors ?? []).map((entry) => entry.id)
  const modelLogoRegistryCoverage = approvedModelKeys.every((key) => {
    const entry = modelLogoRegistry?.approvedModels?.[key]
    const policyEntry = (modelPolicyFile.allowlist ?? []).find((item) => `${item.provider}/${item.model}` === key)
    return entry?.logo && entry.name === policyEntry?.name && typeof entry.sourceName === 'string' && /^https:\/\//.test(entry.sourceUrl ?? '')
  }) && blockedVendorIds.every((id) => {
    const entry = modelLogoRegistry?.blockedVendors?.[id]
    const policyEntry = (modelPolicyFile.bannedVendors ?? []).find((item) => item.id === id)
    return entry?.logo && entry.label === policyEntry?.label && typeof entry.sourceName === 'string' && /^https:\/\//.test(entry.sourceUrl ?? '') && typeof entry.license === 'string'
  }) && (modelProposalsFile?.addFreeModels ?? []).every((proposal) => {
    const entry = modelLogoRegistry?.easternVendorLogos?.[proposal.easternVendor]
    return entry?.logo && typeof entry.sourceName === 'string' && /^https:\/\//.test(entry.sourceUrl ?? '')
  })
  check('model logo registry coverage', modelLogoRegistry?.version === 1 && typeof modelLogoRegistry?.updatedAt === 'string' && approvedModelKeys.length > 0 && blockedVendorIds.length > 0 && modelLogoRegistryCoverage, 'docs/assets/logos/models/registry.json must cover every allowlisted model, discovered free candidate vendor and blocked western vendor with logo/source mappings')
  const modelLogoFiles = [...new Set([
    ...Object.values(modelLogoRegistry?.approvedModels ?? {}),
    ...Object.values(modelLogoRegistry?.easternVendorLogos ?? {}),
    ...Object.values(modelLogoRegistry?.blockedVendors ?? {}),
  ].map((entry) => entry?.logo).filter(Boolean))].sort()
  const modelLogoProblems = []
  for (const logo of modelLogoFiles) {
    let text = null
    try { text = await fs.readFile(path.join(modelLogoDir, logo), 'utf8') } catch { text = null }
    if (!text) { modelLogoProblems.push(`${logo}: missing`); continue }
    if (!text.trimStart().startsWith('<svg') || !/viewBox="[^"]+"/i.test(text) || /<!DOCTYPE|<\?xml/i.test(text) || /<script\b|<foreignObject\b|<style\b|<image\b|\son[a-z]+\s*=|(?:xlink:)?href\s*=\s*"(?:https?:|data:)/i.test(text)) modelLogoProblems.push(`${logo}: unsafe or invalid SVG`)
  }
  check('model logo SVG assets', modelLogoFiles.length >= 15 && modelLogoProblems.length === 0, modelLogoProblems.join('; ') || `expected at least 15 safe self-contained model logo SVGs, found ${modelLogoFiles.length}`)
  const attributionProblems = []
  for (const [scope, entries] of [
    ['approvedModels', modelLogoRegistry?.approvedModels ?? {}],
    ['easternVendorLogos', modelLogoRegistry?.easternVendorLogos ?? {}],
    ['blockedVendors', modelLogoRegistry?.blockedVendors ?? {}],
  ]) {
    for (const [key, entry] of Object.entries(entries)) {
      if (!entry?.sourceName || !/^https:\/\//.test(entry?.sourceUrl ?? '')) attributionProblems.push(`${scope}.${key}: missing sourceName/sourceUrl`)
      if (entry?.logo && !noticesText.includes(entry.logo)) attributionProblems.push(`${scope}.${key}: logo ${entry.logo} missing from THIRD_PARTY_NOTICES.md`)
      if (entry?.sourceUrl && !noticesText.includes(entry.sourceUrl)) attributionProblems.push(`${scope}.${key}: source ${entry.sourceUrl} missing from THIRD_PARTY_NOTICES.md`)
    }
  }
  check('model logo attribution', attributionProblems.length === 0 && noticesText.includes('Model and vendor logos in the AI model routing docs') && noticesText.includes('docs/assets/logos/models/registry.json'), attributionProblems.join('; ') || 'THIRD_PARTY_NOTICES.md must attribute every model/vendor logo source')
  let modelFlowSvg = ''
  try { modelFlowSvg = await fs.readFile(path.join(ROOT, 'docs', 'assets', 'diagrams', 'ai-model-routing-flow.svg'), 'utf8') } catch { modelFlowSvg = '' }
  const xmlEsc = (value) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
  const flowIds = new Set([...modelFlowSvg.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]))
  const flowIdRefs = [...modelFlowSvg.matchAll(/(?:xlink:)?href="#([^"]+)"/g), ...modelFlowSvg.matchAll(/url\(#([^)]+)\)/g)].map((match) => match[1])
  const missingFlowRefs = [...new Set(flowIdRefs.filter((id) => !flowIds.has(id)))]
  const expectedFlowLabels = [
    ...(modelPolicyFile.allowlist ?? []).map((entry) => entry.name),
    ...((modelProposalsFile?.addFreeModels ?? []).map((proposal) => proposal.name || proposal.model)),
    ...((modelPolicyFile.bannedVendors ?? []).map((vendor) => vendor.label)),
  ]
  const expectedFlowLogoIds = modelLogoFiles.map((logo) => `logo-${logo.replace(/\.svg$/i, '').replace(/[^a-z0-9-]+/gi, '-').toLowerCase()}`)
  const flowLabelPresent = (label) => modelFlowSvg.includes(xmlEsc(label)) || String(label).split(' / ').every((part) => modelFlowSvg.includes(xmlEsc(part)))
  check('AI model routing flowchart SVG', modelFlowSvg.trimStart().startsWith('<svg') && modelFlowSvg.includes('aria-labelledby="flow-title flow-desc"') && modelFlowSvg.includes('viewBox="0 0 1440 ') && /#[0-9A-F]{6}/i.test(modelFlowSvg) && modelFlowSvg.includes('xmlns:xlink="http://www.w3.org/1999/xlink"') && !/<script\b|<foreignObject\b|<style\b|<image\b|\son[a-z]+\s*=|(?:xlink:)?href\s*=\s*"(?:https?:|data:)/i.test(modelFlowSvg) && missingFlowRefs.length === 0 && expectedFlowLabels.every(flowLabelPresent) && expectedFlowLogoIds.every((id) => flowIds.has(id)), `flowchart must be a self-contained colored SVG with every logo/name; missing refs: ${missingFlowRefs.join(', ') || 'none'}`)
  const modelFlowStart = readme.indexOf('<!-- AI-MODEL-FLOW:START -->')
  const modelFlowEnd = readme.indexOf('<!-- AI-MODEL-FLOW:END -->')
  const modelFlowSection = modelFlowStart >= 0 && modelFlowEnd > modelFlowStart ? readme.slice(modelFlowStart, modelFlowEnd) : ''
  check('README AI model flow markers', modelFlowStart >= 0 && modelFlowEnd > modelFlowStart && readme.indexOf('<!-- AI-MODEL-FLOW:START -->', modelFlowStart + 1) === -1 && readme.indexOf('<!-- AI-MODEL-FLOW:END -->', modelFlowEnd + 1) === -1, 'README.md must contain exactly one ordered AI-MODEL-FLOW marker pair')
  check('README AI model flow placement', readme.indexOf('## Architecture at a glance') < readme.indexOf('**Tiered default-deny model policy:**') && readme.indexOf('**Tiered default-deny model policy:**') < modelFlowStart && modelFlowStart < readme.indexOf('## Native Flow Graph, Keeper and Trainer tools'), 'README AI model flow section must follow the architecture overview and model policy, before native tools')
  check('README AI model flow cards', modelFlowSection.includes('docs/assets/diagrams/ai-model-routing-flow.svg') && modelLogoFiles.every((logo) => modelFlowSection.includes(`docs/assets/logos/models/${logo}`)) && expectedFlowLabels.every((label) => modelFlowSection.includes(label)) && modelFlowSection.includes('pending owner approval') && modelFlowSection.includes('Leader-only triple UI approval'), 'README AI model flow section must show the flowchart, all logos/names and pending/blocked labels')
  let modelFlowCheck = { problems: ['not run'] }
  try { modelFlowCheck = await checkAiModelFlow() } catch (error) { modelFlowCheck = { problems: [`generator check failed: ${error.message}`] } }
  check('AI model flow generation fresh', modelFlowCheck.problems.length === 0, modelFlowCheck.problems.join('; '))

  const removedAdapterPattern = /KENTAUR_FLOW_CLAUDE_CODE|KENTAUR_FLOW_CODEX|\bCLC\b|\bCDX\b|claude-code\b|\bcodex\b/i
  const docTexts = [readme, harnessGuide, dshGuide, benchmarksDoc].join('\n')
  check('docs no removed adapters', !removedAdapterPattern.test(docTexts), 'README/docs must not reference removed Claude Code/Codex adapters or CLI config (banned-vendor policy mentions are allowed)')

  const emojiPattern = /\p{Extended_Pictographic}/u
  const emojiTargets = [readmePath, path.join(ROOT, 'docs'), path.join(ROOT, 'prompts'), path.join(ROOT, 'skills'), path.join(ROOT, 'opencode-kentaur-flow')]
  let emojiHits = []
  const scanEmoji = async (target) => {
    const stat = await fs.lstat(target).catch(() => null)
    if (!stat) return
    if (stat.isDirectory()) {
      for (const entry of await fs.readdir(target)) {
        if (['node_modules', '.git'].includes(entry)) continue
        await scanEmoji(path.join(target, entry))
      }
    } else if (stat.isFile() && /\.(?:md|svg|json|txt|js|mjs)$/u.test(target)) {
      const text = await fs.readFile(target, 'utf8')
      if (emojiPattern.test(text)) emojiHits.push(path.relative(ROOT, target))
    }
  }
  for (const target of emojiTargets) await scanEmoji(target)
  check('no emoji in docs or assets', emojiHits.length === 0, `emoji found in: ${emojiHits.join(', ')}`)

  const wrapper = path.join(ROOT, 'bin', 'graphify-code-only')
  const wrapperStat = await fs.stat(wrapper).catch(() => null)
  check('graphify wrapper executable', wrapperStat !== null && (wrapperStat.mode & 0o111) !== 0, 'missing or not executable')
  if (wrapperStat) {
    const text = await fs.readFile(wrapper, 'utf8')
    check('graphify wrapper code-only enforcement', text.includes('--code-only') && text.includes('KENTAUR_GRAPHIFY_BIN'), 'wrapper missing enforcement hook')
  }

  const files = await walk(ROOT, new Set(['.git', 'node_modules', 'graphify-out']))
  let scanned = 0
  for (const file of files) {
    if (file === fileURLToPath(import.meta.url)) continue
    let text
    try {
      text = await fs.readFile(file, 'utf8')
    } catch {
      continue
    }
    scanned += 1
    for (const [label, pattern] of [...SECRET_PATTERNS, ...FORBIDDEN_PATTERNS]) {
      if (pattern.test(text)) problems.push(`${label} found in ${path.relative(ROOT, file)}`)
    }
    if (/egm[_-]reviewer|egr[_-]reviewer/iu.test(text)) problems.push(`removed hidden reviewer reference found in ${path.relative(ROOT, file)}`)
  }
  passes.push(`scanned ${scanned} text files for secrets and personal host paths`)
  return { passes, problems, filesScanned: scanned }
}

if (import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const result = await verifyPackage()
  console.log('dsh-kentaur-flow package verification')
  for (const pass of result.passes) console.log(`  PASS  ${pass}`)
  for (const problem of result.problems) console.log(`  FAIL  ${problem}`)
  console.log(`\nchecks: ${result.passes.length + result.problems.length} passed: ${result.passes.length} failed: ${result.problems.length}`)
  if (result.problems.length > 0) process.exit(1)
}
