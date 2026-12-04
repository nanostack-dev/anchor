import { Page } from "@/components/common/Page";
import { ProductDatatable } from "@/components/product/ProductDatatable";
import { Button } from "@nanostackorg/design-system";
import { PlusIcon } from "@phosphor-icons/react";
import { useState } from "react";

export default function ProductsPage() {
	const [createOpen, setCreateOpen] = useState(false);
	return (
		<Page
			title="Products"
			description="Every product on this platform. Create one, open it to configure it, or delete it."
			variant="full"
			actions={
				<Button
					variant="solid"
					tone="accent"
					leading={<PlusIcon />}
					onClick={() => setCreateOpen(true)}
				>
					Create product
				</Button>
			}
		>
			<ProductDatatable
				createOpen={createOpen}
				onCreateOpenChange={setCreateOpen}
			/>
		</Page>
	);
}
