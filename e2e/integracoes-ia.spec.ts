import { test, expect } from "@playwright/test";

/**
 * Configurações > Integrações > IA: o card mostra a ordem de uso dos provedores
 * e os campos de chave própria. Não cadastra chave: uma chave de teste entraria
 * na frente da fila de atendimento da conta.
 */
test("Integrações: card de IA mostra a fila de provedores e os campos de chave", async ({ page }) => {
  await page.goto("/settings/integrations?integration=ia");

  const fila = page.getByTestId("integration-ia-fila");
  await expect(fila).toBeVisible();
  await expect(fila.getByRole("listitem").last()).toHaveText("IA da plataforma (reserva)");

  for (const servico of ["anthropic", "openai", "gemini"]) {
    await expect(page.getByTestId(`integration-ia-${servico}`)).toBeVisible();
  }
  // Sem nada digitado não há o que salvar.
  await expect(page.getByTestId("integration-ia-salvar")).toBeDisabled();
});

/**
 * Em 1280 a área de conteúdo tem ~1.000 px e os cartões ficam em duas colunas: o nome
 * encolhia até sumir para os selos caberem. Agora os selos descem e o nome fica.
 */
test("Integrações em 1280: o nome de cada cartão aparece, e a linha da IA responde ao hover", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/settings/integrations");

  const linhaIA = page.getByTestId("integration-ia-toggle");
  await expect(linhaIA.getByText("IA: provedor e reserva")).toBeVisible();

  const nomes = page.locator('[data-testid^="integration-"][data-testid$="-nome"]');
  await expect(nomes.first()).toBeVisible();
  const total = await nomes.count();
  expect(total).toBeGreaterThan(5);
  for (let i = 0; i < total; i++) {
    const caixa = await nomes.nth(i).boundingBox();
    expect(caixa?.width ?? 0, `nome ${i} encolhido`).toBeGreaterThan(150);
  }

  const fundo = () => linhaIA.evaluate((el) => getComputedStyle(el).backgroundColor);
  const parado = await fundo();
  await linhaIA.hover();
  await expect.poll(fundo).not.toBe(parado);
});

/**
 * O corpo dos cartões no kit: os endereços que a pessoa cola em outro sistema são campos
 * só de leitura com "Copiar", e os textos não têm travessão. Só lê: não salva nada.
 */
test("Integrações: Gmail e Cal.com mostram os endereços para copiar, sem travessão", async ({ page }) => {
  await page.goto("/settings/integrations?integration=gmail");
  const gmail = page.getByTestId("integration-gmail");
  // `exact`: sem ele, o rótulo também casa com o botão "Copiar endereço de retorno".
  const retorno = gmail.getByLabel("Endereço de retorno", { exact: true });
  await expect(retorno).toBeVisible();
  await expect(retorno).toHaveAttribute("readonly", "");
  await expect(gmail.getByRole("button", { name: "Copiar endereço de retorno" })).toBeVisible();
  expect(await gmail.textContent()).not.toMatch(/[\u2013\u2014]/);

  await page.goto("/settings/integrations?integration=calcom");
  const calcom = page.getByTestId("integration-calcom");
  await expect(calcom.getByLabel("Endereço do aviso de agendamento", { exact: true })).toBeVisible();
  expect(await calcom.textContent()).not.toMatch(/[\u2013\u2014\u2192]|Settings/);
});
