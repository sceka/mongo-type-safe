import type { ZodIssue } from "zod";
import { allowedOperators } from "../types/filter";
import type { AllowedFilterOperator } from "../types/filter";

export { createFilterSchema } from "../validation/filter-schema";

export function formatZodErrors(issues: ZodIssue[]): string {
	return issues
		.map(issue => `Error at field - ${issue.path.join(".")}: ${issue.message}`)
		.join("\n");
}

export function isAllowedOperator(key: string): key is AllowedFilterOperator {
	return allowedOperators.includes(key as AllowedFilterOperator);
}
