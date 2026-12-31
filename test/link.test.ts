// Headless tests for pulling website information to enhance user-provided step cards
// (e.g., Experiment environment, Hardware, or similar cards containing URLs).
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import type { Agent } from '../src/agents/agent.ts';
import { enhanceWithLinks, extractUrls, htmlToMarkdown, unfetchedUrls, today } from '../src/engine/link.ts';
import { Store } from '../src/engine/project.ts';
import type { Choice } from '../src/shared/types.ts';

const tempDirs: string[] = [];
function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), `trellis-link-${prefix}-`));
  tempDirs.push(dir);
  return dir;
}
after(() => {
  for (const d of tempDirs) rmSync(d, { recursive: true, force: true });
});

const CLAUDE: Choice = { provider: 'claude', model: 'claude-sonnet-4-6', name: 'Claude Sonnet', effort: 'low' };

const CLUSTER_HTML = `<!doctype html>
<html>
<head>
  <title>Example HPC Cluster Hardware</title>
  <meta name="description" content="Example HPC GPU and CPU cluster specifications." />
  <style>.nav { display: none; }</style>
  <script>alert('ignore me');</script>
</head>
<body>
  <nav>Home | Contact</nav>
  <main>
    <h1>Example Cluster Specifications</h1>
    <p>The cluster provides dedicated GPU nodes for energy-efficiency research.</p>
    <table>
      <tr><th>Partition</th><th>GPUs per node</th><th>Memory</th><th>Max Wall Time</th></tr>
      <tr><td>h100</td><td>4x NVIDIA H100 80GB</td><td>512 GB RAM</td><td>48 hours</td></tr>
      <tr><td>cpu</td><td>None (128 cores)</td><td>256 GB RAM</td><td>72 hours</td></tr>
    </table>
    <ul>
      <li>Scheduler: Slurm 24.05</li>
      <li>Interconnect: 200 Gb/s InfiniBand</li>
      <li>CUDA 12.4 and PyTorch 2.5 modules pre-installed</li>
    </ul>
  </main>
  <footer>Copyright 2026</footer>
</body>
</html>`;

async function withMockWeb<T>(handler: (url: string) => Response | Promise<Response>, fn: () => Promise<T>): Promise<T> {
  const prevEnv = process.env.TRELLIS_WEB;
  const prevFetch = globalThis.fetch;
  process.env.TRELLIS_WEB = 'http://mock.trellis.test/proxy';
  globalThis.fetch = (async (input: string | URL | Request) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const target = new URL(raw).searchParams.get('url') ?? raw;
    return handler(target);
  }) as typeof fetch;
  try {
    return await fn();
  } finally {
    globalThis.fetch = prevFetch;
    if (prevEnv === undefined) delete process.env.TRELLIS_WEB;
    else process.env.TRELLIS_WEB = prevEnv;
  }
}

