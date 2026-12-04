import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

/**
 * The ten-minute client demo (specification section 9) as an automated journey.
 * Uses the Prana Studio member link; each run creates a fresh guest, so runs never share progress.
 */
const WS = "prana-studio";

async function axe(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(400); // let entrance transitions finish before measuring contrast
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  const serious = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(" ")} ${n.any[0]?.message ?? ""}`))).toEqual([]);
}

async function openNav(page: Page, name: string) {
  const link = page.getByRole("navigation").getByRole("link", { name, exact: true });
  if (!(await link.isVisible())) await page.getByRole("button", { name: /menu/i }).click();
  await link.click();
}

test("the client demo journey", async ({ page }) => {
  // 0 to 1: open the demo link — their name and colours, the Demo banner, the disclaimer.
  await page.goto(`/d/${WS}-demo`);
  await expect(page).toHaveURL(new RegExp(`/w/${WS}/welcome`));
  await expect(page.getByTestId("demo-banner")).toBeVisible();
  await expect(page.getByText("Prana Studio").first()).toBeVisible();
  await expect(page.getByText(/not medical advice/i).first()).toBeVisible();
  await axe(page);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "I agree, continue" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${WS}$`));
  await expect(page.getByTestId("demo-banner")).toBeVisible();
  await axe(page);

  // 1 to 3: advisor with low back pain and high blood pressure.
  await page.goto(`/w/${WS}/advisor`);
  await page.getByRole("checkbox", { name: "Chronic low back pain", exact: true }).check();
  await page.getByRole("checkbox", { name: "High blood pressure", exact: true }).check();
  const recommended = page.getByTestId("recommended");
  await expect(recommended.locator("li").nth(0)).toContainText("Healthy Back");
  await expect(recommended.locator("li").nth(1)).toContainText("Heart and Pressure Balance");
  const seq = page.getByTestId("sequence").locator("li");
  expect(await seq.count()).toBeGreaterThan(3);
  expect(await page.getByTestId("sequence").locator('li:not([data-action="keep"])').count()).toBe(0);
  await axe(page);

  // 3 to 4: tick pregnant (steps change to Modify or Skip with reasons), then chest pain (plan hidden).
  await page.getByLabel(/^Pregnant/).check();
  await expect(page.getByTestId("sequence").locator('li[data-action="modify"], li[data-action="skip"]').first()).toBeVisible();
  await page.getByLabel(/^Chest pain/).check();
  await expect(page.getByTestId("stop-alert")).toBeVisible();
  await expect(page.getByTestId("plan-hidden")).toBeVisible();
  await expect(page.getByTestId("sequence")).toHaveCount(0);
  await page.getByLabel(/^Pregnant/).uncheck();
  await page.getByLabel(/^Chest pain/).uncheck();
  await expect(page.getByTestId("stop-alert")).toHaveCount(0);
  const saveReq = page.waitForRequest("**/api/pathway");
  await page.getByRole("button", { name: "Save package list to my home page" }).click();
  const body = (await saveReq).postDataJSON();
  expect(Object.keys(body).sort()).toEqual(["packageIds", "workspace"]); // health answers never leave the browser
  await expect(page.getByRole("button", { name: "Saved to my home page" })).toBeVisible();

  // 4 to 7: Healthy Back episode 2, jump to Supine twist, then Child's pose.
  await page.goto(`/w/${WS}/packages/P1`);
  await page.getByRole("link", { name: /Play episode|Resume/ }).first().click();
  await expect(page).toHaveURL(new RegExp(`/episodes/healthy-back-02`));
  await expect(page.getByTestId("disclaimer-card")).toBeVisible();
  await page.getByRole("button", { name: "I understand, play episode" }).click();
  await expect(page.getByTestId("disclaimer-card")).toHaveCount(0);
  const chapters = page.getByTestId("chapter-list");
  await chapters.getByRole("button", { name: /Supine twist/ }).click();
  await expect(chapters.getByRole("button", { name: /Supine twist/ })).toHaveAttribute("aria-current", "step");
  await expect(page.getByTestId("pose-card")).toContainText(/twist/i);
  const t1 = await page.getByTestId("player").evaluate((v: HTMLVideoElement) => v.currentTime);
  expect(t1).toBeGreaterThan(170);
  await chapters.getByRole("button", { name: /Child's pose/ }).click();
  await expect(chapters.getByRole("button", { name: /Child's pose/ })).toHaveAttribute("aria-current", "step");
  await expect(page.getByTestId("pose-card")).toContainText(/Balasana|Child/i);
  await expect(page.getByTestId("captions-toggle")).toBeVisible();
  // let a moment of playback happen, then pause so progress is saved
  await page.getByTestId("player").evaluate(async (v: HTMLVideoElement) => { v.muted = true; await v.play().catch(() => {}); });
  await page.waitForTimeout(1500);
  const progressSaved = page.waitForResponse((r) => r.url().endsWith("/api/progress") && r.ok());
  await page.getByTestId("player").evaluate((v: HTMLVideoElement) => v.pause());
  await progressSaved;
  await axe(page);

  // 7 to 8: home — continue watching, progress bar, saved pathway.
  await page.goto(`/w/${WS}`);
  await expect(page.getByTestId("continue-watching")).toContainText(/Healthy Back/);
  await expect(page.getByTestId("continue-watching").getByRole("progressbar")).toBeVisible();
  await expect(page.getByTestId("saved-pathway")).toContainText("Healthy Back");

  // 8 to 9: pose library (36) and the free video library (69, with search).
  await page.goto(`/w/${WS}/poses`);
  await expect(page.getByTestId("pose-grid").locator("li")).toHaveCount(36);
  await axe(page);
  await page.goto(`/w/${WS}/library`);
  await expect(page.getByTestId("library-count")).toContainText("69 videos");
  await page.getByLabel("Search the library").fill("Bhramari");
  await expect(page.getByTestId("library-count")).not.toContainText("69 videos");
  expect(await page.getByTestId("library-card").count()).toBeGreaterThan(0);

  // 9 to 10: mock-buy Calm Mind, then the admin view.
  await page.goto(`/w/${WS}/checkout/P2`);
  await expect(page.getByTestId("no-payment-note")).toBeVisible();
  expect(await page.locator('input[autocomplete^="cc-"], input[name*="card" i]').count()).toBe(0);
  await page.getByRole("button", { name: "Complete demo purchase" }).click();
  await expect(page.getByTestId("checkout-success")).toBeVisible();
  await page.goto(`/w/${WS}/packages/P2`);
  await expect(page.getByText("Unlocked", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Unlock for/ })).toHaveCount(0);

  // The client leaves feedback (read later in the owner console).
  await page.getByRole("button", { name: "Feedback", exact: true }).click();
  await page.getByLabel("Comment (optional)").fill("Lovely demo, the advisor is clear.");
  const fb = page.waitForResponse((r) => r.url().endsWith("/api/feedback") && r.ok());
  await page.getByRole("button", { name: "Send feedback" }).click();
  await fb;

  await page.goto(`/d/${WS}-admin`);
  await expect(page.getByTestId("admin-console")).toBeVisible();
  await expect(page.getByTestId("engagement")).toBeVisible();
  const adminText = (await page.getByTestId("admin-console").innerText()).toLowerCase();
  for (const word of ["back pain", "blood pressure", "pregnan", "chest pain"]) expect(adminText).not.toContain(word);
  await expect(page.getByTestId("demo-banner")).toBeVisible();
  await axe(page);
});

test("workspaces are isolated and expired links explain themselves", async ({ page }) => {
  await page.goto(`/d/${WS}-demo`);
  await page.goto(`/w/acme-wellbeing`);
  await expect(page.getByText(/not found/i).first()).toBeVisible();
  await page.goto(`/d/no-such-link`);
  await expect(page).toHaveURL(/\/expired/);
  await expect(page.getByTestId("demo-banner")).toBeVisible();
});

test("owner console: feedback, links and reset", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("owner@yoginama.demo");
  await page.getByLabel("Password").fill("yoginama-owner");
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await page.goto("/owner");
  await expect(page.getByTestId("workspace-list")).toContainText("Prana Studio");
  await expect(page.getByTestId("workspace-list")).toContainText("Sanjeevani Clinic");
  await expect(page.getByTestId("workspace-list")).toContainText("Acme Wellbeing");
  await expect(page.getByTestId("feedback-inbox")).toContainText("Lovely demo");
  await axe(page);
});
