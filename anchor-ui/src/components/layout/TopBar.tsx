import { Text } from "@nanostackorg/design-system";
import type { ReactNode } from "react";
import { ThemeMenu } from "./theme/ThemeMenu";

/**
 * The top bar's layout, free of data hooks so it can be rendered at every
 * width in Storybook: the scope switcher and page title on the start side,
 * the theme and account menus on the end side, as in Echopoint.
 */
export function TopBar({
	title,
	switcher,
	accountMenu,
}: {
	title: string;
	/** The scope switcher, ahead of the page title. Its widths read this cell. */
	switcher?: ReactNode;
	accountMenu: ReactNode;
}) {
	return (
		<div className="@container/topbar h-full w-full min-w-0">
			<div className="grid h-full w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
				<div className="@container/scope flex min-w-0 items-center gap-0.5">
					{switcher}
					{switcher ? (
						<span
							aria-hidden="true"
							className="hidden shrink-0 text-fg-subtle @[26rem]/scope:inline"
						>
							/
						</span>
					) : null}
					<div
						// Beside the switcher the title takes at most 40% and hides on a
						// narrow bar, where the sidebar and the page name it.
						className={
							switcher
								? "hidden max-w-[40%] min-w-0 shrink-0 px-1.5 @[26rem]/scope:block"
								: "min-w-0 px-1.5"
						}
						title={title}
					>
						<Text as="p" weight="semibold" truncate>
							{title}
						</Text>
					</div>
				</div>
				<div className="flex min-w-0 items-center justify-end gap-2 @3xl/topbar:gap-3">
					<ThemeMenu />
					<div className="shrink-0">{accountMenu}</div>
				</div>
			</div>
		</div>
	);
}
