import { SortDirection } from "@/client";
import { searchProductPermissionsOptions } from "@/client/@tanstack/react-query.gen";
import { LoadError } from "@/components/common/LoadError";
import { ROUTE_PATHS } from "@/routes/routePaths";
import {
	Badge,
	Button,
	Card,
	Checkbox,
	CheckboxGroup,
	EmptyState,
	Input,
	ScrollArea,
	SegmentedControl,
	Skeleton,
	Stack,
	Text,
} from "@nanostackorg/design-system";
import {
	ListChecksIcon,
	MagnifyingGlassIcon,
	XIcon,
} from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";

interface ApiKeyPermissionSelectorProps {
	productId: string;
	value: string[];
	onChange: (next: string[]) => void;
	/** Permission names that were already assigned (edit mode), shown with a badge. */
	originalPermissions?: string[];
}

/** Controlled permission picker for product API keys. */
export function ApiKeyPermissionSelector({
	productId,
	value,
	onChange,
	originalPermissions,
}: ApiKeyPermissionSelectorProps) {
	const navigate = useNavigate();
	const [searchTerm, setSearchTerm] = useState("");
	const [filter, setFilter] = useState<"all" | "selected">("all");

	const { data, isLoading, isLoadingError, error, refetch } = useQuery({
		...searchProductPermissionsOptions({
			path: { product_id: productId },
			body: {
				pagination: { limit: 1000, offset: 0 },
				sort_by: "name",
				sort_direction: SortDirection.ASC,
			},
		}),
	});

	const allPermissions = useMemo(() => data?.items ?? [], [data]);

	const visiblePermissions = useMemo(() => {
		const term = searchTerm.trim().toLowerCase();
		return allPermissions
			.filter((p) => {
				if (filter === "selected" && !value.includes(p.name)) return false;
				if (!term) return true;
				return (
					p.name.toLowerCase().includes(term) ||
					(p.description ?? "").toLowerCase().includes(term)
				);
			})
			.sort((a, b) => a.name.localeCompare(b.name));
	}, [allPermissions, searchTerm, filter, value]);

	const toggle = (name: string) => {
		onChange(
			value.includes(name)
				? value.filter((n) => n !== name)
				: [...new Set([...value, name])],
		);
	};

	const allVisibleSelected =
		visiblePermissions.length > 0 &&
		visiblePermissions.every((p) => value.includes(p.name));

	const toggleAllVisible = () => {
		const visibleNames = visiblePermissions.map((p) => p.name);
		if (allVisibleSelected) {
			onChange(value.filter((n) => !visibleNames.includes(n)));
		} else {
			onChange([...new Set([...value, ...visibleNames])]);
		}
	};

	if (isLoading) {
		return (
			<div aria-busy="true">
				<Skeleton shape="rect" height="xl" />
			</div>
		);
	}

	if (isLoadingError) {
		return (
			<LoadError
				title="The permissions did not load"
				error={error}
				onRetry={() => void refetch()}
			/>
		);
	}

	if (allPermissions.length === 0) {
		return (
			<EmptyState
				size="sm"
				icon={<ListChecksIcon />}
				title="No permissions configured"
				description="Set up permissions for this product before assigning them to an API key."
				actions={
					<Button
						onClick={() => {
							void navigate({ to: ROUTE_PATHS.PRODUCT_PERMISSIONS });
						}}
					>
						Go to Anchor permissions
					</Button>
				}
			/>
		);
	}

	const selectedInView = visiblePermissions.filter((p) =>
		value.includes(p.name),
	).length;

	return (
		<div className="flex flex-col gap-4">
			{value.length > 0 && (
				<Card padding="sm">
					<Stack gap={2}>
						<div className="flex items-center justify-between gap-2">
							<Text as="span" size="sm">
								{value.length} selected
							</Text>
							<Button variant="ghost" size="sm" onClick={() => onChange([])}>
								Clear all
							</Button>
						</div>
						<div className="flex flex-wrap gap-1">
							{value.map((name) => (
								<Button
									key={name}
									size="sm"
									variant="soft"
									trailing={<XIcon />}
									aria-label={`Remove ${name}`}
									onClick={() => toggle(name)}
								>
									<Text as="span" mono size="sm">
										{name}
									</Text>
								</Button>
							))}
						</div>
					</Stack>
				</Card>
			)}

			<div className="flex flex-col gap-2 sm:flex-row sm:items-center">
				<div className="min-w-0 flex-1">
					<Input
						leading={<MagnifyingGlassIcon />}
						aria-label="Search permissions"
						placeholder="Search permissions…"
						value={searchTerm}
						onValueChange={setSearchTerm}
					/>
				</div>
				<div className="shrink-0">
					<SegmentedControl
						label="Show permissions"
						value={filter}
						onValueChange={(next) => setFilter(next as "all" | "selected")}
						items={[
							{ value: "all", label: "All" },
							{ value: "selected", label: "Selected" },
						]}
					/>
				</div>
			</div>

			<Card padding="none">
				<div className="flex items-center justify-between border-b border-border bg-subtle px-3 py-2">
					<Button variant="ghost" size="sm" onClick={toggleAllVisible}>
						{allVisibleSelected ? "Deselect all visible" : "Select all visible"}
					</Button>
					<Badge>
						{selectedInView}/{visiblePermissions.length}
					</Badge>
				</div>
				<ScrollArea label="Permissions" maxHeight="md">
					{visiblePermissions.length === 0 ? (
						<EmptyState
							size="sm"
							icon={<MagnifyingGlassIcon />}
							title="No permissions match your search"
						/>
					) : (
						<CheckboxGroup
							aria-label="Permissions"
							value={value}
							onValueChange={onChange}
						>
							<div className="divide-y divide-border-subtle">
								{visiblePermissions.map((permission) => (
									<div key={permission.name} className="px-3 py-2">
										<Checkbox
											value={permission.name}
											label={
												<Text as="span" mono size="sm">
													{permission.name}
													{originalPermissions?.includes(permission.name)
														? " (currently assigned)"
														: ""}
												</Text>
											}
											description={permission.description || undefined}
										/>
									</div>
								))}
							</div>
						</CheckboxGroup>
					)}
				</ScrollArea>
			</Card>
		</div>
	);
}
