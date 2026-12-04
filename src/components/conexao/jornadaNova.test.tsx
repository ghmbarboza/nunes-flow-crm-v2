import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConversaConexao } from "./ConversaConexao";
import { analiseFalsa, ID_FALSO, jornadasGravadas, RECEITA_FALSA, servicosFalsos } from "./servicos.falso";
import { ErroServico, type LinhaConexao } from "./servicos";
import type { EstadoJornada } from "./jornada";

/**
 * A jornada nova (doc de 15/11): os dois caminhos do doc (Almir no Omie, com
 * o passo a passo; Camila fora do catálogo, com o link e a chave numa
 * mensagem só) e o que muda em volta deles: "Já tenho", o Bling por partes,
 * "Trocar", a pergunta, os dois erros, "Fazer depois", a retomada na parte, o
 * lembrete de parado, "Ver detalhes" e "Mudar o que a IA faz".
 */

vi.mock("pdfjs-dist", () => ({ GlobalWorkerOptions: {}, getDocument: () => ({ promise: Promise.resolve({ numPages: 0, getPage: async () => ({}) }) }) }));

const AGORA = () => new Date("2026-11-06T15:00:00Z");
const LINK_DE_VOLTA = "https://projeto-teste.supabase.co/functions/v1/conexao-oauth";

beforeEach(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://projeto-teste.supabase.co");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function montar(s = servicosFalsos(), extra: Partial<Parameters<typeof ConversaConexao>[0]> = {}) {
  const onTerminar = vi.fn();
  const aoIrPara = vi.fn();
  render(
    <ConversaConexao
      servicos={s}
      orgId="org-1"
      ferramentaId={null}
      nome="Almir"
      empresa="Almir Materiais"
      onTerminar={onTerminar}
      aoIrPara={aoIrPara}
      atraso={0}
      esperaGravacao={0}
      esperaNovaTentativa={0}
      celular={false}
      agora={AGORA}
      {...extra}
    />,
  );
  return { s, onTerminar, aoIrPara };
}

const falas = () => screen.queryAllByTestId("conversa-fala").map((f) => f.textContent ?? "");
const respostas = () => screen.queryAllByTestId("conversa-resposta").map((f) => f.textContent ?? "");
const temFala = (trecho: string | RegExp) => waitFor(() => expect(falas().some((f) => (typeof trecho === "string" ? f.includes(trecho) : trecho.test(f)))).toBe(true));
const semFala = (trecho: string | RegExp) => expect(falas().some((f) => (typeof trecho === "string" ? f.includes(trecho) : trecho.test(f)))).toBe(false);
const ultimo = async (testid: string) => {
  await waitFor(() => expect(screen.queryAllByTestId(testid).length).toBeGreaterThan(0));
  const todos = screen.getAllByTestId(testid);
  return todos[todos.length - 1];
};
const tocar = async (testid: string) => {
  await waitFor(() => {
    const vivos = screen.queryAllByTestId(testid).filter((b) => !(b as HTMLButtonElement).disabled);
    expect(vivos.length).toBeGreaterThan(0);
  });
  const vivos = screen.getAllByTestId(testid).filter((b) => !(b as HTMLButtonElement).disabled);
  await act(async () => { fireEvent.click(vivos[vivos.length - 1]); });
};
const campo = async () => {
  await waitFor(() => expect(screen.getByTestId("conversa-campo").querySelector("input:not(:disabled), textarea:not(:disabled)")).not.toBeNull());
  return screen.getByTestId("conversa-campo").querySelector("input, textarea") as HTMLInputElement;
};
const escrever = async (texto: string) => {
  const c = await campo();
  await act(async () => {
    fireEvent.change(c, { target: { value: texto } });
    fireEvent.keyDown(c, { key: "Enter" });
  });
};
const parte = async () => (await ultimo("cartao-guia-parte")).textContent;

function linha(jornada: Partial<EstadoJornada> | null, extra: Partial<LinhaConexao> = {}): LinhaConexao {
  return { id: ID_FALSO, nome: "Omie", sistema: "omie", status: "conectando", jornada: jornada ? { v: 1, ...jornada } : {}, liberacoes: {}, ...extra };
}
const doOnboarding = (nome: string, sistema: string | null) => linha(null, { nome, sistema, status: "a_conectar" });

const APP_KEY = "1234567890123";
const APP_SECRET = "abcdef0123456789abcdef0123456789";

describe("Almir no Omie: o caminho guiado do doc", () => {
  it("boas-vindas sem pergunta, acesso guiado com o custo, conferência, a pergunta do que a IA faz e o fim", async () => {
    const { s, onTerminar } = montar(servicosFalsos(doOnboarding("Omie", "omie")), { ferramentaId: ID_FALSO });

    // Passo 1: o sistema veio do onboarding; nada de "É esse mesmo?".
    await temFala("Oi, Almir! Vamos conectar o Omie para a IA conhecer os seus clientes e produtos. São 3 passos, uns 5 minutos.");
    semFala("É esse mesmo?");
    semFala("Vamos lá");
    await waitFor(() => expect(s.garantirLinha).toHaveBeenCalledWith(expect.objectContaining({ sistema: "omie", nome: "Omie" })));

    // O manual do catálogo é lido em silêncio, e a escolha padrão é gravada sem cartão (fazer: nada).
    await waitFor(() => expect(s.analisar).toHaveBeenCalledWith({ sistema: "omie", sistema_nome: "Omie", ferramenta_id: ID_FALSO }));
    await waitFor(() => expect(s.gravarLinha).toHaveBeenCalledWith(ID_FALSO, { liberacoes: { ver: ["clientes", "produtos"], fazer: [] } }));
    semFala("Boa notícia");
    expect(screen.queryByTestId("cartao-ganhos")).toBeNull();
    expect(screen.queryAllByTestId("conversa-andamento-etapa")).toHaveLength(0);

    // Passo 2: a pergunta da chave, com o campo já aberto e a linha de segurança embaixo.
    await temFala("Você já tem a chave de acesso do Omie?");
    expect(screen.getByTestId("conexao-passo")).toHaveTextContent("Passo 2 de 3 · Acesso");
    expect(screen.getByTestId("conexao-painel-sistema")).toHaveTextContent("Omie");
    expect(screen.getByTestId("conexao-painel-trocar")).toBeInTheDocument();
    expect(await ultimo("botoes-resposta-ja_tenho")).toHaveTextContent("Já tenho");
    expect(await ultimo("botoes-resposta-ajuda")).toHaveTextContent("Me ajuda a encontrar");
    expect(await ultimo("botoes-resposta-fazer_depois")).toHaveTextContent("Fazer depois");
    expect((await campo()).getAttribute("placeholder") ?? "").toContain("Cole a chave aqui, se já tiver");
    expect(screen.getByTestId("conversa-campo-ajuda")).toHaveTextContent("Fica guardada com segurança e só vai para o Omie.");

    // "Me ajuda a encontrar": o custo antes de qualquer trabalho, depois o começo e o cartão por partes.
    await tocar("botoes-resposta-ajuda");
    await temFala("Antes de começar: para liberar essa conexão, o próprio Omie cobra R$ 49,90 por mês. Quer seguir?");
    await tocar("botoes-resposta-seguir");
    await temFala("A chave de acesso é uma senha que o Omie cria só para o Flow CRM. Vou te mostrar onde ela fica, uma parte de cada vez. Deixe esta tela aberta.");
    expect(await parte()).toBe("Parte 1 de 4");
    expect((await ultimo("cartao-guia")).getAttribute("data-modo")).toBe("partes");
    await tocar("cartao-guia-abrir");
    await waitFor(async () => expect(await parte()).toBe("Parte 2 de 4"));
    await tocar("cartao-guia-pronto");
    await waitFor(async () => expect(await parte()).toBe("Parte 3 de 4"));
    // A parte 3 pede a App Key: colar avança, e uma fala curta diz o que vem.
    await escrever(APP_KEY);
    await temFala("Agora a “App Secret”, a segunda parte da chave.");
    await waitFor(async () => expect(await parte()).toBe("Parte 4 de 4"));
    await escrever(APP_SECRET);
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalledWith({
      servico: "conexao_abcdef12", valor: JSON.stringify({ app_key: APP_KEY, app_secret: APP_SECRET }), rotulo: "Omie (conexão)",
    }));
    expect(respostas().join(" ")).not.toContain(APP_KEY);
    expect(respostas().join(" ")).not.toContain(APP_SECRET);

    // Passo 3: nada de "Deixa eu conferir"; o "Deu certo" com os números.
    await temFala("Deu certo, Almir! Encontrei 1.240 clientes no seu Omie.");
    semFala("Deixa eu conferir");
    expect(screen.getByTestId("conexao-passo")).toHaveTextContent("Passo 3 de 3 · Conferência");

    // A pergunta do que a IA faz (no Omie, só cadastrar o cliente), antes de ligar.
    await temFala("Quer que a IA também cadastre no Omie os clientes novos que chegam pelo WhatsApp?");
    expect(s.ativar).not.toHaveBeenCalled();
    await tocar("botoes-resposta-sim");
    await waitFor(() => expect(s.gravarLinha).toHaveBeenCalledWith(ID_FALSO, { liberacoes: { ver: ["clientes", "produtos"], fazer: ["cadastrar_cliente"] } }));
    await waitFor(() => expect(s.ativar).toHaveBeenCalledWith({ ferramenta_id: ID_FALSO }));

    // O fim: o que muda e o que ainda não dá; nada de "Para desconectar".
    await temFala("Pronto! O Omie está conectado. O que muda a partir de hoje:");
    const fim = falas().find((f) => f.startsWith("Pronto! O Omie"))!;
    expect(fim).toContain("Os clientes novos que chegam pelo WhatsApp aparecem no Omie sozinhos.");
    expect(fim).toContain("Ainda não dá:");
    expect(fim).toContain("Notas fiscais");
    semFala("Para desconectar");
    expect(screen.getByTestId("conexao-passo")).toHaveTextContent("Pronto");
    await tocar("botoes-resposta-sair");
    await waitFor(() => expect(onTerminar).toHaveBeenCalled());

    const gravado = jornadasGravadas(s);
    expect(gravado).not.toContain(APP_KEY);
    expect(gravado).not.toContain(APP_SECRET);
    expect(gravado).toContain('"fazerRespondido":true');
  });

  it("\"Agora não\" no custo: planilha ou plataforma, sem trabalho feito", async () => {
    const { aoIrPara } = montar(servicosFalsos(doOnboarding("Omie", "omie")), { ferramentaId: ID_FALSO });
    await tocar("botoes-resposta-ajuda");
    await tocar("botoes-resposta-agora_nao");
    await temFala("Tudo bem. Se mudar de ideia, é só voltar aqui por Configurações › Integrações. Os seus clientes também podem vir por planilha.");
    await tocar("botoes-resposta-planilha");
    await waitFor(() => expect(aoIrPara).toHaveBeenCalledWith("/settings/importacao?secao=arquivo"));
  });
});

