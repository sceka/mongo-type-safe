import { MongoClient } from "mongodb";
import type { Db } from "mongodb";
import type { AnyZodObject, output } from "zod";
import { createSafeCollection } from "./collection";
import type { SafeCollection } from "./collection";
import type { CreateSafeCollectionOptions } from "./util/types";
import type { ConnectOptions, SafeConnection, SafeDatabase, SafeDatabaseOptions } from "./types/database";

function validateOptions(options: SafeDatabaseOptions): void {
	if (options === null || typeof options !== "object" || Array.isArray(options)) {
		throw new Error("Invalid database options: expected an options object");
	}
	if (options.strict !== undefined && typeof options.strict !== "boolean") {
		throw new Error('Invalid database option "strict": expected a boolean');
	}
}

/** Add schema inference to an existing Db without taking ownership of its client. */
export function createSafeDb(raw: Db, options: SafeDatabaseOptions = {}): SafeDatabase {
	validateOptions(options);
	const defaultStrict = options.strict ?? true;
	return {
		raw,
		collection<TSchema extends AnyZodObject>(name: string, schema: TSchema,
			collectionOptions: CreateSafeCollectionOptions = {}): SafeCollection<TSchema> {
			validateOptions(collectionOptions);
			return createSafeCollection(raw.collection<output<TSchema>>(name), schema, {
				strict: collectionOptions.strict ?? defaultStrict
			});
		}
	};
}

/** Connect once, infer collection types from schemas, and expose one shutdown method. */
export async function connect(uri: string, options: ConnectOptions = {}): Promise<SafeConnection> {
	validateOptions(options);
	if (options.databaseName !== undefined &&
		(typeof options.databaseName !== "string" || options.databaseName.length === 0)) {
		throw new Error('Invalid database option "databaseName": expected a nonempty string');
	}
	if (options.clientOptions !== undefined && (options.clientOptions === null ||
		typeof options.clientOptions !== "object" || Array.isArray(options.clientOptions))) {
		throw new Error('Invalid database option "clientOptions": expected an options object');
	}
	const client = new MongoClient(uri, options.clientOptions);
	try {
		const database = createSafeDb(client.db(options.databaseName), options);
		await client.connect();
		return { ...database, client, close: () => client.close() };
	} catch (error) {
		try { await client.close(); } catch { /* Preserve the original connection error. */ }
		throw error;
	}
}
