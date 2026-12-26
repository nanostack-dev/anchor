import { getCurrentUser } from "@/client";
import { getCurrentUserOptions } from "@/client/@tanstack/react-query.gen";
import { AccountMenu } from "@/components/layout/AccountMenu";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { ProductRequired } from "@/components/layout/ProductRequired";
import { RouteTabs } from "@/components/layout/RouteTabs";
import { ScopeSwitcher } from "@/components/layout/ScopeSwitcher";
import { TopBar } from "@/components/layout/TopBar";
import {
	AppShell,
	AppShellContent,
	AppShellInset,
	AppShellTopbar,
} from "@/components/layout/app-shell";
import { ProductCreateDialog } from "@/components/product/ProductCreateDialog";
import { useAuth } from "@/context/auth/AuthContext";
import { ProductProvider } from "@/context/product/ProductContext";
import { useProduct } from "@/context/product/ProductContext";
import { getErrorDetail } from "@/lib/api-error";
import { isHttpQueryError, unwrapQuery } from "@/lib/http-query-error";
import {
	navigationScopeOf,
	pageTitleOf,
	productSwitchTarget,
	resolvePath,
	tabbedPageOf,
} from "@/lib/navigation";
import { ROUTE_PATHS } from "@/routes/routePaths";
import {
	Alert,
	Button,
	Inline,
	Sidebar,
	SidebarSection,
	Skeleton,
	Stack,
} from "@nanostackorg/design-system";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";

const API_DOCS_HREF = `${import.meta.env.VITE_API_BASE_URL || ""}/docs`;

// The loading state draws the same shell as the loaded page, so the layout
// does not jump when the current user arrives.
function ShellLoadingState() {
	return (
		<AppShell
			sidebar={
				<Sidebar label="Main">
					<SidebarSection>
						<Stack gap={3}>
							{Array.from({ length: 8 }).map((_, index) => (
								<Skeleton
									// biome-ignore lint/suspicious/noArrayIndexKey: static skeleton placeholders
									key={index}
									shape="text"
								/>
							))}
						</Stack>
					</SidebarSection>
				</Sidebar>
			}
		>
			<AppShellInset>
				<AppShellTopbar>
					<Skeleton shape="text" width="1/4" />
				</AppShellTopbar>
				<AppShellContent>
					<PageLoadingState />
				</AppShellContent>
			</AppShellInset>
		</AppShell>
	);
}

function PageLoadingState() {
	return (
		<div
			className="mx-auto flex w-full max-w-[83rem] flex-col gap-4 p-4 lg:p-6"
			aria-busy="true"
		>
			<Skeleton shape="text" width="1/2" />
			<Skeleton shape="text" width="3/4" />
			<Skeleton shape="rect" height="xl" />
		</div>
	);
}

const isRefused = (error: unknown) =>
	isHttpQueryError(error) && error.status === 401;

export function AuthenticatedLayout({ children }: { children: ReactNode }) {
	const { isAuthenticated, logout, renewSession } = useAuth();
	const {
		data: user,
		isLoading,
		error,
		refetch,
	} = useQuery({
		...getCurrentUserOptions(),
		queryFn: async () => {
			try {
				return await unwrapQuery(getCurrentUser());
			} catch (error) {
				if (!isRefused(error) || !(await renewSession())) throw error;
				return unwrapQuery(getCurrentUser());
			}
		},
		retry: (failures, error) => !isRefused(error) && failures < 3,
	});
	const leavingForLogin = isRefused(error) && !isAuthenticated;

	if (isLoading || leavingForLogin) {
		return <ShellLoadingState />;
	}
	if (!user) {
		return (
			<div className="flex min-h-svh items-center justify-center p-6">
				<div className="w-full max-w-md">
					<Alert
						tone="critical"
						title="Unable to load your account"
						action={
							<Inline gap={2}>
								<Button size="sm" onClick={() => void refetch()}>
									Try again
								</Button>
								<Button size="sm" onClick={logout}>
									Log in again
								</Button>
							</Inline>
						}
					>
						Check your connection and try again, or log in again.
					</Alert>
				</div>
			</div>
		);
	}

	return (
		<ProductProvider>
			<ProductShell email={user.email}>{children}</ProductShell>
		</ProductProvider>
	);
}

function ProductShell({
	email,
	children,
}: {
	email: string;
	children: ReactNode;
}) {
	const { logout } = useAuth();
	const navigate = useNavigate();
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	});
	const {
		currentProduct,
		products,
		isLoading,
		error: productsError,
		selectProduct,
		refreshProducts,
	} = useProduct();
	const [creating, setCreating] = useState(false);
	const productId = currentProduct?.id;
	const scope = navigationScopeOf(pathname);
	const tabbed = tabbedPageOf(pathname);
	const productPage = scope === "product" && pathname !== ROUTE_PATHS.INDEX;
	const waitingForProduct = productPage && !currentProduct && isLoading;
	const needsProduct = productPage && !currentProduct && !isLoading;

	const switchProduct = (id: string) => {
		const product = products.find((each) => each.id === id);
		if (!product) return;
		selectProduct(product);
		const target = productSwitchTarget(pathname);
		if (target)
			void navigate({ to: resolvePath(target, product.id), replace: false });
	};

	const page = waitingForProduct ? (
		<PageLoadingState />
	) : needsProduct && productsError ? (
		<div className="mx-auto w-full max-w-[83rem] p-4 lg:p-6">
			<Alert
				tone="critical"
				title="Couldn’t load your products"
				action={
					<Button size="sm" onClick={() => void refreshProducts()}>
						Try again
					</Button>
				}
			>
				{getErrorDetail(productsError) ??
					"Check your connection and try again."}
			</Alert>
		</div>
	) : needsProduct ? (
		<ProductRequired
			hasProducts={products.length > 0}
			onCreateProduct={() => setCreating(true)}
			productsHref={ROUTE_PATHS.PRODUCTS}
		/>
	) : (
		children
	);

	return (
		<AppShell
			sidebar={<AppSidebar pathname={pathname} productId={productId} />}
		>
			<AppShellInset>
				<AppShellTopbar>
					<TopBar
						title={pageTitleOf(pathname)}
						switcher={
							<ScopeSwitcher
								products={products}
								activeProductId={productId ?? null}
								loading={isLoading}
								onSelectProduct={switchProduct}
								onCreateProduct={() => setCreating(true)}
								productsHref={ROUTE_PATHS.PRODUCTS}
							/>
						}
						accountMenu={
							<AccountMenu
								email={email}
								settingsHref={ROUTE_PATHS.SETTINGS_USER}
								appSettingsHref={ROUTE_PATHS.SETTINGS_APP}
								apiDocsHref={API_DOCS_HREF}
								onSignOut={logout}
							/>
						}
					/>
				</AppShellTopbar>
				{/* Product pages are keyed on the Product: a switch remounts them, so
				    nothing the previous Product loaded stays on screen. Platform pages
				    keep their state when the Products arrive or change. */}
				<AppShellContent
					key={scope === "product" ? (productId ?? "no-product") : "platform"}
				>
					{tabbed && !needsProduct ? (
						<RouteTabs item={tabbed.item} current={tabbed.tab} />
					) : null}
					{page}
				</AppShellContent>
			</AppShellInset>
			<ProductCreateDialog
				open={creating}
				onOpenChange={setCreating}
				onCreated={(product) => {
					void refreshProducts().then(({ data }) => {
						const created = data?.items.find((each) => each.id === product.id);
						if (created) selectProduct(created);
					});
				}}
			/>
		</AppShell>
	);
}
