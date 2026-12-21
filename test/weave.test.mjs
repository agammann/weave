import {test} from 'node:test';
import assert from 'node:assert/strict';
import {preview,validate} from '../weave.mjs';
const rec = (id,title=id,parentId=null,order=0) => ({id,title,parentId,order});
const doc = (revision,records,baseRevision, schema='notes-v1') => ({schema,revision,...(baseRevision ? {baseRevision}:{}),records});
const base=doc('b',[rec('a'),rec('b')]);
const branch = records => doc('x',records,'b');
test('independent updates survive',()=>{const p=preview(base,branch([rec('a','A'),rec('b')]),branch([rec('a'),rec('b','B')])); assert.deepEqual(p.result.records.map(r=>r.title),['A','B']);});
test('concurrent edits require explicit choice',()=>{const l=branch([rec('a','L'),rec('b')]),r=branch([rec('a','R'),rec('b')]); assert.deepEqual(preview(base,l,r).unresolved,['a']); assert.equal(preview(base,l,r,{a:'right'}).result.records[0].title,'R');});
test('delete versus update is visible',()=>{const l=branch([rec('b')]),r=branch([rec('a','edited'),rec('b')]); assert.equal(preview(base,l,r).conflicts[0].kind,'update-vs-delete'); assert.equal(preview(base,l,r,{a:'left'}).result.records.length,1);});
test('reorder is visible',()=>{const l=branch([rec('a','a',null,1),rec('b')]),r=branch([rec('a','a',null,2),rec('b')]); assert.equal(preview(base,l,r).conflicts[0].kind,'reorder');});
test('concurrent duplicate additions conflict',()=>{const l=branch([...base.records,rec('c','L')]),r=branch([...base.records,rec('c','R')]); assert.equal(preview(base,l,r).conflicts[0].kind,'concurrent-add');});
test('missing ancestry refuses to infer deletions',()=>assert.throws(()=>preview(base,doc('x',[]),branch(base.records)),/ancestry/));
test('duplicate IDs rejected',()=>assert.match(validate(doc('a',[rec('x'),rec('x')])).join(),/Duplicate/));
test('broken references rejected after merge',()=>{const b=doc('b',[rec('p'),rec('c','c','p')]); const l=branch([]),r=branch([rec('p'),rec('c','changed','p')]); const p=preview(b,l,r,{c:'right'}); assert.match(p.errors.join(),/Missing parent/); assert.equal(p.result,null);});
test('cycles rejected',()=>assert.match(validate(doc('x',[rec('a','a','b'),rec('b','b','a')])).join(),/cycle/));
test('both synthetic schemas round trip',()=>{for(const schema of ['notes-v1','tasks-v1']){const b=doc('b',[rec('a')],undefined,schema);const p=preview(b,doc('l',b.records,'b',schema),doc('r',b.records,'b',schema));assert.deepEqual(validate(JSON.parse(JSON.stringify(p.result))),[]);}});
test('invalid choice rejected',()=>assert.throws(()=>preview(base,branch([rec('a','L'),rec('b')]),branch([rec('a','R'),rec('b')]),{a:'other'}),/Invalid decision/));
test('a decision for a resolved or unknown conflict cannot produce a result', () => {
  const left = branch([rec('a', 'L'), rec('b')]);
  const right = branch(base.records);
  assert.throws(() => preview(base, left, right, {a: 'right'}), /does not match a current conflict: a/);
  assert.throws(() => preview(base, left, right, []), /Decisions must be a JSON object/);
  assert.equal(preview(base, left, right).result.records[0].title, 'L');
});
for (const id of ['constructor','toString','__proto__']) {
  test(`conflicting ${id} requires an own decision`,()=>{
    const b=doc('b',[rec(id)]),l=branch([rec(id,'L')]),r=branch([rec(id,'R')]);
    for (const decisions of [undefined, {}, Object.create({[id]:'left'})]) {
      const p=preview(b,l,r,decisions);
      assert.deepEqual(p.unresolved,[id]); assert.equal(p.result,null); assert.deepEqual(p.log,[]);
    }
    const choices=JSON.parse(JSON.stringify({[id]:'right'}));
    const p=preview(b,l,r,choices);
    assert.equal(p.result.records[0].title,'R'); assert.deepEqual(p.log,[{id,kind:'concurrent-update',choice:'right'}]);
  });
}
test('inherited malicious decision is ignored even when it names a valid branch',()=>{
  const decisions=Object.create({a:'left'});
  const p=preview(base,branch([rec('a','L'),rec('b')]),branch([rec('a','R'),rec('b')]),decisions);
  assert.deepEqual(p.unresolved,['a']); assert.equal(p.result,null);
});

test('preview explains exit 1 separately from JSON', async () => {
  const {spawnSync} = await import('node:child_process');
  const result = spawnSync(process.execPath, ['cli.mjs', 'examples/base.json', 'examples/left.json', 'examples/right.json'], {encoding:'utf8', cwd:new URL('../', import.meta.url)});
  assert.equal(result.status, 1);
  assert.deepEqual(JSON.parse(result.stdout).unresolved, ['note-1']);
  assert.match(result.stderr, /Exit 1: unresolved conflicts.*decisions file/);
});

