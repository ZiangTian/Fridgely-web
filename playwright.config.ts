import { defineConfig } from "@playwright/test";

// End-to-end checks of the everyday flows, against the dev server. Each test starts from
// a fresh in-memory kitchen (?memory=1), so runs never touch saved data.
// The tests reuse the project's dev server if one is running (Vite allows only one per
// project), and start one otherwise. PORT picks another port, e.g. for a second checkout.
const port = Number(process.env.PORT ?? 5173);

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  reporter: "list",
  use: {
    baseURL: `http://localhost:${port}/`,
    viewport: { width: 390, height: 844 },
    trace: "retain-on-failure",
  },
  webServer: {
    command: `npx vite --port ${port} --strictPort`,
    url: `http://localhost:${port}/`,
    reuseExistingServer: true,
  },
});
