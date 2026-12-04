import { test, expect } from "@playwright/test";
import { removeSeededConversation, supabaseCtx, seedWhatsAppInbox } from "./utils/supabase";

test("conversas: abrir conversa, assumir e devolver para IA", async ({ page }) => {
  // O inbox só existe com provedor configurado; semeamos config + instância +
  // uma conversa (via a sessão autenticada da própria admin — RLS permite).
  const ctx = await supabaseCtx(page);
  const { phone } = await seedWhatsAppInbox(page, ctx);

  try {
  await page.goto("/whatsapp");
  await expect(page.getByRole("heading", { name: "Conversas", level: 1 })).toBeVisible();

  // Abre a conversa semeada (sem contato vinculado, o nome exibido é o telefone).
  await page.getByRole("button", { name: new RegExp(phone) }).click();
  const painel = page.getByRole("region", { name: "Conversa aberta" });

  // Estado inicial: IA ativa, e a ação à vista é Assumir.
  await expect(painel.getByText("IA ativa").first()).toBeVisible();

  // Assumir atendimento (IA → humano). Sem aviso: o selo e a ação do topo mudam.
  await painel.getByRole("button", { name: "Assumir" }).click();
  await expect(painel.getByText("Em atendimento humano").first()).toBeVisible();
  await expect(painel.getByRole("button", { name: "Devolver para IA" })).toBeVisible();
  await expect(painel.getByRole("button", { name: "Assumir" })).toHaveCount(0);

  // Devolver para IA (humano → IA).
  await painel.getByRole("button", { name: "Devolver para IA" }).click();
  await expect(painel.getByText("IA ativa").first()).toBeVisible();
  await expect(painel.getByRole("button", { name: "Assumir" })).toBeVisible();
  } finally {
    await removeSeededConversation(page, ctx, phone);
  }
});
