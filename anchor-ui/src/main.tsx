import { StrictMode } from "react";
import ReactDOM from "react-dom/client";

import "./styles.css";
import { AppDesignSystemProvider } from "@/components/layout/theme/AppDesignSystemProvider";
import { ThemeSettingProvider } from "@/components/layout/theme/ThemeSetting";
import { ThemeShortcut } from "@/components/layout/theme/ThemeShortcut";
import type { router } from "@/routeTree";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import App from "./App";
import { client } from "./client/client.gen";
import reportWebVitals from "./reportWebVitals";

const baseURL = import.meta.env.VITE_API_BASE_URL || "";
if (!baseURL && import.meta.env.DEV) {
	console.warn(
		"VITE_API_BASE_URL environment variable is not set. API calls might fail.",
	);
}

client.setConfig({
	baseUrl: baseURL,
});

declare module "@tanstack/react-router" {
	interface Register {
		router: typeof router;
	}
}

const queryClient = new QueryClient();

const rootElement = document.getElementById("app");
if (rootElement && !rootElement.innerHTML) {
	const root = ReactDOM.createRoot(rootElement);
	root.render(
		<StrictMode>
			<ThemeSettingProvider defaultTheme="system">
				<ThemeShortcut />
				<AppDesignSystemProvider>
					<QueryClientProvider client={queryClient}>
						<App />
					</QueryClientProvider>
				</AppDesignSystemProvider>
			</ThemeSettingProvider>
		</StrictMode>,
	);
}

reportWebVitals();
