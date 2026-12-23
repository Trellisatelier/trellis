// Who an agent is: its name, its color, and the company that makes a model.
import type { Provider } from './types.ts';

export const PROGRAMS = ['claude', 'codex', 'gemini'] as const;
/** An agent that offers only its own company's models, so its name says enough. Antigravity also offers Claude. */
export const single = (p: string) => p === 'claude' || p === 'codex';
/** Whether it may talk with the person as the coordinator. Google's terms allow handing Antigravity a task, and not more. */
export const leads = (p: string) => p !== 'gemini';
/** Services that are reached over the internet with the person's own key. */
export const SERVICES = {
  openrouter: { name: 'OpenRouter', about: 'Models from many companies, paid from your OpenRouter credit.', keys: 'https://openrouter.ai/settings/keys' },
  grok: { name: 'Grok', about: 'xAI’s models, paid per use. The key comes from the xAI console.', keys: 'https://console.x.ai' },
  kimi: { name: 'Kimi Code', about: 'Moonshot’s Kimi plan. Kimi says this plan is meant for coding, so read its rules first.', keys: 'https://www.kimi.com/code/console' },
  opencode: { name: 'OpenCode Go', about: 'Models from several companies, with an OpenCode Go plan.', keys: 'https://opencode.ai/auth' },
  bedrock: { name: 'Amazon Bedrock', about: 'Models in your AWS account, with a Bedrock API key.', keys: 'https://console.aws.amazon.com/bedrock/home#/api-keys' },
  custom: { name: 'Another service', about: 'Any service or program that speaks the OpenAI chat format, also one on your own computer or network.', keys: '' },
};
export type Kind = keyof typeof SERVICES;
export const kindOf = (p: string) => p.replace(/^custom-.*/, 'custom');
export const nameOf = (p: string) => ({ claude: 'Claude', codex: 'Codex', gemini: 'Gemini' })[p] ?? (Object.hasOwn(SERVICES, p) ? SERVICES[p as Kind].name : 'Your own connection');
/** Who judged a check: by its name, or by the model it used if it has models of several companies. */
export const judgeOf = (r: { by: string; model?: string }) => (single(r.by) ? nameOf(r.by) : r.model ?? nameOf(r.by));
/** The color of what someone made: an agent, you, or this computer. */
export const hue = (p: string) => `var(--${p === 'app' ? 'comp' : kindOf(p)})`;

const FAMILIES: [RegExp, string][] = [[/claude|anthropic/, 'Anthropic'], [/gemini|gemma|google/, 'Google'], [/grok|x-?ai\b/, 'xAI'], [/kimi|moonshot|^k\d/, 'Moonshot'], [/gpt|openai|codex|^o\d/, 'OpenAI'], [/deepseek/, 'DeepSeek'], [/qwen|qwq|alibaba/, 'Alibaba'], [/glm|z-?ai\b|zhipu/, 'Z.ai'], [/llama|muse|^meta/, 'Meta'], [/mi[sx]tral|codestral|magistral|devstral/, 'Mistral'], [/minimax/, 'MiniMax'], [/\bnova|amazon/, 'Amazon']];
/** The company that makes a model. The same model can be offered by several services, and a checker must not judge the work of its own kind. */
export function maker({ provider, model }: { provider: Provider; model: string }): string {
  const id = model.toLowerCase(); if (provider === 'claude') return 'Anthropic'; if (provider === 'codex') return 'OpenAI';
  return FAMILIES.find(([r]) => r.test(id))?.[1] ?? (/^([\w-]+)[/.]/.exec(id)?.[1] || provider); // unknown models of one connection count as one company
}
