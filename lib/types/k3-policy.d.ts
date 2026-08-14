/**
 * Kimi K3 user-visible output discipline.
 *
 * K3's protocol-owned `reasoning_content` remains the only content DSH may
 * treat as collapsible reasoning. This policy asks the model not to copy its
 * private scratch work into ordinary assistant text; it never filters or
 * relabels the provider response.
 */
import type { PromptAssembly } from '@deepseek-ai/dsh-system-prompt';
export declare const K3_VISIBLE_OUTPUT_POLICY: string;
/** Append the policy only after the active exact route is known to be K3. */
export declare function withK3VisibleOutputPolicy(assembly: PromptAssembly): PromptAssembly;
//# sourceMappingURL=k3-policy.d.ts.map