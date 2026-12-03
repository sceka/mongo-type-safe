import type { AuditOptions } from "../types/audit";
import type { TypedFilter } from "../types/filter";
import { integerOption, validateSignal } from "../validation/options";

export interface NormalizedAuditOptions<T> {
	filter: TypedFilter<T>;
	maxDocuments: number | undefined;
	sampleLimit: number;
	issuesPerSample: number;
	batchSize: number;
	signal: AbortSignal | undefined;
}

/** Validate bounds before opening a cursor or starting any asynchronous work. */
export function normalizeAuditOptions<T>(options: AuditOptions<T>): NormalizedAuditOptions<T> {
	if (options === null || typeof options !== "object" || Array.isArray(options)) {
		throw new Error("Invalid audit options: expected an options object");
	}
	const signal = options.signal;
	validateSignal("audit", signal);
	return {
		filter: options.filter === undefined ? {} : options.filter,
		maxDocuments: options.maxDocuments === undefined ? undefined
			: integerOption("audit", "maxDocuments", options.maxDocuments, 1, 2147483647),
		sampleLimit: integerOption("audit", "sampleLimit", options.sampleLimit === undefined ? 20 : options.sampleLimit, 0, 1000),
		issuesPerSample: integerOption("audit", "issuesPerSample", options.issuesPerSample === undefined ? 10 : options.issuesPerSample, 1, 100),
		batchSize: integerOption("audit", "batchSize", options.batchSize === undefined ? 100 : options.batchSize, 1, 10000),
		signal
	};
}
