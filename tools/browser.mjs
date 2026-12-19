import { chromium } from "playwright";

// The executable path is an operator-controlled environment setting, never input from a brief.
export function launchBrowser() {
  return chromium.launch(
    process.env.PROOFSHIP_BROWSER_EXECUTABLE
      ? { executablePath: process.env.PROOFSHIP_BROWSER_EXECUTABLE }
      : process.platform === "win32" || process.env.PROOFSHIP_CHROME === "1"
        ? { channel: "chrome" }
        : {},
  );
}
