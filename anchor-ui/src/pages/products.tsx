import { Page } from "@/components/common/Page";
import { ProductDatatable } from "@/components/product/ProductDatatable";

export default function ProductsPage() {
	return (
		<Page
			title="Products"
			description="Every Product on this platform. Create one, open it to configure it, or delete it."
			variant="full"
		>
			<ProductDatatable />
		</Page>
	);
}
