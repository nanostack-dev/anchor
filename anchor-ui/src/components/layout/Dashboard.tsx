import { SortDirection } from "@/client";
import {
	getCurrentUserOptions,
	searchPlatformInvitationsOptions,
	searchPlatformUsersOptions,
	searchProductApiKeysOptions,
	searchProductOrganizationsOptions,
	searchProductUsersOptions,
	searchProductsOptions,
} from "@/client/@tanstack/react-query.gen";
import { Page } from "@/components/common/Page";
import { Mark, tileInitials } from "@/components/layout/ScopeSwitcher";
import { platformRoleLabel } from "@/components/platform/PlatformUserDatatable";
import { useProduct } from "@/context/product/ProductContext";
import { ROUTE_PATHS } from "@/routes/routePaths";
import {
	Alert,
	Avatar,
	Button,
	Card,
	EmptyState,
	Link as FieldLink,
	Grid,
	Heading,
	PageHeader,
	Skeleton,
	Stack,
	Stat,
} from "@nanostackorg/design-system";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import dayjs from "dayjs";

const ONE = { pagination: { limit: 1, offset: 0 } } as const;
const RECENT = {
	pagination: { limit: 5, offset: 0 },
	sort_by: "created_at",
	sort_direction: SortDirection.DESC,
} as const;

const formatDate = (value?: string) =>
	value ? dayjs(value).format("MMM D") : "";

type StatItem = {
	to: string;
	label: string;
	query: CountQuery;
};

type CountQuery = {
	data?: { total?: number };
	isLoading: boolean;
	isLoadingError: boolean;
};

function StatLink({ stat }: { stat: StatItem }) {
	const { to, label, query } = stat;
	const count = query.data?.total;
	return (
		<Link
			to={to}
			aria-label={`${label}: view all`}
			className="-m-2 block rounded-md p-2 outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-border-focus"
		>
			{query.isLoading ? (
				<Stack gap={2}>
					<Skeleton width="1/4" />
					<Skeleton height="lg" width="1/2" />
				</Stack>
			) : (
				<Stat
					label={label}
					value={count === undefined ? "–" : count.toLocaleString()}
					description={query.isLoadingError ? "Did not load" : undefined}
				/>
			)}
		</Link>
	);
}

/** Two stats per row on a phone, three from 640 px. */
function StatRow({ stats }: { stats: StatItem[] }) {
	return (
		<Card>
			<div className="grid grid-cols-2 gap-6 sm:grid-cols-3">
				{stats.map((stat) => (
					<StatLink key={stat.label} stat={stat} />
				))}
			</div>
		</Card>
	);
}

function SectionLabel({ children }: { children: React.ReactNode }) {
	return (
		<Heading level={2} size={3}>
			{children}
		</Heading>
	);
}

function ResourceList({
	title,
	viewAllTo,
	isLoading,
	failedText,
	isEmpty,
	emptyText,
	children,
}: {
	title: string;
	viewAllTo: string;
	isLoading: boolean;
	/** Set when the list did not load: a failed list is not an empty one. */
	failedText?: string;
	isEmpty: boolean;
	emptyText: string;
	children: React.ReactNode;
}) {
	return (
		<Card
			title={title}
			headingLevel={3}
			actions={<FieldLink href={viewAllTo}>View all</FieldLink>}
		>
			{isLoading ? (
				<ul className="divide-y divide-border-subtle" aria-busy="true">
					{Array.from({ length: 4 }).map((_, i) => (
						<li
							// biome-ignore lint/suspicious/noArrayIndexKey: static skeleton rows
							key={i}
							className="flex items-center gap-3 py-3"
						>
							<Skeleton shape="circle" size="sm" />
							<div className="flex min-w-0 flex-1 flex-col gap-1.5">
								<Skeleton width="1/2" />
								<Skeleton width="3/4" />
							</div>
						</li>
					))}
				</ul>
			) : failedText ? (
				<EmptyState size="sm" title={failedText} />
			) : isEmpty ? (
				<EmptyState size="sm" title={emptyText} />
			) : (
				<ul className="divide-y divide-border-subtle">{children}</ul>
			)}
		</Card>
	);
}

