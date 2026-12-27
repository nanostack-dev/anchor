import type { ProductResponse } from "@/client";
import { allProductsOptions } from "@/hooks/useAllProducts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type React from "react";
import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useState,
} from "react";

interface ProductContextType {
	currentProduct: ProductResponse | null;
	products: ProductResponse[];
	isLoading: boolean;
	error: Error | null;
	selectProduct: (product: ProductResponse) => void;
	/** Call it after a product is created, renamed or deleted: it reloads every list of products on screen. */
	refreshProducts: () => Promise<{ data?: { items: ProductResponse[] } }>;
}

const ProductContext = createContext<ProductContextType | undefined>(undefined);

const SELECTED_PRODUCT_KEY = "selectedProductId";

export const ProductProvider: React.FC<{ children: React.ReactNode }> = ({
	children,
}) => {
	const queryClient = useQueryClient();
	const [currentProduct, setCurrentProduct] = useState<ProductResponse | null>(
		null,
	);

	const { data: productData, isLoading, error } = useQuery(allProductsOptions);

	const refreshProducts = async () => {
		await queryClient.invalidateQueries({
			queryKey: [{ _id: "searchProducts" }],
		});
		return { data: queryClient.getQueryData(allProductsOptions.queryKey) };
	};

	const products = productData?.items ?? [];

	const selectProduct = useCallback((product: ProductResponse) => {
		setCurrentProduct(product);
		localStorage.setItem(SELECTED_PRODUCT_KEY, product.id);
	}, []);

	// Auto-selection logic: localStorage → first available → null
	useEffect(() => {
		if (products.length === 0) {
			setCurrentProduct(null);
			return;
		}

		// Check if we have a saved product ID
		const savedProductId = localStorage.getItem(SELECTED_PRODUCT_KEY);

		if (savedProductId) {
			// Try to find the saved product in the current list
			const savedProduct = products.find((p) => p.id === savedProductId);
			if (savedProduct) {
				setCurrentProduct(savedProduct);
				return;
			}
		}

		// Fallback to first product if saved product doesn't exist
		const firstProduct = products[0];
		if (firstProduct) {
			setCurrentProduct(firstProduct);
			localStorage.setItem(SELECTED_PRODUCT_KEY, firstProduct.id);
		}
	}, [products]);

	return (
		<ProductContext.Provider
			value={{
				currentProduct,
				products,
				isLoading,
				error: error as Error | null,
				selectProduct,
				refreshProducts,
			}}
		>
			{children}
		</ProductContext.Provider>
	);
};

export function useProduct() {
	const ctx = useContext(ProductContext);
	if (!ctx) throw new Error("useProduct must be used within a ProductProvider");
	return ctx;
}
