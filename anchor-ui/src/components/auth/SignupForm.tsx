import { registerMutation } from "@/client/@tanstack/react-query.gen";
import { fieldErrorMessage } from "@/components/common/FormValidationError";
import { type AuthClaims, useAuth } from "@/context/auth/AuthContext";
import { loginRoute } from "@/routes/platform/login";
import {
	Button,
	Card,
	Field,
	Heading,
	Input,
	Link,
	Stack,
	Text,
	useToast,
} from "@nanostackorg/design-system";
import { useForm } from "@tanstack/react-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { jwtDecode } from "jwt-decode";
import { flushSync } from "react-dom";
import { z } from "zod";

const signupFormSchema = z
	.object({
		email: z.email("Invalid email address"),
		password: z
			.string()
			.min(8, "Password must be at least 8 characters")
			.regex(
				/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).+$/,
				"Password must contain at least one uppercase letter, one lowercase letter, one digit, and one special character",
			),
		confirmPassword: z.string().min(1, "Please confirm your password"),
		organizationName: z
			.string()
			.min(2, "Organization name must be at least 2 characters")
			.max(100, "Organization name must be less than 100 characters")
			.trim()
			.optional(),
	})
	.refine((data) => data.password === data.confirmPassword, {
		message: "Passwords do not match",
		path: ["confirmPassword"],
	});

type SignupFormData = z.infer<typeof signupFormSchema>;

interface SignupFormProps {
	variant?: "register" | "init";
	email?: string;
	tenantId?: string;
	invitationCode?: string;
	title?: string;
	description?: string;
	submitText?: string;
	showLoginLink?: boolean;
}

