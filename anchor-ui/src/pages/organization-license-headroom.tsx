import type {
	OrganizationLicenseAdjustRequest,
	OrganizationLicenseResponse,
} from "@/client";
import {
	adjustOrganizationLicenseMutation,
	getLicenseSchemaOptions,
	getOrganizationLicenseQueryKey,
} from "@/client/@tanstack/react-query.gen";
import { OrganizationLicenseHeadroom } from "@/components/license/OrganizationLicenseHeadroom";
import { OrganizationLicenseHistory } from "@/components/license/OrganizationLicenseHistory";
import { UsageHistoryChart } from "@/components/license/UsageHistoryChart";
import {
	type LicenseDraft,
	describeLicenseField,
	describeRefusedFields,
} from "@/components/license/license-draft";
import {
	licenseFieldLabel,
	licenseFieldLabels,
} from "@/components/license/license-field-label";
import { useOrganizationLicenseQuery } from "@/components/license/use-organization-license";
import { useProduct } from "@/context/product/ProductContext";
import { allLicenseTemplatesOptions } from "@/hooks/useAllLicenseTemplates";
import {
	apiErrorHasCode,
	getApiErrorMessage,
	getApiErrors,
} from "@/lib/api-error";
import { describeQueryError } from "@/lib/http-query-error";
import {
	organizationLicenseDetailIndexRoute,
	organizationLicenseDetailRoute,
} from "@/routes/organizations/organization-license.$organizationId";
import { ROUTE_PATHS } from "@/routes/routePaths";
import {
	Alert,
	Button,
	ConfirmDialog,
	Heading,
	Skeleton,
	Stack,
	useToast,
} from "@nanostackorg/design-system";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useBlocker, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const changedBySaving = new Set([
	"getOrganizationLicense",
	"searchOrganizationLicenseHistory",
	"searchOrganizationLicenses",
]);

