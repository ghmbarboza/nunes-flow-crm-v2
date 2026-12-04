import { test, expect } from "@playwright/test";

test("cria um modelo de e-mail e exclui no fim", async ({ page }) => {
  await page.goto("/email-templates");
  await expect(page.getByRole("heading", { name: "Modelos de e-mail", level: 1 })).toBeVisible();

  const name = `Modelo E2E ${Date.now()}`;

  await page.getByTestId("template-new").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Novo modelo" })).toBeVisible();
  await dialog.locator("#tpl-name").fill(name);
  await dialog.locator("#tpl-subject").fill("Assunto do teste E2E");
  await dialog.locator("#tpl-body").fill("<p>Olá, teste e2e.</p>");
  await dialog.getByRole("button", { name: "Criar modelo" }).click();

  // Sem aviso: a lista mostra o modelo novo na hora, em destaque.
  await expect(dialog).toBeHidden();
  const linha = page.getByTestId("template-row").filter({ hasText: name });
  await expect(linha).toBeVisible();

  // O teardown global não limpa modelos de e-mail: o teste apaga o que criou, pela tela.
  await linha.hover();
  await linha.getByRole("button", { name: `Ações para ${name}` }).click();
  await page.getByRole("menuitem", { name: "Excluir" }).click();
  await page.getByTestId("template-excluir-confirmar").click();
  await expect(linha).toHaveCount(0);
});
