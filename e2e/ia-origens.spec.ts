import { test, expect } from "@playwright/test";

/** Sprint 12 B4: IA > Por origem cria, reabre e remove um perfil (com a confirmação). Devolve o que mudou. */
test("IA > Por origem: cria um perfil, reabre e remove", async ({ page }) => {
  const marca = Date.now().toString().slice(-6);
  const origem = `e2e_origem_${marca}`;

  await page.goto("/settings/ia");
  await page.getByTestId("ai-tab-origens").click();
  await expect(page.getByTestId("source-profiles")).toBeVisible();

  await page.getByTestId("source-profile-new").click();
  await page.getByTestId("source-profile-source").fill(origem);
  await page.locator("#sp-label").fill("Origem E2E");
  await page.getByTestId("source-profile-instruction").fill("Sempre ofereça a demonstração gratuita.");
  await page.getByTestId("source-profile-save").click();
  // A linha nova aparece na lista (destacada), sem aviso de sucesso.
  await expect(page.getByTestId(`source-profile-${origem}`)).toContainText("Origem E2E");

  await page.reload();
  await page.getByTestId("ai-tab-origens").click();
  await expect(page.getByTestId(`source-profile-${origem}`)).toContainText("demonstração gratuita");

  // Remover pede confirmação; a linha sai da lista, sem aviso de sucesso.
  await page.getByTestId(`source-profile-${origem}`).getByRole("button", { name: "Ações para Origem E2E" }).click();
  await page.getByRole("menuitem", { name: "Remover" }).click();
  await expect(page.getByText("Remover este perfil?")).toBeVisible();
  await page.getByTestId("source-profile-remover-confirmar-sim").click();
  await expect(page.getByTestId(`source-profile-${origem}`)).toHaveCount(0);
});
