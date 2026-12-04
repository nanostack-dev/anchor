import { RouterLink } from "@/components/layout/router-link";
import type { LinkComponentProps } from "@nanostackorg/design-system";
import { useRouter } from "@tanstack/react-router";

/**
 * The link component of the preview's one provider. Inside a story router it is the app's
 * `RouterLink`; without a router, hrefs stay plain anchors. Stories never mount a provider of
 * their own: a nested one adds a second toast region (axe `landmark-unique`).
 */
export function StoryLink({ href, ref, ...props }: LinkComponentProps) {
	const router = useRouter({ warn: false });
	if (!router) return <a ref={ref} href={href} {...props} />;
	return <RouterLink ref={ref} href={href} {...props} />;
}
