/**
 * Kimi K3 user-visible output discipline.
 *
 * K3's protocol-owned `reasoning_content` remains the only content DSH may
 * treat as collapsible reasoning. This policy asks the model not to copy its
 * private scratch work into ordinary assistant text; it never filters or
 * relabels the provider response.
 */
import type { PromptAssembly } from '@deepseek-ai/dsh-system-prompt'

export const K3_VISIBLE_OUTPUT_POLICY = [
  '## Kimi K3 visible response discipline',
  '',
  'Do not put private reasoning, scratch work, hidden planning, or step-by-step tool selection in ordinary assistant text.',
  'Keep any user-visible progress before a tool call to at most one concise sentence describing the current action, without analysis.',
  'Put conclusions, evidence, and actionable results in the final answer. Use the provider reasoning channel for internal reasoning.',
].join('\n')

/** Append the policy only after the active exact route is known to be K3. */
export function withK3VisibleOutputPolicy(assembly: PromptAssembly): PromptAssembly {
  if (assembly.variables.provider !== 'moonshotai-cn' || assembly.variables.model !== 'kimi-k3') return assembly
  if (assembly.sections.some(section => section.name === 'model-router:k3-visible-output')) return assembly
  return {
    ...assembly,
    sections: [
      ...assembly.sections,
      { name: 'model-router:k3-visible-output', text: K3_VISIBLE_OUTPUT_POLICY },
    ],
  }
}
