import {
	Collection,
	InsertOneOptions,
	BulkWriteOptions,
	UpdateOptions,
	UpdateFilter,
	OptionalUnlessRequiredId,
	Filter,
	Document,
	WithId,
	FindOptions,
	FindOneAndReplaceOptions,
	ReplaceOptions,
	FindOneAndUpdateOptions,
	AggregateOptions,
	FindOneAndDeleteOptions,
	CountDocumentsOptions,
	EstimatedDocumentCountOptions
} from "mongodb";
import type { AnyZodObject, TypeOf, input } from "zod";
import { validateFilter } from "./util/validate";
import { validateUpdate } from "./validation/update";
import { CreateSafeCollectionOptions, SafeUpdate, TypedFilter } from "./util/types";
import { auditCollection } from "./audit/audit";
import type { AuditOptions } from "./types/audit";
import { paginateCollection } from "./pagination/paginate";
import type { PaginationOptions } from "./types/pagination";
import { parseDocument } from "./validation/document";
import { createCollectionHelpers } from "./collection-helpers";
import { createVersionedCollection } from "./concurrency/versioned";
import type { VersionKey } from "./types/versioning";

export type SafeCollection<TSchema extends AnyZodObject> = ReturnType<typeof createSafeCollection<TSchema>>;

export function createSafeCollection<TSchema extends AnyZodObject>(
	collection: Collection<TypeOf<TSchema>>,
	schema: TSchema,
	{ strict = true }: CreateSafeCollectionOptions = {}
) {
	const operations = {
		/** Fetch a page using typed sort fields and a validated continuation token. */
		paginate(options?: PaginationOptions<TypeOf<TSchema>>) {
			return paginateCollection(collection, schema, options);
		},

		/** Inspect existing documents against the schema without writing to the collection. */
		audit(options?: AuditOptions<TypeOf<TSchema>>) {
			return auditCollection(collection, schema, options);
		},

		/**
		 * Inserts a single document into the collection.
		 */
		insertOne(doc: OptionalUnlessRequiredId<input<TSchema>>, options?: InsertOneOptions) {
			const parsed = (strict ? parseDocument(schema, doc) : doc) as OptionalUnlessRequiredId<TypeOf<TSchema>>;
			return collection.insertOne(parsed, options);
		},

		/**
		 * Inserts multiple documents into the collection.
		 */
		insertMany(docs: readonly OptionalUnlessRequiredId<input<TSchema>>[], options?: BulkWriteOptions) {
			const parsed = (strict ? docs.map(doc => parseDocument(schema, doc)) : docs) as
				readonly OptionalUnlessRequiredId<TypeOf<TSchema>>[];
			return collection.insertMany(parsed, options);
		},

		/**
		 * Updates a single document matching the filter.
		 */
		updateOne(
			filter: TypedFilter<TypeOf<TSchema>>,
			update: SafeUpdate<TypeOf<TSchema>>,
			options?: UpdateOptions
		) {
			if (strict) validateFilter(filter, schema);
			const validated = (strict ? validateUpdate(update, schema) : update) as UpdateFilter<TypeOf<TSchema>>;
			return collection.updateOne(filter as Filter<TypeOf<TSchema>>, validated, options);
		},

		/**
		 * Updates a single document matching the filter and returns it (before or after update).
		 */
		findOneAndUpdate(
			filter: TypedFilter<TypeOf<TSchema>>,
			update: SafeUpdate<TypeOf<TSchema>>,
			options?: FindOneAndUpdateOptions
		) {
			if (strict) validateFilter(filter, schema);
			const validated = (strict ? validateUpdate(update, schema) : update) as UpdateFilter<TypeOf<TSchema>>;
			return options
				? collection.findOneAndUpdate(filter as Filter<TypeOf<TSchema>>, validated, options)
				: collection.findOneAndUpdate(filter as Filter<TypeOf<TSchema>>, validated);
		},

		/**
		 * Updates multiple documents matching the filter.
		 */
		updateMany(
			filter: TypedFilter<TypeOf<TSchema>>,
			update: SafeUpdate<TypeOf<TSchema>>,
			options?: UpdateOptions
		) {
			if (strict) validateFilter(filter, schema);
			const validated = (strict ? validateUpdate(update, schema) : update) as UpdateFilter<TypeOf<TSchema>>;
			return collection.updateMany(filter as Filter<TypeOf<TSchema>>, validated, options);
		},

		/**
		 * Finds a single document matching the filter.
		 */
		findOne(filter: TypedFilter<TypeOf<TSchema>> = {}, options?: FindOptions<TypeOf<TSchema>>) {
			if (strict) validateFilter(filter, schema);
			return collection.findOne<WithId<TypeOf<TSchema>>>(filter as Filter<TypeOf<TSchema>>, options);
		},

		/**
		 * Finds all documents matching the filter.
		 */
		find(filter: TypedFilter<TypeOf<TSchema>> = {}, options?: FindOptions<TypeOf<TSchema>>) {
			if (strict) validateFilter(filter, schema);
			return collection.find(filter as Filter<TypeOf<TSchema>>, options);
		},

		/** Fetch matching documents as an array; use find() for a cursor or paginate() for bounded pages. */
		findMany(filter: TypedFilter<TypeOf<TSchema>> = {}, options?: FindOptions<TypeOf<TSchema>>) {
			if (strict) validateFilter(filter, schema);
			return collection.find(filter as Filter<TypeOf<TSchema>>, options).toArray();
		},

		/**
		 * Deletes a single document matching the filter.
		 */
		deleteOne(filter: TypedFilter<TypeOf<TSchema>>, options?: FindOptions<TypeOf<TSchema>>) {
			if (strict) validateFilter(filter, schema);
			return collection.deleteOne(filter as Filter<TypeOf<TSchema>>, options);
		},

		/**
		 * Deletes multiple documents matching the filter.
		 */
		deleteMany(filter: TypedFilter<TypeOf<TSchema>>, options?: FindOptions<TypeOf<TSchema>>) {
			if (strict) validateFilter(filter, schema);
			return collection.deleteMany(filter as Filter<TypeOf<TSchema>>, options);
		},

		/**
		 * Deletes a single document matching the filter and returns it.
		 */
		findOneAndDelete(filter: TypedFilter<TypeOf<TSchema>>, options?: FindOneAndDeleteOptions) {
			if (strict) validateFilter(filter, schema);
			return options
				? collection.findOneAndDelete(filter as Filter<TypeOf<TSchema>>, options)
				: collection.findOneAndDelete(filter as Filter<TypeOf<TSchema>>);
		},

		/**
		 * Replaces a single document matching the filter with a new document.
		 */
		replaceOne(
			filter: TypedFilter<TypeOf<TSchema>>,
			newDocument: input<TSchema>,
			options?: ReplaceOptions
		) {
			if (strict) validateFilter(filter, schema);
			const parsed = (strict ? parseDocument(schema, newDocument) : newDocument) as TypeOf<TSchema>;
			return collection.replaceOne(filter as Filter<TypeOf<TSchema>>, parsed, options);
		},

		/**
		 * Finds a single document matching the filter, replaces it with a new document, and returns it.
		 */
		findOneAndReplace(
			filter: TypedFilter<TypeOf<TSchema>>,
			newDocument: input<TSchema>,
			options?: FindOneAndReplaceOptions
		) {
			if (strict) validateFilter(filter, schema);
			const parsed = (strict ? parseDocument(schema, newDocument) : newDocument) as TypeOf<TSchema>;
			return options
				? collection.findOneAndReplace(filter as Filter<TypeOf<TSchema>>, parsed, options)
				: collection.findOneAndReplace(filter as Filter<TypeOf<TSchema>>, parsed);
		},

		/**
		 * Runs an aggregation pipeline on the collection.
		 * @template TResult The expected result type of the aggregation.
		 */
		aggregate<TResult extends Document = TypeOf<TSchema> & Document>(
			pipeline: object[],
			options?: AggregateOptions
		) {
			return collection.aggregate<TResult>(pipeline, options);
		},

		/**
		 * Counts the number of documents matching the filter.
		 */
		countDocuments(filter?: TypedFilter<TypeOf<TSchema>>, options?: CountDocumentsOptions) {
			if (filter && strict) validateFilter(filter, schema);
			return collection.countDocuments(filter as Filter<TypeOf<TSchema>> | undefined, options);
		},

		/**
		 * Returns the estimated number of documents in the collection.
		 */
		estimatedDocumentCount(options?: EstimatedDocumentCountOptions) {
			return collection.estimatedDocumentCount(options);
		},

		/**
		 * Returns an array of distinct values for the given field across a single collection.
		 */
		distinct<Key extends keyof TypeOf<TSchema>>(
			key: Key,
			filter?: TypedFilter<TypeOf<TSchema>>
		) {
			if (filter && strict) validateFilter(filter, schema);

			if (!(key in schema.shape)) {
				throw new Error(`Invalid field: ${String(key)}`);
			}

			return filter
				? collection.distinct(key as string, filter as Filter<TypeOf<TSchema>>)
				: collection.distinct(key as string);
		}
	};
	return {
		...operations,
		...createCollectionHelpers<TypeOf<TSchema>>(operations),
		/** Opt in to conditional writes using a required numeric root field. */
		versioned<Key extends VersionKey<TypeOf<TSchema>>>(versionKey: Key) {
			return createVersionedCollection(collection, schema, versionKey);
		}
	};
}
