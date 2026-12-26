import type {
	ProductEventDefinitionResponse,
	ProductRequest,
	ProductResponse,
} from "@/client";
import {
	getProductEventsCatalogOptions,
	getProductQueryKey,
	updateProductMutation,
} from "@/client/@tanstack/react-query.gen";
import { zProductEventsConfigRequest } from "@/client/zod.gen";
import { fieldErrorMessage } from "@/components/common/FormValidationError";
import { getApiErrorMessage } from "@/lib/api-error";
import { storeSaved } from "@/lib/store-saved";
import {
	Alert,
	Badge,
	Button,
	Checkbox,
	CheckboxGroup,
	CodeBlock,
	EmptyState,
	Field,
	FormActions,
	FormSection,
	Input,
	SegmentedControl,
	Skeleton,
	Stack,
	Text,
	useToast,
} from "@nanostackorg/design-system";
import {
	BroadcastIcon,
	BuildingsIcon,
	CertificateIcon,
	GlobeIcon,
	KeyIcon,
	MagnifyingGlassIcon,
	PlugIcon,
	ShieldCheckIcon,
	StackIcon,
	UsersIcon,
} from "@phosphor-icons/react";
import { useForm } from "@tanstack/react-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as React from "react";
import { z } from "zod";

const eventsFormSchema = z.object({
	eventsEndpointUrl: zProductEventsConfigRequest.shape.endpoint_url.unwrap(),
	events: zProductEventsConfigRequest.shape.events.unwrap(),
});

type EventsFormData = z.infer<typeof eventsFormSchema>;

interface EventGroup {
	type: "internal" | "integration";
	name: string;
	events: ProductEventDefinitionResponse[];
}

interface ProductEventsFormProps {
	product: ProductResponse;
	onSaved?: () => void;
}

function formValues(
	product: ProductResponse,
	items: ProductEventDefinitionResponse[] = [],
): EventsFormData {
	return {
		eventsEndpointUrl: product.config.events?.endpoint_url ?? "",
		events: product.config.events?.events ?? items.map((item) => item.type),
	};
}

const ACRONYMS = new Set(["API", "SMTP", "ID", "URL"]);
const PROVIDER_NAMES: Record<string, string> = { CLERK: "Clerk", SMTP: "SMTP" };

/** Catalog group names arrive in title case or as provider types ("CLERK"). */
function eventGroupLabel(group: Pick<EventGroup, "type" | "name">) {
	if (group.type === "integration")
		return PROVIDER_NAMES[group.name] ?? group.name;
	return group.name
		.split(" ")
		.map((word, index) => {
			if (ACRONYMS.has(word)) return word;
			const lower = word.toLowerCase();
			return index === 0
				? lower.charAt(0).toUpperCase() + lower.slice(1)
				: lower;
		})
		.join(" ");
}

function getGroupIcon(name: string, type: "internal" | "integration") {
	if (type === "integration") return <PlugIcon />;
	const normalized = name.toLowerCase();
	if (normalized.includes("organization")) return <BuildingsIcon />;
	if (normalized.includes("key")) return <KeyIcon />;
	if (normalized.includes("user")) return <UsersIcon />;
	if (normalized.includes("role") || normalized.includes("permission"))
		return <ShieldCheckIcon />;
	if (normalized.includes("licens")) return <CertificateIcon />;
	return <StackIcon />;
}

function withoutSigningSecret(product: ProductResponse): ProductResponse {
	const { events } = product.config;
	if (!events) return product;
	const { signing_secret, ...shown } = events;
	return { ...product, config: { ...product.config, events: shown } };
}

