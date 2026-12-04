import { test, expect, type Page } from "@playwright/test";
import { supabaseCtx, type SupabaseCtx } from "./utils/supabase";

/**
 * Metas configuráveis: cria uma meta trimestral de taxa de ganho, edita (nome,
 * alvo e período) e exclui com confirmação, pelo "..." do cartão. Sem aviso de sucesso:
 * o cartão que aparece, muda ou some é o retorno. O que o teste cria é removido no fim.
 */
test("Metas: cria, edita e exclui uma meta com período e métrica configuráveis", async ({ page }) => {
  const ctx = await supabaseCtx(page);
  const nome = `E2E meta ${Date.now()}`;

  try {
    await page.goto("/sales-goals");
    await expect(page.getByRole("heading", { name: "Metas", level: 1 })).toBeVisible();

    // --- Cria: taxa de ganho, trimestre ---
    await page.getByTestId("meta-nova").click();
    const dialogo = page.getByTestId("meta-dialog");
    await dialogo.getByTestId("meta-metrica").click();
    await page.getByRole("option", { name: "Taxa de ganho" }).click();
    await expect(dialogo.getByText(/Ganhos ÷ \(ganhos \+ perdidos\)/)).toBeVisible();
    await dialogo.getByTestId("meta-periodo-tipo").click();
    await page.getByRole("option", { name: "Trimestre" }).click();
    await expect(dialogo.getByTestId("meta-periodo-rotulo")).toContainText("trimestre de");
    // Taxa acima de 100% não salva: o erro aparece no campo.
    await dialogo.getByTestId("meta-alvo").fill("140");
    await dialogo.getByTestId("meta-salvar").click();
    await expect(dialogo.getByText("Uma taxa vai de 0 a 100%.")).toBeVisible();
    await dialogo.getByTestId("meta-alvo").fill("40");
    await dialogo.getByTestId("meta-salvar").click();
    await expect(dialogo).toHaveCount(0);

    const cartao = page.getByTestId("sales-goal-card").filter({ hasText: "Taxa de ganho" }).filter({ hasText: "trimestre de" });
    await expect(cartao).toHaveCount(1);
    await expect(cartao.getByTestId("meta-valores")).toContainText("de 40%");

    // --- Edita: nome, alvo e período (vira mês) ---
    await cartao.getByTestId("meta-acoes").click();
    await page.getByTestId("meta-editar").click();
    await dialogo.getByTestId("meta-nome").fill(nome);
    await dialogo.getByTestId("meta-alvo").fill("55");
    await dialogo.getByTestId("meta-periodo-tipo").click();
    await page.getByRole("option", { name: "Mês", exact: true }).click();
    // Trimestre › Mês volta ao mês de hoje, o que a tela mostra (e não ao primeiro mês do trimestre).
    const mesDaTela = (await page.getByTestId("metas-periodo-rotulo").textContent()) ?? "";
    await expect(dialogo.getByTestId("meta-periodo-rotulo")).toHaveText(mesDaTela);
    await dialogo.getByTestId("meta-salvar").click();
    await expect(dialogo).toHaveCount(0);

    const editado = page.getByTestId("sales-goal-card").filter({ hasText: nome });
    await expect(editado).toBeVisible();
    await expect(editado.getByTestId("meta-valores")).toContainText("de 55%");
    await expect(editado).not.toContainText("trimestre");

    // --- Período seguinte na tela: a meta do mês não aparece ---
    await page.getByRole("button", { name: "Próximo período" }).click();
    await expect(page.getByTestId("sales-goal-card").filter({ hasText: nome })).toHaveCount(0);
    await page.getByRole("button", { name: "Período anterior" }).click();

    // --- Exclui com confirmação ---
    await page.getByTestId("sales-goal-card").filter({ hasText: nome }).getByTestId("meta-acoes").click();
    await page.getByTestId("meta-excluir").click();
    await expect(page.getByTestId("meta-excluir-confirmar")).toContainText(`Excluir a meta "${nome}"?`);
    await page.getByTestId("meta-excluir-confirmar-sim").click();
    await expect(page.getByTestId("sales-goal-card").filter({ hasText: nome })).toHaveCount(0);
  } finally {
    await removerMetasDeTeste(page, ctx, nome);
  }
});

/** Apaga as metas criadas pelo teste (com ou sem o nome dado na edição). */
async function removerMetasDeTeste(page: Page, ctx: SupabaseCtx, nome: string): Promise<void> {
  const headers = { apikey: ctx.apikey, Authorization: ctx.authorization };
  for (const filtro of [`name=eq.${encodeURIComponent(nome)}`, "goal_type=eq.conversion_rate&name=is.null&target_value=eq.40"]) {
    const resp = await page.request.delete(`${ctx.base}/rest/v1/sales_goals?org_id=eq.${ctx.orgId}&${filtro}`, { headers });
    if (!resp.ok()) throw new Error(`Limpeza da meta de teste falhou: ${resp.status()}`);
  }
}
