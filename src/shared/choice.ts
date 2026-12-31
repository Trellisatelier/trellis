// A choice between options, saved as an ordinary document, so people and later steps can read it.
export type Option = { name: string; what: string; good: string; risk: string; /** The model whose idea it is. */ by?: string; /** The letters of those that are much like it, and what they have in common. */ like?: string[]; shared?: string; /** What only this one has. */ special?: string; /** A few words each, from the model that compared them. */ brief?: Brief };
export type Brief = { cost: string; time: string; risk: string; fit: string };
export type Said = { who: string; pick: string; why: string };
export type Choosing = { question: string; finding: string; options: Option[]; views: Said[]; /** The letter that was chosen, and by whom, if not by you. */ chosen?: string; chooser?: string; /** What the person wants besides, such as a part of another option. */ added?: string; /** The model that wrote the short comparison. */ short?: string };

const LETTERS = 'ABCDEFGHI', VOTES = '## What each agent would choose';
/** The document without what the agents would choose. Those are preferences, and nobody has to find a source for them. Everything else is checked as in any other document. */
export const facts = (text: string) => { const at = text.lastIndexOf(`\n${VOTES}`); return at < 0 ? text : `${text.slice(0, at).trimEnd()}\n`; };
/** How many different directions the options go in. */
export const directions = (c: Choosing) => c.options.filter((o, i) => !o.like?.some((l) => LETTERS.indexOf(l) < i)).length;
export const letter = (i: number) => LETTERS[i]!;
export const optionOf = (c: Choosing, pick: string) => (pick.length === 1 ? c.options[LETTERS.indexOf(pick)] : undefined);
const line = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').replace(/^[#>\-*\s]+/, '').trim();

/** Part of the last section, because it is a judgment too, and nobody has to find a source for it. */
const SHORT = 'In short, as judged by ', KINDS = ['cost', 'time', 'risk', 'fit'] as const, cell = (s: string) => line(s).replaceAll('|', '/') || '?';

export const writeChoice = (c: Choosing) => `# ${line(c.question)}
${c.chosen ? `\n**${c.chooser ? line(c.chooser) : 'You'} chose ${c.chosen}. ${line(optionOf(c, c.chosen)?.name)}**\n${c.added ? `\n**This counts as well:** ${line(c.added)}\n` : ''}` : ''}
${line(c.finding)}
${c.options.map((o, i) => `
## ${letter(i)}. ${line(o.name)}

${line(o.what)}

${o.by ? `- Proposed by: ${line(o.by)}\n` : ''}${o.like?.length ? `- Much like: ${o.like.join(', ')}. ${line(o.shared)}\n- What is special here: ${line(o.special)}\n` : ''}- In its favor: ${line(o.good)}
- Risk: ${line(o.risk)}
`).join('')}
${VOTES}

${c.views.map((v) => `- ${line(v.who)}: ${v.pick}. ${line(v.why)}`).join('\n')}
${c.short ? `
${SHORT}${line(c.short)}:

| Idea | Cost | Time | Risk | Fit |
|---|---|---|---|---|
${c.options.flatMap((o, i) => (o.brief ? [`| ${letter(i)}. ${cell(o.name)} | ${KINDS.map((k) => cell(o.brief![k])).join(' | ')} |
`] : [])).join('')}` : ''}`;

/** Reads the document back. Nothing if it does not have this form. */
export function readChoice(text: string): Choosing | null {
  const [head = '', ...parts] = text.split(/^## /m), last = parts.at(-1)?.startsWith('What each agent') ? parts.pop()! : '';
  const options = parts.flatMap((p) => { const m = /^[A-I]\. (.*)\n+([\s\S]*?)\n+(?:- Proposed by: (.*)\n)?(?:- Much like: ([A-I](?:, [A-I])*)\. (.*)\n- What is special here: (.*)\n)?- In its favor: (.*)\n- Risk: (.*)/.exec(p); return m ? [{ name: m[1]!, what: m[2]!, good: m[7]!, risk: m[8]!, ...(m[3] ? { by: m[3] } : {}), ...(m[4] ? { like: m[4].split(', '), shared: m[5]!, special: m[6]! } : {}) }] : []; });
  const short = new RegExp(`^${SHORT}(.*):$`, 'm').exec(last)?.[1];
  if (short) for (const row of last.matchAll(/^\| ([A-I])\. (.*) \|$/gm)) { const o = options[LETTERS.indexOf(row[1]!)] as Option | undefined, [, cost, time, risk, fit] = row[2]!.split(' | '); if (o && cost && time && risk && fit) o.brief = { cost, time, risk, fit }; }
  const question = /^# (.*)/.exec(head)?.[1]; if (!question || options.length < 2 || options.length !== parts.length) return null;
  const [, by, chosen] = /^\*\*(.+?) chose ([A-I])\. /m.exec(head) ?? [];
  const added = chosen && /^\*\*This counts as well:\*\* (.+)$/m.exec(head)?.[1];
  return { question, finding: head.split('\n').slice(1).filter((l) => l.trim() && !/^\*\*(?:.+? chose [A-I]\. |This counts as well:\*\* )/.test(l)).join('\n').trim(), options, views: [...last.matchAll(/^- (.*?): ([A-I])\. (.*)$/gm)].map((m) => ({ who: m[1]!, pick: m[2]!, why: m[3]! })), ...(chosen ? { chosen } : {}), ...(added ? { added } : {}), ...(short ? { short } : {}), ...(by && by !== 'You' ? { chooser: by } : {}) };
}
