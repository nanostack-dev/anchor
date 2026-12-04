import { searchOrganizationLicensesOptions } from "@/client/@tanstack/react-query.gen";
import { Page } from "@/components/common/Page";
import { StatusBadge } from "@/components/common/StatusBadge";
import { OrganizationLicenseIdentity } from "@/components/license/OrganizationLicenseIdentity";
import { OrganizationLicenseTabs } from "@/components/license/OrganizationLicenseTabs";
import { useOrganizationLicenseQuery } from "@/components/license/use-organization-license";
import { useProduct } from "@/context/product/ProductContext";
import { allLicenseTemplatesOptions } from "@/hooks/useAllLicenseTemplates";
import { getErrorDetail } from "@/lib/api-error";
import { isHttpQueryError } from "@/lib/http-query-error";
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
 *
 * Identity and provenance stay here, above the tabs. Everything a tab shows is
 * a different question about the same license, and none of them answers "which
 * customer am I looking at, and on which tier".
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
			All organizations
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
			<Page
				breadcrumb={[licensesCrumb, { label: "Loading" }]}
				actions={backLink}
			>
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
	if (summaryQuery.error) {
		return (
			<Page breadcrumb={false}>
				<EmptyState
					title="Couldn’t load this organization"
					description={
						getErrorDetail(summaryQuery.error) ??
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
		if (licenseQuery.error && !licenseNotFound) {
			const error = licenseQuery.error;
			const detail = isHttpQueryError(error)
				? (getErrorDetail(error.body) ??
					`The server responded with HTTP ${error.status}.`)
				: (getErrorDetail(error) ??
					"No response was received at all — the request never reached a server, or a browser-level failure (offline, DNS, CORS) stopped it before one could answer.");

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
					description="This organization has not been instantiated onto a license template. Instantiation happens through the API — organization licenses are runtime data and not editable here."
				/>
			);
		}

		return (
			<>
				<OrganizationLicenseIdentity
					templateName={
						templatesQuery.data?.items?.find(
							(item) => item.id === license.template_id,
						)?.name ?? license.template_id
					}
					instantiatedAt={license.instantiated_at}
				/>

				<Stack gap={6}>
					<OrganizationLicenseTabs organizationId={organizationId} />
					<Outlet />
				</Stack>
			</>
		);
	};

	const sectionHref = (path: string) =>
		path.replace("$organizationId", encodeURIComponent(organizationId));

	return (
		<Page
			breadcrumb={[licensesCrumb, { label: summary.organization_name }]}
			title={summary.organization_name}
			description={
				onRoles
					? "The roles this organization's members may hold: the roles your product manages and its own custom roles."
					: "What this organization is allowed, how much of each limit it has used, and every change ever made to its license."
			}
			actions={backLink}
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
