import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateCompass,previewCompass} from '../compass.mjs';
const settings={id:'settings',initialized:true,permissions:{webmcpEnabled:false,readEnabled:true,writeEnabled:true,allowedTypes:{note:true,task:true,bookmark:true,snippet:true}},activeSpaceId:'s'};
const space={id:'s',name:'Synthetic',description:'',createdAt:'2026-01-01',updatedAt:'2026-01-01'};
const item={id:'i',spaceId:'s',type:'note',title:'Original',body:'',tags:[],createdAt:'2026-01-01',updatedAt:'2026-01-01',source:'synthetic',createdBy:'human'};
const base={version:1,exportedAt:'2026-01-01',spaces:[space],items:[item],packs:[],relations:[],settings};
const clone=()=>structuredClone(base);
const opt={attestCommonBase:true};
test('rejects absent ancestry attestation',()=>assert.throws(()=>previewCompass(base,base,base),/attestation/));
test('real export shape accepts independent edits and preserves all fields',()=>{const l=clone(),r=clone();l.items[0].title='Left';r.spaces[0].description='Right';const p=previewCompass(base,l,r,opt);assert.equal(p.result.items[0].title,'Left');assert.equal(p.result.spaces[0].description,'Right');assert.deepEqual(validateCompass(JSON.parse(JSON.stringify(p.result))),[]);});
test('conflicting edits require choice and record it',()=>{const l=clone(),r=clone();l.items[0].title='L';r.items[0].title='R';assert.deepEqual(previewCompass(base,l,r,opt).unresolved,['items/i']);const p=previewCompass(base,l,r,{...opt,decisions:{'items/i':'right'}});assert.equal(p.result.items[0].title,'R');assert.equal(p.log[0].choice,'right');});
test('an outdated decision cannot be silently ignored when preparing a Compass backup', () => {
  const left = clone();
  left.items[0].title = 'Left edit';
  assert.throws(() => previewCompass(base, left, base, { ...opt, decisions: {'items/i': 'right'} }), /does not match a current conflict: items\/i/);
  assert.throws(() => previewCompass(base, left, base, { ...opt, decisions: null }), /Decisions must be a JSON object/);
  assert.equal(previewCompass(base, left, base, opt).result.items[0].title, 'Left edit');
});
test('rejects resulting broken links',()=>{const l=clone(),r=clone();l.items=[];r.relations=[{id:'r',sourceId:'i',targetId:'j',relation:'related',createdAt:'t',createdBy:'human'}];r.items.push({...item,id:'j'});const p=previewCompass(base,l,r,opt);assert.match(p.errors.join(),/reference/);assert.equal(p.result,null);});
test('rejects unsupported versions and duplicate IDs',()=>{const d=clone();d.version=2;assert.match(validateCompass(d).join(),/unsupported/);d.version=1;d.items.push({...item});assert.match(validateCompass(d).join(),/duplicate/);});
test('rejects unknown fields and bad settings references',()=>{const d=clone();d.newField=true;assert.match(validateCompass(d).join(),/shape/);delete d.newField;d.settings.activePackId='missing';assert.match(validateCompass(d).join(),/reference/);});
test('deletion vs edit is explicit',()=>{const l=clone(),r=clone();l.items=[];r.items[0].body='new';assert.equal(previewCompass(base,l,r,opt).conflicts[0].kind,'update-vs-delete');});

