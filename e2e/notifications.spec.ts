import { test, expect } from "@playwright/test";

/** Notificações: Preferências e Modelos (o seletor à vista, com ?secao=). Devolve o que mudou. */
test("Notificações: preferências mostram o telefone e os eventos de atribuição", async ({ page }) => {
  await page.goto("/settings/notifications");
  await expect(page.getByTestId("notifications-phone-hint")).toBeVisible();
  // O telefone se cadastra em Seu perfil.
  await expect(page.getByTestId("notifications-phone-hint").getByRole("link", { name: "Seu perfil" })).toHaveAttribute("href", "/settings/perfil");
  await expect(page.getByText("Negócio atribuído a mim")).toBeVisible();
  await expect(page.getByText("Conversa atribuída a mim")).toBeVisible();
  await expect(page.getByText("E-mail recebido")).toHaveCount(0);
});

test("Notificações > Modelos: personaliza um evento, vê a prévia e restaura o padrão", async ({ page }) => {
  await page.goto("/settings/notifications?secao=modelos");
  await expect(page.getByTestId("notification-templates")).toBeVisible();

  await page.getByTestId("template-event").click();
  await page.getByRole("option", { name: "Negócio atribuído a mim" }).click();

  const titulo = page.getByTestId("template-title");
  const marca = Date.now().toString().slice(-6);
  await titulo.fill(`Chegou negócio para você, {{user.first_name}} ${marca}`);
  await expect(page.getByTestId("template-preview")).toContainText(`Chegou negócio para você, Ana ${marca}`);
  await page.getByTestId("template-save").click();
  await expect(page.getByText("Modelo salvo.")).toBeVisible();

  await page.reload();
  await page.getByTestId("template-event").click();
  await page.getByRole("option", { name: "Negócio atribuído a mim" }).click();
  await expect(page.getByTestId("template-title")).toHaveValue(`Chegou negócio para você, {{user.first_name}} ${marca}`);

  // Restaurar apaga o texto personalizado: pede confirmação e não avisa (os campos voltam na hora).
  await page.getByTestId("template-reset").click();
  await page.getByTestId("template-reset-confirmar").click();
  await expect(page.getByTestId("template-title")).toHaveValue("{{title}}");
  await expect(page.getByTestId("template-origem")).toContainText("Usando o padrão.");
});
