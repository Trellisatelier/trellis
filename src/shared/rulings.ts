// What the person decided about each comment of a panel review. It is written beside the comment, so every later step reads both together.
export type Ruling = 'do' | 'not' | 'mine';
export type Comment = { line: number; by: string; kind: string; where: string; says: string };

/** Stands at the top of a review with decisions. Later steps are told to follow them only if it is there. */
export const RULED = 'The person decided on some of these comments. A decision stands at the end of its comment.';
const SAYS: Record<Ruling, string> = {
  do: 'Make this change.',
  not: 'Do not make this change. Leave what it is about as it is.',
  mine: 'Only the applicant can settle this. Leave a short blank in square brackets where it belongs, and name it in your remarks.',
};

/** Every comment that asks for a change, in the order of the document. */
export function commentsOf(text: string): Comment[] {
  let by = '', kind = '';
  return text.split('\n').flatMap((l, line) => {
    if (l.startsWith('## ')) { by = l.slice(3).trim(); kind = ''; } else if (l.startsWith('### ')) kind = l.slice(4).trim();
    const m = /^(?:Must|Should) be fixed$/.test(kind) ? /^- \*\*(.+?):\*\* (.+)$/.exec(l) : null;
    return m ? [{ line, by, kind, where: m[1]!, says: m[2]!.replace(/ \*To fix it:\* /, ' ') }] : [];
  });
}

/** The review with the decisions, each given as "number of the line:decision". */
export function ruled(text: string, rulings: string[]): string {
  const lines = text.split('\n'), can = new Set(commentsOf(text).map((c) => c.line)); let any = false;
  for (const x of rulings) {
    const [n, what] = x.split(':'), says = Object.hasOwn(SAYS, what ?? '') && SAYS[what as Ruling];
    if (says && can.delete(Number(n))) { lines[Number(n)] += ` *Decision:* ${says}`; any = true; }
  }
  if (!any) return text;
  const head = lines.findIndex((l) => l.startsWith('# '));
  lines.splice(head + 1, 0, '', RULED);
  return lines.join('\n');
}
