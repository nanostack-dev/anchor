import type { ProductResponse } from "@/client";
import { useProduct } from "@/context/product/ProductContext";
import { productSwitchTarget, resolvePath } from "@/lib/navigation";
import { useRouter } from "@tanstack/react-router";
import { useEffect } from "react";

declare module "@tanstack/react-router" {
	interface HistoryState {
		switchToProduct?: ProductResponse;
	}
}

/**
 * Switches Product and goes to the list the current page belongs to. A page
 * with unsaved edits can refuse to be left, so the Product changes with the
 * navigation, never before it.
 */
export function useProductSwitch() {
	const router = useRouter();
	const { selectProduct } = useProduct();

	useEffect(
		() =>
			router.history.subscribe(({ location, action }) => {
				const product = location.state.switchToProduct;
				if (action.type === "PUSH" && product) selectProduct(product);
			}),
		[router, selectProduct],
	);

	return (product: ProductResponse) => {
		const { pathname, href } = router.state.location;
		const target = productSwitchTarget(pathname);
		const to = target && resolvePath(target, product.id);
		if (!to || to === pathname) selectProduct(product);
		if (!to || to === href) return;
		void router.navigate({
			to,
			state: to === pathname ? {} : { switchToProduct: product },
		});
	};
}
