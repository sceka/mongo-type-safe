import type { Abortable, Collection, Filter, FindOptions } from "mongodb";
import type { AnyZodObject, TypeOf } from "zod";
import type { AuditOptions, AuditReport } from "../types/audit";
import { validateFilterAsync } from "../util/validate";
import { normalizeAuditOptions } from "./options";

/** Read and validate one document at a time, retaining only bounded error samples. */
export async function auditCollection<TSchema extends AnyZodObject>(
	collection: Collection<TypeOf<TSchema>>,
	schema: TSchema,
	options: AuditOptions<TypeOf<TSchema>> = {}
): Promise<AuditReport> {
	const { filter, maxDocuments, sampleLimit, issuesPerSample, batchSize, signal } = normalizeAuditOptions(options);
	signal?.throwIfAborted();
	await validateFilterAsync(filter, schema);
	signal?.throwIfAborted();

	const findOptions: FindOptions<TypeOf<TSchema>> & Abortable = { batchSize };
	if (maxDocuments !== undefined) findOptions.limit = maxDocuments;
	if (signal !== undefined) findOptions.signal = signal;
	const cursor = collection.find(filter as Filter<TypeOf<TSchema>>, findOptions);
	const declaresId = Object.prototype.hasOwnProperty.call(schema.shape, "_id");
	const report: AuditReport = {
		scanned: 0, valid: 0, invalid: 0, samples: [], samplesTruncated: false, limitReached: false
	};
	let failed = false;

	try {
		while (maxDocuments === undefined || report.scanned < maxDocuments) {
			signal?.throwIfAborted();
			const document = await cursor.next();
			signal?.throwIfAborted();
			if (document === null) break;

			// MongoDB supplies _id even when the application schema does not declare it.
			const { _id, ...fields } = document;
			const parsed = await schema.safeParseAsync(declaresId ? document : fields);
			signal?.throwIfAborted();
			report.scanned++;
			if (parsed.success) {
				report.valid++;
				continue;
			}
			report.invalid++;
			if (report.samples.length < sampleLimit) {
				report.samples.push({
					id: _id,
					issues: parsed.error.issues.slice(0, issuesPerSample).map(issue => ({
						code: issue.code, path: [...issue.path], message: issue.message
					})),
					issuesTruncated: parsed.error.issues.length > issuesPerSample
				});
			}
		}
		report.samplesTruncated = report.invalid > report.samples.length;
		report.limitReached = maxDocuments !== undefined && report.scanned === maxDocuments;
		return report;
	} catch (error) {
		failed = true;
		throw error;
	} finally {
		try {
			await cursor.close();
		} catch (error) {
			// Preserve the original read/validation/abort error when cleanup also fails.
			if (!failed) throw error;
		}
	}
}
