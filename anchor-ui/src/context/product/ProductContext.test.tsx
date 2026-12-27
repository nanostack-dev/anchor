import { client } from "@/client/client.gen";
import { createQueryClient } from "@/lib/query-client";
import { QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ProductProvider, useProduct } from "./ProductContext";

const everyProduct = Array.from({ length: 230 }, (_, index) => ({
	id: `prd_${index}`,
	name: `Product ${String(index).padStart(3, "0")}`,
}));

let root: Root | undefined;

function CurrentProduct() {
	const { currentProduct, products } = useProduct();
	return `${products.length} products, current: ${currentProduct?.name}`;
}

beforeEach(() => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	vi.stubGlobal("localStorage", {
		getItem: () => "prd_229",
		setItem: () => {},
	});
	vi.stubGlobal("fetch", async (request: Request) => {
		const { pagination } = await request.json();
		const start = Number(pagination.cursor ?? 0);
		const end = start + pagination.limit;
		return Response.json({
			items: everyProduct.slice(start, end),
			total: everyProduct.length,
			next_cursor: end < everyProduct.length ? String(end) : undefined,
		});
	});
	client.setConfig({ baseUrl: window.origin });
});

afterEach(async () => {
	await act(async () => root?.unmount());
	document.body.replaceChildren();
	vi.unstubAllGlobals();
});

it("keeps the chosen product when it is not among the first hundred", async () => {
	const container = document.createElement("div");
	document.body.append(container);
	const created = createRoot(container);
	root = created;
	await act(async () => {
		created.render(
			<QueryClientProvider client={createQueryClient()}>
				<ProductProvider>
					<CurrentProduct />
				</ProductProvider>
			</QueryClientProvider>,
		);
	});
	await vi.waitFor(async () => {
		await act(async () => {});
		expect(document.body.textContent).toBe(
			"230 products, current: Product 229",
		);
	});
});
