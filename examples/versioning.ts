import { connect, VersionConflictError, z } from "../src";

async function main() {
	const db = await connect(process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/mongo_type_safe_versioning_example");
	try {
		const articles = db.collection("articles", z.object({
			title: z.string().trim().min(1),
			version: z.number().int().nonnegative().default(0)
		}));
		const guarded = articles.versioned("version");
		const { insertedId } = await articles.insertOne({ title: "Draft" });
		const firstEditor = (await articles.findById(insertedId))!;
		const secondEditor = (await articles.findById(insertedId))!;
		const saved = await guarded.patchById(firstEditor._id, firstEditor.version, { title: "First edit" });
		console.log("First editor saved version", saved.version);
		try {
			await guarded.patchById(secondEditor._id, secondEditor.version, { title: "Stale edit" });
		} catch (error) {
			if (!(error instanceof VersionConflictError)) throw error;
			console.log("Second editor must reload or merge:", error.code);
		}
		console.log("First edit remains:", await articles.findById(insertedId));
	} finally {
		await db.close();
	}
}

main().catch(error => {
	console.error(error);
	process.exitCode = 1;
});
