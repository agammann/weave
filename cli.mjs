import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {preview} from './weave.mjs';
import {readJson, writeStarter} from './merge-inputs.mjs';
const args = process.argv.slice(2);
const starter = args[0] === '--starter';
if (starter && args.length !== 5) {
  console.error('Expected --starter FILE BASE LEFT RIGHT');
  process.exit(2);
}
const starterPath = starter ? args.splice(0, 2)[1] : null;
if (args.length !== 3 && args.length !== 5) { console.error('Usage: node cli.mjs BASE LEFT RIGHT [DECISIONS OUTPUT]'); process.exit(2); }
try {
  const [base,left,right] = await Promise.all(args.slice(0,3).map(readJson));
  const decisions = args.length === 5 ? await readJson(args[3]) : {};
  const p = preview(base,left,right,decisions);
  console.log(JSON.stringify(p, null, 2));
  if (starter) await writeStarter(starterPath, p.unresolved);
  if (args.length === 5 && p.result) {
    if (args.slice(0,4).some(p => resolve(p) === resolve(args[4]))) throw new Error('Output must not replace an input');
    await writeFile(args[4], JSON.stringify({backup:p.result, decisionLog:p.log}, null, 2) + '\n', {flag:'wx'});
  }
  if (p.unresolved.length) {
    console.error('Exit 1: unresolved conflicts. Choose base, left or right for each unresolved ID and rerun with a decisions file and an unused output path. To create a template, put --starter FILE before the three inputs.');
  } else if (p.errors.length) {
    console.error('Exit 1: the combined records are invalid. Review the errors and revise the inputs or decisions.');
  }
  if (p.unresolved.length || p.errors.length) process.exitCode = 1;
} catch (e) { console.error(e.message); process.exitCode = 2; }