describe('URL extraction and HTML-to-Markdown parsing', () => {
  test('extractUrls trims trailing punctuation, deduplicates, and caps at 3', () => {
    const text = 'See https://docs.example.org/cluster/, also (https://example.org/wiki/GPU_(compute)). Repeat https://docs.example.org/cluster/. Extra https://a.test/1 and https://b.test/2.';
    assert.deepEqual(extractUrls(text), [
      'https://docs.example.org/cluster/',
      'https://example.org/wiki/GPU_(compute)',
      'https://a.test/1',
    ]);
  });

  test('unfetchedUrls skips URLs already present in a fetched Source block', () => {
    const text = `Cluster docs: https://docs.example.org/cluster/\n\n---\n\n## Information from Example Cluster\n\nSource: https://docs.example.org/cluster/ (fetched 2026-12-23)\n\nSpecs here.`;
    assert.deepEqual(unfetchedUrls(text), []);
    const withNew = `${text}\nAlso check https://docs.nvidia.com/cuda/`;
    assert.deepEqual(unfetchedUrls(withNew), ['https://docs.nvidia.com/cuda/']);
  });

  test('htmlToMarkdown preserves headings, spec tables, and lists while stripping scripts/nav/footer', () => {
    const parsed = htmlToMarkdown(CLUSTER_HTML);
    assert.equal(parsed.title, 'Example HPC Cluster Hardware');
    assert.match(parsed.description, /Example HPC/);
    assert.match(parsed.text, /### Example Cluster Specifications/);
    assert.match(parsed.text, /\| Partition \| GPUs per node \| Memory \| Max Wall Time \|/);
    assert.match(parsed.text, /4x NVIDIA H100 80GB/);
    assert.match(parsed.text, /- Scheduler: Slurm 24\.05/);
    assert.ok(!parsed.text.includes('alert('));
    assert.ok(!parsed.text.includes('Copyright 2026'));
  });
});

describe('Link enhancement for Experiment environment and Hardware cards', () => {
  test('enhances a link deterministically without a model and preserves original user text', async () => {
    await withMockWeb(
      () => new Response(CLUSTER_HTML, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }),
      async () => {
        const res = await enhanceWithLinks({
          step: { name: 'Experiment environment', goal: 'Describe the cluster and GPU hardware.' },
          text: 'We run on Example Cluster: https://docs.example.org/cluster/',
          signal: AbortSignal.timeout(5000),
        });
        assert.equal(res.fetched.length, 1);
        assert.equal(res.failed.length, 0);
        assert.match(res.text, /^We run on Example Cluster: https:\/\/docs\.example\.org\/cluster\//);
        assert.match(res.text, /## Information from Example HPC Cluster Hardware/);
        assert.match(res.text, /Source: https:\/\/docs\.example\.org\/cluster\/ \(fetched \d{4}-\d{2}-\d{2}\)/);
        assert.match(res.text, /4x NVIDIA H100 80GB/);
        assert.match(res.text, /Scheduler: Slurm 24\.05/);
      },
    );
  });

  test('uses connected model for focused hardware/environment synthesis and avoids duplicating on refresh', async () => {
    let seenPrompt = '';
    const mockAgent: Agent = {
      info: async () => { throw new Error('unused'); },
      limits: async () => true,
      work: async () => { throw new Error('unused'); },
      ask: async (job) => {
        seenPrompt = job.prompt;
        return {
          summary: '- **GPUs:** 4x NVIDIA H100 80GB per node (`h100` partition)\n- **Memory:** 512 GB RAM (GPU nodes), 256 GB RAM (CPU nodes)\n- **Scheduler & limits:** Slurm 24.05, max wall time 48h (GPU) / 72h (CPU)\n- **Software:** CUDA 12.4, PyTorch 2.5',
        };
      },
    };

    await withMockWeb(
      () => new Response(CLUSTER_HTML, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }),
      async () => {
        const first = await enhanceWithLinks({
          step: { name: 'Hardware', goal: 'What can the experiment run on?' },
          text: 'https://docs.example.org/cluster/',
          agent: { agent: mockAgent, choice: CLAUDE },
          signal: AbortSignal.timeout(5000),
        });
        assert.match(seenPrompt, /concrete hardware and experiment environment specifications/i);
        assert.match(first.text, /4x NVIDIA H100 80GB per node/);
        assert.equal(unfetchedUrls(first.text).length, 0);

        // Auto-save with onlyUnfetched skips re-fetching already-fetched link
        const skipped = await enhanceWithLinks({
          step: { name: 'Hardware', goal: 'What can the experiment run on?' },
          text: first.text,
          onlyUnfetched: true,
          agent: { agent: mockAgent, choice: CLAUDE },
          signal: AbortSignal.timeout(5000),
        });
        assert.equal(skipped.fetched.length, 0);
        assert.equal(skipped.text, first.text);

        // Explicit refresh replaces the previous auto-fetched section without duplicating
        const refreshed = await enhanceWithLinks({
          step: { name: 'Hardware', goal: 'What can the experiment run on?' },
          text: first.text,
          onlyUnfetched: false,
          agent: { agent: mockAgent, choice: CLAUDE },
          signal: AbortSignal.timeout(5000),
        });
        assert.equal(refreshed.fetched.length, 1);
        assert.equal((refreshed.text.match(/## Information from Example HPC Cluster/g) ?? []).length, 1);
      },
    );
  });

  test('falls back cleanly to deterministic extraction if model summarization fails and saves cleanly in Store', async () => {
    const failingAgent: Agent = {
      info: async () => { throw new Error('unused'); },
      limits: async () => true,
      work: async () => { throw new Error('unused'); },
      ask: async () => { throw new Error('temporary rate limit'); },
    };

    const dir = tempDir('store');
    const qFile = join(dir, 'notes.md');
    writeFileSync(qFile, 'Research notes.\n');
    const store = Store.create({ folder: join(dir, 'P'), name: 'Link-Step-Test', question: 'Test GPU DVFS', files: [qFile], coordinator: CLAUDE });
    store.change([{
      do: 'add', id: 'env',
      set: { name: 'Experiment environment', goal: 'Describe hardware and software.', needs: [], checks: [], worker: CLAUDE, checker: null, minutes: 30, tries: 2, auto: false, format: 'you' },
    }]);
    const envId = store.project.steps.find((s) => s.name === 'Experiment environment')!.id;

    await withMockWeb(
      () => new Response(CLUSTER_HTML, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }),
      async () => {
        const res = await enhanceWithLinks({
          step: store.step(envId),
          text: 'https://docs.example.org/cluster/',
          agent: { agent: failingAgent, choice: CLAUDE },
          signal: AbortSignal.timeout(5000),
        });
        assert.equal(res.fetched.length, 1);
        store.give(envId, { file: 'x.md', data: Buffer.from(res.text) });
        const saved = store.read(envId);
        assert.match(saved, /4x NVIDIA H100 80GB/);
        assert.equal(store.state(envId), 'accepted');
      },
    );
  });
});

test('a date is the one where the person is', () => {
  assert.equal(today(new Date(2026, 11, 30, 23, 30)), '2026-12-30'); assert.equal(today(new Date(2027, 0, 1, 0, 5)), '2027-01-01');
});
