import { Alert, Link } from "@nanostackorg/design-system";

export interface PageInfoProps {
	title: string;
	description: string;
	linkTo?: string;
	linkText?: string;
}

export function PageInfo({
	title,
	description,
	linkTo,
	linkText,
}: PageInfoProps) {
	return (
		<Alert tone="info" title={title}>
			{description}
			{linkTo && linkText ? (
				<>
					{" "}
					<Link href={linkTo}>{linkText}</Link>
				</>
			) : null}
		</Alert>
	);
}