describe("Camila fora do catálogo: o caminho rápido do doc", () => {
  it("o nome, o link e a chave numa mensagem só: lê o link, guarda a chave sem perguntar e termina em até 5 ações", async () => {
    const s = servicosFalsos();
    const docs = [{ nome: "API Nuvem Gestão", texto: "manual", url: "https://docs.nuvemgestao.com.br/api" }];
    s.procurarManual.mockResolvedValue({ ok: true, encontrado: true, documentos: docs });
    const { onTerminar } = montar(s, { nome: "Camila" });
    let acoes = 0;

    await temFala("Oi, Camila! Qual sistema você quer conectar?");
    expect(screen.getByTestId("conexao-passo")).toHaveTextContent("Passo 1 de 3 · Seu sistema");
    const chave = "ng_live_9f8e7d6c5b4a3f2e1d0c";
    await escrever(`Nuvem Gestão, o manual é https://docs.nuvemgestao.com.br/api e a chave é ${chave}`);
    acoes++;
    // A chave nunca aparece e nunca vira o nome do sistema.
    await waitFor(() => expect(respostas().some((r) => r.includes("••••••••"))).toBe(true));
    expect(respostas().join(" ")).not.toContain(chave);
    await waitFor(() => expect(s.garantirLinha).toHaveBeenCalledWith(expect.objectContaining({ sistema: null, nome: "Nuvem Gestão" })));

    // O link que ela já mandou não é pedido de novo: a assistente diz que vai ler esse.
    await temFala("Ainda não conheço o Nuvem Gestão. Vou ler o manual que você mandou.");
    semFala("Vou procurar o manual");
    await waitFor(() => expect(s.procurarManual).toHaveBeenCalledWith({ sistema_nome: "Nuvem Gestão", url: "https://docs.nuvemgestao.com.br/api" }));
    await waitFor(() => expect(s.analisar).toHaveBeenCalledWith({ sistema: null, sistema_nome: "Nuvem Gestão", documentos: docs, ferramenta_id: ID_FALSO }));
    expect((await ultimo("conversa-andamento")).textContent).toContain("Lendo o manual do Nuvem Gestão. Falta menos de 1 minuto.");
    expect(screen.getAllByTestId("conversa-andamento-etapa")).toHaveLength(3);

    // O que já chegou não é pedido de novo: a chave vai para o cofre sem a pergunta.
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalledWith({ servico: "conexao_abcdef12", valor: chave, rotulo: "Nuvem Gestão (conexão)" }));
    semFala("Você já tem a chave de acesso");

    await temFala("Deu certo, Camila!");
    await temFala("Quer que a IA também lance no Nuvem Gestão as vendas que você fechar no Flow CRM?");
    await tocar("botoes-resposta-nao");
    acoes++;
    await temFala("Pronto! O Nuvem Gestão está conectado.");
    await tocar("botoes-resposta-sair");
    acoes++;
    await waitFor(() => expect(onTerminar).toHaveBeenCalled());
    expect(acoes).toBeLessThanOrEqual(5);

    const gravado = jornadasGravadas(s) + JSON.stringify(s.garantirLinha.mock.calls) + JSON.stringify(s.procurarManual.mock.calls);
    expect(gravado).not.toContain(chave);
  });

  it("só a chave no passo 1: ela guarda e pergunta o nome", async () => {
    const s = servicosFalsos();
    montar(s, { nome: "Camila" });
    await escrever("ng_live_9f8e7d6c5b4a3f2e1d0c");
    await temFala("Já recebi a chave. Qual é o nome do sistema?");
    expect(s.garantirLinha).not.toHaveBeenCalled();
  });

  it("não achou o manual: o pedido ao suporte pronto, o arquivo e \"Fazer depois\"", async () => {
    const s = servicosFalsos();
    const { onTerminar } = montar(s);
    await escrever("Sankhya");
    await temFala("Não achei o manual do Sankhya na internet. Quem tem é o suporte do Sankhya, e eu já escrevi o pedido.");
    await temFala("Quando responderem, cole aqui o que mandarem, ou envie o arquivo. Eu guardo onde paramos.");
    expect(await ultimo("cartao-mensagem")).toBeInTheDocument();
    expect(await ultimo("cartao-arquivo")).toBeInTheDocument();
    await tocar("botoes-resposta-fazer_depois");
    await temFala("Combinado. Eu guardo onde paramos.");
    await tocar("botoes-resposta-sair");
    await waitFor(() => expect(onTerminar).toHaveBeenCalled());
  });
});

