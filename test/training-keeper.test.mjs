import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'

import {
  addKeeperRecord,
  getKeeperRecord,
  searchKeeperRecords,
  setDataRoot,
} from '../opencode-kentaur-flow/src/engine.js'
import { addKeeperRecord as addDshKeeperRecord } from '../flow-graph/engine.js'
import {
  addTrainingLesson,
  approveTrainingProposal,
  buildTrainingPrompt,
  createTrainingProposal,
  loadTrainingState,
  searchTrainingLessons,
} from '../opencode-kentaur-flow/src/training.js'
import { createTrainingTools, buildHostTrainingPrompt } from '../plugin/tools-training.js'

const ENV_KEYS = [
  'KENTAUR_FLOW_DATA_DIR', 'KENTAUR_FLOW_KEEPER_DIR', 'KENTAUR_FLOW_RECORDS_DIR',
  'DSH_HOME', 'DSH_FLOW_KEEPER_DIR', 'DSH_FLOW_RECORDS_DIR', 'DSH_FLOW_TRAINER_DIR',
  'KENTAUR_FLOW_TRAINER_DIR', 'KENTAUR_FLOW_RULEBOOK_DIR', 'DSH_RULEBOOK_DIR',
]

let root
let envBackup

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-training-keeper-'))
  envBackup = {}
  for (const key of ENV_KEYS) {
    envBackup[key] = process.env[key]
    delete process.env[key]
  }
})

