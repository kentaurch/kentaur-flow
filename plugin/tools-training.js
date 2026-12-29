/**
 * Trainer (Teaching Mode) tools: versioned lessons/scorecards derived from
 * Keeper records and human-approved prompt/skill update proposals.
 */

import path from 'node:path'

import { getKeeperRecord } from '../flow-graph/engine.js'
import {
  addTrainingLesson,
  approveTrainingProposal,
  buildTrainingPromptSync,
  createTrainingProposal,
  searchTrainingLessons,
} from '../opencode-kentaur-flow/src/training.js'
import { ToolInputError } from './constants.js'
import { requireTrainer } from './guards.js'
import { resolveLeaderQuestionAgent } from './human-routing.js'
import { serviceOf } from './runtime.js'

function dshTrainingRoot() {
  if (process.env.DSH_FLOW_TRAINER_DIR) return path.resolve(process.env.DSH_FLOW_TRAINER_DIR)
  const home = process.env.DSH_HOME || path.join(process.env.HOME || '/root', '.dsh')
  return path.join(path.resolve(home), 'flow-trainer')
}

function trainingOptions() {
  return { root: dshTrainingRoot(), lookupRecord: getKeeperRecord }
}

export function buildHostTrainingPrompt() {
  return buildTrainingPromptSync({ root: dshTrainingRoot() })
}