export function ProductEventsForm({
	product,
	onSaved,
}: ProductEventsFormProps) {
	const queryClient = useQueryClient();
	const toast = useToast();
	const [revealedSecret, setRevealedSecret] = React.useState<string | null>(
		null,
	);
	const [searchQuery, setSearchQuery] = React.useState("");
	const [filterType, setFilterType] = React.useState<
		"all" | "internal" | "integration"
	>("all");
	const prevProductRef = React.useRef(product);
	const eventsInitializedRef = React.useRef(false);

	const hadEvents = Boolean(product.config.events?.endpoint_url);

	const catalogQuery = useQuery({
		...getProductEventsCatalogOptions({
			path: { product_id: product.id },
		}),
	});

	const form = useForm({
		defaultValues: formValues(product, catalogQuery.data?.items),
		onSubmit: async ({ value }) => {
			const result = eventsFormSchema.safeParse(value);
			if (!result.success) {
				return;
			}
			await onSubmit(result.data);
		},
		validators: {
			onChange: eventsFormSchema,
			onSubmit: eventsFormSchema,
		},
	});

	const updateMutation = useMutation({
		...updateProductMutation(),
		onSuccess: async (updated) => {
			const queryKey = getProductQueryKey({
				path: { product_id: product.id },
			});
			await storeSaved<ProductResponse>(
				queryClient,
				queryKey,
				withoutSigningSecret(updated),
			);
			form.reset(formValues(updated, catalogQuery.data?.items));
			void queryClient.invalidateQueries({ queryKey });
			onSaved?.();
			const generatedSecret = updated.config.events?.signing_secret;
			if (generatedSecret) {
				setRevealedSecret(generatedSecret);
				toast.show({
					tone: "success",
					title: "Store the event signing secret now. It is not shown again.",
				});
				return;
			}
			if (updated.config.events?.endpoint_url) {
				toast.show({ tone: "success", title: "Event endpoint saved" });
				return;
			}
			toast.show({ tone: "success", title: "Event endpoint cleared" });
		},
		onError: (error) => {
			toast.show({
				tone: "critical",
				title: "The event endpoint was not saved",
				description:
					getApiErrorMessage(error) ?? "The request did not finish. Try again.",
			});
		},
	});

	const onSubmit = async (values: EventsFormData) => {
		const endpointUrl = values.eventsEndpointUrl.trim();
		if (!endpointUrl && !hadEvents) {
			return;
		}
		if (endpointUrl && !catalogQuery.data) {
			toast.show({
				tone: "critical",
				title: "Load the event catalog before saving this endpoint",
			});
			return;
		}
		const updateData: ProductRequest = {
			name: product.name,
			config: {
				organization_api_keys: {
					prefix: product.config.organization_api_keys.prefix,
				},
				events: {
					endpoint_url: endpointUrl,
					events: endpointUrl ? values.events : [],
				},
			},
		};

		await updateMutation.mutateAsync({
			path: { product_id: product.id },
			body: updateData,
		});
	};

	React.useEffect(() => {
		const previousProduct = prevProductRef.current;
		prevProductRef.current = product;
		if (!eventsInitializedRef.current && catalogQuery.data?.items) {
			eventsInitializedRef.current = true;
			if (form.state.isDirty && !product.config.events) {
				form.setFieldValue(
					"events",
					catalogQuery.data.items.map((item) => item.type),
				);
			} else if (!form.state.isDirty) {
				form.reset(formValues(product, catalogQuery.data.items));
			}
			return;
		}
		if (previousProduct !== product && !form.state.isDirty) {
			form.reset(formValues(product, catalogQuery.data?.items));
		}
	}, [product, catalogQuery.data?.items, form]);

	const groups = React.useMemo<EventGroup[]>(() => {
		const items = catalogQuery.data?.items ?? [];
		const map = new Map<string, EventGroup>();

		for (const item of items) {
			const key = `${item.group_type}:${item.group_name}`;
			let group = map.get(key);
			if (!group) {
				group = {
					type: item.group_type,
					name: item.group_name,
					events: [],
				};
				map.set(key, group);
			}
			group.events.push(item);
		}

		return Array.from(map.values()).sort((a, b) => {
			if (a.type !== b.type) {
				return a.type === "internal" ? -1 : 1;
			}
			return a.name.localeCompare(b.name);
		});
	}, [catalogQuery.data?.items]);

	const totalCatalogEvents = catalogQuery.data?.items?.length ?? 0;
	const internalEventsCount = React.useMemo(
		() =>
			(catalogQuery.data?.items ?? []).filter(
				(item) => item.group_type === "internal",
			).length,
		[catalogQuery.data?.items],
	);
	const integrationEventsCount = React.useMemo(
		() =>
			(catalogQuery.data?.items ?? []).filter(
				(item) => item.group_type === "integration",
			).length,
		[catalogQuery.data?.items],
	);

	const filteredGroups = React.useMemo(() => {
		const query = searchQuery.trim().toLowerCase();
		return groups
			.filter((group) => {
				if (filterType === "all") return true;
				return group.type === filterType;
			})
			.map((group) => {
				if (!query) return group;
				const matchingEvents = group.events.filter(
					(e) =>
						e.name.toLowerCase().includes(query) ||
						e.type.toLowerCase().includes(query) ||
						e.description.toLowerCase().includes(query),
				);
				return {
					...group,
					events: matchingEvents,
				};
			})
			.filter((group) => group.events.length > 0);
	}, [groups, filterType, searchQuery]);

	const handleReset = () => {
		form.reset(formValues(product, catalogQuery.data?.items));
	};

	const deliveryStatus = product.config.events?.delivery_status;
	const failedCalls = product.config.events?.consecutive_failed_calls ?? 0;

	return (
		<form
			onSubmit={(e) => {
				e.preventDefault();
				e.stopPropagation();
				void form.handleSubmit();
			}}
		>
			<form.Field name="events">
				{(eventsField) => {
					const selectedEvents = eventsField.state.value ?? [];
					const isAllSelected =
						totalCatalogEvents > 0 &&
						totalCatalogEvents === selectedEvents.length;

					const toggleGroup = (group: EventGroup) => {
						const groupTypes = group.events.map((e) => e.type);
						const allInGroupSelected = groupTypes.every((t) =>
							selectedEvents.includes(t),
						);
						const next = allInGroupSelected
							? selectedEvents.filter((t) => !groupTypes.includes(t))
							: Array.from(new Set([...selectedEvents, ...groupTypes]));
						eventsField.handleChange(next);
					};

					const setGroupSelection = (group: EventGroup, chosen: string[]) => {
						const groupTypes = group.events.map((e) => e.type);
						eventsField.handleChange([
							...selectedEvents.filter((t) => !groupTypes.includes(t)),
							...chosen,
						]);
					};

					const selectAll = () => {
						const allTypes =
							catalogQuery.data?.items?.map((item) => item.type) ?? [];
						eventsField.handleChange(allTypes);
					};

					const deselectAll = () => {
						eventsField.handleChange([]);
					};

					return (
						<Stack gap={0}>
							<FormSection
								title="Endpoint configuration"
								description="Where Anchor delivers signed JSON payloads when product events occur."
							>
								{hadEvents && deliveryStatus ? (
									<Alert
										tone={deliveryStatus === "failed" ? "critical" : "neutral"}
										title="Delivery status"
										live={deliveryStatus === "failed" ? "assertive" : "polite"}
									>
										{deliveryStatus === "failed"
											? `Last call failed · ${failedCalls} consecutive failed ${failedCalls === 1 ? "call" : "calls"}. Anchor attempts each event up to six times.`
											: deliveryStatus === "succeeded"
												? "Last call succeeded."
												: "No delivery attempts yet."}
									</Alert>
								) : null}
								{revealedSecret ? (
									<Stack gap={3}>
										<Alert tone="warning" title="New signing secret minted">
											Store this secret in your webhook handler. It validates
											payload signatures in the webhook-signature header. For
											security, it cannot be revealed again.
										</Alert>
										<CodeBlock code={revealedSecret} title="Signing secret" />
									</Stack>
								) : null}

								<form.Field name="eventsEndpointUrl">
									{(urlField) => (
										<Field
											label="Event endpoint URL"
											disabled={updateMutation.isPending}
											description={`Anchor POSTs signed catalog events here. Leave empty to clear the endpoint. Production requires HTTPS. Anchor mints the signing secret on first save.${
												product.config.events?.signing_secret_obfuscated
													? ` Stored secret: ${product.config.events.signing_secret_obfuscated}.`
													: ""
											}`}
											error={fieldErrorMessage(urlField)}
										>
											<Input
												mono
												leading={<GlobeIcon />}
												name={urlField.name}
												placeholder="https://api.yourdomain.com/webhooks/anchor"
												value={urlField.state.value}
												onValueChange={(value) => urlField.handleChange(value)}
												onBlur={urlField.handleBlur}
											/>
										</Field>
									)}
								</form.Field>
							</FormSection>

							<FormSection
								title="Event subscriptions"
								description="Select the internal and integration events Anchor delivers to your endpoint."
							>
								<div className="flex items-center justify-between gap-2">
									<Badge>{selectedEvents.length} selected</Badge>
									<Button
										size="sm"
										onClick={isAllSelected ? deselectAll : selectAll}
										disabled={
											totalCatalogEvents === 0 || updateMutation.isPending
										}
									>
										{isAllSelected ? "Deselect all" : "Select all"}
									</Button>
								</div>
								<Input
									aria-label="Filter events"
									leading={<MagnifyingGlassIcon />}
									placeholder="Filter events by name, code, or description..."
									value={searchQuery}
									onValueChange={setSearchQuery}
								/>
								<SegmentedControl
									label="Event type"
									value={filterType}
									onValueChange={(next) =>
										setFilterType(next as "all" | "internal" | "integration")
									}
									items={[
										{ value: "all", label: `All (${totalCatalogEvents})` },
										{
											value: "internal",
											label: `Internal (${internalEventsCount})`,
										},
										{
											value: "integration",
											label: `Integrations (${integrationEventsCount})`,
										},
									]}
								/>

								{catalogQuery.isLoading ? (
									<div aria-busy="true">
										<Skeleton shape="rect" height="xl" />
									</div>
								) : catalogQuery.isError && !catalogQuery.data ? (
									<Alert
										tone="critical"
										title="Event catalog unavailable"
										action={
											<Button
												size="sm"
												onClick={() => void catalogQuery.refetch()}
											>
												Retry
											</Button>
										}
									>
										Load the catalog before saving an endpoint.
									</Alert>
								) : filteredGroups.length === 0 ? (
									<EmptyState
										size="sm"
										icon={<BroadcastIcon />}
										title="No events found"
										description={`No catalog events match "${searchQuery}".`}
									/>
								) : (
									<Stack gap={6}>
										{filteredGroups.map((group) => {
											const groupTypes = group.events.map((e) => e.type);
											const selectedInGroup = groupTypes.filter((t) =>
												selectedEvents.includes(t),
											);
											const allGroupSelected =
												selectedInGroup.length === groupTypes.length &&
												groupTypes.length > 0;

											return (
												<div key={`${group.type}:${group.name}`}>
													<div className="flex items-center justify-between border-b border-border-subtle py-2">
														<div className="flex items-center gap-2 text-accent-text">
															{getGroupIcon(group.name, group.type)}
															<Text as="span" tone="default">
																{eventGroupLabel(group)}
															</Text>
														</div>
														<div className="flex items-center gap-3">
															<Text as="span" mono size="xs" tone="muted">
																{selectedInGroup.length}/{group.events.length}
															</Text>
															<Button
																variant="ghost"
																size="sm"
																disabled={updateMutation.isPending}
																onClick={() => toggleGroup(group)}
															>
																{allGroupSelected ? "Deselect" : "Select all"}
															</Button>
														</div>
													</div>
													<CheckboxGroup
														aria-label={eventGroupLabel(group)}
														disabled={updateMutation.isPending}
														value={selectedInGroup}
														onValueChange={(chosen) =>
															setGroupSelection(group, chosen)
														}
													>
														<div className="divide-y divide-border-subtle">
															{group.events.map((event) => (
																<div key={event.type} className="py-2">
																	<Checkbox
																		value={event.type}
																		label={
																			<>
																				{event.name}{" "}
																				<Text
																					as="span"
																					mono
																					size="xs"
																					tone="muted"
																				>
																					{event.type}
																				</Text>
																			</>
																		}
																		description={event.description}
																	/>
																</div>
															))}
														</div>
													</CheckboxGroup>
												</div>
											);
										})}
									</Stack>
								)}
							</FormSection>

							<form.Subscribe
								selector={(state) =>
									[
										state.canSubmit,
										state.isSubmitting,
										state.isDirty,
										state.isValidating,
										state.isValid,
										state.values.eventsEndpointUrl,
									] as const
								}
							>
								{([
									canSubmit,
									isSubmitting,
									isDirty,
									isValidating,
									isValid,
									endpointUrl,
								]) =>
									isDirty || updateMutation.isPending ? (
										<FormActions label="Unsaved event settings">
											<Text as="span" size="sm" tone="muted">
												Unsaved changes
											</Text>
											<Button
												disabled={updateMutation.isPending}
												onClick={handleReset}
											>
												Discard
											</Button>
											<Button
												variant="solid"
												tone="accent"
												type="submit"
												loading={updateMutation.isPending || isSubmitting}
												disabled={
													!canSubmit ||
													isSubmitting ||
													!isValid ||
													isValidating ||
													(Boolean(endpointUrl.trim()) && !catalogQuery.data) ||
													updateMutation.isPending
												}
											>
												Save endpoint
											</Button>
										</FormActions>
									) : null
								}
							</form.Subscribe>
						</Stack>
					);
				}}
			</form.Field>
		</form>
	);
}