afterEach(async () => {
  for (const [key, value] of Object.entries(envBackup)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  setDataRoot(null)
  await fs.rm(root, { recursive: true, force: true })
})

describe('Keeper project Markdown knowledge base', () => {
  it('writes Custodian Mode records into .kentaur-flow/keeper organized files with JSON mirror', async () => {
    const dataDir = path.join(root, 'data')
    const ws = path.join(root, 'project')
    await fs.mkdir(ws, { recursive: true })
    setDataRoot(dataDir)
    const record = await addKeeperRecord({
      kind: 'decision', title: 'Use native graph', summary: 'Compact graph before whole files', tags: ['arch'], refs: ['https://example.test/doc'], workspace: ws,
    }, { source: 'custodian' })
    assert.equal(record.markdownFile, '.kentaur-flow/keeper/decisions.md')
    const keeperDir = path.join(ws, '.kentaur-flow', 'keeper')
    const readme = await fs.readFile(path.join(keeperDir, 'README.md'), 'utf8')
    assert.match(readme, /Kentaur Flow Keeper Knowledge Base/)
    assert.match(readme, /\[decisions\.md\]\(decisions\.md\)/)
    assert.match(readme, /\[research\.md\]\(research\.md\)/)
    const decisions = await fs.readFile(path.join(keeperDir, 'decisions.md'), 'utf8')
    assert.match(decisions, new RegExp(record.id))
    assert.match(decisions, /Use native graph/)
    assert.match(decisions, /https:\/\/example\.test\/doc/)
    assert.equal((await getKeeperRecord(record.id)).title, 'Use native graph')
    assert.equal((await searchKeeperRecords({ kind: 'decision' })).total, 1)
    const research = await addKeeperRecord({
      kind: 'research', title: 'Docs', summary: 'Fetched docs', refs: ['https://example.test'], workspace: ws,
    }, { source: 'custodian' })
    assert.equal(research.markdownFile, '.kentaur-flow/keeper/research.md')
    assert.match(await fs.readFile(path.join(keeperDir, 'research.md'), 'utf8'), /Fetched docs/)
    assert.equal((await fs.readFile(path.join(dataDir, 'flow-keeper', 'keeper.json'), 'utf8')).includes(record.id), true)
  })

  it('keeps research/editor Markdown opt-in and refuses symlink escapes', async () => {
    const dataDir = path.join(root, 'data')
    const ws = path.join(root, 'project')
    await fs.mkdir(ws, { recursive: true })
    setDataRoot(dataDir)
    await addKeeperRecord({ kind: 'note', title: 'Research note', summary: 'No markdown by default', workspace: ws }, { source: 'research' })
    await assert.rejects(fs.access(path.join(ws, '.kentaur-flow', 'keeper')), /ENOENT/)
    await addKeeperRecord({ kind: 'note', title: 'Opt in', summary: 'Explicit markdown', workspace: ws }, { source: 'research', projectMarkdown: true })
    assert.match(await fs.readFile(path.join(ws, '.kentaur-flow', 'keeper', 'notes.md'), 'utf8'), /Explicit markdown/)

    const ws2 = path.join(root, 'project-symlink')
    await fs.mkdir(path.join(ws2, '.kentaur-flow', 'keeper'), { recursive: true })
    const outside = path.join(root, 'outside.md')
    await fs.writeFile(outside, 'do not touch\n')
    await fs.symlink(outside, path.join(ws2, '.kentaur-flow', 'keeper', 'decisions.md'))
    await assert.rejects(
      addKeeperRecord({ kind: 'decision', title: 'Escape', summary: 'blocked', workspace: ws2 }, { source: 'custodian' }),
      /symlinks are refused/,
    )
    assert.equal(await fs.readFile(outside, 'utf8'), 'do not touch\n')
  })
})

describe('Trainer versioned lessons and proposal store', () => {
  it('versions lessons per role, validates Keeper sources and applies approved overrides only', async () => {
    process.env.KENTAUR_FLOW_KEEPER_DIR = path.join(root, 'keeper')
    process.env.KENTAUR_FLOW_DATA_DIR = path.join(root, 'data')
    process.env.KENTAUR_FLOW_TRAINER_DIR = path.join(root, 'trainer')
    process.env.DSH_FLOW_TRAINER_DIR = process.env.KENTAUR_FLOW_TRAINER_DIR
    const ws = path.join(root, 'proj')
    await fs.mkdir(ws, { recursive: true })
    const keeper = await addKeeperRecord({ kind: 'decision', title: 'Evidence rule', summary: 'Always cite verbatim evidence', workspace: ws }, { source: 'custodian' })

    await assert.rejects(
      addTrainingLesson({ role: 'kflow', title: 'Bad source', lesson: 'Missing record', sourceRecordIds: ['keep-missing'] }, { root: process.env.KENTAUR_FLOW_TRAINER_DIR }),
      /was not found/,
    )
    const lesson1 = await addTrainingLesson({
      role: 'egm', title: 'Cite evidence', lesson: 'Quote exit codes and command output.', sourceRecordIds: [keeper.id], tags: ['evidence'],
    }, { root: process.env.KENTAUR_FLOW_TRAINER_DIR })
    const lesson2 = await addTrainingLesson({
      role: 'egm', title: 'Cite evidence again', lesson: 'Include cwd and UTC timestamp.', sourceRecordIds: [keeper.id],
    }, { root: process.env.KENTAUR_FLOW_TRAINER_DIR })
    assert.equal(lesson1.version, 1)
    assert.equal(lesson2.version, 2)
    assert.equal((await searchTrainingLessons({ role: 'egm', query: 'timestamp' }, { root: process.env.KENTAUR_FLOW_TRAINER_DIR })).total, 1)
    const prompt = await buildTrainingPrompt({ root: process.env.KENTAUR_FLOW_TRAINER_DIR })
    assert.match(prompt, /KENTAUR TRAINER GUIDANCE/)
    assert.match(prompt, /egm v2/)
    assert.equal(buildHostTrainingPrompt().includes('KENTAUR TRAINER GUIDANCE'), true)

    const proposal = await createTrainingProposal({
      role: 'egm', kind: 'prompt', target: 'prompts/egm.md', currentText: 'current', proposedText: 'Always attach exit codes.',
      rationale: 'Repeated missing exit code finding', sourceRecordIds: [keeper.id],
    }, { root: process.env.KENTAUR_FLOW_TRAINER_DIR })
    assert.equal(proposal.status, 'pending')
    assert.equal(proposal.version, 1)
    const approved = await approveTrainingProposal(proposal.id, { approved: true, reviewer: 'human-ui', root: process.env.KENTAUR_FLOW_TRAINER_DIR })
    assert.equal(approved.status, 'approved')
    assert.match(await fs.readFile(path.join(process.env.KENTAUR_FLOW_TRAINER_DIR, 'overrides', 'egm-prompt.md'), 'utf8'), /Always attach exit codes/)
    const state = await loadTrainingState({ root: process.env.KENTAUR_FLOW_TRAINER_DIR })
    assert.ok(state.history.some((item) => item.action === 'proposal_approved'))
    assert.match(await buildTrainingPrompt({ root: process.env.KENTAUR_FLOW_TRAINER_DIR }), /approved prompt update egm/)

    const proposal2 = await createTrainingProposal({
      role: 'egm', kind: 'prompt', target: 'prompts/egm.md', proposedText: 'Rejected text', rationale: 'No', sourceRecordIds: [keeper.id],
    }, { root: process.env.KENTAUR_FLOW_TRAINER_DIR })
    assert.equal(proposal2.version, 2)
    await approveTrainingProposal(proposal2.id, { approved: false, reviewer: 'human-ui', root: process.env.KENTAUR_FLOW_TRAINER_DIR })
    assert.equal(await fs.readFile(path.join(process.env.KENTAUR_FLOW_TRAINER_DIR, 'overrides', 'egm-prompt.md'), 'utf8'), 'Always attach exit codes.\n')
    await assert.rejects(
      addTrainingLesson({ role: 'egm', title: 'Secret', lesson: ['api', '_key=', 'abcdefghijklmnopqrstuvwx'].join('') }, { root: process.env.KENTAUR_FLOW_TRAINER_DIR }),
      /secret-shaped/,
    )
    await assert.rejects(addTrainingLesson({ role: 'wizard', title: 'X', lesson: 'Y' }), /unknown trainer role/)
  })

  it('exposes Host Teaching Mode tools with role guards and exact human UI approval', async () => {
    process.env.DSH_FLOW_KEEPER_DIR = path.join(root, 'dsh-keeper')
    process.env.DSH_FLOW_TRAINER_DIR = path.join(root, 'dsh-trainer')
    const ws = path.join(root, 'dsh-proj')
    await fs.mkdir(ws, { recursive: true })
    const keeper = await addDshKeeperRecord({ kind: 'decision', title: 'Dsh rule', summary: 'Keeper record for trainer', workspace: ws }, { source: 'custodian' })
    const asked = []
    let answerLabel = 'Approve'
    const leaderAgent = {
      id: 's-leader',
      session: { id: 's-leader', header: { cwd: ws, agentPreset: 'kflow', origin: 'human' } },
      ctx: { __preset: 'kflow' },
    }
    const sessionController = {
      list: async () => ({
        items: [{
          sessionId: 's-leader',
          origin: 'human',
          agentAvailable: true,
          cwd: ws,
          projections: { kind: 'sequenced', values: { agentPreset: 'kflow', title: 'DSH - KT: Leader' } },
        }],
      }),
      resolveAgent: async (sessionId) => sessionId === 's-leader' ? { agent: leaderAgent } : { error: { message: 'missing' } },
    }
    const ctx = {
      get: (key) => {
        if (key === 'agentPresets') return { composedPreset: (agentCtx) => agentCtx?.__preset }
        if (key === 'permissionPresets') return { current: () => 'read-only', resolve: () => ({ sandbox: 'read-only', approval: 'ask' }) }
        if (key === 'sessionController') return sessionController
        if (key === 'userQuestions') return {
          ask: async (request) => {
            asked.push(request)
            const q = request.questions[0]
            return { answers: [{ id: q.id, selected: [answerLabel] }] }
          },
        }
        return undefined
      },
    }
    const tools = Object.fromEntries(createTrainingTools(ctx).map((tool) => [tool.name, tool]))
    const exec = (preset) => ({
      signal: new AbortController().signal,
      agent: {
        id: `s-${preset}`,
        session: { id: `s-${preset}`, header: { cwd: ws, agentPreset: preset } },
        ctx: { __preset: preset },
      },
    })
    assert.equal((await tools.trainer_lesson_search.execute({}, exec('kflow'))).total, 0)
    await assert.rejects(
      tools.trainer_lesson_add.execute({ role: 'egm', title: 'Nope', lesson: 'not trainer' }, exec('kflow')),
      /Teaching Mode preset/,
    )
    const added = await tools.trainer_lesson_add.execute({
      role: 'egm', title: 'Verify exits', lesson: 'Record declared exit codes for every command.', sourceRecordIds: [keeper.id],
    }, exec('teaching'))
    assert.equal(added.role, 'egm')
    assert.equal(added.version, 1)
    const search = await tools.trainer_lesson_search.execute({ role: 'egm' }, exec('teaching'))
    assert.equal(search.total, 1)
    const proposal = await tools.trainer_proposal_create.execute({
      role: 'egm', kind: 'skill', target: 'skills/dsh-qa-egm/SKILL.md', proposedText: 'Always show exit codes.',
      rationale: 'lesson', sourceRecordIds: [keeper.id],
    }, exec('teaching'))
    assert.equal(proposal.status, 'pending')
    answerLabel = 'Reject'
    const rejected = await tools.trainer_proposal_approve.execute({ proposalId: proposal.id }, exec('teaching'))
    assert.equal(rejected.status, 'rejected')
    const proposal2 = await tools.trainer_proposal_create.execute({
      role: 'egm', kind: 'skill', target: 'skills/dsh-qa-egm/SKILL.md', proposedText: 'Always show exit codes.',
      rationale: 'lesson', sourceRecordIds: [keeper.id],
    }, exec('teaching'))
    answerLabel = 'Approve'
    const approved = await tools.trainer_proposal_approve.execute({ proposalId: proposal2.id }, exec('teaching'))
    assert.equal(approved.status, 'approved')
    assert.equal(asked.length, 2)
    assert.equal(asked[0].agent.id, 's-leader', 'Trainer approval card must route to the Leader session, not the Trainer session')
    assert.equal(asked[1].agent.id, 's-leader')
    assert.equal(asked[1].questions[0].options[0].label, 'Approve')
    assert.match(await fs.readFile(path.join(process.env.DSH_FLOW_TRAINER_DIR, 'overrides', 'egm-skill.md'), 'utf8'), /Always show exit codes/)
  })
})
