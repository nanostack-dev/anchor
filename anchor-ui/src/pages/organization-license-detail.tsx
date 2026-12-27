import { searchOrganizationLicensesOptions } from "@/client/@tanstack/react-query.gen";
import { formatDate } from "@/components/common/DateTime";
import { Page } from "@/components/common/Page";
import { StatusBadge } from "@/components/common/StatusBadge";
import { useOrganizationLicenseQuery } from "@/components/license/use-organization-license";
import { useProduct } from "@/context/product/ProductContext";
import { allLicenseTemplatesOptions } from "@/hooks/useAllLicenseTemplates";
import { getApiErrorMessage } from "@/lib/api-error";
import { describeQueryError, isHttpQueryError } from "@/lib/http-query-error";
import { organizationLicenseDetailRoute } from "@/routes/organizations/organization-license.$organizationId";
import { ROUTE_PATHS } from "@/routes/routePaths";
import {
	Alert,
	Button,
	ButtonLink,
	EmptyState,
	Inline,
	Skeleton,
	Stack,
	Tab,
	TabList,
	Tabs,
	Text,
} from "@nanostackorg/design-system";
import {
	ArrowLeftIcon as ArrowLeft,
	SealCheckIcon as BadgeCheck,
	BuildingsIcon as Building2,
} from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { Outlet, useLocation } from "@tanstack/react-router";

/**
 * One organization's license, on its own route rather than in a dialog: it is
 * the kind of thing an operator links a colleague to, reloads while a customer
 * is on the phone, and reads at full width.
 */
export default function OrganizationLicenseDetailPage() {
	const { organizationId } = organizationLicenseDetailRoute.useParams();
	const { pathname } = useLocation();
	const onRoles = pathname.endsWith("/roles");
	const { currentProduct } = useProduct();
	const productId = currentProduct?.id;

	const summaryQuery = useQuery({
		...searchOrganizationLicensesOptions({
			path: { product_id: productId as string },
			body: {
				pagination: { limit: 1, offset: 0 },
				filter: { organization_ids: [organizationId] },
			},
		}),
		enabled: !!productId,
	});
	const summary = summaryQuery.data?.items?.[0];

	const templatesQuery = useQuery({
		...allLicenseTemplatesOptions(productId as string),
		enabled: !!productId,
	});
	const template = summary?.license
		? templatesQuery.data?.items?.find(
				(item) => item.id === summary.license?.template_id,
			)
		: undefined;

	const licenseQuery = useOrganizationLicenseQuery(productId, organizationId);

	const backLink = (
		<ButtonLink
			href={ROUTE_PATHS.ORGANIZATION_LICENSE}
			variant="ghost"
			leading={<ArrowLeft />}
		>
			All licenses
		</ButtonLink>
	);
	const licensesCrumb = {
		label: "Licenses",
		href: ROUTE_PATHS.ORGANIZATION_LICENSE,
	};

	if (!currentProduct) {
		return (
			<Page breadcrumb={false}>
				<EmptyState
					icon={<Building2 />}
					title="No product selected"
					description="Pick a product to read one of its organizations’ licenses."
					actions={backLink}
				/>
			</Page>
		);
	}

	if (summaryQuery.isLoading || licenseQuery.isLoading) {
		return (
			<Page breadcrumb={[licensesCrumb, { label: "Loading" }]}>
				<Stack gap={3}>
					<Skeleton shape="rect" height="lg" width="1/2" />
					<Skeleton shape="rect" height="lg" />
					<Skeleton shape="rect" height="lg" />
				</Stack>
			</Page>
		);
	}

	// An unanswered lookup is not an absent customer. Reporting an outage as a
	// deletion sends an operator to look for a record that is still there.
	if (summaryQuery.error && !summaryQuery.data) {
		return (
			<Page breadcrumb={false}>
				<EmptyState
					title="Couldn’t load this organization"
					description={
						getApiErrorMessage(summaryQuery.error) ??
						"The request for this organization did not come back."
					}
					actions={
						<>
							<Button onClick={() => void summaryQuery.refetch()}>
								Try again
							</Button>
							{backLink}
						</>
					}
				/>
			</Page>
		);
	}

	if (!summary) {
		return (
			<Page breadcrumb={false}>
				<EmptyState
					icon={<Building2 />}
					title="No such organization"
					description="This product has no organization with that identifier. It may have been deleted, or it belongs to another product."
					actions={backLink}
				/>
			</Page>
		);
	}

	// This route documents exactly one 404 case — the organization has no
	// license yet — so any 404 here is treated as that, whether or not its body
	// happened to parse into the specific ORGANIZATION_LICENSE_NOT_FOUND shape.
	const licenseNotFound =
		isHttpQueryError(licenseQuery.error) && licenseQuery.error.status === 404;

	const licenseBody = () => {
		if (licenseQuery.error && !licenseNotFound && !licenseQuery.data) {
			const error = licenseQuery.error;
			const detail = describeQueryError(error);

			return (
				<Alert
					tone="critical"
					title="Couldn’t load this organization’s license"
					action={
						<Button size="sm" onClick={() => void licenseQuery.refetch()}>
							Try again
						</Button>
					}
				>
					{detail}
				</Alert>
			);
		}

		const license = licenseQuery.data;
		if (licenseNotFound || !license) {
			return (
				<EmptyState
					icon={<BadgeCheck />}
					title="No license"
					description="This organization is not on a tier yet. Your product puts it on one through the API; its limits can then be changed here."
				/>
			);
		}

		return <Outlet />;
	};

	const license = licenseQuery.data;
	const tierName = templatesQuery.data?.items?.find(
		(item) => item.id === license?.template_id,
	)?.name;

	const sectionHref = (path: string) =>
		path.replace("$organizationId", encodeURIComponent(organizationId));

	return (
		<Page
			breadcrumb={[licensesCrumb, { label: summary.organization_name }]}
			title={summary.organization_name}
			description={
				onRoles
					? "The roles this organization's members may hold: the roles your product manages and its own custom roles."
					: license && (
							<>
								On{" "}
								{tierName ? (
									<Text as="span" weight="semibold">
										{tierName}
									</Text>
								) : (
									"a tier"
								)}{" "}
								since {formatDate(license.instantiated_at)}. Changes here apply
								to this organization only.
							</>
						)
			}
			meta={
				!summary.license || template?.status === "ARCHIVED" ? (
					<Inline gap={2}>
						{!summary.license && (
							<StatusBadge tone="neutral">No license</StatusBadge>
						)}
						{template?.status === "ARCHIVED" && (
							<StatusBadge tone="warning">Tier withdrawn</StatusBadge>
						)}
					</Inline>
				) : undefined
			}
			tabs={
				<Tabs value={onRoles ? "roles" : "license"}>
					<TabList label="Organization sections">
						<Tab
							value="license"
							href={sectionHref(ROUTE_PATHS.ORGANIZATION_LICENSE_DETAIL)}
						>
							License
						</Tab>
						<Tab
							value="roles"
							href={sectionHref(ROUTE_PATHS.ORGANIZATION_ROLES)}
						>
							Roles
						</Tab>
					</TabList>
				</Tabs>
			}
		>
			<Stack gap={6}>{onRoles ? <Outlet /> : licenseBody()}</Stack>
		</Page>
	);
}