describe("o acesso com chave", () => {
  it("uma data no campo da chave nunca vai para o cofre", async () => {
    const { s } = montar(servicosFalsos(doOnboarding("Tiny", "tiny")), { ferramentaId: ID_FALSO });
    await tocar("botoes-resposta-ja_tenho");
    await temFala("Cole a chave aqui embaixo.");
    await escrever("12/10/2026");
    await escrever("criei a chave em 12/10/2026");
    await temFala("Quando tiver a chave, cole aqui embaixo.");
    expect(s.guardarChave).not.toHaveBeenCalled();
  });

  it("rodada 2: a data depois de \"chave\" e o número curto numa frase nunca vão para o cofre, e ficam à vista", async () => {
    const { s } = montar(servicosFalsos(doOnboarding("Tiny", "tiny")), { ferramentaId: ID_FALSO });
    await tocar("botoes-resposta-ja_tenho");
    await temFala("Cole a chave aqui embaixo.");
    const quandoTiver = () => falas().filter((f) => f.startsWith("Quando tiver a chave, cole aqui embaixo.")).length;
    const frases = ["validade da chave: 12/10/2026", "chave: 2026-10-12", "o pedido 12345678 nao aparece"];
    for (const [i, frase] of frases.entries()) {
      await escrever(frase);
      await waitFor(() => expect(quandoTiver()).toBe(i + 1));
      // Não é segredo: o balão mostra como ele escreveu.
      expect(respostas()).toContain(frase);
    }
    expect(s.guardarChave).not.toHaveBeenCalled();
    // A chave de verdade, depois, vai sozinha.
    await escrever("token-tiny-123");
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalledWith(expect.objectContaining({ valor: JSON.stringify({ token: "token-tiny-123" }) })));
  });

  it("Tiny, \"Já tenho\": uma parte só, colou e foi", async () => {
    const { s } = montar(servicosFalsos(doOnboarding("Tiny", "tiny")), { ferramentaId: ID_FALSO });
    await temFala("Oi, Almir! Vamos conectar o Tiny para a IA conhecer os seus clientes e produtos. São 3 passos, uns 5 minutos.");
    await tocar("botoes-resposta-ja_tenho");
    await temFala("Cole a chave aqui embaixo.");
    await escrever("  token-tiny-123  ");
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalledWith({ servico: "conexao_abcdef12", valor: JSON.stringify({ token: "token-tiny-123" }), rotulo: "Tiny (conexão)" }));
  });

  it("colar na pergunta vale como \"Já tenho\": a primeira parte, e ela pede só a segunda", async () => {
    const { s } = montar(servicosFalsos(doOnboarding("Omie", "omie")), { ferramentaId: ID_FALSO });
    await temFala("Você já tem a chave de acesso do Omie?");
    await escrever(APP_KEY);
    await temFala("Agora a “App Secret”, a segunda parte da chave.");
    await escrever(APP_SECRET);
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalledWith(expect.objectContaining({ valor: JSON.stringify({ app_key: APP_KEY, app_secret: APP_SECRET }) })));
  });

  it("uma pergunta recebe a explicação (sem [Me mostra como]: o cartão já tem [Me ajuda a encontrar]); o começo do passo a passo não repete o que é a chave", async () => {
    montar(servicosFalsos(doOnboarding("Omie", "omie")), { ferramentaId: ID_FALSO });
    await temFala("Você já tem a chave de acesso do Omie?");
    await escrever("o que é isso?");
    await temFala("A chave de acesso é como uma senha feita só para a IA.");
    // Item 22: na pergunta da chave, nada de um segundo cartão com [Me mostra como].
    expect(screen.queryByTestId("botoes-resposta-como")).toBeNull();
    await tocar("botoes-resposta-ajuda");
    await tocar("botoes-resposta-seguir");
    await temFala("Vou te mostrar onde a chave fica, uma parte de cada vez. Deixe esta tela aberta.");
    expect(falas().filter((f) => f.startsWith("A chave de acesso é uma senha que o Omie cria"))).toHaveLength(0);
  });

  it("dois pedaços curtos no mesmo ponto: ela desacelera e oferece o passo a passo", async () => {
    const { s } = montar(servicosFalsos(doOnboarding("Tiny", "tiny")), { ferramentaId: ID_FALSO });
    await tocar("botoes-resposta-ja_tenho");
    await escrever("abc12");
    await temFala("Essa chave parece incompleta. No Tiny, copie a chave inteira e cole aqui embaixo.");
    await escrever("x9y8z");
    await temFala("Ainda não deu. Vamos achar a chave juntos, uma parte de cada vez?");
    await tocar("botoes-resposta-como");
    expect(await parte()).toBe("Parte 1 de 4");
    expect(s.guardarChave).not.toHaveBeenCalled();
    expect(respostas().filter((r) => r === "••••••••")).toHaveLength(2);
  });

  it("\"Fazer depois\": guarda onde parou, diz como voltar e sai", async () => {
    const { s, onTerminar } = montar(servicosFalsos(doOnboarding("Omie", "omie")), { ferramentaId: ID_FALSO });
    await tocar("botoes-resposta-fazer_depois");
    await temFala("Combinado. Eu guardo onde paramos. Quando quiser continuar, eu te chamo no canto da tela, ou você volta por Configurações › Integrações.");
    await tocar("botoes-resposta-sair");
    await waitFor(() => expect(onTerminar).toHaveBeenCalled());
    expect(jornadasGravadas(s)).toContain('"passo":"chave"');
  });

  it("\"Não achei\" numa parte: a dica dela, [Pedir ajuda] e [Tentar de novo]", async () => {
    montar(servicosFalsos(doOnboarding("Omie", "omie")), { ferramentaId: ID_FALSO });
    await tocar("botoes-resposta-ajuda");
    await tocar("botoes-resposta-seguir");
    await tocar("cartao-guia-abrir");
    await waitFor(async () => expect(await parte()).toBe("Parte 2 de 4"));
    await tocar("cartao-guia-nao-achei");
    await temFala("Se “Meus Aplicativos” não aparece, o seu usuário não é o administrador. Quem criou a conta do Omie consegue ver.");
    await tocar("botoes-resposta-__pedir_ajuda");
    expect(screen.getByTestId("conexao-ajuda-menu")).toBeInTheDocument();
    await tocar("botoes-resposta-tentar");
    expect(respostas()).toContain("Tentar de novo");
    await tocar("cartao-guia-pronto");
    await waitFor(async () => expect(await parte()).toBe("Parte 3 de 4"));
  });

  it("quem cola as duas partes na primeira parte pula o resto e o cartão fecha", async () => {
    const { s } = montar(servicosFalsos(doOnboarding("Omie", "omie")), { ferramentaId: ID_FALSO });
    await tocar("botoes-resposta-ajuda");
    await tocar("botoes-resposta-seguir");
    expect(await parte()).toBe("Parte 1 de 4");
    await escrever(`app key ${APP_KEY} e app secret ${APP_SECRET}`);
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalledWith(expect.objectContaining({ valor: JSON.stringify({ app_key: APP_KEY, app_secret: APP_SECRET }) })));
    await waitFor(async () => expect(await parte()).toBe("Tudo pronto"));
  });

  it("retomada no meio do passo a passo: a parte certa, sem perguntar de novo", async () => {
    const meio = linha({
      passo: "chave", sistema: { id: "omie", nome: "Omie" }, manual: { fonte: "catalogo", documentos: [] },
      analise: { ganhos: analiseFalsa("Omie").ganhos, chave: analiseFalsa("Omie").chave }, receita: { versao: 1 }, preparada: true,
      escolha: { ver: ["clientes"], fazer: [] }, parte: 2,
    });
    montar(servicosFalsos(meio), { ferramentaId: ID_FALSO });
    await temFala("Bem-vindo de volta, Almir. Paramos no acesso do Omie, na parte 3 de 4.");
    expect(await parte()).toBe("Parte 3 de 4");
    semFala("Você já tem a chave de acesso do Omie?");
    semFala("Antes de começar");
  });

  it("4 minutos parado num cartão: um lembrete só, com as saídas dali", async () => {
    montar(servicosFalsos(doOnboarding("Omie", "omie")), { ferramentaId: ID_FALSO, esperaParado: 30 });
    await temFala("Você já tem a chave de acesso do Omie?");
    await temFala("Está tudo certo por aí? Se travou, eu te ajudo.");
    expect(await ultimo("botoes-resposta-como")).toHaveTextContent("Me mostra como");
    expect(await ultimo("botoes-resposta-__pedir_ajuda")).toHaveTextContent("Pedir ajuda");
    await new Promise((r) => setTimeout(r, 80));
    expect(falas().filter((f) => f.startsWith("Está tudo certo por aí?"))).toHaveLength(1);
  });
});

