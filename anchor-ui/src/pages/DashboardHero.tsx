import { PageHeader } from "@nanostackorg/design-system";

type DashboardHeroProps = { subtitle: string };
export function DashboardHero({ subtitle }: DashboardHeroProps) {
	return <PageHeader title="Dashboard" description={subtitle} />;
}