test('starter leaves choices open, preserves preview and never overwrites', async t => {
  const {spawnSync} = await import('node:child_process');
  const fs = await import('node:fs');
  const {tmpdir} = await import('node:os');
  const {join} = await import('node:path');
  const dir = fs.mkdtempSync(join(tmpdir(), 'weave-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const cli = (...args) => spawnSync(process.execPath, ['cli.mjs', ...args],
    {encoding:'utf8', cwd:new URL('../', import.meta.url)});
  const inputs = ['examples/base.json','examples/left.json','examples/right.json'];
  const path = join(dir,'starter.json'), output = join(dir,'merged.json');
  const start = () => cli('--starter',path,...inputs);
  const first = start();
  assert.equal(first.status, 1);
  assert.equal(first.stdout, cli(...inputs).stdout);
  const decisions = JSON.parse(fs.readFileSync(path));
  assert.equal(decisions['note-1'].choice, null);
  assert.equal(cli(...inputs,path,output).status, 2);
  assert.equal(fs.existsSync(output), false);
  decisions['note-1'].choice = 'left';
  fs.writeFileSync(path, JSON.stringify(decisions));
  const docs = inputs.map(file => JSON.parse(fs.readFileSync(new URL('../' + file, import.meta.url))));
  const [base, left, right] = docs;
  left.records[0] = Object.fromEntries(Object.entries(left.records[0]).reverse());
  assert.equal(preview(...docs, decisions).log[0].choice, 'left');
  assert.throws(() => preview(base, {...left, revision:'next'}, right, decisions), /Stale decision/);
  const extra = {...left, records: [...left.records, rec('unrelated')]};
  assert.equal(preview(base, extra, right, decisions).result.records.length, 2);
  const editedBase = {...base, records: [rec('note-1', 'Earlier edit')]};
  assert.throws(() => preview(editedBase, left, right, decisions), /Stale decision/);
  right.records[0].title = 'Another edit';
  const changed = join(dir, 'changed.json');
  fs.writeFileSync(changed, JSON.stringify(right));
  const stale = cli(inputs[0], inputs[1], changed, path, output);
  assert.equal(stale.status, 2);
  assert.match(stale.stderr, /Stale decision for note-1/);
  assert.equal(fs.existsSync(output), false);
  const legacy = join(dir, 'legacy.json');
  fs.writeFileSync(legacy, JSON.stringify({'note-1':'left'}));
  const old = cli(...inputs, legacy, join(dir, 'legacy-output.json'));
  assert.equal(old.status, 0);
  assert.match(old.stderr, /Warning: legacy decisions.*--starter/);
  assert.equal(start().status, 2);
  const written = cli(...inputs,path,output);
  assert.equal(written.status, 0);
  assert.equal(written.stderr.trim(), `Wrote ${JSON.stringify(output)}. "note-1"=left`);
  assert.equal(JSON.parse(written.stdout).log[0].choice, 'left');
  const retry = cli(...inputs,path,output);
  assert.equal(retry.status, 2);
  assert.doesNotMatch(retry.stderr, /Wrote/);
  assert.equal(JSON.parse(fs.readFileSync(output)).decisionLog[0].choice, 'left');
});

test('CLI rejects malformed UTF-8 before writing and preserves valid Unicode', async t => {
  const {spawnSync} = await import('node:child_process');
  const fs = await import('node:fs');
  const {tmpdir} = await import('node:os');
  const {join} = await import('node:path');
  const dir = fs.mkdtempSync(join(tmpdir(), 'weave-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const cli = (...args) => spawnSync(process.execPath, [join(import.meta.dirname, '../cli.mjs'), ...args],
    {encoding:'utf8', cwd:dir});
  const inputs = ['base.json', 'left.json', 'right.json'];
  fs.writeFileSync(join(dir, 'base.json'), JSON.stringify(base));
  fs.writeFileSync(join(dir, 'right.json'), JSON.stringify(branch(base.records)));
  fs.writeFileSync(join(dir, 'decisions.json'), '{}');
  const left = join(dir, 'left.json');
  const output = join(dir, 'output.json');
  const merge = () => cli(...inputs, 'decisions.json', 'output.json');
  const bytes = Buffer.from(JSON.stringify(branch([rec('a', 'Left'), rec('b')])));
  bytes[bytes.indexOf('Left') + 1] = 0xff;
  fs.writeFileSync(left, bytes);

  for (const run of [merge(), cli('--starter', 'starter.json', ...inputs)]) {
    assert.equal(run.status, 2);
    assert.equal(run.stdout, '');
    assert.match(run.stderr, /left\.json: invalid UTF-8/);
  }
  assert.equal(fs.existsSync(output), false);
  assert.equal(fs.existsSync(join(dir, 'starter.json')), false);
  assert.deepEqual(fs.readFileSync(left), bytes);

  const title = 'L\uFFFDft 🌍';
  fs.writeFileSync(left, '\uFEFF' + JSON.stringify(branch([rec('a', title), rec('b')])));
  assert.equal(merge().status, 0);
  const saved = fs.readFileSync(output);
  assert.equal(JSON.parse(saved).backup.records[0].title, title);

  fs.writeFileSync(join(dir, 'decisions.json'), Buffer.of(0xe2, 0x82));
  const retry = merge();
  assert.equal(retry.status, 2);
  assert.match(retry.stderr, /decisions\.json: invalid UTF-8/);
  assert.equal(retry.stdout, '');
  assert.deepEqual(fs.readFileSync(output), saved);
});
