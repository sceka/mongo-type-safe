import { ObjectId } from "mongodb";
import { connect, z, type VersionedPatch, type VersionedUpdate } from "../src";

async function checkVersioning() {
	const db = await connect("mongodb://localhost:27017/example");
	const schema = z.object({
		name: z.string(), version: z.number().int().nonnegative().default(0),
		revision: z.number(), optional: z.number().optional(), nullable: z.number().nullable(),
		tags: z.array(z.string()), profile: z.object({ city: z.string() })
	});
	const users = db.collection("users", schema);
	const guarded = users.versioned("version");
	const id = new ObjectId();
	const saved = await guarded.patchById(id, 0, { name: "Marko", "profile.city": "Budva" });
	const nextVersion: number = saved.version;
	const matchedCount: number = saved.result.matchedCount;
	await guarded.updateById(id, nextVersion, { $addToSet: { tags: "ts" }, $inc: { revision: 1 } }, { upsert: false });
	await guarded.deleteById(id, nextVersion + 1);
	users.versioned("revision");
	// @ts-expect-error Only numeric root fields can be version keys.
	users.versioned("name");
	// @ts-expect-error Optional counters cannot track every document version.
	users.versioned("optional");
	// @ts-expect-error Nullable counters cannot track every document version.
	users.versioned("nullable");
	// @ts-expect-error Unknown version fields are rejected.
	users.versioned("missing");
	// @ts-expect-error Nested counters are not supported.
	users.versioned("profile.city");
	// @ts-expect-error IDs remain inferred.
	guarded.patchById("id", 0, { name: "A" });
	// @ts-expect-error Expected versions must be numeric.
	guarded.patchById(id, "0", { name: "A" });
	// @ts-expect-error The managed counter cannot be patched manually.
	guarded.patchById(id, 0, { version: 3 });
	// @ts-expect-error Managed counters cannot be incremented manually.
	guarded.updateById(id, 0, { $inc: { version: 2 } });
	// @ts-expect-error Managed counters cannot be assigned by another operator.
	guarded.updateById(id, 0, { $setOnInsert: { version: 2 } });
	// @ts-expect-error Native update checking still applies.
	guarded.updateById(id, 0, { $push: { tags: 2 } });
	// @ts-expect-error Conditional writes never upsert.
	guarded.patchById(id, 0, { name: "A" }, { upsert: true });
	// @ts-expect-error Collation cannot weaken ID comparisons.
	guarded.deleteById(id, 0, { collation: { locale: "en" } });
	const patch: VersionedPatch<z.output<typeof schema>, "version"> = { name: "A" };
	const update: VersionedUpdate<z.output<typeof schema>, "version"> = { $inc: { revision: 1 } };
	// @ts-expect-error Variables that include a managed field are also rejected.
	const badPatch: typeof patch = { version: 1 };
	const custom = db.collection("custom", z.object({ _id: z.string(), revision: z.number(), name: z.string() }));
	await custom.versioned("revision").patchById("custom", 0, { name: "A" });
	// @ts-expect-error _id must never become a managed version field.
	db.collection("numeric_ids", z.object({ _id: z.number() })).versioned("_id");
	await db.close();
}
