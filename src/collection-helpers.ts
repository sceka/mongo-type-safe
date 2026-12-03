import type {
	DeleteOptions, DeleteResult, Document, FindOptions, InferIdType, UpdateOptions, UpdateResult, WithId
} from "mongodb";
import type { TypedFilter } from "./types/filter";
import type { Patch, SafeUpdate } from "./types/update";
import { idFilter, patchUpdate } from "./validation/write-helpers";

/** The existing validated operations are the only route to the driver. */
interface CollectionOperations<T extends Document> {
	findOne(filter: TypedFilter<T>, options?: FindOptions<T>): Promise<WithId<T> | null>;
	updateOne(filter: TypedFilter<T>, update: SafeUpdate<T>, options?: UpdateOptions): Promise<UpdateResult<T>>;
	deleteOne(filter: TypedFilter<T>, options?: DeleteOptions): Promise<DeleteResult>;
}

export function createCollectionHelpers<T extends Document>(operations: CollectionOperations<T>) {
	return {
		/** Find by an exact identifier; strings are not automatically converted to ObjectId. */
		findById(id: InferIdType<T>, options?: FindOptions<T>) {
			return operations.findOne(idFilter<T>(id), options);
		},

		/** Assign fields to one matching document, using the same validation as updateOne($set). */
		patchOne(filter: TypedFilter<T>, fields: Patch<T>, options?: UpdateOptions) {
			return operations.updateOne(filter, patchUpdate(fields), options);
		},

		/** Assign fields to the document with this exact identifier. */
		patchById(id: InferIdType<T>, fields: Patch<T>, options?: UpdateOptions) {
			return operations.updateOne(idFilter<T>(id), patchUpdate(fields), options);
		},

		/** Delete at most one document by its exact identifier. */
		deleteById(id: InferIdType<T>, options?: DeleteOptions) {
			return operations.deleteOne(idFilter<T>(id), options);
		}
	};
}
