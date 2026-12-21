import { isUtf8 } from 'node:buffer';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

export async function readJson(path) {
  const bytes = await readFile(path);
  if (!isUtf8(bytes)) throw new Error(`${path}: invalid UTF-8`);
  try {
    return JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
  } catch {
    throw new Error(`${path}: invalid JSON`);
  }
}

export function validateDecisions(decisions) {
  if (!decisions || typeof decisions !== 'object' || Array.isArray(decisions)) {
    throw new Error('Decisions must be a JSON object');
  }
  let legacy = false;
  for (const key of Object.getOwnPropertyNames(decisions)) {
    const value = decisions[key];
    if (value === undefined) continue;
    const choices = ['base', 'left', 'right'];
    if (choices.includes(value)) legacy = true;
    else if (!value || typeof value !== 'object' || Array.isArray(value) ||
             !Object.hasOwn(value, 'choice') || !choices.includes(value.choice) ||
             !Object.hasOwn(value, 'fingerprint') || typeof value.fingerprint !== 'string') {
      throw new Error(`Invalid decision for ${key}`);
    }
  }
  if (legacy) console.error('Warning: legacy decisions cannot detect changed conflict values. Review the inputs and regenerate with --starter.');
}

function fingerprint(conflict, inputs) {
  const revisions = inputs.map(doc => doc.schema ? [doc.schema, doc.revision] : [doc.version, doc.exportedAt]);
  // Ignore JSON object key order, but preserve array order and the three sides.
  const data = JSON.stringify([revisions, conflict], (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]])) : value);
  return createHash('sha256').update(data).digest('hex');
}

export function decisionFor(decisions, conflict, inputs) {
  const key = conflict.id ?? conflict.key;
  if (!Object.hasOwn(decisions, key)) return undefined;
  const value = decisions[key];
  if (typeof value !== 'object') return value;
  if (value.fingerprint !== fingerprint(conflict, inputs)) {
    throw new Error(`Stale decision for ${key}: conflict or revision changed. Review a new --starter file.`);
  }
  return value.choice;
}

export function checkCurrentDecisions(decisions, conflictKeys) {
  const current = new Set(conflictKeys);
  for (const key of Object.getOwnPropertyNames(decisions)) {
    if (decisions[key] !== undefined && !current.has(key)) {
      throw new Error(`Decision does not match a current conflict: ${key}`);
    }
  }
}

export async function writeStarter(path, conflicts, inputs) {
  const choices = Object.fromEntries(conflicts.map(c =>
    [c.id ?? c.key, {choice: null, fingerprint: fingerprint(c, inputs)}]));
  await writeFile(path, JSON.stringify(choices, null, 2) + '\n', {flag:'wx'});
  if (conflicts.length) console.error('Starter saved. Replace each null choice with "base", "left" or "right" before merging.');
  else console.error('Starter saved. No conflicts need a choice.');
}

export async function writeOutput(path, output, log) {
  await writeFile(path, JSON.stringify(output, null, 2) + '\n', {flag:'wx'});
  const choices = log.map(({id, key, choice}) => `${JSON.stringify(id ?? key)}=${choice}`);
  console.error(`Wrote ${JSON.stringify(path)}. ${choices.join(', ') || 'No conflicts.'}`);
}
