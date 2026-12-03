# Collection audits

[Back to the README](../README.md)

Use `audit()` to check existing documents against the collection's Zod schema.
This is useful before adopting a schema for legacy data or after changing it.
It reads documents through a cursor and does not write to the collection.

```typescript
const report = await users.audit({
	filter: { "profile.city": "Bar" },
	maxDocuments: 10_000,
	sampleLimit: 20,
	issuesPerSample: 5,
	batchSize: 100
});

console.log(report.scanned, report.valid, report.invalid);

for (const sample of report.samples) {
	console.log(sample.id);
	for (const issue of sample.issues) {
		console.log(issue.path.join("."), issue.code, issue.message);
	}
}
```

Call `users.audit()` without options to inspect all documents. The optional
filter uses the same typed nested paths as the other collection methods.

| Option | Default | Allowed values |
| --- | --- | --- |
| `maxDocuments` | All matching documents | Integer from 1 to 2,147,483,647 |
| `sampleLimit` | 20 | Integer from 0 to 1,000; use 0 for counts only |
| `issuesPerSample` | 10 | Integer from 1 to 100 |
| `batchSize` | 100 | Integer from 1 to 10,000 |
| `signal` | None | An `AbortSignal` for cancellation |

The report contains `scanned`, `valid`, `invalid`, and `samples`. Every sample
contains the raw document identifier, issue paths/codes/messages, and an
`issuesTruncated` flag. Full documents are not retained in the report; custom
Zod error messages may still include field values.

`samplesTruncated` means more invalid documents were found than retained samples.
`limitReached` means the configured document limit was reached, even if the
collection happened to contain exactly that many matching documents. Samples
follow cursor order, which is not guaranteed to be stable.

### Cancellation and validation behavior

```typescript
const controller = new AbortController();
const pending = users.audit({ signal: controller.signal, maxDocuments: 100_000 });

// Call controller.abort() when the user cancels the operation.
const report = await pending;
```

- Documents are validated sequentially with `safeParseAsync`, including asynchronous
  refinements. Retained samples and issues are bounded independently of the scan size.
- The cursor is closed on completion, a document limit, cancellation, or an error.
  Cancellation rejects the audit with the signal's reason; it does not return a partial report.
  An in-progress user-supplied asynchronous refinement must finish before cancellation is observed.
- Audits always validate documents and their filter, including with `strict: false`
  on the collection. No projection is accepted because it would hide fields from validation.
- The implicit MongoDB `_id` is excluded from validation if the application schema
  does not declare it, so `.strict()` schemas work. A declared `_id` is validated normally.
  Sample identifiers have type `unknown` because malformed data may violate their declared type.
- A document is valid when the Zod parse succeeds. Coercions, defaults, catches,
  transforms and unknown-property handling follow your schema's rules, but parsed
  values are not saved. Use `.strict()` if unknown stored fields should be reported.
- Schema validation failures are counted. Driver errors or exceptions thrown by
  custom validators reject the audit instead of being counted as invalid documents.
- The report describes encountered documents, not a snapshot of a concurrently
  changing collection. This API does not repair or migrate data.

Public `AuditOptions<T>`, `AuditReport`, `AuditSample` and `AuditIssue` types are
exported for application code.
