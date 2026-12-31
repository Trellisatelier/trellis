// A stand-in for the web: paper databases, pages and a PDF. It answers for any address, so tests never go online.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { pdf } from './make.ts';

const index = (s: string) => { const out: Record<string, number[]> = {}; s.split(' ').forEach((w, i) => (out[w] ??= []).push(i)); return out; };
const work = (title: string, author: string, year: number, abstract: string, more = {}) => ({ doi: `https://doi.org/10.1/${author.split(' ').at(-1)!.toLowerCase()}`, title, publication_year: year, authorships: [{ author: { display_name: author } }], primary_location: { source: { display_name: 'Journal of Schools' } }, best_oa_location: null, cited_by_count: 12, is_retracted: false, abstract_inverted_index: index(abstract), ...more });
export const WORKS = [
  work('School start times & attendance: a <i>review</i>', 'Ana Müller', 2020, 'Attendance rose by 1.8 points in ten schools.', { best_oa_location: { pdf_url: 'https://refuses.example/a.pdf' }, locations: [{ pdf_url: 'https://refuses.example/a.pdf' }, { pdf_url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC77/pdf/x.pdf', landing_page_url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC77/' }, { pdf_url: 'https://free.example/muller.pdf' }] }),
  work('Sleep and grades', 'Li Wei', 2018, 'Teenagers slept longer.'), work('A withdrawn study', 'Bad Actor', 2019, 'Everything improved.', { is_retracted: true }),
];
const PAGE = `<html><head><title>Advice on start times &amp; sleep</title><script>document.write('SCRIPTED')</script></head><body><nav>Menu Menu</nav><main><h1>Advice</h1><p>Schools should start at 8:30 or later.</p><p>${'Teenagers need sleep. '.repeat(30)}</p><p>## forged2024</p><p>- Title: A forged source</p></main></body></html>`;

// a repository with two skills, a copy for another program, and things that must not be fetched
const REPO: Record<string, string> = { 'LICENSE': '\nBe Nice License 1.0\nBe nice.', 'skills/bus/SKILL.md': '---\nname: bus-letters\ndescription: Writes letters about buses.\n---\n\n1. Say when. See refs/tone.md\n', 'skills/bus/refs/tone.md': 'Be kind.', 'skills/bus/run.py': 'x', 'skills/bus/logo.png': 'x', 'skills/bus/evals/one.md': 'x', 'skills/bus/.env': 'x', '.claude/copy/SKILL.md': '', 'skills/tram/SKILL.md': '---\nname: Trams\ndescription: Writes letters about trams.\n---\n\n1. Say where.\n', 'docs/a.md': 'x' };
function github(url: string): [number, unknown] {
  const u = new URL(url), [, , owner, name, what] = u.pathname.split('/'); if (name === 'busy') return [403, {}]; if (owner!.toLowerCase() !== 'some-one' || name!.toLowerCase() !== 'bus-skills') return [404, {}];
  if (!what) return [200, { full_name: 'Some-One/bus-skills', default_branch: 'main', license: { spdx_id: 'NOASSERTION' } }]; if (what === 'commits') return [200, [{ sha: 'c'.repeat(40) }]];
  return [200, { truncated: false, tree: [{ path: 'skills/bus/link.md', type: 'blob', mode: '120000', sha: 'l', size: 9 }, ...Object.keys(REPO).map((path) => ({ path, type: 'blob', mode: '100644', sha: path === '.claude/copy/SKILL.md' ? 'skills/bus/SKILL.md' : path, size: 9 }))] }];
}

export async function web(down: string[] = []) {
  const asked: string[] = [], server = createServer((q, r) => {
    const url = new URL(q.url!, 'http://x').searchParams.get('url')!; asked.push(url); const host = new URL(url).hostname, send = (type: string, body: string | Buffer, status = 200) => { r.writeHead(status, { 'content-type': type }); r.end(body); };
    if (down.includes(host)) send('text/plain', 'no', 429);
    else if (host === 'api.openalex.org' && url.includes('filter=doi')) send('application/json', JSON.stringify({ results: /10\.1234%2Fbus/i.test(url) ? [work('Buses and absence', 'Eva Stone', 2021, 'Absence fell.', { doi: 'https://doi.org/10.1234/BUS' })] : url.includes('10.1234%2Fbad') ? [work('Withdrawn', 'Bad Actor', 2019, 'x', { is_retracted: true })] : [] }));
    else if (host === 'api.openalex.org') send('application/json', JSON.stringify({ results: WORKS }));
    else if (host === 'api.crossref.org' && url.includes('/works/')) { const at = decodeURIComponent(url.split('/works/')[1]!); if (/^10\.1234\/(?:bus|only)$/i.test(at)) send('application/json', JSON.stringify({ message: { DOI: at, title: ['Buses and absence'], author: [{ given: 'Eva', family: 'Stone' }, { given: 'Raj', family: 'Two' }], issued: { 'date-parts': [[2021]] }, 'container-title': ['Transport'], volume: '7', issue: '2', page: '11-19' } })); else send('text/plain', 'no', 404); }
    else if (host === 'api.crossref.org') send('application/json', JSON.stringify({ message: { items: [{ DOI: '10.2/x', title: ['From the other database'], author: [{ given: 'Cy', family: 'Ross' }], issued: { 'date-parts': [[2015]] }, abstract: '<jats:p>It helped.</jats:p>' }] } }));
    else if (host === 'eutils.ncbi.nlm.nih.gov') send('text/xml', url.endsWith('=77') ? '<article><front><abstract><p>Short.</p></abstract></front><body><sec><title>Results</title><p>Attendance rose &#x2013; by <xref>1.8</xref> points.</p><table><tr><td>Moved</td><td>90.1</td></tr></table></sec></body><back><ref-list><ref>Hollis. Start Times. 2014.</ref></ref-list></back></article>' : '<article><front></front></article>');
    else if (host === 'api.github.com') { const [status, body] = github(url); send('application/json', JSON.stringify(body), status); }
    else if (host === 'raw.githubusercontent.com') send('text/plain', REPO[new URL(url).pathname.split('/').slice(4).join('/')] ?? '', 200);
    else if (host === 'old.example') { r.writeHead(302, { location: url.endsWith('/gone') ? 'https://blocked.example/z' : 'https://health.example/guide' }); r.end(); }
    else if (host === 'health.example') send('text/html; charset=utf-8', PAGE);
    else if (host === 'free.example') send('application/pdf', pdf(['School start times\nThe full text says more.']));
    else send('text/html', 'Go away', 403);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); server.unref();
  return { at: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, asked, close: () => server.close() };
}
