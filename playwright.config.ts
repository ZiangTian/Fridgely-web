import { defineConfig } from "@playwright/test";

// End-to-end checks of the everyday flows, against the dev server. Each test starts from
// a fresh in-memory kitchen (?memory=1), so runs never touch saved data.
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:5173/",
    viewport: { width: 390, height: 844 },
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npx vite --port 5173 --strictPort --host 127.0.0.1",
    url: "http://127.0.0.1:5173/",
    reuseExistingServer: true,
  },
});
