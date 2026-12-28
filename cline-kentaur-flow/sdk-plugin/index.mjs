/**
 * Illustrative Cline SDK plugin example (dependency-free, NOT VERIFIED against a live Cline SDK).
 * Wire the exported hooks into the installed Cline SDK version's plugin API.
 */
export const kentaurFlowClinePlugin = {
  name: 'kentaur-flow-cline',
  version: '0.1.0',
  hooks: {
    async beforeTask(context = {}) {
      return {
        ...context,
        instructions: [
          context.instructions ?? '',
          'Load the kentaur-flow and dsh-delivery-contract skills. Do not edit code unless your role is deep-scan-editor or wide-scan-editor. Internet tools are limited to Leader and Researcher.',
        ].filter(Boolean).join('\n'),
      }
    },
  },
}

export default kentaurFlowClinePlugin