test('Compass starter requires attestation and leaves item choices open', async t => {
  const {spawnSync} = await import('node:child_process');
  const fs = await import('node:fs');
  const {tmpdir} = await import('node:os');
  const {join} = await import('node:path');
  const dir = fs.mkdtempSync(join(tmpdir(), 'compass-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const left = clone(), right = clone();
  left.items[0].title = 'Left';
  right.items[0].title = 'Right';
  const inputs = [base,left,right].map((doc,i) => {
    const path = join(dir, i + '.json');
    fs.writeFileSync(path, JSON.stringify(doc));
    return path;
  });
  const path = join(dir, 'starter.json');
  const start = (...flags) => spawnSync(process.execPath,
    ['compass-cli.mjs', ...flags, '--starter', path, ...inputs],
    {cwd:new URL('../', import.meta.url)});
  assert.equal(start().status, 2);
  assert.equal(fs.existsSync(path), false);
  assert.equal(start('--attest-common-base').status, 1);
  const decisions = JSON.parse(fs.readFileSync(path));
  assert.equal(decisions['items/i'].choice, null);
  decisions['items/i'].choice = 'right';
  fs.writeFileSync(path, JSON.stringify(decisions));
  right.items[0].body = 'Later edit';
  assert.throws(() => previewCompass(base, left, right, {...opt, decisions}), /Stale decision for items\/i/);
  const output = join(dir, 'merged.json');
  const written = spawnSync(process.execPath,
    ['compass-cli.mjs', '--attest-common-base', ...inputs, path, output],
    {encoding:'utf8', cwd:new URL('../', import.meta.url)});
  assert.equal(written.status, 0);
  assert.equal(written.stderr.trim(), `Wrote ${JSON.stringify(output)}. "items/i"=right`);
  assert.equal(JSON.parse(fs.readFileSync(output)).items[0].title, 'Right');
});

test('active references may be omitted but cannot point to an empty ID', () => {
  const doc = clone();
  delete doc.settings.activeSpaceId;
  assert.deepEqual(validateCompass(doc), []);
  for (const field of ['activeSpaceId', 'activePackId']) {
    const invalid = {...doc, settings: {...doc.settings, [field]: ''}};
    assert.match(validateCompass(invalid).join(), /reference/);
  }
});

test('Compass CLI rejects unsafe metadata integers before writing and compares strings exactly', async t => {
  const {spawnSync} = await import('node:child_process');
  const fs = await import('node:fs');
  const {tmpdir} = await import('node:os');
  const {join} = await import('node:path');
  const dir = fs.mkdtempSync(join(tmpdir(), 'compass-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const inputs = ['base.json', 'left.json', 'right.json'];
  const stamps = ['1735689600000000000', '1735689600000000001', '1735689600000000002'];
  const writeInputs = values => values.forEach((recordedAtNs, i) => {
    const doc = clone();
    doc.items[0].metadata = {recordedAtNs};
    fs.writeFileSync(join(dir, inputs[i]), '\uFEFF' + JSON.stringify(doc));
  });
  const run = (...args) => spawnSync(process.execPath,
    [join(import.meta.dirname, '../compass-cli.mjs'), '--attest-common-base', ...args],
    {encoding:'utf8', cwd:dir});

  // Keep distinct numeric tokens on disk until the CLI parses them.
  writeInputs(stamps.map(ns => JSON.rawJSON(ns)));
  fs.writeFileSync(join(dir, 'decisions.json'), '{}');
  for (const p of [run('--starter', 'starter.json', ...inputs), run(...inputs, 'decisions.json', 'merged.json')]) {
    assert.equal(p.status, 2);
    assert.equal(p.stdout, '');
    assert.match(p.stderr, /base: .*unsafe integer.*metadata.*string/i);
  }
  assert.equal(fs.existsSync(join(dir, 'starter.json')), false);
  assert.equal(fs.existsSync(join(dir, 'merged.json')), false);

  writeInputs(stamps);
  const preview = run(...inputs);
  assert.equal(preview.status, 1);
  const {unresolved, conflicts, result} = JSON.parse(preview.stdout);
  assert.deepEqual(unresolved, ['items/i']);
  assert.equal(result, null);
  assert.deepEqual(['base', 'left', 'right'].map(side => conflicts[0][side].metadata.recordedAtNs), stamps);
});

test('Compass metadata preserves safe integers and fractions and rejects negative unsafe integers', () => {
  const doc = clone();
  const metadata = {min:Number.MIN_SAFE_INTEGER, max:Number.MAX_SAFE_INTEGER, fraction:0.25, code:'001'};
  doc.items[0].metadata = metadata;
  assert.deepEqual(previewCompass(base, doc, base, opt).result.items[0].metadata, metadata);
  metadata.min--;
  assert.match(validateCompass(doc).join(), /unsafe integer/i);
  assert.throws(() => previewCompass(base, base, doc, opt), /right: .*unsafe integer/i);
});
