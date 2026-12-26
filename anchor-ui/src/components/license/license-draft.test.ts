import {
	type LicenseFieldResponse,
	LicenseFieldType,
	type LicenseTemplateValues,
} from "@/client";
import { describe, expect, it } from "vitest";
import {
	type LicenseDraft,
	describeLicenseField,
	describeRefusedFields,
	parseLicenseNumber,
	toAdjustRequest,
	toUndoRequest,
} from "./license-draft";
import {
	formatLicenseValue,
	licenseFieldLabel,
	licenseFieldLabels,
} from "./license-field-label";
import {
	fitTrackScale,
	measureHeadroom,
	snapToTrack,
	trackPeak,
	trackScaleFits,
} from "./license-headroom";

const field = (
	name: string,
	type = LicenseFieldType.LIMIT,
	rules: LicenseFieldResponse["rules"] = { min: 1, max: 10_000 },
): LicenseFieldResponse => ({
	id: `lfld_${name}`,
	name,
	type,
	rules,
	created_at: "2026-08-16T10:30:00Z",
	updated_at: "2026-08-16T10:30:00Z",
});

const tierValues: LicenseTemplateValues = { max_flows: 2000, sso: false };

const describeFlows = (
	draft: LicenseDraft,
	held = 5000,
	adjustedFields = ["max_flows"],
) =>
	describeLicenseField({
		field: field("max_flows"),
		label: "Flows",
		values: { max_flows: held },
		adjustedFields,
		tierValues,
		draft,
	});

describe("license numbers", () => {
	it.each([
		["5000", 5000],
		["5,000", 5000],
		["1 250 000", 1_250_000],
		["0.5", 0.5],
		["-3", -3],
	])("reads %s", (text, expected) => {
		expect(parseLicenseNumber(text)).toBe(expected);
	});

	it.each(["", "1,5", "0,125", "12,00", "1e5", "ten", "Infinity"])(
		"refuses %j",
		(text) => {
			expect(parseLicenseNumber(text)).toBeUndefined();
		},
	);
});

describe("license drafts", () => {
	it("is not a change when the held value is typed again", () => {
		expect(
			describeFlows({ max_flows: { kind: "set", value: "5,000" } }).pending,
		).toBeNull();
	});

	it("explains the range of a number outside it", () => {
		expect(
			describeFlows({ max_flows: { kind: "set", value: "0" } }).error,
		).toBe("Enter a number from 1 to 10,000.");
		expect(describeFlows({ max_flows: { kind: "set", value: "" } }).error).toBe(
			"Enter a number from 1 to 10,000.",
		);
	});

	it("keeps a field set at the tier's value custom until it is reset", () => {
		expect(describeFlows({}, 2000).willBeCustom).toBe(true);
		expect(
			describeFlows({ max_flows: { kind: "reset" } }, 2000).willBeCustom,
		).toBe(false);
	});

	it("sends only what changed, with resets named apart from values", () => {
		const sso = describeLicenseField({
			field: field("sso", LicenseFieldType.BOOLEAN, {}),
			label: "SSO",
			values: { sso: false },
			adjustedFields: [],
			tierValues,
			draft: { sso: { kind: "set", value: true } },
		});
		const flows = describeFlows({ max_flows: { kind: "reset" } });
		expect(toAdjustRequest([sso])).toEqual({ values: { sso: true } });
		expect(toAdjustRequest([sso, flows])).toEqual({
			values: { sso: true },
			reset_fields: ["max_flows"],
		});
		expect(toUndoRequest([sso, flows], ["max_flows"])).toEqual({
			values: { max_flows: 5000 },
			reset_fields: ["sso"],
		});
	});

	it("words a refused pattern without the API's field name", () => {
		const url = field("webhook_url", LicenseFieldType.STRING, {
			pattern: "^https://",
		});
		expect(
			describeRefusedFields(
				[url],
				[
					{
						code: "LICENSE_VALUE_INVALID",
						message: "The value set for the license field webhook_url …",
						field: "webhook_url",
						metadata: { rule: "pattern" },
					},
				],
			),
		).toEqual({
			webhook_url: "This doesn’t match the format the field accepts: ^https://",
		});
	});

	it("offers no undo for a reset that moved no value", () => {
		const flows = describeFlows({ max_flows: { kind: "reset" } }, 2000);
		expect(toUndoRequest([flows], ["max_flows"])).toBeNull();
	});
});

describe("license labels", () => {
	it.each([
		["max_flows", "Flows"],
		["run_history_retention_days", "Run history retention"],
		["mcp_code_mode", "MCP code mode"],
		["sso", "SSO"],
		["max", "Max"],
		["days", "Days"],
	])("names %s", (name, expected) => {
		expect(licenseFieldLabel(name)).toBe(expected);
	});

	it("tells apart two fields that shorten to the same label", () => {
		const labels = licenseFieldLabels(["flows", "max_flows"]);
		expect(labels.get("flows")).toBe("Flows");
		expect(labels.get("max_flows")).toBe("Max flows");
	});

	it("formats a value with its unit", () => {
		expect(formatLicenseValue("retention_days", 365)).toBe("365 days");
		expect(formatLicenseValue("ratio", 0.125)).toBe("0.125");
		expect(formatLicenseValue("sso", true)).toBe("On");
	});
});

describe("headroom", () => {
	it.each([
		[undefined, 10, "unreported", "No usage reported"],
		[5, 10, "room", "5 used, 5 left"],
		[9, 10, "near", "9 used, 1 left"],
		[10, 10, "full", "10 used, none left"],
		[12, 10, "over", "12 used, 2 over"],
		[0, 0, "full", "0 used, none left"],
	])("measures %s of %s", (usage, limit, level, summary) => {
		expect(measureHeadroom(usage, limit)).toMatchObject({ level, summary });
	});

	it("always fits the scale it picks, for every size of limit", () => {
		for (const peak of [0, 0.2, 1, 3, 25, 81, 4310, 99_999, 100_000_000]) {
			const shown = trackPeak(peak);
			expect(trackScaleFits(shown, fitTrackScale(shown))).toBe(true);
		}
	});

	it("drags in round steps inside the field's own range", () => {
		expect(snapToTrack(8137, 10_000, { min: 1, max: 10_000 })).toBe(8150);
		expect(snapToTrack(0, 10_000, { min: 1 })).toBe(1);
		expect(snapToTrack(9990, 10_000, { max: 9000 })).toBe(9000);
	});
});
