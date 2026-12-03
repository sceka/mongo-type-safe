import type { Db, MongoClient, MongoClientOptions } from "mongodb";
import type { AnyZodObject } from "zod";
import type { SafeCollection } from "../collection";
import type { CreateSafeCollectionOptions } from "../util/types";

export interface SafeDatabaseOptions {
	strict?: boolean;
}

export interface ConnectOptions extends SafeDatabaseOptions {
	/** Overrides the database name in the connection URI. */
	databaseName?: string;
	clientOptions?: MongoClientOptions;
}

export interface SafeDatabase {
	/** The existing driver Db, for indexes and other operations outside the wrapper. */
	readonly raw: Db;
	collection<TSchema extends AnyZodObject>(name: string, schema: TSchema,
		options?: CreateSafeCollectionOptions): SafeCollection<TSchema>;
}

/** Owns the client created by connect(); close it at application shutdown. */
export interface SafeConnection extends SafeDatabase {
	readonly client: MongoClient;
	close(): Promise<void>;
}
