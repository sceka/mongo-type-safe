import type { DeleteOptions, Document, UpdateOptions, UpdateResult } from "mongodb";
import type { Patch, SafeUpdate } from "./update";

/** Required numeric root fields; _id and invalid MongoDB field names are excluded. */
export type VersionKey<T> = {
	[Key in Extract<keyof T, string>]-?: Key extends "_id" | "" | `$${string}` | `${string}.${string}` | `${string}\0${string}`
		? never : 0 extends 1 & T[Key] ? never : [T[Key]] extends [never] ? never
		: [T[Key]] extends [number] ? Key : never;
}[Extract<keyof T, string>];

export type VersionedPatch<T, Key extends VersionKey<T>> = Omit<Patch<T>, Key> & { [Field in Key]?: never };
export type VersionedUpdate<T, Key extends VersionKey<T>> = {
	[Operator in keyof SafeUpdate<T>]?: Omit<NonNullable<SafeUpdate<T>[Operator]>, Key> & { [Field in Key]?: never };
};

/** Upserts are disabled and comparisons always use simple collation. */
export type VersionedUpdateOptions = Omit<UpdateOptions, "upsert" | "collation"> & { upsert?: false };
export type VersionedDeleteOptions = Omit<DeleteOptions, "collation">;

export interface VersionedWriteResult<T extends Document> {
	/** The version to use for the next conditional write. */
	version: number;
	result: UpdateResult<T>;
}
