/**
 * Human UI approval workflows (WAIVED gates and rulebook saves) for the KFlow
 * operations Host plugin. Cards are routed to the unique Leader (kflow) session
 * in the caller's workspace; no non-Leader session displays them.
 */

import { containsSecretShape } from '../opencode-kentaur-flow/src/secret-patterns.js'

import { MAX_WAIVER_REASON, ToolInputError } from './constants.js'
import { resolveLeaderQuestionAgent } from './human-routing.js'
import { nowIso, refuseSecret, serviceOf } from './runtime.js'

export async function requestWaiverApproval(ctx, exec, agent, { gate, justification, remainingRisk }) {
  const userQuestions = serviceOf(ctx, 'userQuestions')
  if (!userQuestions || typeof userQuestions.ask !== 'function') {
    throw new ToolInputError('WAIVED requires human approval in the UI, but the Host userQuestions service is unavailable')
  }
  const questionAgent = await resolveLeaderQuestionAgent(ctx, exec)
  const decisionId = `waiver-decision-${gate}`
  const reasonId = `waiver-reason-${gate}`
  const prompt = [
    `Approve WAIVED status for gate ${gate}?`,
    '',
    `Justification: ${justification}`,
    '',
    `Remaining risk you accept: ${remainingRisk}`,
    '',
    'Select "Yes" to approve or "No" to reject. Only the exact Yes option counts; typed text never approves. If you select Yes, enter your reason in the next field.',
  ].join('\n')
  let answer
  try {
    answer = await userQuestions.ask({
      questions: [
        {
          id: decisionId,
          header: `Approve WAIVED ${gate}?`,
          question: prompt,
          options: [
            { label: 'Yes', description: 'Approve WAIVED for this gate; records this exact selection, your separate reason, and remaining risk.' },
            { label: 'No', description: 'Reject; no waiver is recorded.' },
          ],
        },
        {
          id: reasonId,
          header: `Reason for WAIVED ${gate}`,
          question: `Enter your separate reason for approving WAIVED ${gate} (recorded verbatim only when Yes is selected; required for Yes; max ${MAX_WAIVER_REASON} characters). Click Skip when selecting No.`,
        },
      ],
      agent: questionAgent,
      signal: exec.signal,
    })
  } catch (error) {
    throw new ToolInputError(`WAIVED approval was not granted: ${error instanceof Error ? error.message : String(error)}; no waiver was recorded`)
  }
  const answers = Array.isArray(answer?.answers) ? answer.answers : []
  const decisionAnswers = answers.filter((entry) => entry?.id === decisionId)
  if (decisionAnswers.length !== 1) {
    throw new ToolInputError('WAIVED approval was not recorded: missing decision answer; no waiver was recorded')
  }
  const decision = decisionAnswers[0]
  const decisionCustom = typeof decision.custom === 'string' ? decision.custom.trim() : ''
  if (decisionCustom !== '') {
    throw new ToolInputError('WAIVED approval requires selecting the exact "Yes" option; typed text does not approve; no waiver was recorded')
  }
  const selected = Array.isArray(decision.selected)
    ? decision.selected.filter((value) => typeof value === 'string')
    : []
  if (selected.length !== 1 || selected[0] !== 'Yes') {
    const detail = selected.length === 1 ? `human selected ${JSON.stringify(selected[0])}` : 'no Yes option was selected'
    throw new ToolInputError(`WAIVED approval requires selecting the exact "Yes" option (${detail}); no waiver was recorded`)
  }
  const reasonAnswers = answers.filter((entry) => entry?.id === reasonId)
  if (reasonAnswers.length !== 1) {
    throw new ToolInputError('WAIVED approval requires the separate reason field; no waiver was recorded')
  }
  const reasonItem = reasonAnswers[0]
  const reasonSelected = Array.isArray(reasonItem.selected)
    ? reasonItem.selected.filter((value) => typeof value === 'string' && value.trim() !== '')
    : []
  if (reasonSelected.length > 0) {
    throw new ToolInputError('WAIVED approval reason must be typed text in the separate field; no waiver was recorded')
  }
  const reason = typeof reasonItem.custom === 'string' ? reasonItem.custom.trim() : ''
  if (reason === '') {
    throw new ToolInputError('WAIVED approval requires a non-empty separate reason; no waiver was recorded')
  }
  if (containsSecretShape(reason)) refuseSecret('waiver reason')
  if (reason.length > MAX_WAIVER_REASON) {
    throw new ToolInputError(`waiver reason must be at most ${MAX_WAIVER_REASON} characters; no waiver was recorded`)
  }
  return { gate, decision: 'Yes', reason, approvedAt: nowIso(), remainingRisk }
}

export async function requestRulebookApproval(ctx, exec, { action, file, id, line, previousLine }) {
  const userQuestions = serviceOf(ctx, 'userQuestions')
  if (!userQuestions || typeof userQuestions.ask !== 'function') {
    throw new ToolInputError(
      'rulebook changes require live human approval in the UI, but the Host userQuestions service is unavailable; no rule was saved',
    )
  }
  const questionAgent = await resolveLeaderQuestionAgent(ctx, exec)
  const questionId = `rulebook-approval-${file}-${action}`
  const lines = [
    `Approve saving this rulebook ${action}?`,
    '',
    `File: ${file}.md`,
    `Rule ID: ${id}`,
    `Exact rule line to save: ${line}`,
  ]
  if (previousLine !== undefined) lines.push(`Previous rule line: ${previousLine}`)
  lines.push(
    '',
    'Select "Approve" to save this exact rule. Select "Reject", skip, close, type custom text, or leave unanswered to cancel; nothing is saved without the exact Approve selection.',
  )
  let answer
  try {
    const request = {
      questions: [{
        id: questionId,
        header: `Approve rulebook ${action}`,
        question: lines.join('\n'),
        options: [
          { label: 'Approve', description: 'Save this exact rule line to the universal rulebook.' },
          { label: 'Reject', description: 'Cancel; no rulebook file is written.' },
        ],
      }],
      agent: questionAgent,
    }
    if (exec?.signal !== undefined) request.signal = exec.signal
    answer = await userQuestions.ask(request)
  } catch (error) {
    throw new ToolInputError(
      `rulebook approval was not granted: ${error instanceof Error ? error.message : String(error)}; no rule was saved`,
    )
  }
  const items = Array.isArray(answer?.answers) ? answer.answers : []
  const item = items.find((entry) => entry && entry.id === questionId)
  if (!item) throw new ToolInputError('rulebook approval was not granted: empty answer; no rule was saved')
  const custom = typeof item.custom === 'string' ? item.custom.trim() : ''
  if (custom !== '') throw new ToolInputError('rulebook approval requires the exact Approve selection; custom text does not count; no rule was saved')
  const selected = Array.isArray(item.selected) ? item.selected.filter((value) => typeof value === 'string') : []
  if (selected.length !== 1 || selected[0] !== 'Approve') {
    throw new ToolInputError(
      `rulebook approval was not granted (${selected.length === 0 ? 'no selection' : `selected ${JSON.stringify(selected[0])}`}); no rule was saved`,
    )
  }
  return { approvedAt: nowIso() }
}

