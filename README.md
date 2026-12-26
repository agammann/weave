# Weave

Weave reconciles linked records from a common backup and two independently edited copies. It previews conflicts, records your choices and checks that the combined records still have valid links. It runs locally with Node.js 24 and uses built-in modules.

**[Resolve the competing titles](https://project-demos.alx21.chatgpt.site/weave/)** · [Demo source](https://github.com/agammann/weave/blob/main/docs/try-it.html)

Two people renamed [the same note](examples/base.json). Which title survives, [Left edit](examples/left.json) or [Right edit](examples/right.json)?

**Neither wins automatically.** The preview returns `"result": null` until you resolve the conflict. The [example decision](examples/decisions.json) keeps `Left edit` and records the choice.

## Try the synthetic example

Run these commands from this directory. Choose unused filenames for the template and output.

```sh
node --test
node cli.mjs examples/base.json examples/left.json examples/right.json
```

The preview exits 1 because both copies changed `note-1`. Weave leaves the conflict unresolved and prints `"result": null`.

### Start a decisions file

Run the preview again with `--starter` to save a decision template.

```sh
node cli.mjs --starter starter.json examples/base.json examples/left.json examples/right.json
```

This preview also exits 1. Open `starter.json`. Under `note-1`, change `"choice": null` to `"choice": "left"` and save the file. Each conflict needs a choice of `"base"`, `"left"` or `"right"`. A remaining `null` prevents the merge.

```sh
node cli.mjs examples/base.json examples/left.json examples/right.json starter.json chosen.json
```

Open `chosen.json`. The `backup` contains the title `Left edit`, and `decisionLog` records the `left` choice for `note-1`. You can reproduce the same result with the [bundled decision](examples/decisions.json).

```sh
node cli.mjs examples/base.json examples/left.json examples/right.json examples/decisions.json output.json
```

Both synthetic formats, `notes-v1` and `tasks-v1`, require the branch exports to name the same base revision and schema. The result uses the `merged-preview` placeholder revision. Preserve your original inputs and assign unique revision identities in any workflow built around these formats.

## Reconcile Compass v1 exports

The Compass adapter was verified by restoring a merged backup into a disposable local copy of [Compass 1.1.8](https://github.com/agammann/compass-webmcp/releases/tag/v1.1.8) and re-exporting its records. That round trip preserved the selected note, an independent task completion, a relation and the active Context Pack. Other Compass versions need their own round-trip check.

1. Keep copies of the original exports. Use `--attest-common-base` only when you know that both branch exports descend from the exact base. Compass v1 exports carry no ancestry information.
2. Preview the actual three files. Generate a starter and edit only the `choice` for each conflict, such as `items/item-id` or `settings`. Use `{}` for a conflict-free merge.
3. Write the merged backup to a new path and retain the printed decision log. The output uses the base export timestamp as provenance metadata.
4. Inspect the output, then import it into a disposable local Compass workspace. Compass replaces the destination workspace and switches WebMCP off. Re-export and check the retained records and links before using the result elsewhere.

```sh
node compass-cli.mjs --attest-common-base base.json left.json right.json
node compass-cli.mjs --attest-common-base base.json left.json right.json decisions.json merged.json
```

To generate a Compass template, put `--starter starter.json` immediately after `--attest-common-base` in the preview command. Both CLIs preserve existing files and print the usual JSON preview.

The adapter accepts a conservative subset of Compass v1 exports. It checks record shapes, IDs, references, active pack consistency and the size limit. Exports with unknown fields or unsupported versions require separate review. Keep real workspace backups separate from the disposable test workspace.

Export large integers such as nanosecond timestamps as JSON strings in Compass item metadata. Weave rejects numeric integers outside the range −9007199254740991 to 9007199254740991 because distinct values can round to the same number and hide a conflict.

## Decisions and output

Both commands save a `fingerprint` beside each `choice`. Leave it intact. It covers the conflict key, kind, all three values (including deletions), and each input’s schema and revision or Compass version and export timestamp. If any of these change, Weave exits 2 before writing output. Generate a fresh starter and review the conflict again. Unrelated records with the same revision identifiers are outside this check.

Legacy files such as `{"note-1":"left"}` still work with a warning on stderr. They check only the conflict key and can select different content under the same ID. Use `--starter` for saved decisions.

Weave chooses whole records. When both copies changed the same record, selecting one version can discard changes made to the other. A combined set of individually valid records can still break a link or create a cycle. Review unresolved conflicts and invalid combinations, and repair the inputs where needed. A saved decision key must still match a conflict in the current preview.

Both commands require UTF-8 JSON with an optional leading byte-order mark. Invalid UTF-8 in a backup or decisions file stops the command before it writes a starter or output file.

Exit 0 means the merge completed. With only the three inputs it prints a preview. Supplying decisions and a new output path writes the backup. Exit 1 means unresolved conflicts or invalid combined records. Exit 2 means invalid arguments or inputs, an outdated decision, or a file error. Both CLIs create output exclusively and preserve existing files. The Compass output is a Compass backup file, with its decision log printed separately.