describe("o Bling por partes", () => {
  it("a fala do aplicativo, as 5 partes com o link para copiar, o Client ID e o Secret, e \"Agora é só autorizar\"", async () => {
    const { s } = montar(servicosFalsos(doOnboarding("Bling", "bling")), { ferramentaId: ID_FALSO });
    await temFala("Oi, Almir! Vamos conectar o Bling para a IA conhecer os seus clientes e produtos. São 3 passos, uns 15 minutos.");
    await temFala("O Bling pede um passo a mais: criar um “aplicativo” seu dentro dele. É uma autorização com nome, e você só faz isso uma vez.");
    semFala("Essa parte é mais fácil no computador.");
    expect(await parte()).toBe("Parte 1 de 5");
    await tocar("cartao-guia-abrir");
    await tocar("cartao-guia-pronto");
    await waitFor(async () => expect(await parte()).toBe("Parte 3 de 5"));
    const valores = screen.getAllByTestId("cartao-guia-valor").map((v) => v.textContent);
    expect(valores).toContain("Flow CRM");
    expect(valores).toContain(LINK_DE_VOLTA);
    await tocar("cartao-guia-pronto");
    await tocar("cartao-guia-pronto");
    await waitFor(async () => expect(await parte()).toBe("Parte 5 de 5"));
    await escrever("client-id-123456");
    await temFala("Agora o “Client Secret”, a senha do aplicativo.");
    await escrever("client-secret-abcdef");
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalledWith({
      servico: "conexao_abcdef12", valor: JSON.stringify({ client_id: "client-id-123456", client_secret: "client-secret-abcdef" }), rotulo: "Bling (aplicativo)",
    }));
    await temFala("Agora é só autorizar. Toque em “Entrar com o Bling”, entre com o seu usuário e toque em “Autorizar”. O Bling volta para cá sozinho.");
    await tocar("botoes-resposta-autorizar");
    await waitFor(() => expect(s.irPara).toHaveBeenCalled());
  });

  it("no celular, ela sugere fazer pelo computador", async () => {
    montar(servicosFalsos(doOnboarding("Bling", "bling")), { ferramentaId: ID_FALSO, celular: true });
    await temFala("Essa parte é mais fácil no computador. Se estiver no celular, toque em “Continuar depois”, lá no alto, e continue de lá.");
  });

  it("na volta, \"O Bling autorizou.\"", async () => {
    const naChave = linha({
      passo: "chave", sistema: { id: "bling", nome: "Bling" }, manual: { fonte: "catalogo", documentos: [] },
      analise: { ganhos: analiseFalsa("Bling").ganhos, chave: { modo: "autorizacao", nome_no_sistema: "Autorizar", passos: [] } }, receita: { versao: 1 },
      preparada: true, escolha: { ver: ["clientes"], fazer: [] }, appGuardado: true, autorizando: true,
    }, { nome: "Bling", sistema: "bling" });
    montar(servicosFalsos(naChave), { ferramentaId: ID_FALSO, retorno: { state: "s", code: "c", erro: null } });
    await temFala("O Bling autorizou.");
  });
});

describe("Trocar o sistema", () => {
  it("no painel, enquanto nada foi guardado: volta ao passo 1 e reaproveita a linha", async () => {
    const { s } = montar(servicosFalsos(doOnboarding("Omie", "omie")), { ferramentaId: ID_FALSO });
    await temFala("Você já tem a chave de acesso do Omie?");
    await tocar("conexao-painel-trocar");
    await temFala("Tudo bem. Qual sistema você quer conectar?");
    expect(respostas()).toContain("Trocar de sistema");
    await tocar("cartao-sistema-tiny");
    await waitFor(() => expect(s.garantirLinha).toHaveBeenLastCalledWith(expect.objectContaining({ sistema: "tiny", nome: "Tiny", atual: expect.objectContaining({ id: ID_FALSO }) })));
    await temFala("Vamos conectar o Tiny. Leva uns 5 minutos.");
    await temFala("Você já tem a chave de acesso do Tiny?");
  });

  it("depois da chave guardada, \"Trocar\" some", async () => {
    const s = servicosFalsos(doOnboarding("Tiny", "tiny"));
    s.conferir.mockImplementation(() => new Promise(() => {}));
    montar(s, { ferramentaId: ID_FALSO });
    await tocar("botoes-resposta-ja_tenho");
    await escrever("token-tiny-123");
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByTestId("conexao-painel-trocar")).toBeNull());
  });
});

describe("os erros", () => {
  it("\"Ver detalhes\": o que o sistema respondeu, o endereço e a hora, nunca a chave", async () => {
    const s = servicosFalsos(doOnboarding("Tiny", "tiny"));
    s.conferir.mockResolvedValueOnce({
      ok: false, motivo: "sem_permissao", area: "clientes",
      trace: [{ id: "c", metodo: "GET", url: "https://api.tiny.com.br/api2/contatos.pesquisa.php?token=token-tiny-123", status: 403, resposta: "token token-tiny-123 sem acesso" }],
    });
    montar(s, { ferramentaId: ID_FALSO });
    await tocar("botoes-resposta-ja_tenho");
    await escrever("token-tiny-123");
    await tocar("cartao-erro-detalhes");
    const detalhe = (await ultimo("cartao-erro-detalhe")).textContent ?? "";
    expect(detalhe).toContain("O sistema respondeu 403 em api.tiny.com.br/api2/contatos.pesquisa.php");
    expect(detalhe).toContain("Hora: 12:00");
    expect(detalhe).not.toContain("token-tiny-123");
  });

  it("a chave recusada duas vezes: no segundo erro, ela desacelera", async () => {
    const s = servicosFalsos(doOnboarding("Tiny", "tiny"));
    s.conferir.mockResolvedValueOnce({ ok: false, motivo: "chave_recusada" }).mockResolvedValueOnce({ ok: false, motivo: "chave_recusada" });
    montar(s, { ferramentaId: ID_FALSO });
    await tocar("botoes-resposta-ja_tenho");
    await escrever("token-tiny-123");
    await waitFor(() => expect(screen.getAllByTestId("cartao-erro").length).toBe(1));
    semFala("Ainda não deu.");
    await escrever("token-tiny-456");
    await temFala("Ainda não deu. Vamos achar a chave juntos, uma parte de cada vez?");
    await tocar("botoes-resposta-como");
    expect(await parte()).toBe("Parte 1 de 4");
  });
});

describe("a conexão ligada: mudar o que a IA faz", () => {
  it("o cartão só com as ações, salvar grava as liberações, confere e liga de novo", async () => {
    const ligada = linha(
      { passo: "fim", sistema: { id: "tiny", nome: "Tiny" }, analise: { ganhos: analiseFalsa("Tiny").ganhos, chave: analiseFalsa("Tiny").chave }, ativada: true },
      { nome: "Tiny", sistema: "tiny", status: "conectada", segredo: "conexao_abcdef12", liberacoes: { ver: ["clientes", "produtos"], fazer: [] } },
    );
    const s = servicosFalsos(ligada);
    montar(s, { ferramentaId: ID_FALSO });
    await temFala("O Tiny já está conectado. O que você quer fazer?");
    await tocar("botoes-resposta-mudar");
    await temFala("O que a IA pode fazer no Tiny? Marque e toque em “Salvar”.");
    const cartao = await ultimo("cartao-ganhos");
    expect(within(cartao).queryByTestId("cartao-ganhos-caixa-lancar_venda")).not.toBeNull();
    await tocar("cartao-ganhos-caixa-lancar_venda");
    await tocar("cartao-ganhos-confirmar");
    await waitFor(() => expect(s.gravarLinha).toHaveBeenCalledWith(ID_FALSO, { liberacoes: { ver: ["clientes", "produtos"], fazer: ["lancar_venda"] } }));
    await waitFor(() => expect(s.conferir).toHaveBeenCalledWith({ ferramenta_id: ID_FALSO }));
    await waitFor(() => expect(s.ativar).toHaveBeenCalledWith({ ferramenta_id: ID_FALSO }));
    await temFala("Pronto. A partir de agora:");
    expect(s.preparar).not.toHaveBeenCalled();
  });
});

