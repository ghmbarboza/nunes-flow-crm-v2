import { test, expect, type Page } from "@playwright/test";
import {
  apagarCriadosNoNegocio, criadosNoNegocio, criarVinculosNoNegocio, gotoPage, uniqueName,
} from "./helpers";

const criados = criadosNoNegocio();

test.afterAll(async ({ browser }, testInfo) => {
  await apagarCriadosNoNegocio(browser, testInfo, criados);
});

/**
 * Cria um negócio e abre o negócio completo na janela grande, pelo cartão.
 *
 * A etapa é escolhida explicitamente: sem stage_id o deal não entra no kanban,
 * e o default de etapa é assíncrono — selecionar evita essa corrida.
 */
async function criarNegocioEAbrir(page: Page, title: string, value = "1000") {
  criados.negocios.push(title);
  await gotoPage(page, "/deals", "Negócios");
  await page.getByTestId("deal-new").click();

  const dialog = page.getByTestId("deal-dialog");
  await expect(dialog).toBeVisible();
  await dialog.locator("#stage").click();
  await page.getByRole("option").first().click();
  await dialog.locator("#value").fill(value);
  // Contato e empresa são obrigatórios (empresa fora do B2C): nascem pelo próprio campo.
  await criarVinculosNoNegocio(page, dialog, criados);
  await dialog.locator("#title").fill(title); // por último: depois do reset do form
  await page.getByTestId("deal-submit").click();
  await expect(dialog).toBeHidden();

  // Tocar no cartão abre o negócio completo direto, com link próprio.
  await page.locator('[data-testid="deal-card"]', { hasText: title }).click();
  await expect(page).toHaveURL(/\/deals\?(.*&)?negocio=[0-9a-f-]+/);
  const janela = page.getByRole("dialog", { name: title });
  await expect(janela).toBeVisible();
  await expect(janela.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  return janela;
}

test("negócio: muda de etapa pelo detalhe e marca como ganho", async ({ page }) => {
  const title = uniqueName("Negócio Ganho");
  await criarNegocioEAbrir(page, title);

  // ---- Trocar etapa pela régua (a atual tem aria-current) ----
  const regua = page.getByTestId("deal-regua");
  const atual = regua.locator('[data-testid="deal-etapa"][aria-current="step"]');
  await expect(atual).toHaveCount(1);
  const etapaAntes = await atual.getAttribute("data-etapa-id");
  const outra = regua.locator('[data-testid="deal-etapa"]:not([aria-current="step"])').first();
  const etapaDestino = await outra.getAttribute("data-etapa-id");
  expect(etapaDestino).toBeTruthy();
  expect(etapaDestino).not.toBe(etapaAntes);
  await outra.click();
  await expect(atual).toHaveAttribute("data-etapa-id", etapaDestino!);

  // ---- Marcar como ganho ----
  await page.getByTestId("deal-mark-won").click();
  await expect(page.getByText("Ganho", { exact: true }).first()).toBeVisible();
  // Ganho fecha o negócio: as ações de ganho/perda somem e sobra Reabrir.
  await expect(page.getByTestId("deal-mark-won")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reabrir" })).toBeVisible();
});

test("negócio: marca como perdido com motivo", async ({ page }) => {
  const title = uniqueName("Negócio Perdido");
  await criarNegocioEAbrir(page, title);

  // O link é do negócio: recarregar reabre a janela.
  await page.reload();
  await expect(page.getByRole("dialog", { name: title })).toBeVisible();

  await page.getByTestId("deal-mark-lost").click();
  await page.getByTestId("deal-loss-reason").click();
  // Primeira opção real de motivo (a de índice 0 é "Sem motivo específico").
  await page.getByRole("option").nth(1).click();
  await page.getByTestId("deal-confirm-lost").click();

  await expect(page.getByTestId("deal-mark-lost")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reabrir" })).toBeVisible();

  // Esc fecha a janela e tira o negócio do link; o Kanban continua ali.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: title })).toBeHidden();
  await expect(page).not.toHaveURL(/negocio=/);
  await expect(page.locator('[data-testid="kanban-column"]').first()).toBeVisible();
  // Só com as colunas lidas (sem esqueleto e com o número do topo): antes disso, nenhum
  // cartão na tela passaria sem provar nada.
  await expect(page.locator('[data-testid="kanban-column"] [aria-busy="true"]')).toHaveCount(0);
  await expect(page.getByTestId("kanban-column-count").first()).toHaveText(/\d/);
  // O Kanban só mostra os em aberto: o perdido sai do quadro e fica na Lista.
  await expect(page.locator('[data-testid="deal-card"]', { hasText: title })).toHaveCount(0);
});

test("negócio: vincular produto recalcula o valor", async ({ page }) => {
  const productName = uniqueName("Produto");
  const title = uniqueName("Negócio Produto");

  // Cria o produto no próprio teste. Depender de um produto pré-existente
  // faria o teste pular (ou falhar) por estado do banco, não por regressão.
  await gotoPage(page, "/products", "Produtos");
  await page.getByTestId("product-new").click();
  const productDialog = page.getByTestId("product-dialog");
  await expect(productDialog).toBeVisible();
  await productDialog.locator("#name").fill(productName);
  await productDialog.locator("#price").fill("250");
  await page.getByTestId("product-submit").click();
  await expect(productDialog).toBeHidden();

  // Negócio nasce com valor 0 para o recálculo ser inequívoco.
  await criarNegocioEAbrir(page, title, "0");

  await page.getByTestId("deal-product-select").click();
  await page.getByRole("option", { name: new RegExp(productName) }).click();
  await page.getByTestId("deal-product-qty").fill("2");
  await page.getByTestId("deal-product-add").click();

  // 2 × R$ 250 = R$ 500. O valor do negócio soma os produtos vinculados.
  await expect(page.getByTestId("deal-value")).toContainText("500");
});
