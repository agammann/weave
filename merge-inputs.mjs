import { readFile, writeFile } from 'node:fs/promises';

export async function readJson(path) {
  const text = await readFile(path, 'utf8');
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error(`${path}: invalid JSON`);
  }
}

export function validateDecisions(decisions) {
  if (!decisions || typeof decisions !== 'object' || Array.isArray(decisions)) {
    throw new Error('Decisions must be a JSON object');
  }
  for (const key of Object.getOwnPropertyNames(decisions)) {
    const value = decisions[key];
    if (value !== undefined && !['base', 'left', 'right'].includes(value)) {
      throw new Error(`Invalid decision for ${key}`);
    }
  }
}

export function checkCurrentDecisions(decisions, conflictKeys) {
  const current = new Set(conflictKeys);
  for (const key of Object.getOwnPropertyNames(decisions)) {
    if (decisions[key] !== undefined && !current.has(key)) {
      throw new Error(`Decision does not match a current conflict: ${key}`);
    }
  }
}

export async function writeStarter(path, unresolved) {
  const choices = Object.fromEntries(unresolved.map(key => [key, null]));
  await writeFile(path, JSON.stringify(choices, null, 2) + '\n', {flag:'wx'});
  if (unresolved.length) console.error('Starter saved. Replace each null with "base", "left" or "right" before merging.');
  else console.error('Starter saved. No conflicts need a choice.');
}

export async function writeOutput(path, output, log) {
  await writeFile(path, JSON.stringify(output, null, 2) + '\n', {flag:'wx'});
  const choices = log.map(({id, key, choice}) => `${JSON.stringify(id ?? key)}=${choice}`);
  console.error(`Wrote ${JSON.stringify(path)}. ${choices.join(', ') || 'No conflicts.'}`);
}