/* ---------- correção do motor, rodada 1 (cada item tem um teste que falha sem a correção) ---------- */

/** O Omie parado logo antes de ligar (ou desligado, com a receita que já existe). */
const OMIE_NO_FIM: Partial<EstadoJornada> = {
  passo: "fim", sistema: { id: "omie", nome: "Omie" }, manual: { fonte: "catalogo", documentos: [] },
  analise: { ganhos: analiseFalsa("Omie").ganhos, chave: analiseFalsa("Omie").chave }, receita: RECEITA_FALSA, preparada: true,
  escolha: { ver: [], fazer: [] }, chaveGuardada: true, conferencia: { clientes: { total: 1, amostra: null } }, fazerRespondido: true,
};
const OMIE_LIGADO = linha(null, { nome: "Omie", sistema: "omie", status: "conectada", origem: "conversa", segredo: "conexao_abcdef12", temLeituras: true });
const TINY_LIGADO = linha(null, { nome: "Tiny", sistema: "tiny", status: "conectada", origem: "conversa", segredo: "conexao_abcdef12", temLeituras: true });
/** O campo esconde o que foi colado: `type="password"` ou `data-escondido`. */
const escondido = (c: HTMLInputElement) => c.type === "password" || c.hasAttribute("data-escondido");
const situacoes = (card: HTMLElement) => within(card).getAllByTestId("conversa-andamento-etapa").map((e) => e.getAttribute("data-situacao"));
const ESTA_TUDO_CERTO = "Está tudo certo por aí?";

describe("correção do motor: Trocar", () => {
  it("item 1: \"Trocar\" no cartão de erro do \"Conectar de novo\" volta ao passo 1, e a conversa segue", async () => {
    const s = servicosFalsos(linha({ ...OMIE_NO_FIM, ativada: true, fazerRespondido: undefined, escolha: { ver: ["clientes"], fazer: [] } }, { status: "desconectada" }));
    s.preparar.mockRejectedValueOnce(new ErroServico("rede", "Failed to fetch"));
    montar(s, { ferramentaId: ID_FALSO });
    await tocar("botoes-resposta-religar");
    expect((await ultimo("cartao-erro-mensagem")).textContent).toContain("Parece que a internet caiu.");
    await tocar("conexao-painel-trocar");
    await temFala("Tudo bem. Qual sistema você quer conectar?");
    expect(screen.getByTestId("conexao-passo")).toHaveTextContent("Passo 1 de 3");
    await tocar("cartao-sistema-tiny");
    await waitFor(() => expect(s.garantirLinha).toHaveBeenLastCalledWith(expect.objectContaining({ sistema: "tiny", atual: expect.objectContaining({ id: ID_FALSO }) })));
    await temFala("Você já tem a chave de acesso do Tiny?");
    semFala("Não deu para continuar agora.");
  });

  it("item 15: \"Trocar\" tocado enquanto ela lê o manual vale antes da próxima chamada ao servidor", async () => {
    const s = servicosFalsos(doOnboarding("Omie", "omie"));
    let terminar: (v: ReturnType<typeof analiseFalsa>) => void = () => {};
    s.analisar.mockImplementationOnce(() => new Promise((r) => { terminar = r; }));
    montar(s, { ferramentaId: ID_FALSO });
    await waitFor(() => expect(s.analisar).toHaveBeenCalled());
    await tocar("conexao-painel-trocar");
    await act(async () => { terminar(analiseFalsa("Omie")); });
    await temFala("Tudo bem. Qual sistema você quer conectar?");
    expect(s.preparar).not.toHaveBeenCalled();
  });

  it("item 17: depois de \"Trocar\", o lembrete de parado vale de novo na pergunta da chave", async () => {
    montar(servicosFalsos(doOnboarding("Omie", "omie")), { ferramentaId: ID_FALSO, esperaParado: 30 });
    await temFala(ESTA_TUDO_CERTO);
    await tocar("conexao-painel-trocar");
    await tocar("cartao-sistema-omie");
    await waitFor(() => expect(falas().filter((f) => f === "Você já tem a chave de acesso do Omie?")).toHaveLength(2));
    await waitFor(() => {
      const f = falas();
      const pergunta = f.lastIndexOf("Você já tem a chave de acesso do Omie?");
      expect(f.slice(pergunta).some((x) => x.startsWith(ESTA_TUDO_CERTO))).toBe(true);
    });
  });

  it("item 19: retomada no passo 1 (depois de \"Trocar\"): a pergunta sem o \"Tudo bem.\"", async () => {
    montar(servicosFalsos(linha({ passo: "sistema" })), { ferramentaId: ID_FALSO });
    await temFala("Bem-vindo de volta, Almir. Paramos na escolha do sistema.");
    await waitFor(() => expect(falas()).toContain("Qual sistema você quer conectar?"));
    semFala("Tudo bem.");
  });

  it("rodada 2, item 1: \"Trocar\" no cartão \"Não deu para continuar\" (uma falha inesperada) volta ao passo 1, e a conversa segue", async () => {
    const erro = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const s = servicosFalsos(doOnboarding("Omie", "omie"));
      s.analisar.mockRejectedValueOnce(new Error("falha inesperada"));
      montar(s, { ferramentaId: ID_FALSO });
      expect((await ultimo("cartao-erro-mensagem")).textContent).toContain("Não deu para continuar agora.");
      await tocar("conexao-painel-trocar");
      await temFala("Tudo bem. Qual sistema você quer conectar?");
      await tocar("cartao-sistema-tiny");
      await temFala("Você já tem a chave de acesso do Tiny?");
    } finally {
      erro.mockRestore();
    }
  });

  it("rodada 2, item 15: \"Trocar\" tocado durante o \"Vamos conectar o Tiny\" vale antes de ler o manual", async () => {
    const s = servicosFalsos();
    montar(s, { atraso: 400 });
    await temFala("Qual sistema você quer conectar?");
    await tocar("cartao-sistema-tiny");
    // O sistema já está no painel (com "Trocar") enquanto ela escreve a fala; a leitura do manual vem logo depois dela.
    await screen.findByTestId("conversa-digitando");
    await tocar("conexao-painel-trocar");
    // Com o atraso, as duas falas (o fim da de agora e o "Tudo bem.") passam de 1 segundo.
    await waitFor(() => expect(falas()).toContain("Tudo bem. Qual sistema você quer conectar?"), { timeout: 5000 });
    expect(s.analisar).not.toHaveBeenCalled();
  });

  it("rodada 2, item 15: \"Trocar\" tocado durante uma fala vale antes da fala seguinte", async () => {
    montar(servicosFalsos(doOnboarding("Bling", "bling")), { ferramentaId: ID_FALSO, atraso: 150 });
    expect(await parte()).toBe("Parte 1 de 5");
    await escrever("o que é isso?");
    // A explicação do Bling tem duas falas: "Trocar" na primeira vale antes da segunda.
    await screen.findByTestId("conversa-digitando");
    await tocar("conexao-painel-trocar");
    await temFala("Tudo bem. Qual sistema você quer conectar?");
    semFala("Quando o Bling pedir o link de volta");
  });

  it("rodada 2, item 15: \"Trocar\" tocado enquanto ela prepara vale antes de gravar o que a IA vê", async () => {
    const s = servicosFalsos(doOnboarding("Omie", "omie"));
    let terminar: (v: { webhook_endpoint_id: string }) => void = () => {};
    s.preparar.mockImplementationOnce(() => new Promise((r) => { terminar = r; }));
    montar(s, { ferramentaId: ID_FALSO });
    await waitFor(() => expect(s.preparar).toHaveBeenCalled());
    await tocar("conexao-painel-trocar");
    await act(async () => { terminar({ webhook_endpoint_id: "destino-1" }); });
    await temFala("Tudo bem. Qual sistema você quer conectar?");
    expect(s.gravarLinha.mock.calls.some((c) => "liberacoes" in (c[1] as object))).toBe(false);
  });

  it("rodada 2, item 28: o \"Trocar\" do painel diz ao leitor de tela o que ele troca", async () => {
    montar(servicosFalsos(doOnboarding("Omie", "omie")), { ferramentaId: ID_FALSO });
    await temFala("Você já tem a chave de acesso do Omie?");
    expect(screen.getByTestId("conexao-painel-trocar")).toHaveAccessibleName("Trocar o sistema");
  });
});

