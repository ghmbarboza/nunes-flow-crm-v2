import { test, expect } from "@playwright/test";

/** Sprint 12 B5: aba API cria uma chave (mostrada uma vez) e revoga. */
test("Configurações > API: cria chave com escopos, vê uma vez e revoga", async ({ page }) => {
  const marca = Date.now().toString().slice(-6);
  await page.goto("/settings/api");
  await expect(page.getByTestId("api-settings")).toBeVisible();

  await page.getByTestId("api-key-new").click();
  await page.getByTestId("api-key-name").fill(`E2E chave ${marca}`);
  await page.getByTestId("api-key-create").click();
  const valor = await page.getByTestId("api-key-value").innerText();
  expect(valor).toMatch(/^fcrm_live_[0-9a-f]{64}$/);
  await page.getByRole("button", { name: "Fechar" }).click();

  const linha = page.getByTestId(`api-key-${valor.slice(0, 18)}`);
  await expect(linha).toContainText(`E2E chave ${marca}`);
  // Os escopos pelo nome, numa frase (só o primeiro com maiúscula), não o nome técnico.
  await expect(linha).toContainText("Ler contatos; ler negócios");
  await expect(linha).not.toContainText("contacts:read");
  // Revogar mora no menu da linha e pede confirmação, com o nome entre aspas; Voltar não revoga.
  await linha.getByRole("button", { name: `Ações da chave E2E chave ${marca}` }).click();
  await page.getByRole("menuitem", { name: "Revogar" }).click();
  await expect(page.getByRole("alertdialog", { name: `Revogar a chave "E2E chave ${marca}"?` })).toBeVisible();
  await page.getByRole("button", { name: "Voltar" }).click();
  await expect(linha).toHaveCount(1);
  await linha.getByRole("button", { name: `Ações da chave E2E chave ${marca}` }).click();
  await page.getByRole("menuitem", { name: "Revogar" }).click();
  await page.getByTestId("api-key-revogar-confirmar-sim").click();
  // A linha sai da lista: é o sinal de que revogou (sem aviso solto).
  await expect(linha).toHaveCount(0);
  // O "..." saiu com a linha: o foco vai para Nova chave (ou Criar a primeira chave).
  await expect(page.getByTestId("api-key-new")).toBeFocused();
});

/** Retorno no hover na janela da chave e no endereço da documentação. Não cria chave. */
test("Configurações > API: o escopo e o endereço da documentação respondem ao hover", async ({ page }) => {
  await page.goto("/settings/api");
  await expect(page.getByTestId("api-settings")).toBeVisible();

  const link = page.getByTestId("api-openapi");
  const espessura = () => link.evaluate((el) => getComputedStyle(el).textDecorationThickness);
  const linhaParada = await espessura();
  await link.hover();
  await expect.poll(espessura).not.toBe(linhaParada);

  await page.getByTestId("api-key-new").click();
  const escopo = page.locator("label", { hasText: "Criar e atualizar contatos" });
  const fundo = () => escopo.evaluate((el) => getComputedStyle(el).backgroundColor);
  const parado = await fundo();
  await escopo.hover();
  await expect.poll(fundo).not.toBe(parado);
  await page.getByRole("button", { name: "Cancelar" }).click();
});
