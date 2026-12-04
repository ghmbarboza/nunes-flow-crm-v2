import { test as setup, expect } from "@playwright/test";
import { credencial } from "./helpers";
import { supabaseCtx } from "./utils/supabase";

// Sessão persistida após o login; reutilizada pelos demais specs (evita relogar).
// Caminho relativo à raiz do projeto (mesmo do storageState em playwright.config).
const authFile = "e2e/.auth/user.json";

// Credenciais vêm do ambiente ou do `.env` local — nunca hardcodadas nem
// versionadas (o `.env` está no .gitignore). O email tem um default (é público),
// a senha é obrigatória via E2E_PASSWORD.
const EMAIL = credencial("E2E_EMAIL") ?? "sabrina@viverdeia.ai";
const PASSWORD = credencial("E2E_PASSWORD");

setup("login e persiste a sessão", async ({ page }) => {
  if (!PASSWORD) {
    throw new Error(
      "Defina E2E_PASSWORD no ambiente ou no .env da raiz para rodar os testes e2e (a senha não é versionada).",
    );
  }

  await page.goto("/auth");

  // O formulário de cadastro coexiste no DOM (oculto); escopamos ao de login.
  const loginBox = page.locator(".auth-form-box.login");
  await loginBox.locator("#login-email").fill(EMAIL);
  await loginBox.locator("#login-password").fill(PASSWORD);
  await loginBox.locator('button[type="submit"]').click();

  // Login OK → "/" leva à tela inicial do CRM planejado da empresa (sem modelo,
  // o Dashboard). O setup-wizard.spec restaura o modelo da empresa no fim, mas a
  // organização de teste pode ter um aprovado pela tela: qualquer área serve.
  await expect(page).toHaveURL(
    /\/(dashboard|sales-goals|contacts|companies|deals|tasks|agenda|products|whatsapp|inbox|voz)(\/|\?|$)/,
    { timeout: 20_000 },
  );
  await expect(page.getByTestId("menu-lateral")).toBeVisible();

  // O tour da plataforma começa sozinho na primeira visita (600 ms depois da casca) e
  // cobriria o canto, o conteúdo e o foco em todos os specs. Pula aqui, uma vez, e só
  // salva a sessão quando o botão do canto voltou: o "visto" (via:tour-visto:{id}) vai
  // junto no localStorage do storageState.
  const pular = page.getByTestId("tour-pular");
  const apareceu = await pular
    .waitFor({ state: "visible", timeout: 6_000 })
    .then(() => true)
    .catch(() => false);
  if (apareceu) await pular.click();
  // Depois do tour, o Seu dia pode aparecer nesta primeira carga (a marca dele só vai abaixo):
  // o balão ao lado do botão ou, sem clique antes da decisão, o painel no lugar dele, que
  // também diz que o tour acabou. No recarregar, com a marca desligada, o botão volta sozinho.
  await expect(page.getByTestId("assistente-abrir").or(page.getByTestId("assistente-painel"))).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId("tour-guia")).toHaveCount(0);
  const visto = await page.evaluate(() =>
    Object.keys(window.localStorage).some((k) => k.startsWith("via:tour-visto:") && window.localStorage.getItem(k) === "1"),
  );
  expect(visto, "o tour precisa ficar marcado como visto antes de salvar a sessão").toBe(true);

  // O convite do assistente (o balão do primeiro dia) entraria 600 ms depois do canto e
  // cobriria o canto e o foco em todos os specs, como o tour. Grava aqui o aceite
  // (via:convite-assistente:{id}), sem marcar o canto como visto: o ponto de novidade e o
  // convite do ERP seguem como antes. A gravação vai num script de início e a página
  // recarrega: se o balão já entrou, a contagem dele não grava por cima do aceite.
  const id = await page.evaluate(() => {
    const chave = Object.keys(window.localStorage).find(
      (k) => k.startsWith("via:tour-visto:") && window.localStorage.getItem(k) === "1",
    );
    return chave ? chave.slice("via:tour-visto:".length) : null;
  });
  expect(id, "o id da pessoa sai da chave do tour visto").toBeTruthy();
  const chaveDoConvite = `via:convite-assistente:${id}`;
  // O Seu dia também abriria sozinho (o painel, ou o balão) por cima do canto e do foco: a
  // marca dele (assistente:seu-dia:{id}) vai desligada pela pessoa, com os 3 campos que o
  // lerMarca exige (src/lib/assistente/aberturaDoDia.ts). O número no botão continua.
  // Se o painel dele já abriu sozinho nesta primeira carga, ele marcou o canto como visto
  // (via:canto-visto:{id}): o script tira essa marca, para o ponto de novidade e o convite
  // do ERP seguirem como antes nos specs.
  const chaveDoSeuDia = `assistente:seu-dia:${id}`;
  const chaveDoCantoVisto = `via:canto-visto:${id}`;
  // O convite do canal (WhatsApp ainda sem conectar) também abriria no canto em toda tela
  // e passaria na frente dos outros: vai adiado neste aparelho, como um "Agora não" de
  // agora (via:convite-canal:{org}, src/lib/assistente/convite.ts). Vale 1 dia.
  const { orgId } = await supabaseCtx(page);
  const chaveDoCanal = `via:convite-canal:${orgId}`;
  await page.addInitScript(([convite, seuDia, cantoVisto, canal]) => {
    window.localStorage.setItem(convite, JSON.stringify({ aparicoes: 0, ultimoDia: null, dispensadoEm: null, aceito: true }));
    window.localStorage.setItem(seuDia, JSON.stringify({ ultimoDia: null, diasSemUso: 0, desligado: "pessoa" }));
    window.localStorage.removeItem(cantoVisto);
    window.localStorage.setItem(canal, new Date().toISOString());
  }, [chaveDoConvite, chaveDoSeuDia, chaveDoCantoVisto, chaveDoCanal]);
  await page.reload();
  await expect(page.getByTestId("assistente-abrir")).toBeVisible({ timeout: 10_000 });
  const aceito = await page.evaluate(
    (chave) => (JSON.parse(window.localStorage.getItem(chave) ?? "null") as { aceito?: boolean } | null)?.aceito === true,
    chaveDoConvite,
  );
  expect(aceito, "o convite do assistente precisa ficar aceito antes de salvar a sessão").toBe(true);
  const seuDiaDesligado = await page.evaluate(
    (chave) => (JSON.parse(window.localStorage.getItem(chave) ?? "null") as { desligado?: string } | null)?.desligado === "pessoa",
    chaveDoSeuDia,
  );
  expect(seuDiaDesligado, "o Seu dia precisa ficar desligado pela pessoa antes de salvar a sessão").toBe(true);
  const cantoVisto = await page.evaluate((chave) => window.localStorage.getItem(chave), chaveDoCantoVisto);
  expect(cantoVisto, "o canto não pode ir marcado como visto na sessão (o ponto de novidade sumiria dos specs)").toBeNull();

  await page.context().storageState({ path: authFile });
});
