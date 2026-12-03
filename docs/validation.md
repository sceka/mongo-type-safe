# Validation and document inputs

[Back to the README](../README.md)

Runtime validation is enabled by default. Database-level defaults can be
overridden for individual collections:

```typescript
const db = await connect(uri, { strict: true });
const users = db.collection("users", userSchema);
const unchecked = db.collection("legacy", userSchema, { strict: false });
```

## Full documents

`insertOne`, `insertMany`, `replaceOne` and `findOneAndReplace` accept the schema's
input type. Defaulted fields can be omitted, and transforms are applied before
writing. Reads are typed as the stored output.

```typescript
const users = db.collection("users", z.object({
	name: z.string().trim(),
	views: z.number().default(0)
}));

const { insertedId } = await users.insertOne({ name: "  Marko  " });
const user = await users.findOne({ _id: insertedId });
// Stored: name === "Marko", views === 0.
```

Validated writes send parsed copies. Use the returned `insertedId` instead of
depending on the driver adding `_id` to the input object. `insertMany` validates
every input before invoking the driver and forwards options such as `ordered`
and `session`.

An implicit `_id` is preserved outside the application schema, including with a
strict Zod object. A declared `_id` is validated and transformed by its schema.
Other unknown properties follow Zod's strip/strict/passthrough policy.

## Filters, updates and reads

Filters use stored output types and are validated without rewriting the query.
Update assignments are parsed per field. For filter/update fields, use schemas
that also accept their stored values: a transform that accepts only strings
cannot validate its numeric output as a query operand. See
[filters and updates](./queries.md) for supported operators and path rules.

CRUD validation is synchronous. `audit()` and `paginate()` also support async
refinements in the parts of the schema they validate. User validator exceptions
propagate instead of being reported as successful operations.

Normal reads return driver documents with inferred types; they do not validate
every document against the complete schema. Use [audit](./auditing.md) when
existing data may not match the schema.

## Disabling runtime validation

With `strict: false`, CRUD operations forward the original values. Defaults,
transforms and unknown-field stripping are skipped. Supply already normalized
stored documents in this mode, even though the write signatures still accept
schema inputs. TypeScript checking remains enabled.

Audits always validate. Pagination always checks its options, filter, tokens and
sort values because continuation depends on those checks.
