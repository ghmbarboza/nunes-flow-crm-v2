import { test, expect } from "@playwright/test";

test("cria uma automação simples, não salva ação incompleta e exclui com confirmação", async ({ page }) => {
  // /automations redireciona para Configurações › Automações, uma página própria
  // (docs/spec-ux-configuracoes.md): o h1 é o nome do item.
  await page.goto("/automations");
  await expect(page).toHaveURL(/\/settings\/automations/);
  await expect(page.getByRole("heading", { name: "Automações", level: 1 })).toBeVisible();
  // Regras e Cadências num seletor à vista; Regras abre primeiro.
  await expect(page.getByRole("radio", { name: "Regras" })).toHaveAttribute("aria-checked", "true");

  // O "E2E" no nome é a marca que o global-teardown procura.
  const name = `Automação E2E ${Date.now()}`;

  await page.getByRole("button", { name: "Nova automação" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Nova automação" })).toBeVisible();

  await dialog.locator("#auto-name").fill(name);
  // O gatilho já vem como "Novo contato criado": não precisa mexer.
  // A ação nova vem como "Enviar e-mail", sem o modelo: não salva, e o erro fica no campo (INT-24).
  await dialog.getByRole("button", { name: "Adicionar ação" }).click();
  await dialog.getByRole("button", { name: "Criar automação" }).click();
  await expect(dialog.getByText("Escolha o modelo de e-mail.")).toBeVisible();
  await expect(dialog).toBeVisible();

  // "Criar tarefa" (o dispatcher cria uma tarefa) com o título: aí salva.
  await dialog.locator("#acao-tipo-0").click();
  await page.getByRole("option", { name: "Criar tarefa" }).click();
  await dialog.locator("#acao-param-0").fill(`Tarefa ${name}`);
  await dialog.getByRole("button", { name: "Criar automação" }).click();

  // Sem aviso de sucesso: a linha nova aparece (e brilha) na lista.
  await expect(dialog).toBeHidden();
  const linha = page.getByTestId("automation-row").filter({ hasText: name });
  await expect(linha).toBeVisible();

  // Excluir pela tela pede confirmação; depois dela, a linha some. Sair daqui já apagada
  // também evita a automação ligada disparar para os contatos que os outros testes criam.
  await linha.hover();
  await page.getByRole("button", { name: `Ações para ${name}` }).click();
  await page.getByRole("menuitem", { name: "Excluir" }).click();
  const pergunta = page.getByTestId("automation-excluir-confirmar");
  await expect(pergunta).toContainText("Excluir esta automação?");
  await page.getByTestId("automation-excluir-confirmar-sim").click();
  await expect(pergunta).toBeHidden();
  await expect(linha).toHaveCount(0);
});
