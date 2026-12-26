import { MenuPageLink } from "@/components/layout/MenuPageLink";
import {
	IconButton,
	Menu,
	MenuGroup,
	MenuItem,
	MenuLinkItem,
	MenuSeparator,
} from "@nanostackorg/design-system";
import {
	BookOpenIcon,
	GearSixIcon,
	SignOutIcon,
	SlidersHorizontalIcon,
	UserCircleIcon,
} from "@phosphor-icons/react";
import { useState } from "react";

export function AccountMenu({
	email,
	settingsHref,
	appSettingsHref,
	apiDocsHref,
	onSignOut,
}: {
	email: string;
	settingsHref: string;
	appSettingsHref: string;
	apiDocsHref: string;
	onSignOut: () => void;
}) {
	const [open, setOpen] = useState(false);
	const closeMenu = () => setOpen(false);
	return (
		<Menu
			open={open}
			onOpenChange={setOpen}
			align="end"
			trigger={
				<IconButton
					variant="ghost"
					size="lg"
					icon={<UserCircleIcon />}
					label="Open account menu"
				/>
			}
		>
			<MenuGroup label={email}>
				<MenuPageLink
					href={settingsHref}
					icon={<GearSixIcon />}
					closeMenu={closeMenu}
				>
					Account settings
				</MenuPageLink>
				<MenuPageLink
					href={appSettingsHref}
					icon={<SlidersHorizontalIcon />}
					closeMenu={closeMenu}
				>
					App settings
				</MenuPageLink>
				<MenuLinkItem href={apiDocsHref} icon={<BookOpenIcon />}>
					API documentation
				</MenuLinkItem>
			</MenuGroup>
			<MenuSeparator />
			<MenuItem icon={<SignOutIcon />} onClick={onSignOut}>
				Log out
			</MenuItem>
		</Menu>
	);
}