export function createTrainingTools(ctx) {
  return [
    {
      name: 'trainer_lesson_search',
      description:
        'Search versioned Trainer lessons/playbooks saved in Teaching Mode. Read-only; available to every primary role except Tester.',
      parameters: {
        type: 'object',
        properties: {
          role: { type: 'string' },
          query: { type: 'string' },
          limit: { type: 'integer', minimum: 1, maximum: 100 },
        },
        required: [],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            total: { type: 'integer' },
            returned: { type: 'integer' },
            text: { type: 'string' },
          },
          required: ['total', 'returned', 'text'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{ type: 'text', text: value.text }]
        },
      },
      async execute(args) {
        const result = await searchTrainingLessons(args ?? {}, { root: dshTrainingRoot() })
        const text = result.items.length === 0
          ? 'No Trainer lessons matched.'
          : result.items.map((item) => `${item.id} [${item.role} v${item.version}] ${item.title}: ${item.lesson}`).join('\n')
        return { total: result.total, returned: result.returned, text }
      },
    },
    {
      name: 'trainer_lesson_add',
      description:
        'Teaching Mode only: save a versioned role-specific lesson derived from Keeper records. Never edits application code; rejects secrets.',
      parameters: {
        type: 'object',
        properties: {
          role: { type: 'string' },
          title: { type: 'string' },
          lesson: { type: 'string' },
          sourceRecordIds: { type: 'array', items: { type: 'string' } },
          tags: { type: 'array', items: { type: 'string' } },
        },
        required: ['role', 'title', 'lesson'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            role: { type: 'string' },
            version: { type: 'integer' },
            text: { type: 'string' },
          },
          required: ['id', 'role', 'version', 'text'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{ type: 'text', text: value.text }]
        },
      },
      async execute(args, exec) {
        requireTrainer(ctx, exec)
        try {
          const record = await addTrainingLesson(args ?? {}, { ...trainingOptions(), source: 'teaching' })
          return {
            id: record.id,
            role: record.role,
            version: record.version,
            text: `trainer_lesson_add: ${record.id} [${record.role} v${record.version}] ${record.title}`,
          }
        } catch (error) {
          throw new ToolInputError(error instanceof Error ? error.message : String(error))
        }
      },
    },
    {
      name: 'trainer_proposal_create',
      description:
        'Teaching Mode only: create a human-approvable proposal to update a role prompt/skill from versioned lessons/Keeper records (no source files are modified).',
      parameters: {
        type: 'object',
        properties: {
          role: { type: 'string' },
          kind: { type: 'string', enum: ['prompt', 'skill'] },
          target: { type: 'string' },
          currentText: { type: 'string' },
          proposedText: { type: 'string' },
          rationale: { type: 'string' },
          sourceRecordIds: { type: 'array', items: { type: 'string' } },
        },
        required: ['role', 'kind', 'target', 'proposedText', 'rationale'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            status: { type: 'string' },
            version: { type: 'integer' },
            text: { type: 'string' },
          },
          required: ['id', 'status', 'version', 'text'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{ type: 'text', text: value.text }]
        },
      },
      async execute(args, exec) {
        requireTrainer(ctx, exec)
        try {
          const proposal = await createTrainingProposal(args ?? {}, { ...trainingOptions(), source: 'teaching' })
          return {
            id: proposal.id,
            status: proposal.status,
            version: proposal.version,
            text: `trainer_proposal_create: ${proposal.id} (${proposal.role} ${proposal.kind} v${proposal.version}) pending human approval`,
          }
        } catch (error) {
          throw new ToolInputError(error instanceof Error ? error.message : String(error))
        }
      },
    },
    {
      name: 'trainer_proposal_approve',
      description:
        'Teaching Mode only: route a live human UI approval card for a Trainer prompt/skill proposal to the unique Leader (kflow) session in the same workspace; the card is never shown in the Trainer session. Only the exact Leader-session Approve selection applies it to the versioned override store; no source files are edited.',
      parameters: {
        type: 'object',
        properties: {
          proposalId: { type: 'string' },
        },
        required: ['proposalId'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            status: { type: 'string' },
            text: { type: 'string' },
          },
          required: ['id', 'status', 'text'],
          additionalProperties: false,
        },
        render(_args, value) {
          return [{ type: 'text', text: value.text }]
        },
      },
      async execute(args, exec) {
        requireTrainer(ctx, exec)
        const proposalId = typeof args?.proposalId === 'string' ? args.proposalId.trim() : ''
        if (proposalId === '') throw new ToolInputError('proposalId must be a non-empty string')
        const questionAgent = await resolveLeaderQuestionAgent(ctx, exec)
        const userQuestions = serviceOf(ctx, 'userQuestions')
        if (!userQuestions || typeof userQuestions.ask !== 'function') {
          throw new ToolInputError('trainer proposal approval requires the live Host userQuestions UI service; no proposal was applied')
        }
        let answer
        try {
          answer = await userQuestions.ask({
            questions: [{
              id: 'trainer-proposal-approval',
              header: 'Approve Trainer update?',
              question: `Apply Trainer proposal ${proposalId} to the versioned role guidance override store?`,
              options: [
                { label: 'Approve', description: 'Apply this versioned proposal.' },
                { label: 'Reject', description: 'Reject; no change is applied.' },
              ],
            }],
            agent: questionAgent,
            signal: exec.signal,
          })
        } catch (error) {
          throw new ToolInputError(`Trainer proposal approval was not granted: ${error instanceof Error ? error.message : String(error)}`)
        }
        const item = Array.isArray(answer?.answers) ? answer.answers.find((entry) => entry?.id === 'trainer-proposal-approval') : null
        if (!item || (typeof item.custom === 'string' && item.custom.trim() !== '')) {
          throw new ToolInputError('Trainer proposal approval requires the exact Approve selection; typed text does not approve')
        }
        const selected = Array.isArray(item.selected) ? item.selected.filter((value) => typeof value === 'string') : []
        if (selected.length !== 1 || (selected[0] !== 'Approve' && selected[0] !== 'Reject')) {
          throw new ToolInputError('Trainer proposal approval requires the exact Approve or Reject selection')
        }
        const result = await approveTrainingProposal(proposalId, {
          approved: selected[0] === 'Approve',
          reviewer: 'human-ui',
          root: dshTrainingRoot(),
        })
        return { id: result.id, status: result.status, text: `trainer_proposal_approve: ${result.id} ${result.status}` }
      },
    },
  ]
}