export default function DashboardPage() {
	const {
		currentProduct,
		error: productsError,
		refreshProducts,
	} = useProduct();
	const { data: user } = useQuery({ ...getCurrentUserOptions() });

	const products = useQuery({ ...searchProductsOptions({ body: ONE }) });
	const platformUsers = useQuery({
		...searchPlatformUsersOptions({ body: ONE }),
	});
	const invitations = useQuery({
		...searchPlatformInvitationsOptions({ body: ONE }),
	});

	const recentProducts = useQuery({
		...searchProductsOptions({ body: RECENT }),
	});
	const recentUsers = useQuery({
		...searchPlatformUsersOptions({ body: RECENT }),
	});

	const productId = currentProduct?.id ?? "";
	const productUsers = useQuery({
		...searchProductUsersOptions({
			path: { product_id: productId },
			body: ONE,
		}),
		enabled: !!productId,
	});
	const productApiKeys = useQuery({
		...searchProductApiKeysOptions({
			path: { product_id: productId },
			body: ONE,
		}),
		enabled: !!productId,
	});
	const productOrgs = useQuery({
		...searchProductOrganizationsOptions({
			path: { product_id: productId },
			body: ONE,
		}),
		enabled: !!productId,
	});

	const platformStats: StatItem[] = [
		{
			to: ROUTE_PATHS.PRODUCTS,
			label: "Products",
			query: products,
		},
		{
			to: ROUTE_PATHS.PLATFORM_USERS,
			label: "Platform users",
			query: platformUsers,
		},
		{
			to: ROUTE_PATHS.PLATFORM_INVITATIONS,
			label: "Invitations",
			query: invitations,
		},
	];

	const productStats: StatItem[] = [
		{
			to: ROUTE_PATHS.PRODUCT_USERS,
			label: "Users",
			query: productUsers,
		},
		{
			to: ROUTE_PATHS.PRODUCT_API_KEYS,
			label: "API keys",
			query: productApiKeys,
		},
		{
			to: ROUTE_PATHS.ORGANIZATIONS,
			label: "Organizations",
			query: productOrgs,
		},
	];

	const recentProductItems = recentProducts.data?.items ?? [];
	const recentUserItems = recentUsers.data?.items ?? [];

	const failedQueries = [
		products,
		platformUsers,
		invitations,
		recentProducts,
		recentUsers,
		productUsers,
		productApiKeys,
		productOrgs,
	].filter((query) => query.isLoadingError);
	const noProductList = Boolean(productsError) && !currentProduct;

	const loadFailedParts = () => {
		if (noProductList) void refreshProducts();
		for (const query of failedQueries) void query.refetch();
	};

	return (
		<Page breadcrumb={false}>
			<div className="flex flex-col gap-8">
				<PageHeader
					title="Dashboard"
					description={
						user
							? `Welcome back, ${user.email}`
							: "An overview of your workspace."
					}
				/>

				{failedQueries.length > 0 || noProductList ? (
					<Alert
						tone="critical"
						title="Part of the Dashboard did not load"
						action={
							<Button size="sm" onClick={loadFailedParts}>
								Try again
							</Button>
						}
					>
						Check your connection and try again.
					</Alert>
				) : null}

				<section className="flex flex-col gap-4">
					<SectionLabel>Platform</SectionLabel>
					<StatRow stats={platformStats} />
				</section>

				<section className="flex flex-col gap-4">
					<SectionLabel>
						{currentProduct
							? `Current product · ${currentProduct.name}`
							: "Current product"}
					</SectionLabel>
					{currentProduct ? (
						<StatRow stats={productStats} />
					) : noProductList ? (
						<EmptyState title="The products did not load" />
					) : (
						<EmptyState
							title="No product selected"
							description="Pick a product from the top bar to see its users, API keys, and organizations."
						/>
					)}
				</section>

				<section className="flex flex-col gap-4">
					<SectionLabel>Recent</SectionLabel>
					<Grid columns={{ min: 320 }}>
						<ResourceList
							title="Products"
							viewAllTo={ROUTE_PATHS.PRODUCTS}
							isLoading={recentProducts.isLoading}
							failedText={
								recentProducts.isLoadingError
									? "The products did not load"
									: undefined
							}
							isEmpty={recentProductItems.length === 0}
							emptyText="No products yet."
						>
							{recentProductItems.map((product) => (
								<li key={product.id} className="flex items-center gap-3 py-3">
									<Mark shape="product" size="sm">
										{tileInitials(product.name)}
									</Mark>
									<span className="flex min-w-0 flex-1 flex-col">
										<span className="truncate text-sm font-medium text-fg">
											{product.name}
										</span>
										<span className="truncate text-xs text-fg-muted">
											{product.description || "No description"}
										</span>
									</span>
									<span className="shrink-0 text-xs tabular-nums text-fg-muted">
										{formatDate(product.created_at)}
									</span>
								</li>
							))}
						</ResourceList>

						<ResourceList
							title="Platform users"
							viewAllTo={ROUTE_PATHS.PLATFORM_USERS}
							isLoading={recentUsers.isLoading}
							failedText={
								recentUsers.isLoadingError
									? "The platform users did not load"
									: undefined
							}
							isEmpty={recentUserItems.length === 0}
							emptyText="No platform users yet."
						>
							{recentUserItems.map((member) => (
								<li key={member.id} className="flex items-center gap-3 py-3">
									<Avatar
										name={member.email}
										shape="square"
										size="sm"
										decorative
									/>
									<span className="flex min-w-0 flex-1 flex-col">
										<span className="truncate text-sm font-medium text-fg">
											{member.email}
										</span>
										<span className="truncate text-xs text-fg-muted">
											{platformRoleLabel(member.role)}
										</span>
									</span>
									<span className="shrink-0 text-xs tabular-nums text-fg-muted">
										{formatDate(member.created_at)}
									</span>
								</li>
							))}
						</ResourceList>
					</Grid>
				</section>
			</div>
		</Page>
	);
}
