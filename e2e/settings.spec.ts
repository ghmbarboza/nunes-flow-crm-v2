import { test, expect } from "@playwright/test";

test("configurações: abre o item pela entrada, volta e salva o perfil", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Configurações", level: 1 })).toBeVisible();

  // O cartão abre a página do item, no endereço dele (não é só estado local).
  await page.getByRole("link", { name: "Notificações", exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/notifications$/);
  await expect(page.getByRole("heading", { name: "Notificações", level: 1 })).toBeVisible();

  // "Configurações", em cima, volta à entrada.
  await page.getByTestId("config-voltar").click();
  await expect(page).toHaveURL(/\/settings$/);

  // O endereço antigo do Geral leva a Seu perfil.
  await page.goto("/settings/general");
  await expect(page).toHaveURL(/\/settings\/perfil$/);
  await expect(page.getByRole("heading", { name: "Seu perfil", level: 1 })).toBeVisible();

  // Salvar em Seu perfil: altera o telefone (campo pouco sensível) e salva.
  const phoneField = page.locator("#full_name");
  await expect(phoneField).not.toHaveValue(""); // garante que o perfil já carregou
  // Altera o telefone e DEVOLVE o original: a versão antiga deixava um número
  // aleatório no perfil real a cada execução.
  const telefone = page.locator("#phone");
  const original = await telefone.inputValue();
  await telefone.fill(`(11) 9${Date.now().toString().slice(-8)}`);
  await page.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(page.getByText("Informações atualizadas com sucesso.")).toBeVisible();

  await telefone.fill(original);
  // Espera a gravação, não o toast: o toast do 1º salvamento ainda está na tela e
  // o reload saía antes do 2º chegar ao banco, deixando o número aleatório no perfil.
  const gravou = page.waitForResponse((r) => r.url().includes("/rest/v1/profiles") && r.request().method() === "PATCH");
  await page.getByRole("button", { name: "Salvar alterações" }).click();
  expect((await gravou).ok()).toBe(true);
  await page.reload();
  await expect(page.locator("#phone")).toHaveValue(original);
});
