import { Field, Grid, Input, Select, Stack } from "@nanostackorg/design-system";

export interface SmtpFormState {
	host: string;
	port: string;
	encryption: string;
	authMethod: string;
	username: string;
	password: string;
	fromAddress: string;
	fromName: string;
	replyTo: string;
	enabled: boolean;
}

export function SmtpConfigForm({
	form,
	setField,
	errors,
	isNew,
}: {
	form: SmtpFormState;
	setField: <K extends keyof SmtpFormState>(
		key: K,
		value: SmtpFormState[K],
	) => void;
	errors: Partial<Record<keyof SmtpFormState, string>>;
	isNew: boolean;
}) {
	return (
		<Stack gap={4}>
			<div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_120px]">
				<Field label="Host *" error={errors.host}>
					<Input
						placeholder="smtp.protonmail.ch"
						mono
						value={form.host}
						onChange={(e) => setField("host", e.target.value)}
					/>
				</Field>
				<Field label="Port *" error={errors.port}>
					<Input
						placeholder="587"
						inputMode="numeric"
						value={form.port}
						onChange={(e) => setField("port", e.target.value)}
					/>
				</Field>
			</div>

			<Grid columns={{ min: 200 }}>
				<Field label="Encryption">
					<Select
						items={[
							{ value: "STARTTLS", label: "STARTTLS (587)" },
							{ value: "TLS", label: "Implicit TLS (465)" },
							{ value: "NONE", label: "None (dev only)" },
						]}
						value={form.encryption}
						onValueChange={(v) => setField("encryption", v ?? "")}
					/>
				</Field>
				<Field label="Auth Method">
					<Select
						items={[
							{ value: "PLAIN", label: "PLAIN" },
							{ value: "LOGIN", label: "LOGIN" },
						]}
						value={form.authMethod}
						onValueChange={(v) => setField("authMethod", v ?? "")}
					/>
				</Field>
			</Grid>

			<Field label="Username *" error={errors.username}>
				<Input
					placeholder="you@proton.me"
					autoComplete="off"
					value={form.username}
					onChange={(e) => setField("username", e.target.value)}
				/>
			</Field>

			<Field label={isNew ? "Password *" : "Password"} error={errors.password}>
				<Input
					type="password"
					autoComplete="new-password"
					placeholder={
						isNew
							? "SMTP token or app password"
							: "Leave blank to keep existing"
					}
					value={form.password}
					onChange={(e) => setField("password", e.target.value)}
				/>
			</Field>

			<Grid columns={{ min: 200 }}>
				<Field label="From Address *" error={errors.fromAddress}>
					<Input
						placeholder="you@proton.me"
						value={form.fromAddress}
						onChange={(e) => setField("fromAddress", e.target.value)}
					/>
				</Field>
				<Field label="From Name">
					<Input
						placeholder="Your App"
						value={form.fromName}
						onChange={(e) => setField("fromName", e.target.value)}
					/>
				</Field>
			</Grid>

			<Field label="Reply-To">
				<Input
					placeholder="support@yourapp.com (optional)"
					value={form.replyTo}
					onChange={(e) => setField("replyTo", e.target.value)}
				/>
			</Field>
		</Stack>
	);
}