export function SignupForm({
	variant = "register",
	title,
	description,
	submitText,
	showLoginLink = true,
	...props
}: SignupFormProps) {
	const toast = useToast();
	const queryClient = useQueryClient();
	const navigate = useNavigate();
	const { login, handleSuccessfulAuth } = useAuth();
	const redirect = useRouterState({
		select: (state) => {
			const search = state.location.search as { redirect?: unknown };
			return typeof search.redirect === "string" ? search.redirect : undefined;
		},
	});

	const isInit = variant === "init";

	const form = useForm({
		defaultValues: {
			email: props.email || "",
			password: "",
			confirmPassword: "",
			...(isInit && { organizationName: "" }),
		} as SignupFormData,
		onSubmit: async ({ value }) => {
			const result = signupFormSchema.safeParse(value);
			if (!result.success) {
				return;
			}
			await onSubmit(value);
		},
		validators: {
			onChange: signupFormSchema,
			onSubmit: signupFormSchema,
		},
	});

	const { mutate: registerUser, isPending: isRegistering } = useMutation({
		...registerMutation({ credentials: "include" }),
		onSuccess: (data) => {
			if (isInit) {
				queryClient.setQueryData(
					["health"],
					(previous: Record<string, unknown> | undefined) => ({
						...previous,
						tenant_initialized: true,
					}),
				);
			}
			const successMessage = isInit
				? "Anchor is ready! Welcome aboard."
				: "Registration successful!";
			toast.show({ tone: "success", title: successMessage });

			if (!data.accessToken) {
				toast.show({
					tone: "critical",
					title:
						"Registration succeeded, but no session was returned. Please sign in.",
				});
				navigate({ to: "/login" });
				return;
			}

			try {
				const claims = jwtDecode(data.accessToken);
				flushSync(() => login(data.accessToken, claims as AuthClaims));

				if (isInit) {
					navigate({ to: "/" });
				} else {
					handleSuccessfulAuth(redirect);
				}
			} catch (e) {
				const errorMessage = isInit
					? "Setup complete but failed to login automatically."
					: "Your account was created, but Anchor could not sign you in. Log in to continue.";
				toast.show({ tone: "critical", title: errorMessage });
				navigate({ to: "/login" });
			}
		},
		onError: (err) => {
			if (err.errors && err.errors.length > 0) {
				const errorMessage = err.errors[0].message;
				toast.show({ tone: "critical", title: errorMessage });
				return;
			}

			const errorMessage = isInit
				? "An error occurred during setup."
				: "An error occurred during registration.";
			toast.show({ tone: "critical", title: errorMessage });
		},
	});

	const onSubmit = async (values: SignupFormData) => {
		const baseData = {
			email: values.email,
			password: values.password,
			invitation_code: props.invitationCode,
		};

		const requestData =
			isInit && "organizationName" in values
				? { ...baseData, tenant_name: values.organizationName }
				: baseData;

		registerUser({
			body: requestData,
		});
	};

	const defaultTitle = isInit ? "Set up your platform" : "Create an account";
	const defaultDescription = isInit
		? "Create your organization and administrator account"
		: undefined;
	const defaultSubmitText = isInit ? "Launch Anchor" : "Create account";

	const textField = (
		name: "organizationName" | "email" | "password" | "confirmPassword",
		props: {
			label: string;
			type?: "email" | "password";
			placeholder?: string;
			disabled: boolean;
			description?: string;
		},
	) => (
		<form.Field name={name}>
			{(field) => (
				<Field
					label={props.label}
					description={props.description}
					error={fieldErrorMessage(field)}
				>
					<Input
						type={props.type}
						placeholder={props.placeholder}
						value={(field.state.value as string | undefined) ?? ""}
						onValueChange={(value) => field.handleChange(value)}
						onBlur={field.handleBlur}
						disabled={props.disabled}
					/>
				</Field>
			)}
		</form.Field>
	);

	return (
		<Card>
			<Stack gap={6}>
				<Stack gap={2}>
					<Heading level={1}>{title || defaultTitle}</Heading>
					{description || defaultDescription ? (
						<Text tone="muted" size="sm">
							{description || defaultDescription}
						</Text>
					) : null}
				</Stack>

				<form
					onSubmit={(e) => {
						e.preventDefault();
						e.stopPropagation();
						form.handleSubmit();
					}}
				>
					<Stack gap={6}>
						{isInit &&
							textField("organizationName", {
								label: "Organization name",
								placeholder: "Acme Corporation",
								disabled: isRegistering,
							})}
						{textField("email", {
							label: isInit ? "Administrator email" : "Email",
							type: "email",
							placeholder: isInit ? "admin@example.com" : "m@example.com",
							disabled: isRegistering || !!props.email,
						})}
						{textField("password", {
							label: "Password",
							type: "password",
							placeholder: "••••••••",
							disabled: isRegistering,
							description:
								"Must contain uppercase, lowercase, a number, and a special character. At least 8 characters.",
						})}
						{textField("confirmPassword", {
							label: "Confirm password",
							type: "password",
							placeholder: "••••••••",
							disabled: isRegistering,
						})}

						<form.Subscribe
							selector={(state) => [
								state.canSubmit,
								state.isSubmitting,
								state.isDirty,
								state.isValidating,
								state.isValid,
							]}
						>
							{([canSubmit, isSubmitting, isDirty, isValidating, isValid]) => (
								<Button
									variant="solid"
									tone="accent"
									type="submit"
									disabled={
										!canSubmit ||
										isSubmitting ||
										!isValid ||
										isValidating ||
										!isDirty
									}
									width="fill"
									size="lg"
									loading={isRegistering || isSubmitting}
								>
									{isRegistering || isSubmitting
										? isInit
											? "Setting up Anchor..."
											: "Creating Account..."
										: submitText || defaultSubmitText}
								</Button>
							)}
						</form.Subscribe>
					</Stack>
				</form>

				{showLoginLink && (
					<Text size="sm" tone="muted">
						Already have an account?{" "}
						<Link
							href={`${loginRoute.fullPath}${redirect ? `?${new URLSearchParams({ redirect })}` : ""}`}
						>
							Sign in
						</Link>
					</Text>
				)}
			</Stack>
		</Card>
	);
}
