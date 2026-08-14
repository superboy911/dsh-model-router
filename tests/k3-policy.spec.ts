import { describe, expect, it } from 'vitest'
import type { PromptAssembly } from '@deepseek-ai/dsh-system-prompt'

async function policyModule(): Promise<{
  K3_VISIBLE_OUTPUT_POLICY: string
  withK3VisibleOutputPolicy(assembly: PromptAssembly): PromptAssembly
} | undefined> {
  return import('../src/k3-policy.ts').catch(() => undefined)
}

function assembly(provider: string, model: string): PromptAssembly {
  return {
    sections: [{ name: 'base', text: 'base prompt' }],
    contexts: [],
    tools: [],
    variables: { provider, model },
  }
}

describe('Kimi K3 visible-output policy', () => {
  it('adds a concise-progress section only for the exact K3 route', async () => {
    const policy = await policyModule()
    expect(policy).toBeDefined()
    const original = assembly('moonshotai-cn', 'kimi-k3')
    const result = policy!.withK3VisibleOutputPolicy(original)

    expect(result).not.toBe(original)
    expect(result.sections).toEqual([
      { name: 'base', text: 'base prompt' },
      { name: 'model-router:k3-visible-output', text: policy!.K3_VISIBLE_OUTPUT_POLICY },
    ])
    expect(policy!.K3_VISIBLE_OUTPUT_POLICY).toContain('Do not put private reasoning')
    expect(policy!.K3_VISIBLE_OUTPUT_POLICY).toContain('one concise sentence')
  })

  it('leaves every non-K3 assembly byte-for-byte untouched', async () => {
    const policy = await policyModule()
    expect(policy).toBeDefined()
    for (const original of [
      assembly('deepseek-official', 'deepseek-v4-flash'),
      assembly('moonshotai-cn', 'kimi-k2.6'),
      assembly('other-moonshot-route', 'kimi-k3'),
    ]) {
      expect(policy!.withK3VisibleOutputPolicy(original)).toBe(original)
    }
  })
})
