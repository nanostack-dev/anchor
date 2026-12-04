import { Button, ButtonLink, EmptyState } from "@nanostackorg/design-system";
import { PlusIcon, SquaresFourIcon } from "@phosphor-icons/react";

/**
 * A Product page with no Product selected: there is none yet, or the
 * products failed to load. The same place Echopoint's `WorkspaceRequired`
 * holds.
 */
export function ProductRequired({
	hasProducts,
	onCreateProduct,
	productsHref,
}: {
	hasProducts: boolean;
	onCreateProduct: () => void;
	productsHref: string;
}) {
	return (
		<div className="mx-auto flex w-full max-w-[83rem] flex-1 items-center justify-center p-4 lg:p-6">
			<EmptyState
				icon={<SquaresFourIcon />}
				title={hasProducts ? "Select a product" : "Create your first product"}
				description={
					hasProducts
						? "This page belongs to one product. Pick it in the switcher at the top."
						: "A product is an application built on Anchor. Its organizations, roles, licenses and emails live under it."
				}
				actions={
					hasProducts ? (
						<ButtonLink href={productsHref} leading={<SquaresFourIcon />}>
							All products
						</ButtonLink>
					) : (
						<Button
							variant="solid"
							tone="accent"
							leading={<PlusIcon />}
							onClick={onCreateProduct}
						>
							Create product
						</Button>
					)
				}
			/>
		</div>
	);
}
