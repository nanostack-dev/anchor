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
	return (
		<Menu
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
				<MenuLinkItem href={settingsHref} icon={<GearSixIcon />}>
					Account settings
				</MenuLinkItem>
				<MenuLinkItem href={appSettingsHref} icon={<SlidersHorizontalIcon />}>
					App settings
				</MenuLinkItem>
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
