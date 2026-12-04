import { loginMutation } from "@/client/@tanstack/react-query.gen";
import { fieldErrorMessage } from "@/components/common/FormValidationError";
import { type AuthClaims, useAuth } from "@/context/auth/AuthContext";
import { loginRoute } from "@/routes/platform/login";
import { registerRoute } from "@/routes/platform/register";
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
import { useMutation } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { jwtDecode } from "jwt-decode";
import { flushSync } from "react-dom";
import { z } from "zod";

const loginFormSchema = z.object({
	email: z.email("Invalid email address"),
	password: z.string().min(1, "Password is required"),
});

type LoginFormData = z.infer<typeof loginFormSchema>;

export function LoginForm() {
	const toast = useToast();
	const { login, handleSuccessfulAuth } = useAuth();
	const searchParams = useSearch({ from: loginRoute.id });

	const form = useForm({
		defaultValues: {
			email: "",
			password: "",
		} as LoginFormData,
		onSubmit: async ({ value }) => {
			const result = loginFormSchema.safeParse(value);
			if (!result.success) {
				return;
			}
			await onSubmit(value);
		},
		validators: {
			onChange: loginFormSchema,
			onSubmit: loginFormSchema,
		},
	});

	const { mutate: loginUser, isPending: isLoggingIn } = useMutation({
		...loginMutation({
			credentials: "include",
		}),
		onSuccess: (data) => {
			toast.show({ tone: "success", title: "Login successful!" });
			try {
				const claims = jwtDecode(data.accessToken);
				flushSync(() => login(data.accessToken, claims as AuthClaims));
				handleSuccessfulAuth(searchParams.redirect);
			} catch (e) {
				toast.show({
					tone: "critical",
					title: "Failed to decode login token.",
				});
				return;
			}
		},
		onError: (err) => {
			if (err.errors && err.errors.length > 0) {
				const errorMessage = err.errors[0].message;
				toast.show({ tone: "critical", title: errorMessage });
				return;
			}

			toast.show({
				tone: "critical",
				title: "An error occurred during login.",
			});
		},
	});

	const onSubmit = async (values: LoginFormData) => {
		loginUser({
			body: {
				email: values.email,
				password: values.password,
			},
		});
	};

	return (
		<Card>
			<Stack gap={6}>
				<Stack gap={2}>
					<Heading level={1}>Login to your account</Heading>
					<Text tone="muted" size="sm">
						Enter your email below to login to your account
					</Text>
				</Stack>

				<form
					onSubmit={(e) => {
						e.preventDefault();
						e.stopPropagation();
						form.handleSubmit();
					}}
				>
					<Stack gap={6}>
						<form.Field name="email">
							{(field) => (
								<Field label="Email" error={fieldErrorMessage(field)}>
									<Input
										type="email"
										placeholder="m@example.com"
										value={field.state.value}
										onValueChange={(value) => field.handleChange(value)}
										onBlur={field.handleBlur}
										disabled={isLoggingIn}
									/>
								</Field>
							)}
						</form.Field>

						<form.Field name="password">
							{(field) => (
								<Field
									label="Password"
									description={<Link href="/login">Forgot your password?</Link>}
									error={fieldErrorMessage(field)}
								>
									<Input
										type="password"
										placeholder="••••••••"
										value={field.state.value}
										onValueChange={(value) => field.handleChange(value)}
										onBlur={field.handleBlur}
										disabled={isLoggingIn}
									/>
								</Field>
							)}
						</form.Field>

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
									loading={isLoggingIn || isSubmitting}
								>
									{isLoggingIn || isSubmitting ? "Logging in..." : "Login"}
								</Button>
							)}
						</form.Subscribe>
					</Stack>
				</form>

				<Text size="sm" tone="muted">
					Don&apos;t have an account?{" "}
					<Link
						href={`${registerRoute.fullPath}${searchParams.redirect ? `?${new URLSearchParams({ redirect: searchParams.redirect })}` : ""}`}
					>
						Sign up
					</Link>
				</Text>
			</Stack>
		</Card>
	);
}