describe("correção do motor: o campo da chave", () => {
  it("item 2: \"depois\" no meio de uma frase não encerra a conversa; o texto curto encerra", async () => {
    const { onTerminar } = montar(servicosFalsos(doOnboarding("Omie", "omie")), { ferramentaId: ID_FALSO });
    await temFala("Você já tem a chave de acesso do Omie?");
    await escrever("vou ver isso depois com o contador");
    await temFala("Quando tiver a chave, cole aqui embaixo.");
    await tocar("botoes-resposta-ajuda");
    await tocar("botoes-resposta-seguir");
    await tocar("cartao-guia-abrir");
    await tocar("cartao-guia-pronto");
    await waitFor(async () => expect(await parte()).toBe("Parte 3 de 4"));
    await escrever("a app secret so aparece depois de tocar em exibir");
    await temFala("Quando tiver a “App Key”, cole aqui embaixo.");
    semFala("Combinado. Eu guardo onde paramos.");
    await escrever("depois");
    await temFala("Combinado. Eu guardo onde paramos.");
    await tocar("botoes-resposta-sair");
    await waitFor(() => expect(onTerminar).toHaveBeenCalled());
  });

  it("rodada 2, item 2: no \"Já tenho\", \"depois\" no meio de uma frase também não encerra a conversa", async () => {
    const { onTerminar } = montar(servicosFalsos(doOnboarding("Omie", "omie")), { ferramentaId: ID_FALSO });
    await tocar("botoes-resposta-ja_tenho");
    await temFala("Cole a “App Key”, a primeira parte da chave, aqui embaixo.");
    await escrever("a app secret so aparece depois de tocar em exibir");
    await temFala("Quando tiver a chave, cole aqui embaixo. Se não sabe onde ela fica, toque em “Me ajuda a encontrar”.");
    semFala("Combinado. Eu guardo onde paramos.");
    await escrever("depois");
    await temFala("Combinado. Eu guardo onde paramos.");
    await tocar("botoes-resposta-sair");
    await waitFor(() => expect(onTerminar).toHaveBeenCalled());
  });

  it("rodada 2, item 21: no \"Já tenho\", \"Me mostra passo a passo\" tocado durante uma fala também vale na próxima espera", async () => {
    montar(servicosFalsos(doOnboarding("Omie", "omie")), { ferramentaId: ID_FALSO, atraso: 150 });
    await tocar("botoes-resposta-ja_tenho");
    await temFala("Cole a “App Key”, a primeira parte da chave, aqui embaixo.");
    await escrever("o que é isso?");
    // Ela ainda está escrevendo a explicação (sem espera): o pedido fica guardado.
    await screen.findByTestId("conversa-digitando");
    await tocar("conexao-ajuda");
    await tocar("conexao-ajuda-passo-a-passo");
    await temFala("Antes de começar: para liberar essa conexão, o próprio Omie cobra R$ 49,90 por mês. Quer seguir?");
  });

  it("item 5: endereço e e-mail nunca vão para o cofre; a resposta é a fala comum", async () => {
    const { s } = montar(servicosFalsos(doOnboarding("Tiny", "tiny")), { ferramentaId: ID_FALSO });
    await temFala("Você já tem a chave de acesso do Tiny?");
    await escrever("almir@empresa.com.br");
    await temFala("Quando tiver a chave, cole aqui embaixo. Se não sabe onde ela fica, toque em “Me ajuda a encontrar”.");
    await escrever("erp.tiny.com.br");
    await waitFor(() => expect(falas().filter((f) => f.startsWith("Quando tiver a chave, cole aqui embaixo."))).toHaveLength(2));
    expect(s.guardarChave).not.toHaveBeenCalled();
  });

  it("item 6: a chave curta numa frase (\"a nova é Zx98Yw76Vu\") vale, e nunca aparece no balão", async () => {
    const { s } = montar(servicosFalsos(doOnboarding("Tiny", "tiny")), { ferramentaId: ID_FALSO });
    await tocar("botoes-resposta-ja_tenho");
    await temFala("Cole a chave aqui embaixo.");
    await escrever("a nova é Zx98Yw76Vu");
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalledWith(expect.objectContaining({ valor: JSON.stringify({ token: "Zx98Yw76Vu" }) })));
    expect(respostas().join(" ")).not.toContain("Zx98Yw76Vu");
    expect(respostas()).toContain("a nova é ••••••••");
  });

  it("item 6: \"minha chave é Ab12Cd34Ef\" na pergunta da chave vale como \"Já tenho\"", async () => {
    const { s } = montar(servicosFalsos(doOnboarding("Tiny", "tiny")), { ferramentaId: ID_FALSO });
    await temFala("Você já tem a chave de acesso do Tiny?");
    await escrever("minha chave é Ab12Cd34Ef");
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalledWith(expect.objectContaining({ valor: JSON.stringify({ token: "Ab12Cd34Ef" }) })));
    expect(respostas().join(" ")).not.toContain("Ab12Cd34Ef");
  });

  it("item 4: Omie recusado, as duas partes juntas no campo do erro vão as duas para o cofre", async () => {
    const s = servicosFalsos(doOnboarding("Omie", "omie"));
    s.conferir.mockResolvedValueOnce({ ok: false, motivo: "chave_recusada" });
    montar(s, { ferramentaId: ID_FALSO });
    await tocar("botoes-resposta-ja_tenho");
    await escrever(APP_KEY);
    await escrever(APP_SECRET);
    expect((await ultimo("cartao-erro-mensagem")).textContent).toContain("O Omie não aceitou essa chave.");
    expect(escondido(await campo())).toBe(true);
    const k2 = "9876543210987";
    const s2 = "fedcba9876543210fedcba9876543210";
    await escrever(`${k2} ${s2}`);
    await waitFor(() => expect(s.guardarChave).toHaveBeenLastCalledWith(expect.objectContaining({ valor: JSON.stringify({ app_key: k2, app_secret: s2 }) })));
    expect(respostas().join(" ")).not.toContain(k2);
    expect(respostas().join(" ")).not.toContain(s2);
    // O que já chegou não é pedido de novo: nada de outra pergunta da chave.
    expect(falas().filter((f) => f === "Você já tem a chave de acesso do Omie?")).toHaveLength(1);
  });

  it("item 4: Tiny recusado, a chave curta numa frase no campo do erro vai para o cofre", async () => {
    const s = servicosFalsos(doOnboarding("Tiny", "tiny"));
    s.conferir.mockResolvedValueOnce({ ok: false, motivo: "chave_recusada" });
    montar(s, { ferramentaId: ID_FALSO });
    await tocar("botoes-resposta-ja_tenho");
    await escrever("token-tiny-123");
    await ultimo("cartao-erro-mensagem");
    await escrever("a nova é Zx98Yw76Vu");
    await waitFor(() => expect(s.guardarChave).toHaveBeenLastCalledWith(expect.objectContaining({ valor: JSON.stringify({ token: "Zx98Yw76Vu" }) })));
    expect(respostas().join(" ")).not.toContain("Zx98Yw76Vu");
  });

  it("item 4: na conexão ligada, \"Trocar a chave de acesso\" no erro também lê a chave numa frase", async () => {
    const s = servicosFalsos(TINY_LIGADO);
    s.conferir.mockResolvedValueOnce({ ok: false, motivo: "chave_recusada" });
    montar(s, { ferramentaId: ID_FALSO });
    await tocar("botoes-resposta-conferir");
    expect((await ultimo("cartao-erro-acao")).textContent).toBe("Trocar a chave de acesso");
    await escrever("a nova é tok-segunda-chave-7654321");
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalledWith(expect.objectContaining({ valor: JSON.stringify({ token: "tok-segunda-chave-7654321" }) })));
    await temFala("A chave nova está funcionando.");
    expect(respostas().join(" ")).not.toContain("tok-segunda-chave-7654321");
  });

  it("item 3: conexão ligada, \"Trocar a chave\" pelo passo a passo: sem o custo, e o vídeo vale no menu", async () => {
    const s = servicosFalsos(OMIE_LIGADO);
    montar(s, { ferramentaId: ID_FALSO });
    await temFala("O Omie já está conectado. O que você quer fazer?");
    await tocar("botoes-resposta-trocar");
    await temFala("Cole a “App Key”, a primeira parte da chave, aqui embaixo.");
    await escrever("não tenho a chave");
    expect(await parte()).toBe("Parte 1 de 4");
    semFala("Antes de começar");
    expect(screen.queryByTestId("botoes-resposta-agora_nao")).toBeNull();
    await tocar("conexao-ajuda");
    expect(screen.getByTestId("conexao-ajuda-video")).toBeInTheDocument();
  });

  it("item 21: \"Me mostra passo a passo\" tocado durante uma fala vale na próxima espera", async () => {
    montar(servicosFalsos(doOnboarding("Omie", "omie")), { ferramentaId: ID_FALSO, atraso: 150 });
    await temFala("Você já tem a chave de acesso do Omie?");
    await escrever("o que é isso?");
    // Ela ainda está escrevendo a explicação (sem espera): o pedido fica guardado.
    await tocar("conexao-ajuda");
    await tocar("conexao-ajuda-passo-a-passo");
    await temFala("Antes de começar: para liberar essa conexão, o próprio Omie cobra R$ 49,90 por mês. Quer seguir?");
    expect(respostas()).toContain("Me mostra passo a passo");
  });

  it("item 23: no segundo erro de chave recusada, o cartão dela tem só [Me mostra como], sem ser principal", async () => {
    const s = servicosFalsos(doOnboarding("Tiny", "tiny"));
    s.conferir.mockResolvedValueOnce({ ok: false, motivo: "chave_recusada" }).mockResolvedValueOnce({ ok: false, motivo: "chave_recusada" });
    montar(s, { ferramentaId: ID_FALSO });
    await tocar("botoes-resposta-ja_tenho");
    await escrever("token-tiny-123");
    await ultimo("cartao-erro");
    await escrever("token-tiny-456");
    await temFala("Ainda não deu. Vamos achar a chave juntos, uma parte de cada vez?");
    const como = await ultimo("botoes-resposta-como");
    expect(como).not.toHaveAttribute("data-variante", "principal");
    expect(screen.queryByTestId("botoes-resposta-__pedir_ajuda")).toBeNull();
  });
});

