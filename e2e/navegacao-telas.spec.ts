import { test, expect } from "@playwright/test";
import { expectNoErrorState, gotoPage } from "./helpers";

/**
 * Cobertura de "a tela abre e funciona" para as áreas sem CRUD próprio.
 *
 * Cada teste confirma o H1 E a ausência de estado de erro. Só o H1 não bastaria:
 * uma página que monta o cabeçalho e quebra no corpo passaria batido.
 */

test.describe("Configurações", () => {
  test("abre cada item da entrada sem erro e volta pela seta", async ({ page }) => {
    await gotoPage(page, "/settings", "Configurações");

    const itens = page.getByTestId("config-item");
    const count = await itens.count();
    expect(count).toBeGreaterThan(5);

    // Cada cartão abre a página do item, com o nome dele no h1; o conteúdo precisa montar.
    for (let i = 0; i < count; i++) {
      const item = itens.nth(i);
      const nome = (await item.getAttribute("aria-label")) ?? "";
      await item.click();
      await expect(page.getByRole("heading", { name: nome, level: 1, exact: true })).toBeVisible();
      await expectNoErrorState(page);
      await page.getByTestId("config-voltar").click();
      await expect(page.getByRole("heading", { name: "Configurações", level: 1 })).toBeVisible();
    }
  });

  test("salva o seu perfil", async ({ page }) => {
    await gotoPage(page, "/settings", "Configurações");
    await page.getByRole("link", { name: "Seu perfil", exact: true }).click();
    await expect(page).toHaveURL(/\/settings\/perfil$/);

    await page.getByTestId("general-save").click();
    await expect(page.getByText(/salv/i).first()).toBeVisible();
  });

  test("altera o modo de distribuição em Canais", async ({ page }) => {
    // Canais tem item próprio em Configurações (seção Atendimento). O link
    // antigo ?integration=channels, que avisos antigos ainda podem trazer,
    // redireciona para /settings/canais.
    await gotoPage(page, "/settings/integrations?integration=channels", "Canais");
    await expect(page).toHaveURL(/\/settings\/canais$/);
    await expect(page.getByTestId("settings-canais")).toBeVisible();
    await expect(page.getByTestId("integration-channels")).toHaveCount(0);
    // As partes dos Canais são um seletor à vista (Segmentado): cada uma é um rádio.
    await page.getByRole("radio", { name: "Distribuição", exact: true }).click();

    // Rodízio (round_robin no banco) é o modo que a distribuição por canal do Sprint 8 usa.
    await page.getByTestId("distribution-mode").filter({ hasText: "Rodízio" }).click();
    await page.getByTestId("distribution-save").click();
    await expect(page.getByText("Distribuição atualizada.")).toBeVisible();
  });
});

test.describe("Configurações > Campanhas", () => {
  test("campanhas: abre ou mostra o bloqueio do provedor", async ({ page }) => {
    // A página do item: o h1 é o nome dele.
    await gotoPage(page, "/settings/campaigns", "Campanhas");

    // A org pode ou não ter provedor oficial. Os dois desfechos são válidos —
    // o que não pode é a tela quebrar ou ficar ambígua.
    const blocked = page.getByTestId("campaigns-blocked");
    // As partes (Campanhas e Modelos) são um seletor de rádios.
    const partes = page.getByRole("radio", { name: "Campanhas" });
    await expect(blocked.or(partes).first()).toBeVisible();

    if (await blocked.isVisible()) {
      // Bloqueio precisa explicar o porquê e apontar a saída.
      await expect(blocked).toContainText("provedor oficial");
      await expect(blocked).toContainText("Evolution");
    }
  });

  test("sequências de email abrem sem erro", async ({ page }) => {
    // Reorganização de 2026-08-03: /email-sequences redireciona para a seção
    // Cadências de Configurações > Automações; o título da seção é h2.
    await page.goto("/email-sequences");
    await expect(page).toHaveURL(/\/settings\/automations\?secao=cadencias/);
    await expect(page.getByRole("heading", { name: "Sequências de e-mail", level: 2 })).toBeVisible();
    await expectNoErrorState(page);
  });
});

