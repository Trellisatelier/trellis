// A program that is written in one step and run in another. What it does and where it runs stand at its beginning,
// so the file says everything by itself.
export type Program = { says: string; /** It runs on hardware of the person, outside Trellis. */ apart: boolean; /** What has to be installed there. */ packages: string; /** The names of all numbers and figures it hands over. Without them, nobody can tell whether some are missing. */ hands: string[]; /** Where the plan asked for something that the rules for programs do not allow, and what the program does instead. */ differs: string[] };

const APART = 'on your own hardware', HERE = 'in Trellis, on this Mac', line = (s: string) => s.replace(/\s+/g, ' ').trim();
export const writeCode = ({ says, apart, packages, hands, differs }: Program, program: string) => `"""\n${says.trim().replace(/"""/g, "'''").replace(/\\/g, '\\\\')}\n\nRuns: ${apart ? APART : HERE}\n${line(packages) ? `Packages: ${line(packages).replace(/"/g, '')}\n` : ''}${differs.map((d) => `Differs from the plan: ${line(d).replace(/"""/g, "'''").replace(/\\/g, '\\\\')}\n`).join('')}${hands.length ? `Hands over: ${hands.map(line).filter((h) => /^[a-z][a-z0-9_-]{0,59}$/.test(h)).join(', ')}\n` : ''}"""\n${program.trim()}\n`;
export function readCode(text: string): Program {
  const top = /^\s*"""([\s\S]*?)"""/.exec(text)?.[1] ?? '', says = top.replace(/^(Runs|Packages|Hands over|Differs from the plan): .*$/gm, '').replace(/\\\\/g, '\\').trim();
  return { says, apart: new RegExp(`^Runs: ${APART}`, 'm').test(top), packages: /^Packages: (.*)$/m.exec(top)?.[1]?.trim() ?? '', hands: /^Hands over: (.*)$/m.exec(top)?.[1]?.split(',').map((h) => h.trim()).filter(Boolean) ?? [], differs: [...top.matchAll(/^Differs from the plan: (.*)$/gm)].map((m) => m[1]!.replace(/\\\\/g, '\\')) };
}
/** The one file that the launcher leaves when a program ran to its end outside Trellis. */
export const RESULTS = 'trellis-results.json';
