import { connect, z } from "../src";

async function main() {
	const db = await connect(process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/mongo_type_safe_example");
	try {
		const users = db.collection("users", z.object({
			name: z.string().trim().min(1),
			email: z.string().email(),
			profile: z.object({ city: z.string(), bio: z.string().optional() }),
			views: z.number().int().nonnegative().default(0),
			createdAt: z.date().default(() => new Date())
		}));

		const { insertedId } = await users.insertOne({
			name: "  Marko  ", email: "marko@example.com", profile: { city: "Bar" }
		});
		console.log(await users.findById(insertedId));
		console.log(await users.findMany({ "profile.city": "Bar" }, { limit: 20 }));
		await users.patchById(insertedId, { "profile.city": "Budva" });
		await users.updateOne({ _id: insertedId }, { $inc: { views: 1 } });
		console.log(await users.paginate({ sort: { createdAt: -1 }, limit: 20 }));
		console.log(await users.audit({ filter: { _id: insertedId }, sampleLimit: 5 }));
	} finally {
		await db.close();
	}
}

main().catch(error => {
	console.error(error);
	process.exitCode = 1;
});