test.describe("Analytics", () => {
  test("dashboard: filtros de período e canal (Relatórios entrou aqui)", async ({ page }) => {
    // A rota antiga continua levando ao painel.
    await page.goto("/reports");
    await expect(page).toHaveURL(/\/dashboard$/);
    await gotoPage(page, "/dashboard", "Dashboard");
    await expectNoErrorState(page);

    // Primeiro, o que aparece no padrão ("Tudo"): o quadro da evolução ou,
    // sem nada cadastrado, o painel vazio. Escolher um período antes esconderia o vazio.
    const quadro = page.getByTestId("quadro-evolucao");
    const vazio = page.getByText("Ainda não há dados por aqui");
    await expect(quadro.or(vazio).first()).toBeVisible({ timeout: 20_000 });
    if (await vazio.isVisible()) {
      // Empresa vazia não tem o que filtrar: o painel vazio aparece sozinho.
      await expect(page.getByTestId("reports-period")).toHaveCount(0);
      return;
    }

    // O período fica à vista: um toque troca, sem abrir lista.
    const periodo = page.getByTestId("reports-period");
    await expect(periodo.getByRole("radio", { name: "Tudo" })).toHaveAttribute("aria-checked", "true");
    await periodo.getByRole("radio", { name: "7 dias" }).click();
    await expect(periodo.getByRole("radio", { name: "7 dias" })).toHaveAttribute("aria-checked", "true");

    // Os números do topo são as abas do gráfico: clicar troca a linha.
    await expect(quadro).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("indicador-receita").click();
    await expect(page.getByTestId("indicador-receita")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("heading", { name: "Evolução da receita ganha" })).toBeVisible();

    // O filtro só lista canais conectados: sem canal, sobra "Todos os canais".
    await page.getByTestId("reports-channel").click();
    const opcoes = page.getByRole("option");
    await expect(opcoes.first()).toHaveText("Todos os canais");
    if ((await opcoes.count()) > 1) {
      const canal = (await opcoes.nth(1).innerText()).trim();
      await opcoes.nth(1).click();
      await expect(page.getByTestId("reports-channel")).toContainText(canal);
    } else {
      await page.keyboard.press("Escape");
    }

    // Trocar filtro refaz a consulta; a página segue de pé.
    await expectNoErrorState(page);
  });

  test("metas abrem sem erro", async ({ page }) => {
    await gotoPage(page, "/sales-goals", "Metas");
    await expectNoErrorState(page);
  });

  test("o endereço antigo /lead-scoring abre Contatos na ordem por pontuação", async ({ page }) => {
    // A tela saiu do menu: o link velho cai em Contatos, com os de mais pontos primeiro.
    await gotoPage(page, "/lead-scoring", "Contatos");
    await expect(page).toHaveURL(/\/contacts\?ordem=pontuacao$/);
    await expectNoErrorState(page);
  });

  test("as regras da pontuação abrem em Configurações sem erro", async ({ page }) => {
    await gotoPage(page, "/settings/pontuacao", "Pontuação");
    await expectNoErrorState(page);
  });
});

test.describe("Atendimento", () => {
  test("conversas: filtro e vazio", async ({ page }) => {
    await page.goto("/whatsapp");

    // Sem conversa aberta, o lado da conversa mostra o convite a escolher.
    // O filtro (por número ou por canal) só aparece com mais de uma opção: por
    // isso o teste aceita a ausência dele, mas exige o vazio.
    await expect(page.getByTestId("inbox-empty")).toBeVisible();
    await expect(page.getByTestId("inbox-empty")).toContainText("Selecione uma conversa");

    const filtro = page.getByTestId("conversas-filtro");
    if (await filtro.count()) {
      await expect(filtro).toBeVisible();
    }
  });
});
