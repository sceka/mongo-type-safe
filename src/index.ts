import {
	Collection,
	InsertOneOptions,
	UpdateOptions,
	UpdateFilter,
	OptionalUnlessRequiredId,
	Filter,
	Document,
	FindOptions,
	FindOneAndReplaceOptions,
	ReplaceOptions,
	FindOneAndUpdateOptions,
	AggregateOptions,
	FindOneAndDeleteOptions,
	CountDocumentsOptions,
	EstimatedDocumentCountOptions
} from "mongodb";
import type { AnyZodObject, TypeOf } from "zod";
import { validateFilter, validateOrThrow } from "./util/validate";
import { validateUpdate } from "./validation/update";
import { CreateSafeCollectionOptions, SafeUpdate, TypedFilter } from "./util/types";

export type { FieldPath, PathValue, UpdateFieldPath } from "./types/paths";
export type { TypedFilter, FilterOperators } from "./types/filter";
export type { SafeUpdate } from "./types/update";

export function createSafeCollection<TSchema extends AnyZodObject>(
	collection: Collection<TypeOf<TSchema>>,
	schema: TSchema,
	{ strict = true }: CreateSafeCollectionOptions = {}
) {
	return {
		/**
		 * Inserts a single document into the collection.
		 */
		insertOne(doc: OptionalUnlessRequiredId<TypeOf<TSchema>>, options?: InsertOneOptions) {
			if (strict) validateOrThrow(schema, doc);
			return collection.insertOne(doc, options);
		},

		/**
		 * Inserts multiple documents into the collection.
		 */
		insertMany(docs: OptionalUnlessRequiredId<TypeOf<TSchema>>[]) {
			if (strict) docs.forEach(doc => validateOrThrow(schema, doc));
			return collection.insertMany(docs);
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
		findOne(filter: TypedFilter<TypeOf<TSchema>>, options?: FindOptions<TypeOf<TSchema>>) {
			if (strict) validateFilter(filter, schema);
			return collection.findOne(filter as Filter<TypeOf<TSchema>>, options);
		},

		/**
		 * Finds all documents matching the filter.
		 */
		find(filter: TypedFilter<TypeOf<TSchema>>, options?: FindOptions<TypeOf<TSchema>>) {
			if (strict) validateFilter(filter, schema);
			return collection.find(filter as Filter<TypeOf<TSchema>>, options);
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
			newDocument: TypeOf<TSchema>,
			options?: ReplaceOptions
		) {
			if (strict) {
				validateFilter(filter, schema);
				validateOrThrow(schema, newDocument);
			}
			return collection.replaceOne(filter as Filter<TypeOf<TSchema>>, newDocument, options);
		},

		/**
		 * Finds a single document matching the filter, replaces it with a new document, and returns it.
		 */
		findOneAndReplace(
			filter: TypedFilter<TypeOf<TSchema>>,
			newDocument: TypeOf<TSchema>,
			options?: FindOneAndReplaceOptions
		) {
			if (strict) {
				validateFilter(filter, schema);
				validateOrThrow(schema, newDocument);
			}
			return options
				? collection.findOneAndReplace(filter as Filter<TypeOf<TSchema>>, newDocument, options)
				: collection.findOneAndReplace(filter as Filter<TypeOf<TSchema>>, newDocument);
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
}
