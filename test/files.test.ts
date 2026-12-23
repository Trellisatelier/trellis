import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkQuotes } from '../src/engine/checks.ts';
import { provided } from '../src/engine/files.ts';
import { sha, Store } from '../src/engine/project.ts';
import { workPrompt } from '../src/engine/run.ts';
import { make, pdf } from './make.ts';

const dir = mkdtempSync(join(tmpdir(), 'trellis-files-')), paper = join(dir, 'Smith 2020.pdf');
writeFileSync(paper, pdf(['School start times\nAttendance rose by 1.8 points in the atten-\ndance records of ten schools.', 'The effect was -0.5 in the second year.\nTable 1 20 schools', '']));

test('the text of a PDF is read page by page', () => {
  const { text, data } = provided(paper);
  assert.match(text!, /^\[page 1\]\nSchool start times\nAttendance rose by 1\.8 points/); assert.match(text!, /\[page 2\]\nThe effect was/); assert.match(text!, /\[page 3\]\n\(No text could be read on this page\.\)/); assert.deepEqual(data, readFileSync(paper));
});

test('files that cannot be read are refused in plain words', () => {
  const at = (name: string, data: Buffer | string) => { const p = join(dir, name); writeFileSync(p, data); return p; };
  assert.throws(() => provided(at('scan.pdf', pdf(['', '']))), /No words could be read in scan\.pdf/); assert.throws(() => provided(at('broken.pdf', 'not a pdf')), /could not be read/); assert.throws(() => provided(at('photo.png', Buffer.from([0x89, 0x50, 0xff, 0xfe]))), /could not be read as a picture/);
});

test('a quote from a PDF must be word for word, and on the page it names', () => {
  const src = [{ file: 'Smith 2020.pdf', text: provided(paper).text! }], check = (doc: string) => checkQuotes(doc, src);
  const ok = check('"Attendance rose by 1.8 points in the attendance records" [Smith 2020.pdf, page 1] and "The effect was −0.5" [Smith 2020.pdf].'); assert.ok(ok.pass, ok.reason); assert.match(ok.reason, /2 quotes were found word for word.*page 1; Smith 2020\.pdf, page 2/);
  assert.match(check('"The effect was -0.5" [Smith 2020.pdf, page 1]').reason, /on page 2 of Smith 2020\.pdf, not on page 1/);
  for (const wrong of ['The effect was 0.5', 'Attendance rose by 18 points', '120 schools', 'Attendance rose by 1.8 points in most schools']) assert.equal(check(`"${wrong}" [Smith 2020.pdf]`).pass, false, wrong);
  assert.ok(check('"School start times … ten schools" [Smith 2020.pdf, page 1]').pass); assert.equal(check('"The effect" [Smith 2020.pdf, page 9]').pass, false);
});

test('a PDF is kept as it is, and agents get its text', () => {
  const s = make(join(dir, 'P'), [paper]), item = s.project.steps[1]!, v = s.current(item.id)!;
  assert.equal([item.file, item.name].join(), 'Smith-2020.pdf,Smith 2020'); assert.equal(v.sha, sha(readFileSync(paper))); assert.deepEqual(readFileSync(join(s.folder, 'papers', item.file)), readFileSync(paper)); assert.deepEqual(s.pages(item.id, 1), readFileSync(paper)); assert.match(s.read(item.id), /^\[page 1\]/);
  const a = s.begin('report'); assert.deepEqual(readdirSync(s.attemptDir(a)).sort(), ['Question.md', 'Smith-2020.pdf.txt']); assert.match(readFileSync(join(s.attemptDir(a), 'Smith-2020.pdf.txt'), 'utf8'), /Attendance rose/);
  const p = workPrompt(s.step('report'), [{ file: item.file, text: '' }], []); assert.match(p, /nothing else: Smith-2020\.pdf\.txt/); assert.match(p, /\[Smith-2020\.pdf, page 4\]/);
  s.update(a, { state: 'stopped' }); s.discard('report');

  writeFileSync(join(s.folder, 'papers', item.file), pdf(['A corrected paper about buses.'])); assert.equal(s.outside()[item.id], 'edited'); s.useMine(item.id); assert.match(s.read(item.id), /corrected/); s.restore(item.id, 1); assert.match(s.read(item.id), /Attendance rose/); assert.equal(Store.open(s.folder).versions(item.id).length, 3);
  writeFileSync(s.textPath(item, 2), 'Something else entirely'); assert.throws(() => Store.open(s.folder), /missing or was changed/);
});

test('the words in a picture and in a scanned page can be read and quoted', () => {
  const from = join(dir, 'page.pdf'), photo = join(dir, 'photo.png'), scan = join(dir, 'scanned.pdf'); writeFileSync(from, pdf(['Attendance rose by 1.8 points.\nTen schools moved.']));
  execFileSync('/usr/bin/sips', ['-s', 'format', 'png', from, '--out', photo], { stdio: 'ignore' }); execFileSync('/usr/bin/sips', ['-s', 'format', 'pdf', photo, '--out', scan], { stdio: 'ignore' });
  assert.match(provided(photo).text!, /^\(These words were recognized in a picture[^\n]*\nAttendance rose by 1\.8 points\.\nTen schools moved\./); assert.match(provided(scan).text!, /^\[page 1\]\n\(The words on this page were recognized/);
  const s = make(join(mkdtempSync(join(tmpdir(), 'trellis-photo-')), 'P'), [photo]); assert.deepEqual(s.pages('photo', 1), readFileSync(photo)); assert.match(s.read('photo'), /Ten schools moved/);
  assert.ok(checkQuotes('"Ten schools moved" [photo.png]', [{ file: 'photo.png', text: s.read('photo') }]).pass); s.begin('report'); assert.ok(readdirSync(s.attemptDir(s.project.attempts.report!)).includes('photo.png.txt'));
});
