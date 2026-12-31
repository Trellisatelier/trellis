// Run inside a simulator-only WebKit page paired to the two-page test project.
const visible = selector => [...document.querySelectorAll(selector)].find(node => node.getClientRects().length);
async function waitFor(find, step) {
  for (let i = 0; i < 100; i++) {
    const result = find();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw Error(step + ' — ' + document.body.innerText.slice(-450));
}
try {
  const open = await waitFor(() => visible('[aria-label^="Open Report"]') || visible('[data-node-id=report]') ||
    [...document.querySelectorAll('button')].find(b => b.getClientRects().length && /Review draft|^Report/.test(b.innerText)), 'Open report');
  open.click();
  await waitFor(() => visible('.pdf-page canvas') && visible('.pdf-text span'), 'Render PDF');
  visible('.pdf-zoom [aria-label="Zoom in"]').click();
  await waitFor(() => visible('.pdf-zoom .zoom-level')?.innerText === '110%', 'Zoom');
  const span = await waitFor(() => [...document.querySelectorAll('.pdf-text span')].find(s => s.textContent.includes('school schedules')), 'Text layer');
  getSelection().selectAllChildren(span);
  const action = await waitFor(() => [...document.querySelectorAll('.ft button')].find(b => b.innerText.includes('Revise selected passage')), 'Select passage');
  action.click();
  await waitFor(() => visible('.mark-ctx q')?.textContent.includes('school schedules'), 'Revise passage');
  return 'ok';
} catch (error) { return error.message; }