describe("correção do motor: o passo a passo", () => {
  it("item 9: na parte com \"Abrir o Omie\" (sem o botão \"Pronto\"), ela pede para escrever “pronto”", async () => {
    montar(servicosFalsos(doOnboarding("Omie", "omie")), { ferramentaId: ID_FALSO });
    await tocar("botoes-resposta-ajuda");
    await tocar("botoes-resposta-seguir");
    expect(await parte()).toBe("Parte 1 de 4");
    await escrever("e agora");
    await temFala("Quando terminar esta parte, escreva “pronto” aqui embaixo. Se travou, toque em “Não achei”.");
    await escrever("pronto");
    await waitFor(async () => expect(await parte()).toBe("Parte 2 de 4"));
    await escrever("e agora");
    await temFala("Quando terminar esta parte, toque em “Pronto”. Se travou, toque em “Não achei”.");
  });

  it("item 12: retomada na parte 1 (já gravada): sem o custo e sem a fala de começo", async () => {
    const naParte0 = linha({
      passo: "chave", sistema: { id: "omie", nome: "Omie" }, manual: { fonte: "catalogo", documentos: [] },
      analise: { ganhos: analiseFalsa("Omie").ganhos, chave: analiseFalsa("Omie").chave }, receita: { versao: 1 }, preparada: true,
      escolha: { ver: ["clientes"], fazer: [] }, parte: 0,
    });
    montar(servicosFalsos(naParte0), { ferramentaId: ID_FALSO });
    await temFala("Bem-vindo de volta, Almir. Paramos no acesso do Omie, na parte 1 de 4.");
    expect(await parte()).toBe("Parte 1 de 4");
    semFala("Antes de começar");
    semFala("A chave de acesso é uma senha que o Omie cria");
  });

  it("item 7: no Bling, a linha do campo fala do que ele cola, e o pedaço curto do “Client ID” usa o masculino", async () => {
    montar(servicosFalsos(doOnboarding("Bling", "bling")), { ferramentaId: ID_FALSO });
    expect(await parte()).toBe("Parte 1 de 5");
    expect(await ultimo("conversa-campo-ajuda")).toHaveTextContent("O que você colar aqui fica guardado com segurança e só vai para o Bling.");
    await tocar("cartao-guia-abrir");
    for (let i = 0; i < 3; i++) await tocar("cartao-guia-pronto");
    await waitFor(async () => expect(await parte()).toBe("Parte 5 de 5"));
    await escrever("abc12");
    await temFala("Esse valor parece incompleto. No Bling, copie o “Client ID” inteiro e cole aqui embaixo.");
  });

  it("item 10: no Bling, \"o que é isso?\" mostra o link de volta que a explicação promete", async () => {
    montar(servicosFalsos(doOnboarding("Bling", "bling")), { ferramentaId: ID_FALSO });
    expect(await parte()).toBe("Parte 1 de 5");
    await escrever("o que é isso?");
    await temFala("No aplicativo vai o link de volta, que eu mostro de novo aqui embaixo.");
    await temFala("Quando o Bling pedir o link de volta");
    expect((await ultimo("cartao-mensagem-texto")).textContent).toBe(LINK_DE_VOLTA);
  });

  it("item 10: sem o endereço do servidor, \"o que é isso?\" diz como pedir o link", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "");
    montar(servicosFalsos(doOnboarding("Bling", "bling")), { ferramentaId: ID_FALSO });
    expect(await parte()).toBe("Parte 1 de 5");
    await escrever("o que é isso?");
    await temFala("Não achei o link de volta deste Flow CRM.");
    expect(screen.queryByTestId("cartao-mensagem")).toBeNull();
  });

  it("item 26: no Bling, as chaves que chegaram no passo 1 preenchem o “Client ID” e o “Client Secret”", async () => {
    const s = servicosFalsos();
    montar(s);
    await temFala("Qual sistema você quer conectar?");
    await escrever("Bling cid-bling-1234567890 sec-bling-abcdef123456");
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalledWith({
      servico: "conexao_abcdef12", valor: JSON.stringify({ client_id: "cid-bling-1234567890", client_secret: "sec-bling-abcdef123456" }), rotulo: "Bling (aplicativo)",
    }));
    await temFala("Agora é só autorizar.");
  });
});

