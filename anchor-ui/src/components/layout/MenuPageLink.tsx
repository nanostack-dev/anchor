import {
	MenuLinkItem,
	type MenuLinkItemProps,
} from "@nanostackorg/design-system";

/**
 * A menu row that opens a page of the app. Field's `MenuLinkItem` leaves its
 * menu open, and a menu of the top bar stays mounted when the page changes, so
 * it has to be closed here.
 */
export function MenuPageLink({
	closeMenu,
	...link
}: MenuLinkItemProps & { closeMenu: () => void }) {
	return (
		// biome-ignore lint/a11y/useKeyWithClickEvents: Enter on the link inside is a click too.
		<div role="presentation" onClick={closeMenu}>
			<MenuLinkItem {...link} />
		</div>
	);
}
