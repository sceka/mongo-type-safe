import type { Collection, Filter, InferIdType, UpdateFilter } from "mongodb";
import type { AnyZodObject, output } from "zod";
import type { TypedFilter } from "../types/filter";
import type {
	VersionKey, VersionedDeleteOptions, VersionedPatch, VersionedUpdate, VersionedUpdateOptions, VersionedWriteResult
} from "../types/versioning";
import { getUpdateFields } from "../validation/update-fields";
import { validateUpdate } from "../validation/update";
import { validateFilter } from "../util/validate";
import { idFilter, patchUpdate } from "../validation/write-helpers";
import { VersionConflictError } from "./conflict";

/** Opt-in compare-and-swap writes. All writers must follow this version protocol. */
export function createVersionedCollection<TSchema extends AnyZodObject, Key extends VersionKey<output<TSchema>>>(
	collection: Collection<output<TSchema>>, schema: TSchema, versionKey: Key
) {
	type T = output<TSchema>;
	const field = getUpdateFields(schema).get(versionKey);
	if (typeof versionKey !== "string" || versionKey.length === 0 || versionKey.startsWith("$") ||
		versionKey.includes(".") || versionKey.includes("\0") ||
		!Object.prototype.hasOwnProperty.call(schema.shape, versionKey) || versionKey === "_id" ||
		!field || !field.numeric || field.optional) {
		throw new Error("Expected a required numeric root field for versioning, other than _id");
	}
	const versionSchema = field.schema;

	function checkVersion(value: number): void {
		if (!Number.isSafeInteger(value) || value < 0) throw new Error("Expected a nonnegative safe integer version");
		const parsed = versionSchema.safeParse(value);
		if (!parsed.success || parsed.data !== value) throw new Error(`Version ${value} does not satisfy the "${versionKey}" schema unchanged`);
	}
	function optionsForWrite(options: VersionedUpdateOptions | VersionedDeleteOptions) {
		if (options === null || typeof options !== "object" || Array.isArray(options)) throw new Error("Expected versioned write options");
		if ("upsert" in options && options.upsert !== undefined && options.upsert !== false) throw new Error("Versioned writes cannot upsert");
		if ("collation" in options) throw new Error("Versioned writes use simple collation; overrides are not supported");
		const w: unknown = options.writeConcern?.w ?? collection.writeConcern?.w;
		if (w === 0 || w === "0") throw new Error("Versioned writes require acknowledged write concern");
		return { ...options, collation: { locale: "simple" } };
	}
	function filterForWrite(id: InferIdType<T>, expectedVersion: number): Filter<T> {
		checkVersion(expectedVersion);
		const filter = { ...idFilter<T>(id), [versionKey]: { $eq: expectedVersion } } as TypedFilter<T>;
		validateFilter(filter, schema);
		return filter as Filter<T>;
	}

	async function updateById(id: InferIdType<T>, expectedVersion: number, update: VersionedUpdate<T, Key>,
		options: VersionedUpdateOptions = {}): Promise<VersionedWriteResult<T>> {
		const writeOptions = optionsForWrite(options);
		const filter = filterForWrite(id, expectedVersion);
		const nextVersion = expectedVersion + 1;
		checkVersion(nextVersion);
		const normalized = validateUpdate(update, schema);
		for (const payload of Object.values(normalized)) {
			if (Object.keys(payload).some(path => path === versionKey || path.startsWith(`${versionKey}.`))) {
				throw new Error(`The version field "${versionKey}" is managed automatically`);
			}
		}
		const versioned = { ...normalized, $inc: { ...normalized.$inc, [versionKey]: 1 } };
		const result = await collection.updateOne(filter, versioned as UpdateFilter<T>, { ...writeOptions, upsert: false });
		if (!result.acknowledged) throw new Error("Versioned write was not acknowledged; its outcome is unknown");
		if (result.matchedCount === 0) throw new VersionConflictError(id, versionKey, expectedVersion);
		return { version: nextVersion, result };
	}

	return {
		/** Atomically assign fields and increment the version if its current value matches. */
		async patchById(id: InferIdType<T>, expectedVersion: number, fields: VersionedPatch<T, Key>, options?: VersionedUpdateOptions) {
			return updateById(id, expectedVersion, patchUpdate<T>(fields) as VersionedUpdate<T, Key>, options);
		},
		/** Apply supported atomic operators, including array updates, and increment the version. */
		updateById,
		/** Delete only if the document still has the version the caller read. */
		async deleteById(id: InferIdType<T>, expectedVersion: number, options: VersionedDeleteOptions = {}) {
			const writeOptions = optionsForWrite(options);
			const filter = filterForWrite(id, expectedVersion);
			const result = await collection.deleteOne(filter, writeOptions);
			if (!result.acknowledged) throw new Error("Versioned delete was not acknowledged; its outcome is unknown");
			if (result.deletedCount === 0) throw new VersionConflictError(id, versionKey, expectedVersion);
			return result;
		}
	};
}
