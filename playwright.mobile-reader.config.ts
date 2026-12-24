import { defineConfig, devices } from "@playwright/test";

// The iPhone reader runs in WebKit (what Chrome on iOS uses), served by the
// real Cloudflare Worker locally through `wrangler dev`.
// PW_WEBKIT_PATH points at another installed WebKit build when the matching one is missing.
const launchOptions = process.env.PW_WEBKIT_PATH ? { executablePath: process.env.PW_WEBKIT_PATH } : {};

export default defineConfig({
  testDir: "./tests/mobile-reader",
  timeout: 30_000,
  retries: 0,
  // Keep request mocks in control. Offline tests opt in to the real service worker.
  use: { serviceWorkers: "block", baseURL: "http://127.0.0.1:8799" },
  projects: [
    { name: "desktop", use: { browserName: "chromium", viewport: { width: 1280, height: 900 } } },
    { name: "iphone", use: { ...devices["iPhone 15"], browserName: "webkit", launchOptions } },
    {
      name: "unfolded",
      use: { browserName: "webkit", viewport: { width: 820, height: 980 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, launchOptions }
    }
  ],
  webServer: {
    command: "npm run -s build:mobile-reader && npx wrangler dev -c mobile-reader/wrangler.jsonc --port 8799 --ip 127.0.0.1",
    url: "http://127.0.0.1:8799",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000
  }
});
