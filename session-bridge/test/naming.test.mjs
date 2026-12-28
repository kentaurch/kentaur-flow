import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'

import {
  HARNESS_CODES,
  ROLE_TITLES,
  inferProjectCode,
  buildRoleSessionTitle,
  harnessCodeFor,
  normalizeHarnessId,
  parseSessionTitle,
  resolveProjectCode,
  roleTitleForPreset,
  validateProjectCode,
  validateRoleSessionTitle,
} from '../naming.js'

describe('naming helpers', () => {
  it('normalizes harness ids, aliases and codes', () => {
    assert.equal(normalizeHarnessId('DSH'), 'dsh')
    assert.equal(normalizeHarnessId('deepseek-harness'), 'dsh')
    assert.equal(normalizeHarnessId('OPD'), 'opencode')
    assert.equal(normalizeHarnessId('opencode-desktop'), 'opencode')
    assert.equal(normalizeHarnessId('OpenHands'), 'openhands')
    assert.equal(normalizeHarnessId('openharness'), 'openharness')
    assert.equal(normalizeHarnessId('goose-ai'), 'goose')
    assert.equal(normalizeHarnessId('hermes-agent'), 'hermesagent')
    assert.equal(normalizeHarnessId('openclaw'), 'openclaw')
    assert.equal(normalizeHarnessId('Cline'), 'cline')
    assert.equal(normalizeHarnessId('legacy-cli'), null)
    assert.equal(normalizeHarnessId('unknown-harness'), null)
    assert.equal(normalizeHarnessId('unknown'), null)
    assert.equal(normalizeHarnessId(''), null)
    assert.equal(normalizeHarnessId(null), null)
    assert.deepEqual(Object.values(HARNESS_CODES).sort(), ['CLN', 'CLW', 'DSH', 'GOO', 'HMA', 'OHD', 'OHR', 'OPD'])
    assert.equal(harnessCodeFor('opd'), 'OPD')
    assert.equal(harnessCodeFor('nope'), null)
  })

  it('validates project codes and maps presets to role labels', () => {
    assert.equal(validateProjectCode('kt'), 'KT')
    assert.equal(validateProjectCode('KS'), 'KS')
    assert.equal(validateProjectCode('KF'), 'KF')
    assert.equal(validateProjectCode('future9'), 'FUTURE9')
    assert.equal(validateProjectCode('A'), null)
    assert.equal(validateProjectCode('9X'), null)
    assert.equal(validateProjectCode('TOO-LONG1'), null)
    assert.equal(validateProjectCode('bad code'), null)
    assert.equal(roleTitleForPreset('kflow'), 'Leader')
    assert.equal(roleTitleForPreset('orchestrator'), 'Coordinator')
    assert.equal(roleTitleForPreset('deep-scan-editor'), 'DS Editor')
    assert.equal(roleTitleForPreset('wide-scan-editor'), 'WS Editor')
    assert.equal(roleTitleForPreset('egm'), 'QA')
    assert.equal(roleTitleForPreset('custodian'), 'Keeper')
    assert.equal(roleTitleForPreset('research'), 'Researcher')
    assert.equal(roleTitleForPreset('tester'), 'Tester')
    assert.equal(roleTitleForPreset('cybersecurity'), 'Pentester')
    assert.equal(roleTitleForPreset('teaching'), 'Trainer')
    assert.deepEqual(Object.keys(ROLE_TITLES).sort(), ['custodian', 'cybersecurity', 'deep-scan-editor', 'designer', 'egm', 'kflow', 'orchestrator', 'research', 'teaching', 'tester', 'wide-scan-editor'])
  })

  it('builds, parses and validates exact role-session titles', () => {
    assert.equal(buildRoleSessionTitle({ harness: 'dsh', projectCode: 'kt', agentPreset: 'egm' }), 'DSH - KT: QA')
    assert.equal(buildRoleSessionTitle({ harness: 'opd', projectCode: 'KS', agentPreset: 'deep-scan-editor' }), 'OPD - KS: DS Editor')
    assert.equal(buildRoleSessionTitle({ harness: 'openhands', projectCode: 'KF', agentPreset: 'wide-scan-editor' }), 'OHD - KF: WS Editor')
    assert.equal(buildRoleSessionTitle({ harness: 'goose', projectCode: 'KT', agentPreset: 'designer' }), 'GOO - KT: Designer')
    assert.equal(buildRoleSessionTitle({ harness: 'cybersecurity', projectCode: 'KT', agentPreset: 'cybersecurity' }), null)
    assert.equal(buildRoleSessionTitle({ harness: 'dsh', projectCode: 'KT', agentPreset: 'cybersecurity' }), 'DSH - KT: Pentester')
    assert.equal(buildRoleSessionTitle({ harness: 'dsh', projectCode: 'bad-code', agentPreset: 'egm' }), null)
    assert.equal(buildRoleSessionTitle({ harness: 'missing', projectCode: 'KT', agentPreset: 'egm' }), null)
    assert.equal(buildRoleSessionTitle({ harness: 'dsh', projectCode: 'KT', agentPreset: 'unknown' }), null)

    const parsed = parseSessionTitle('OPD - KF: Researcher')
    assert.equal(parsed.harnessCode, 'OPD')
    assert.equal(parsed.harnessKnown, true)
    assert.equal(parsed.projectCode, 'KF')
    assert.equal(parsed.roleTitle, 'Researcher')
    assert.equal(parsed.roleKnown, true)
    const unknown = parseSessionTitle('XYZ - ZZ: Wizard')
    assert.equal(unknown.harnessKnown, false)
    assert.equal(unknown.roleKnown, false)
    assert.equal(parseSessionTitle('not a role title'), null)

    const ok = validateRoleSessionTitle('DSH - KT: QA', { harness: 'dsh', projectCode: 'KT', agentPreset: 'egm' })
    assert.equal(ok.ok, true)
    assert.equal(ok.expected, 'DSH - KT: QA')
    assert.equal(validateRoleSessionTitle('DSH - KT: Designer', { harness: 'dsh', projectCode: 'KT', agentPreset: 'egm' }).ok, false)
    assert.equal(validateRoleSessionTitle('OPD - KT: QA', { harness: 'dsh', projectCode: 'KT', agentPreset: 'egm' }).ok, false)
    assert.equal(validateRoleSessionTitle('DSH - KT: QA', { harness: 'dsh', projectCode: 'bad-code', agentPreset: 'egm' }).ok, false)
  })

  it('infers safe project codes from workspace directory names', () => {
    assert.equal(inferProjectCode('/work/kentaur-flow'), 'KF')
    assert.equal(inferProjectCode('/work/kentaursoft-01'), 'KE01')
    assert.equal(inferProjectCode('/work/demo'), 'DE')
    assert.equal(inferProjectCode('/work/9lives'), 'LI')
    assert.equal(inferProjectCode('/work/a'), 'AX')
    assert.equal(inferProjectCode('/work/---'), null)
    assert.equal(inferProjectCode(''), null)
  })

  it('resolves project code from explicit input or workspace config with G0 fallback', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'kflow-naming-'))
    try {
      assert.equal(await resolveProjectCode(root, undefined), null)
      assert.deepEqual(await resolveProjectCode(root, ' kf '), { code: 'KF', source: 'explicit' })
      await assert.rejects(resolveProjectCode(root, 'bad code'), /projectCode must be/)

      await fs.writeFile(path.join(root, '.kentaur-flow.json'), JSON.stringify({ projectCode: 'kt' }))
      assert.deepEqual(await resolveProjectCode(root, undefined), { code: 'KT', source: '.kentaur-flow.json' })

      await fs.rm(path.join(root, '.kentaur-flow.json'))
      await fs.mkdir(path.join(root, '.kentaur-flow'))
      await fs.writeFile(path.join(root, '.kentaur-flow', 'project.json'), JSON.stringify({ project: { code: 'KS' } }))
      assert.deepEqual(await resolveProjectCode(root, undefined), { code: 'KS', source: path.join('.kentaur-flow', 'project.json') })

      await fs.rm(path.join(root, '.kentaur-flow', 'project.json'))
      await fs.writeFile(path.join(root, '.kentaur-flow', 'config.json'), JSON.stringify({ projectCode: 'bad code' }))
      assert.equal(await resolveProjectCode(root, undefined), null)
    } finally {
      await fs.rm(root, { recursive: true, force: true })
    }
  })
})
