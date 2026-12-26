import { AnchorLogo } from "@/components/brand/AnchorLogo";
import { MenuPageLink } from "@/components/layout/MenuPageLink";
import { cn } from "@/lib/utils";
import {
	Menu,
	MenuItem,
	MenuRadioGroup,
	MenuRadioItem,
	MenuSeparator,
} from "@nanostackorg/design-system";
import {
	CaretUpDownIcon,
	PlusIcon,
	SquaresFourIcon,
} from "@phosphor-icons/react";
import { type ReactNode, useState } from "react";

/**
 * One letter per word, for the first two words: "Mobile app" is MA,
 * "Production" is P, as Echopoint's switcher draws a workspace.
 */
export function tileInitials(name: string) {
	const words = name.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word));
	const letters = words.slice(0, 2).map((word) => Array.from(word)[0]);
	return letters.join("").toUpperCase() || "?";
}

const FOCUS_RING =
	"focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus";

type Product = { id: string; name: string; description?: string | null };

/** The switcher's accessible name, which names where the person is. */
export function scopeSwitcherLabel(productName: string) {
	return `Switch product, current: Platform, ${productName}`;
}

export interface ScopeSwitcherProps {
	products: readonly Product[];
	activeProductId: string | null;
	/** True while the products load: the switcher says so instead of "No product". */
	loading?: boolean;
	onSelectProduct: (id: string) => void;
	/** Offered to a Platform User, who may create a Product. */
	onCreateProduct?: () => void;
	/** The Platform's list of Products. */
	productsHref: string;
}

/**
 * Where the person is and the way to another Product: Echopoint's
 * Organization / Workspace switcher with Anchor's two levels. The Platform
 * Tenant is the fixed first level (one per deployment); Products are the
 * level people switch.
 */
export function ScopeSwitcher(props: ScopeSwitcherProps) {
	const { products, activeProductId, loading } = props;
	const [open, setOpen] = useState(false);
	const product = products.find((each) => each.id === activeProductId);
	const productName = product?.name ?? (loading ? "Loading…" : "No product");
	return (
		<div className="flex min-w-0">
			<Menu
				open={open}
				onOpenChange={setOpen}
				side="bottom"
				align="start"
				trigger={
					<button
						type="button"
						aria-label={scopeSwitcherLabel(productName)}
						className={cn(
							"flex h-9 max-w-full min-w-0 items-center gap-2 rounded-lg px-1.5 text-sm text-fg hover:bg-hover data-[popup-open]:bg-hover",
							FOCUS_RING,
						)}
					>
						<Mark shape="platform" size="sm">
							<AnchorLogo size="sm" />
						</Mark>
						<span className="hidden shrink-0 @[18rem]/scope:inline">
							Platform
						</span>
						<span
							aria-hidden="true"
							className="hidden shrink-0 text-fg-subtle @[18rem]/scope:inline"
						>
							/
						</span>
						{product ? (
							<span className="hidden @[18rem]/scope:contents">
								<Mark shape="product" size="sm">
									{tileInitials(product.name)}
								</Mark>
							</span>
						) : null}
						<span
							className={cn(
								"min-w-0 truncate font-semibold",
								!product && "font-normal text-fg-muted",
							)}
							title={productName}
						>
							{productName}
						</span>
						<CaretUpDownIcon
							aria-hidden="true"
							className="size-4 shrink-0 text-fg-muted"
						/>
					</button>
				}
			>
				<SwitcherMenu {...props} close={() => setOpen(false)} />
			</Menu>
		</div>
	);
}

function SwitcherMenu({
	products,
	activeProductId,
	onSelectProduct,
	onCreateProduct,
	productsHref,
	close,
}: ScopeSwitcherProps & { close: () => void }) {
	return (
		<>
			{products.length > 0 ? (
				<MenuRadioGroup
					label="Products"
					value={activeProductId ?? ""}
					onValueChange={(id) => {
						// A radio item keeps its menu open; choosing where to go closes it.
						close();
						if (id !== activeProductId) onSelectProduct(id);
					}}
				>
					{products.map((each) => (
						<MenuRadioItem key={each.id} value={each.id}>
							<span className="flex min-w-0 items-center gap-2">
								<Mark shape="product">{tileInitials(each.name)}</Mark>
								<span className="flex min-w-0 flex-col">
									<span className="truncate" title={each.name}>
										{each.name}
									</span>
									{each.description ? (
										<span
											className="truncate text-xs font-normal text-fg-muted"
											title={each.description}
										>
											{each.description}
										</span>
									) : null}
								</span>
							</span>
						</MenuRadioItem>
					))}
				</MenuRadioGroup>
			) : null}
			{onCreateProduct ? (
				<MenuItem icon={<PlusIcon />} onClick={onCreateProduct}>
					Create product
				</MenuItem>
			) : null}
			<MenuSeparator />
			<MenuPageLink
				href={productsHref}
				icon={<SquaresFourIcon />}
				closeMenu={close}
			>
				All products
			</MenuPageLink>
		</>
	);
}

/** The square product or platform tile, shared with the dashboard. */
export function Mark({
	shape,
	size = "md",
	children,
}: {
	shape: "platform" | "product";
	size?: "sm" | "md";
	children: ReactNode;
}) {
	return (
		<span
			aria-hidden="true"
			className={cn(
				"grid shrink-0 place-items-center font-semibold",
				size === "sm" ? "size-6 text-[0.625rem]" : "size-7 text-[0.6875rem]",
				shape === "platform" &&
					"rounded-md bg-accent-solid text-accent-on-solid",
				shape === "product" &&
					"rounded-full bg-subtle text-fg ring-1 ring-border ring-inset",
			)}
		>
			{children}
		</span>
	);
}