describe("correção do motor: o manual fora do catálogo", () => {
  it("item 8: o link colado no meio da busca não abre, e a busca na internet volta e é esperada", async () => {
    const s = servicosFalsos();
    const docs = [{ nome: "API Sankhya", texto: "manual", url: "https://developers.sankhya.com.br/api" }];
    s.procurarManual
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValueOnce({ ok: true, encontrado: false, documentos: [] })
      .mockResolvedValueOnce({ ok: true, encontrado: true, documentos: docs });
    montar(s);
    await escrever("Sankhya");
    await temFala("Ainda não conheço o Sankhya.");
    await waitFor(() => expect(s.procurarManual).toHaveBeenCalledTimes(1));
    await escrever("https://docs.sankhya.com.br/link-que-nao-abre");
    await waitFor(() => expect(s.procurarManual).toHaveBeenCalledTimes(3));
    expect(s.procurarManual.mock.calls[1][0]).toEqual({ sistema_nome: "Sankhya", url: "https://docs.sankhya.com.br/link-que-nao-abre" });
    expect(s.procurarManual.mock.calls[2][0]).toEqual({ sistema_nome: "Sankhya" });
    await waitFor(() => expect(s.analisar).toHaveBeenCalledWith(expect.objectContaining({ documentos: docs })));
    semFala("Não achei o manual do Sankhya na internet.");
  });

  it("item 14: a leitura interrompida por um link não marca as 3 etapas; a que termina, sim", async () => {
    const s = servicosFalsos();
    s.procurarManual.mockResolvedValue({ ok: true, encontrado: true, documentos: [{ nome: "API Nuvem Gestão", texto: "manual", url: "https://docs.nuvemgestao.com.br/api" }] });
    s.analisar.mockImplementationOnce(() => new Promise(() => {}));
    montar(s, { nome: "Camila" });
    await escrever("Nuvem Gestão");
    await waitFor(() => expect(s.analisar).toHaveBeenCalledTimes(1));
    await escrever("https://docs.nuvemgestao.com.br/v2");
    await waitFor(() => expect(s.analisar).toHaveBeenCalledTimes(2));
    await temFala("Você já tem a chave de acesso do Nuvem Gestão?");
    const cartoes = screen.getAllByTestId("conversa-andamento").filter((c) => (c.textContent ?? "").includes("Lendo o manual do Nuvem Gestão"));
    expect(cartoes).toHaveLength(2);
    expect(situacoes(cartoes[0])).toEqual(["agora", "falta", "falta"]);
    expect(situacoes(cartoes[1])).toEqual(["feita", "feita", "feita"]);
  });

  it("item 18: esperando o manual do suporte, nada do lembrete de parado", async () => {
    montar(servicosFalsos(), { esperaParado: 30 });
    await escrever("Sankhya");
    await temFala("Quando responderem, cole aqui o que mandarem, ou envie o arquivo.");
    await new Promise((r) => setTimeout(r, 120));
    const f = falas();
    const depois = f.slice(f.findIndex((x) => x.startsWith("Quando responderem")));
    expect(depois.some((x) => x.startsWith(ESTA_TUDO_CERTO))).toBe(false);
  });

  it("item 20: texto curto durante a busca (não é link, chave nem pergunta): ela diz que ainda procura", async () => {
    const s = servicosFalsos();
    s.procurarManual.mockImplementation(() => new Promise(() => {}));
    montar(s);
    await escrever("Nuvem Gestão");
    await temFala("Ainda não conheço o Nuvem Gestão. Vou procurar o manual de conexão dele, o guia que ele publica para outros programas.");
    await waitFor(() => expect(s.procurarManual).toHaveBeenCalled());
    expect((await campo()).getAttribute("placeholder")).toBe("Se tiver o link do manual, cole aqui");
    await escrever("ok");
    await temFala("Ainda estou procurando o manual. Se tiver o link, cole aqui.");
  });

  it("o link que ele já mandou não é pedido de novo: a fala, o campo e o texto curto falam do manual dele", async () => {
    const s = servicosFalsos();
    s.procurarManual.mockImplementation(() => new Promise(() => {}));
    montar(s, { nome: "Camila" });
    await temFala("Qual sistema você quer conectar?");
    await escrever("Nuvem Gestão, o manual é https://docs.nuvemgestao.com.br/api");
    await temFala("Ainda não conheço o Nuvem Gestão. Vou ler o manual que você mandou.");
    semFala("Vou procurar o manual");
    await waitFor(() => expect(s.procurarManual).toHaveBeenCalledWith({ sistema_nome: "Nuvem Gestão", url: "https://docs.nuvemgestao.com.br/api" }));
    expect((await campo()).getAttribute("placeholder")).toBe("Se tiver outro link do manual, cole aqui");
    await escrever("ok");
    await temFala("Ainda estou lendo o manual. Falta pouco.");
    semFala("Se tiver o link, cole aqui");
  });

  it("o link colado no meio da busca também conta: depois dele, o campo pede outro link", async () => {
    const s = servicosFalsos();
    s.procurarManual.mockImplementation(() => new Promise(() => {}));
    montar(s);
    await escrever("Sankhya");
    await waitFor(() => expect(s.procurarManual).toHaveBeenCalledTimes(1));
    expect((await campo()).getAttribute("placeholder")).toBe("Se tiver o link do manual, cole aqui");
    await escrever("https://docs.sankhya.com.br/api");
    await waitFor(() => expect(s.procurarManual).toHaveBeenCalledTimes(2));
    await waitFor(async () => expect((await campo()).getAttribute("placeholder")).toBe("Se tiver outro link do manual, cole aqui"));
  });

  it("depois de \"Trocar\", o sistema novo sem link volta a pedir o link do manual", async () => {
    const s = servicosFalsos();
    s.procurarManual.mockImplementation(() => new Promise(() => {}));
    montar(s, { nome: "Camila" });
    await temFala("Qual sistema você quer conectar?");
    await escrever("Nuvem Gestão, o manual é https://docs.nuvemgestao.com.br/api");
    await temFala("Ainda não conheço o Nuvem Gestão. Vou ler o manual que você mandou.");
    await waitFor(async () => expect((await campo()).getAttribute("placeholder")).toBe("Se tiver outro link do manual, cole aqui"));
    await tocar("conexao-painel-trocar");
    await temFala("Tudo bem. Qual sistema você quer conectar?");
    await escrever("Sankhya");
    await temFala("Ainda não conheço o Sankhya. Vou procurar o manual de conexão dele, o guia que ele publica para outros programas.");
    await waitFor(async () => expect((await campo()).getAttribute("placeholder")).toBe("Se tiver o link do manual, cole aqui"));
    await escrever("ok");
    await temFala("Ainda estou procurando o manual. Se tiver o link, cole aqui.");
  });
});

describe("correção do motor: o fim", () => {
  it("item 16: sem nada no \"O que muda a partir de hoje\", só o pronto (e o \"Ainda não dá:\")", async () => {
    const s = servicosFalsos(linha(OMIE_NO_FIM));
    montar(s, { ferramentaId: ID_FALSO });
    await temFala("Pronto! O Omie está conectado.");
    const fim = falas().find((f) => f.startsWith("Pronto! O Omie está conectado."))!;
    expect(fim).not.toContain("O que muda a partir de hoje");
    expect(fim).toContain("Ainda não dá:");
  });

  it("item 24: \"Me explica de novo\" antes de ligar, sem a pergunta do que a IA faz pela frente", async () => {
    const s = servicosFalsos(linha(OMIE_NO_FIM));
    s.ativar.mockImplementation(() => new Promise(() => {}));
    montar(s, { ferramentaId: ID_FALSO });
    await waitFor(() => expect(s.ativar).toHaveBeenCalled());
    await tocar("conexao-ajuda");
    await tocar("conexao-ajuda-explicar");
    await temFala("A leitura do Omie deu certo. Falta só ligar a conexão.");
    semFala("Antes, eu pergunto");
  });
});