export default function OrganizationLicenseHeadroomPage() {
	const { organizationId } = organizationLicenseDetailRoute.useParams();
	const { field: openField } = organizationLicenseDetailIndexRoute.useSearch();
	const navigate = useNavigate();
	const { currentProduct } = useProduct();
	const productId = currentProduct?.id;
	const queryClient = useQueryClient();
	const toast = useToast();

	const [draft, setDraft] = useState<LicenseDraft>({});
	const outcomeToast = useRef<string>(undefined);

	const licenseQuery = useOrganizationLicenseQuery(productId, organizationId);
	const schemaQuery = useQuery({
		...getLicenseSchemaOptions({ path: { product_id: productId as string } }),
		enabled: !!productId,
		retry: false,
	});
	const templatesQuery = useQuery({
		...allLicenseTemplatesOptions(productId as string),
		enabled: !!productId,
	});

	const license = licenseQuery.data;
	const fields = useMemo(
		() => schemaQuery.data?.fields ?? [],
		[schemaQuery.data],
	);
	const template = templatesQuery.data?.items?.find(
		(item) => item.id === license?.template_id,
	);
	const fieldLabel = useCallback(
		(name: string) =>
			licenseFieldLabels(fields.map((field) => field.name)).get(name) ??
			licenseFieldLabel(name),
		[fields],
	);

	const adjust = useMutation({
		...adjustOrganizationLicenseMutation(),
		onSuccess: (saved, { path }) => {
			// The response has no usage, so the one already read stays until the
			// refetch: without it the page would show the old limits meanwhile.
			queryClient.setQueryData<OrganizationLicenseResponse>(
				getOrganizationLicenseQueryKey({ path }),
				(previous) => ({ ...saved, usage: previous?.usage }),
			);
			setDraft({});
			void queryClient.invalidateQueries({
				predicate: (query) =>
					changedBySaving.has(
						(query.queryKey[0] as { _id?: string } | undefined)?._id ?? "",
					),
			});
		},
	});

	const changeCount = license
		? fields.filter(
				(field) =>
					describeLicenseField({
						field,
						label: field.name,
						values: license.values,
						adjustedFields: license.adjusted_fields,
						tierValues: template?.values,
						draft,
					}).pending !== null,
			).length
		: 0;

	const blocker = useBlocker({
		shouldBlockFn: ({ current, next }) =>
			changeCount > 0 && current.pathname !== next.pathname,
		enableBeforeUnload: () => changeCount > 0,
		withResolver: true,
	});

	// A link followed while saving waits for the save, then goes through.
	useEffect(() => {
		if (blocker.status === "blocked" && changeCount === 0) blocker.proceed();
	}, [blocker, changeCount]);

	if (!license || !productId) return null;

	if (schemaQuery.isLoading || templatesQuery.isLoading) {
		return (
			<Stack gap={3}>
				<Skeleton shape="rect" height="xl" />
				<Skeleton shape="rect" height="xl" />
				<Skeleton shape="rect" height="xl" />
			</Stack>
		);
	}

	const noSchema = apiErrorHasCode(
		schemaQuery.error,
		"LICENSE_SCHEMA_NOT_FOUND",
	);
	const unread =
		schemaQuery.error && !schemaQuery.data && !noSchema
			? { title: "Couldn’t load this license’s fields", query: schemaQuery }
			: templatesQuery.error && !templatesQuery.data
				? { title: "Couldn’t load the tier’s values", query: templatesQuery }
				: undefined;
	if (unread) {
		return (
			<Alert
				tone="critical"
				title={unread.title}
				action={
					<Button size="sm" onClick={() => void unread.query.refetch()}>
						Try again
					</Button>
				}
			>
				{describeQueryError(unread.query.error)}
			</Alert>
		);
	}

	const path = { product_id: productId, organization_id: organizationId };

	// Undo stays on screen after the page is left, and callbacks given to
	// `mutate` stop running then.
	const undo = (request: OrganizationLicenseAdjustRequest) =>
		adjust.mutateAsync({ path, body: request }).then(
			() => {
				outcomeToast.current = toast.show({ title: "Change undone" });
			},
			(error: unknown) => {
				toast.show({
					tone: "critical",
					title: "Couldn’t undo the change",
					description: describeQueryError(error),
				});
			},
		);

	const save = (
		request: OrganizationLicenseAdjustRequest,
		undoRequest: OrganizationLicenseAdjustRequest | null,
	) => {
		const count =
			Object.keys(request.values).length + (request.reset_fields?.length ?? 0);
		adjust.mutate(
			{ path, body: request },
			{
				onSuccess: () => {
					outcomeToast.current = toast.show({
						tone: "success",
						title: count === 1 ? "Change saved" : `${count} changes saved`,
						...(undoRequest
							? {
									action: {
										label: "Undo",
										onClick: () => void undo(undoRequest),
									},
								}
							: {}),
					});
				},
			},
		);
	};

	const fieldErrors = describeRefusedFields(fields, getApiErrors(adjust.error));
	const hasGeneralError =
		adjust.isError &&
		(getApiErrors(adjust.error).length === 0 ||
			getApiErrors(adjust.error).some(
				(error) => !error.field || !(error.field in draft),
			));

	return (
		<>
			<OrganizationLicenseHeadroom
				fields={fields}
				values={license.values}
				adjustedFields={license.adjusted_fields}
				usage={license.usage ?? {}}
				tierName={template?.name ?? "the tier"}
				tierValues={template?.values}
				draft={draft}
				onDraftChange={(next) => {
					setDraft(next);
					// Its Undo would drop this new edit, and it covers the save bar.
					if (outcomeToast.current) toast.close(outcomeToast.current);
					outcomeToast.current = undefined;
					if (adjust.isError) adjust.reset();
				}}
				saving={adjust.isPending}
				fieldErrors={fieldErrors}
				errorMessage={
					hasGeneralError
						? (getApiErrorMessage(adjust.error) ??
							"The server did not answer. Try again.")
						: undefined
				}
				onSave={save}
				openField={openField}
				onOpenFieldChange={(next) =>
					void navigate({
						to: ROUTE_PATHS.ORGANIZATION_LICENSE_DETAIL,
						params: { organizationId },
						search: { field: next },
						replace: true,
						resetScroll: false,
					})
				}
				renderHistory={(field, limit) => (
					<UsageHistoryChart
						productId={productId}
						organizationId={organizationId}
						field={field}
						label={fieldLabel(field)}
						limit={limit}
						lastReportedAt={license.usage?.[field]?.last_reported_at}
					/>
				)}
			>
				<Stack gap={3} as="section" aria-labelledby="license-changes">
					<Heading level={2} id="license-changes">
						Changes
					</Heading>
					<OrganizationLicenseHistory
						productId={productId}
						organizationId={organizationId}
						fieldLabel={fieldLabel}
					/>
				</Stack>
			</OrganizationLicenseHeadroom>

			<ConfirmDialog
				open={
					blocker.status === "blocked" && changeCount > 0 && !adjust.isPending
				}
				onOpenChange={(next) => {
					if (!next && blocker.status === "blocked") blocker.reset?.();
				}}
				title="Leave without saving?"
				description={`${changeCount} ${changeCount === 1 ? "change" : "changes"} to this organization’s license will be lost.`}
				cancelLabel="Stay"
				confirmLabel="Discard and leave"
				onConfirm={() => blocker.proceed?.()}
			/>
		</>
	);
}
