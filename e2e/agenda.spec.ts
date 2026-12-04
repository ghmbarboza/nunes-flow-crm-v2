import { test, expect } from "@playwright/test";

/**
 * Sprint 12 B11: Configurações > Agenda (política da IA, lembrete) e página
 * Agenda (nova reunião, cancelar pelo menu, com confirmação).
 */
test("Configurações > Agenda: salva a política; página Agenda: marca e cancela uma reunião", async ({ page }) => {
  test.setTimeout(120_000);
  const marca = Date.now().toString().slice(-6);

  await page.goto("/settings/agenda");
  await expect(page.getByTestId("agenda-settings")).toBeVisible();
  await expect(page.getByTestId("agenda-calendar")).toBeVisible();
  await expect(page.getByTestId("agenda-policy")).toBeVisible();
  await page.getByTestId("policy-notice").fill("90");
  await page.getByTestId("policy-save").click();
  await expect(page.getByText("Regras da agenda salvas.")).toBeVisible();

  // Respostas com erro do banco aparecem no log do teste (o toast some antes do snapshot).
  page.on("response", async (r) => {
    if (r.url().includes("/rest/v1/appointments") || r.url().includes("/functions/v1/calendar")) console.log("[rede]", r.request().method(), r.status(), r.url().slice(0, 120), r.status() >= 400 ? await r.text().catch(() => "") : "");
  });
  page.on("pageerror", (e) => console.log("[pageerror]", e.message));
  page.on("console", (m) => { if (m.type() === "error") console.log("[console]", m.text().slice(0, 300)); });
  await page.goto("/agenda");
  await expect(page.getByTestId("agenda-page")).toBeVisible();
  await page.getByTestId("agenda-new").click();
  await expect(page.getByTestId("agenda-dialog")).toBeVisible();
  await page.getByTestId("agenda-title").fill(`E2E reunião ${marca}`);
  // Horário único por execução: o dono não pode ter duas reuniões no mesmo horário.
  const inicio = new Date(Date.now() + 3 * 60 * 60_000 + (Number(marca) % 600) * 60_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  await page.getByTestId("agenda-start").fill(`${inicio.getFullYear()}-${pad(inicio.getMonth() + 1)}-${pad(inicio.getDate())}T${pad(inicio.getHours())}:${pad(inicio.getMinutes())}`);
  await page.getByTestId("agenda-save").click();
  await expect(page.getByTestId("agenda-dialog")).toBeHidden();

  // Sem "Reunião marcada." solto: na semana da tela a reunião acende na lista; fora
  // dela, o aviso diz o dia, e aí a semana seguinte mostra a reunião.
  const item = page.getByText(`E2E reunião ${marca}`);
  const aviso = page.getByText(/^Reunião marcada para /);
  await expect(item.or(aviso).first()).toBeVisible({ timeout: 15_000 });
  if (await aviso.isVisible()) await page.getByRole("button", { name: "Próxima semana" }).click();
  await expect(item).toBeVisible({ timeout: 15_000 });
  const linha = page.locator('[data-testid^="agenda-item-"]', { hasText: `E2E reunião ${marca}` });
  await expect(linha).toContainText("Marcada");

  // Cancelar mora no "..." e pede confirmação.
  await linha.getByTestId("agenda-mais").click();
  await page.getByTestId("agenda-cancel").click();
  await expect(page.getByRole("alertdialog", { name: "Cancelar esta reunião?" })).toBeVisible();
  await page.getByTestId("agenda-cancel-confirmar").click();
  await expect(linha).toContainText("Cancelada");
});
