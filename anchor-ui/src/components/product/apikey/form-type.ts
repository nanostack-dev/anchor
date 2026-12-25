import { zProductApiKeyCreateRequest } from "@/client";
import { z } from "zod";

const createApiKeyRequestSchema = zProductApiKeyCreateRequest;

export const basicInfo = createApiKeyRequestSchema
	.pick({
		name: true,
		description: true,
		mutable: true,
	})
	.extend({
		name: z
			.string()
			.min(2, "API key name must be at least 2 characters")
			.max(100, "API key name must be less than 100 characters"),
		description: z
			.string()
			.max(500, "Description must be less than 500 characters")
			.optional(),
		mutable: z.boolean(),
	});
