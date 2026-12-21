import { isDeepStrictEqual } from 'node:util';
import { checkCurrentDecisions, decisionFor, validateDecisions } from './merge-inputs.mjs';

// Research format, deliberately not presented as a real app export.
export function validate(doc) {
  const errors = [];
  if (!doc || typeof doc !== 'object' || !['notes-v1', 'tasks-v1'].includes(doc.schema) || typeof doc.revision !== 'string' || !doc.revision || !Array.isArray(doc.records)) return ['Invalid envelope'];
  if (doc.baseRevision !== undefined && (typeof doc.baseRevision !== 'string' || !doc.baseRevision)) errors.push('Invalid baseRevision');
  const ids = new Set();
  for (const r of doc.records) {
    if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !r.id || typeof r.title !== 'string' || !(r.parentId === null || typeof r.parentId === 'string') || !Number.isSafeInteger(r.order)) { errors.push('Invalid record'); continue; }
    if (ids.has(r.id)) errors.push(`Duplicate ID: ${r.id}`);
    ids.add(r.id);
  }
  // Parent lookup uses the first occurrence, even for malformed inputs.
  const byId = new Map();
  for (const r of doc.records) {
    if (!r) continue;
    if (!byId.has(r.id)) byId.set(r.id, r);
    if (r.parentId != null && !ids.has(r.parentId)) errors.push(`Missing parent: ${r.id} -> ${r.parentId}`);
  }
  const uniqueIds = byId.size === doc.records.length;
  const reachesCycle = new Map();
  for (const r of doc.records) {
    const path = new Set();
    let current = r;
    while (current?.parentId != null && !path.has(current.id) && !reachesCycle.has(current.id)) {
      path.add(current.id);
      current = byId.get(current.parentId);
    }
    const cyclic = current?.parentId != null && (path.has(current.id) || reachesCycle.get(current.id));
    if (cyclic) errors.push(`Parent cycle: ${r.id}`);
    if (uniqueIds) for (const id of path) reachesCycle.set(id, cyclic);
  }
  return errors;
}

export function preview(base, left, right, decisions = {}) {
  for (const [name, doc] of Object.entries({base, left, right})) {
    const errors = validate(doc); if (errors.length) throw new Error(`${name}: ${errors.join('; ')}`);
  }
  if (left.schema !== base.schema || right.schema !== base.schema || left.baseRevision !== base.revision || right.baseRevision !== base.revision) throw new Error('Schemas or explicit common ancestry do not match');
  validateDecisions(decisions);
  const maps = [base, left, right].map(d => new Map(d.records.map(r => [r.id, r])));
  const ids = [...new Set(maps.flatMap(m => [...m.keys()]))].sort();
  const records = [], conflicts = [], unresolved = [], log = [];
  for (const id of ids) {
    const [b,l,r] = maps.map(m => m.get(id)); let value;
    if (isDeepStrictEqual(l,r)) value = l;
    else if (isDeepStrictEqual(l,b)) value = r;
    else if (isDeepStrictEqual(r,b)) value = l;
    else {
      const kind = b && (!l || !r) ? 'update-vs-delete' : !b ? 'concurrent-add' : (l.order !== r.order && isDeepStrictEqual({...l, order: 0}, {...r, order: 0}) ? 'reorder' : 'concurrent-update');
      const conflict = {id, kind, base: b ?? null, left: l ?? null, right: r ?? null};
      conflicts.push(conflict);
      const choice = decisionFor(decisions, conflict, [base, left, right]);
      if (choice === undefined) { unresolved.push(id); continue; }
      value = {base:b,left:l,right:r}[choice]; log.push({id, kind, choice});
    }
    if (value !== undefined) records.push(structuredClone(value));
  }
  checkCurrentDecisions(decisions, conflicts.map(conflict => conflict.id));
  const result = {schema: base.schema, revision: 'merged-preview', baseRevision: base.revision, records};
  const errors = unresolved.length ? [] : validate(result);
  return {conflicts, unresolved, errors, log, result: unresolved.length || errors.length ? null : result};
}
