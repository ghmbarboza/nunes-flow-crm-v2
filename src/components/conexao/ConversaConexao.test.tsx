import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConversaConexao } from "./ConversaConexao";
import { ID_AVATAR_CHAT } from "@/components/conversa/ids";
import { VooSimboloProvider } from "@/components/via/simbolo";
import { useJornadaConexao } from "./useJornadaConexao";
import { analiseFalsa, DOMINIO_CORRIGIDO, DOMINIO_FALSO, ID_FALSO, jornadasGravadas, RECEITA_FALSA, servicosFalsos } from "./servicos.falso";
import { ErroServico, type LinhaConexao } from "./servicos";
import type { EstadoJornada } from "./jornada";
import { ROTA_DA_PLANILHA } from "./useJornadaConexao";
import { lerCss } from "@/test/css";

vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: {},
  getDocument: () => ({
    promise: Promise.resolve({
      numPages: 1,
      getPage: async () => ({ getTextContent: async () => ({ items: [{ str: "Manual da API do Sankhya. Clientes em GET /clientes, produtos em GET /produtos, com token no cabeçalho." }] }) }),
    }),
  }),
}));

const AGORA = () => new Date("2026-11-06T15:00:00Z");

/** O endereço do servidor no app: o link de volta do aplicativo sai dele. */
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
  const aoTrocarFerramenta = vi.fn();
  const aoLimparRetorno = vi.fn();
  render(
    <ConversaConexao
      servicos={s}
      orgId="org-1"
      ferramentaId={null}
      nome="Almir"
      empresa="Almir Materiais"
      onTerminar={onTerminar}
      aoTrocarFerramenta={aoTrocarFerramenta}
      aoLimparRetorno={aoLimparRetorno}
      atraso={0}
      esperaGravacao={0}
      esperaNovaTentativa={0}
      celular={false}
      agora={AGORA}
      {...extra}
    />,
  );
  return { s, onTerminar, aoTrocarFerramenta, aoLimparRetorno };
}

const falas = () => screen.queryAllByTestId("conversa-fala").map((f) => f.textContent ?? "");
const semFala = (trecho: string) => expect(falas().some((f) => f.includes(trecho))).toBe(false);
/** A fala (o elemento) que começa com o trecho. */
const falaQue = (inicio: string) => screen.getAllByTestId("conversa-fala").find((f) => (f.textContent ?? "").startsWith(inicio))!;
/** `a` aparece antes de `b` na conversa. */
const antes = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
const respostas = () => screen.queryAllByTestId("conversa-resposta").map((f) => f.textContent ?? "");
const temFala = (trecho: string | RegExp) => waitFor(() => expect(falas().some((f) => (typeof trecho === "string" ? f.includes(trecho) : trecho.test(f)))).toBe(true));
const ultimo = async (testid: string) => {
  await waitFor(() => expect(screen.queryAllByTestId(testid).length).toBeGreaterThan(0));
  const todos = screen.getAllByTestId(testid);
  return todos[todos.length - 1];
};
/** Toca no último botão com o test id que ainda não está desligado. */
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
/** Escreve a chave e confere que o campo a esconde antes do Enter (o campo da chave mostra palavras e esconde chaves). */
const escreverEscondido = async (texto: string) => {
  const c = await campo();
  await act(async () => { fireEvent.change(c, { target: { value: texto } }); });
  // O campo esconde de um jeito ou de outro: `type="password"` ou `data-escondido` (o CSS troca as letras por pontos).
  const entrada = screen.getByTestId("conversa-campo").querySelector("input") as HTMLInputElement;
  expect(entrada.type === "password" || entrada.hasAttribute("data-escondido")).toBe(true);
  await act(async () => { fireEvent.keyDown(screen.getByTestId("conversa-campo").querySelector("input") as HTMLInputElement, { key: "Enter" }); });
};
/** "Outro sistema" no cartão e o nome escrito. */
const escolherOutro = async (nome: string) => {
  await tocar("cartao-sistema-outro");
  await temFala("Qual é o nome do seu sistema?");
  await escrever(nome);
};
const enviarArquivo = async (arquivo: File) => {
  const entrada = (await ultimo("cartao-arquivo-campo")) as HTMLInputElement;
  await act(async () => { fireEvent.change(entrada, { target: { files: [arquivo] } }); });
};

function linha(jornada: Partial<EstadoJornada> | null, extra: Partial<LinhaConexao> = {}): LinhaConexao {
  return { id: ID_FALSO, nome: "Omie", sistema: "omie", status: "conectando", jornada: jornada ? { v: 1, ...jornada } : {}, liberacoes: {}, ...extra };
}
/** A linha que o onboarding deixou: só o nome e o sistema. */
const doOnboarding = (nome: string, sistema: string | null) => linha(null, { nome, sistema, status: "a_conectar" });

/** Uma conversa parada no passo 5 do Omie, para testar a conferência. */
const NA_CONFERENCIA: Partial<EstadoJornada> = {
  passo: "conferir",
  sistema: { id: "omie", nome: "Omie" },
  manual: { fonte: "catalogo", documentos: [] },
  analise: { ganhos: analiseFalsa("Omie").ganhos, chave: analiseFalsa("Omie").chave },
  receita: RECEITA_FALSA,
  preparada: true,
  escolha: { ver: ["clientes", "produtos"], fazer: ["cadastrar_cliente"] },
  chaveGuardada: true,
};

describe("ConversaConexao: o caminho inteiro (Omie, chave em dois campos)", () => {
  it("pergunta o sistema, lê em silêncio, grava a escolha padrão, guarda a chave campo a campo, confere, pergunta o que a IA faz e termina", async () => {
    const { s, onTerminar, aoTrocarFerramenta } = montar();

    // Passo 1: sem abertura nem "Vamos lá"; a pergunta já é a primeira fala.
    await temFala("Oi, Almir! Qual sistema você quer conectar?");
    semFala("Vamos lá");
    expect(screen.getByTestId("conexao-passo")).toHaveTextContent("Passo 1 de 3 · Seu sistema");
    await tocar("cartao-sistema-omie");
    await waitFor(() => expect(s.garantirLinha).toHaveBeenCalledWith({ orgId: "org-1", atual: null, sistema: "omie", nome: "Omie" }));
    expect(aoTrocarFerramenta).toHaveBeenCalledWith(ID_FALSO);
    await temFala("Vamos conectar o Omie. Leva uns 5 minutos.");

    // O manual do catálogo é lido em silêncio, sem procurar.
    await waitFor(() => expect(s.analisar).toHaveBeenCalledWith({ sistema: "omie", sistema_nome: "Omie", ferramenta_id: ID_FALSO }));
    expect(s.procurarManual).not.toHaveBeenCalled();
    // Os hosts e a assinatura que vieram com a receita vão de volta ao preparar (guarda do domínio).
    await waitFor(() => expect(s.preparar).toHaveBeenCalledWith({ ferramenta_id: ID_FALSO, receita: RECEITA_FALSA, ...DOMINIO_FALSO }));
    semFala("Boa notícia");
    expect(screen.queryAllByTestId("conversa-andamento-etapa")).toHaveLength(0);
    // A escolha padrão é gravada sem cartão: ver o que vem marcado, fazer nada.
    await waitFor(() => expect(s.gravarLinha).toHaveBeenCalledWith(ID_FALSO, { liberacoes: { ver: ["clientes", "produtos"], fazer: [] } }));
    expect(screen.queryByTestId("cartao-ganhos")).toBeNull();

    // Passo 2: a pergunta da chave, com o campo aberto e, embaixo, para onde ela vai (o endereço em "Ver detalhes").
    await temFala("Você já tem a chave de acesso do Omie?");
    expect(screen.getByTestId("conexao-passo")).toHaveTextContent("Passo 2 de 3 · Acesso");
    expect(screen.getByTestId("conexao-painel-sistema")).toHaveTextContent("Omie");
    expect(screen.getByTestId("conversa-campo-ajuda")).toHaveTextContent("Fica guardada com segurança e só vai para o Omie.");
    expect(screen.getByTestId("conversa-campo-detalhe")).toHaveTextContent("Endereço: app.omie.com.br");
    // O guia em vídeo do Omie não abre sozinho nem fica no canto: abre com "Ver em vídeo".
    expect(screen.queryByTestId("guia-popup")).toBeNull();
    expect(screen.queryByTestId("guia-reabrir")).toBeNull();
    await tocar("conexao-ajuda");
    await tocar("conexao-ajuda-video");
    await waitFor(() => expect(screen.getByTestId("guia-video").getAttribute("src")).toMatch(/guia-omie\.mp4$/));
    fireEvent.click(screen.getByTestId("guia-fechar"));
    expect(screen.queryByTestId("guia-popup")).toBeNull();
    expect(screen.queryByTestId("guia-reabrir")).toBeNull();

    // "Já tenho": uma parte por vez, sem o custo (ele só vem no passo a passo) e sem "Onde fica".
    await tocar("botoes-resposta-ja_tenho");
    await temFala("Cole a “App Key”, a primeira parte da chave, aqui embaixo.");
    await escreverEscondido("chave-123");
    await temFala("Agora a “App Secret”, a segunda parte da chave.");
    await escreverEscondido("segredo-456");
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalledWith({ servico: "conexao_abcdef12", valor: JSON.stringify({ app_key: "chave-123", app_secret: "segredo-456" }), rotulo: "Omie (conexão)" }));
    expect(respostas().filter((r) => r === "••••••••")).toHaveLength(2);
    expect(respostas().join(" ")).not.toContain("chave-123");
    semFala("Antes de começar");
    semFala("Onde fica");
    semFala("A chave vai só para");

    // Passo 3: nada de "Deixa eu conferir"; C1: "o mais recente" só com a garantia do servidor; C2: estoque só com com_estoque.
    await temFala("Deu certo, Almir! Encontrei 1.240 clientes no seu Omie. O cadastro mais recente é de Maria Souza, feito ontem. Também encontrei 312 produtos com estoque.");
    semFala("Deixa eu conferir");
    expect(screen.getByTestId("conexao-passo")).toHaveTextContent("Passo 3 de 3 · Conferência");
    expect(screen.getByTestId("conexao-painel-conferencia")).toHaveTextContent("1.240 clientes");
    expect(screen.getByTestId("conexao-painel-acesso")).toHaveTextContent("liberado");
    // O cabeçalho é o do onboarding: o rosto, sem o símbolo com o check (o "Deu certo" vem na fala).
    const lugarDoRosto = document.getElementById(ID_AVATAR_CHAT)!;
    expect(within(lugarDoRosto).getByTestId("conversa-avatar")).toBeInTheDocument();
    expect(lugarDoRosto.querySelector("[data-desenho]")).toBeNull();
    expect(screen.queryByTestId("conexao-simbolo")).toBeNull();

    // A spec tira "lançar a venda" do Omie na entrega 1: a pergunta é só a de cadastrar os clientes novos, antes de ligar.
    await temFala("Quer que a IA também cadastre no Omie os clientes novos que chegam pelo WhatsApp?");
    semFala("lance no Omie");
    expect(s.ativar).not.toHaveBeenCalled();
    await tocar("botoes-resposta-sim");
    await waitFor(() => expect(s.gravarLinha).toHaveBeenCalledWith(ID_FALSO, { liberacoes: { ver: ["clientes", "produtos"], fazer: ["cadastrar_cliente"] } }));

    // Fim
    await waitFor(() => expect(s.ativar).toHaveBeenCalledWith({ ferramenta_id: ID_FALSO }));
    await temFala("Pronto! O Omie está conectado. O que muda a partir de hoje:");
    const fim = falas().find((f) => f.startsWith("Pronto! O Omie"))!;
    expect(fim).toContain("A IA reconhece os seus clientes quando eles chamam no WhatsApp.");
    expect(fim).toContain("A IA responde se tem o produto e quanto custa.");
    expect(fim).toContain("Os clientes novos que chegam pelo WhatsApp aparecem no Omie sozinhos.");
    expect(fim).not.toContain("venda");
    // O que o sistema não libera ganha "Ainda não dá:"; "Para desconectar" saiu do fim (fica na ajuda e em Integrações).
    expect(fim).toContain("Ainda não dá:");
    expect(fim).toContain("Notas fiscais");
    semFala("Para desconectar");
    expect(screen.getByTestId("conexao-passo")).toHaveTextContent("Pronto");
    await tocar("botoes-resposta-sair");
    await waitFor(() => expect(onTerminar).toHaveBeenCalled());

    // A chave nunca foi para a jornada.
    const gravado = jornadasGravadas(s);
    expect(gravado).not.toContain("chave-123");
    expect(gravado).not.toContain("segredo-456");
    expect(gravado).toContain('"passo":"fim"');
  });
});

describe("ConversaConexao: o rosto da assistente no cabeçalho", () => {
  /** O rosto que mora no lugar medido pelo voo. */
  const rosto = () => within(document.getElementById(ID_AVATAR_CHAT)!).getByTestId("conversa-avatar");

  it("o anel acende enquanto ela trabalha e apaga quando espera a resposta; sem a foto, entra o rosto desenhado", async () => {
    const s = servicosFalsos();
    let terminarLeitura: (r: Awaited<ReturnType<typeof s.analisar>>) => void = () => {};
    s.analisar.mockImplementationOnce(() => new Promise((r) => { terminarLeitura = r; }));
    montar(s);
    await temFala("Qual sistema você quer conectar?");
    // Esperando a escolha: o anel apagado.
    expect(rosto()).not.toHaveClass("via-conversa-avatar-pulso");
    await tocar("cartao-sistema-omie");
    // Lendo o manual do Omie: "trabalhando…" e o anel aceso.
    await waitFor(() => expect(s.analisar).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId("conversa-estado")).toHaveTextContent("trabalhando…"));
    expect(rosto()).toHaveClass("via-conversa-avatar-pulso");
    await act(async () => { terminarLeitura(analiseFalsa("Omie")); });
    await temFala("Você já tem a chave de acesso do Omie?");
    await waitFor(() => expect(screen.getByTestId("conversa-estado")).toHaveTextContent("online"));
    expect(rosto()).not.toHaveClass("via-conversa-avatar-pulso");
    fireEvent.error(rosto().querySelector("img")!);
    expect(within(document.getElementById(ID_AVATAR_CHAT)!).getByTestId("conversa-avatar-reserva")).toBeInTheDocument();
  });

  it("o anel também acende enquanto ela digita (escrevendo junta o digitando e o trabalhando)", async () => {
    // Com atraso, cada fala espera um pouco no "digitando…" antes de aparecer (pausaDe).
    montar(servicosFalsos(), { atraso: 300 });
    // O texto e o anel vêm do mesmo render: conferidos juntos, o "digitando" não acaba entre um e outro.
    await waitFor(() => {
      expect(screen.getByTestId("conversa-estado")).toHaveTextContent("digitando…");
      expect(rosto()).toHaveClass("via-conversa-avatar-pulso");
    }, { timeout: 3000 });
  });

  it("na saída, o rosto e o chat recolhido saem quando o símbolo pousa no avatar com o check, e o símbolo volta ao canto", async () => {
    const s = servicosFalsos(linha({ ...NA_CONFERENCIA, passo: "fim", ativada: true, conferencia: {} }, { status: "desconectada" }));
    const onTerminar = vi.fn();
    render(
      <VooSimboloProvider>
        <ConversaConexao
          servicos={s} orgId="org-1" ferramentaId={ID_FALSO} nome="Almir" empresa="Almir Materiais" onTerminar={onTerminar}
          atraso={0} esperaGravacao={0} esperaNovaTentativa={0} celular={false} agora={AGORA}
        />
      </VooSimboloProvider>,
    );
    await temFala("A conexão com o Omie está desligada. Vamos ligar de novo?");
    const lugar = document.getElementById(ID_AVATAR_CHAT)!;
    // O jsdom não mede: o avatar ganha tamanho para o voo achar onde pousar.
    lugar.getBoundingClientRect = () => ({ left: 40, top: 100, right: 80, bottom: 140, width: 40, height: 40, x: 40, y: 100, toJSON() {} }) as DOMRect;
    expect(lugar).not.toHaveAttribute("data-oculto");
    const painel = screen.getByTestId("conexao-chat");
    // A cada mudança na tela com o símbolo à vista: o estado dele, se o rosto ainda aparece e a fase do chat.
    const quadros: { estado: string | null; rosto: boolean; painel: string | null }[] = [];
    const vigia = new MutationObserver(() => {
      const simbolo = document.querySelector("[data-voo-simbolo]");
      if (simbolo) quadros.push({ estado: simbolo.getAttribute("data-estado"), rosto: !lugar.hasAttribute("data-oculto"), painel: painel.getAttribute("data-chat") });
    });
    vigia.observe(document.body, { childList: true, subtree: true, attributes: true });
    try {
      await tocar("botoes-resposta-sair");
      await waitFor(() => expect(onTerminar).toHaveBeenCalled(), { timeout: 3000 });
    } finally {
      vigia.disconnect();
    }
    // Pousou com o check, e o rosto e o chat recolhido já tinham saído: nunca duas assistentes na tela.
    expect(quadros[0]).toEqual({ estado: "check", rosto: false, painel: "saiu" });
    expect(quadros.some((q) => q.rosto)).toBe(false);
    // O voo de volta inteiro com o chat fechado: o disco branco do recolhimento não fica para trás.
    expect(quadros.every((q) => q.painel === "saiu")).toBe(true);
    // Voltou ao canto acordada, e o rosto ficou fora até o fim.
    expect(quadros.some((q) => q.estado === "acordada")).toBe(true);
    expect(lugar).toHaveAttribute("data-oculto");
    // No CSS, `saiu` fecha o chat como o `espera`: o disco de 40 px do recolhimento some.
    const fechado = lerCss("components/conversa/Conversa.module.css").match(/([^{}]*)\{[^}]*clip-path: circle\(0px at var\(--o\)\)/)?.[1] ?? "";
    expect(fechado).toMatch(/\.painel\[data-chat="saiu"\]/);
    expect(fechado).toMatch(/\.painel\[data-chat="espera"\]/);
  });
});

describe("ConversaConexao: passo 1", () => {
  it("N6: o painel recolhido do passo 1 diz o rótulo do passo, como nas outras etapas (não \"Agora · Sistema\")", async () => {
    montar();
    await temFala("Qual sistema você quer conectar?");
    expect(screen.getByTestId("conexao-painel-ultimo")).toHaveTextContent("Sistema · Agora");
    expect(screen.getByTestId("conexao-painel-ultimo")).not.toHaveTextContent("Agora · Sistema");
  });

  it("lembra o sistema do onboarding (sem \"É esse mesmo?\") e reaproveita a linha dele (Tiny, um campo)", async () => {
    const lembrado = doOnboarding("Tiny", "tiny");
    const { s } = montar(servicosFalsos(lembrado), { ferramentaId: ID_FALSO });
    await temFala("Oi, Almir! Vamos conectar o Tiny para a IA conhecer os seus clientes e produtos. São 3 passos, uns 5 minutos.");
    semFala("É esse mesmo?");
    await waitFor(() => expect(s.garantirLinha).toHaveBeenCalledWith({ orgId: "org-1", atual: lembrado, sistema: "tiny", nome: "Tiny" }));
    await tocar("botoes-resposta-ja_tenho");
    await temFala("Cole a chave aqui embaixo.");
    await escrever("  token-tiny  ");
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalledWith({ servico: "conexao_abcdef12", valor: JSON.stringify({ token: "token-tiny" }), rotulo: "Tiny (conexão)" }));
  });

  it("aceita o nome escrito e explica quando ele não sabe", async () => {
    const { s } = montar();
    await temFala("Qual sistema você quer conectar?");
    await escrever("não sei");
    await temFala("Sem problema. Abra o programa que você usa para lançar pedidos ou emitir notas.");
    await escrever("é o bling");
    await waitFor(() => expect(s.garantirLinha).toHaveBeenCalledWith(expect.objectContaining({ sistema: "bling", nome: "Bling" })));
  });
});

describe("ConversaConexao: passo 2, sistema fora do catálogo", () => {
  async function ateOManual(s = servicosFalsos()) {
    const r = montar(s);
    await escolherOutro("Sankhya");
    await waitFor(() => expect(s.garantirLinha).toHaveBeenCalledWith(expect.objectContaining({ sistema: null, nome: "Sankhya" })));
    await temFala("Ainda não conheço o Sankhya. Vou procurar o manual de conexão dele, o guia que ele publica para outros programas.");
    return r;
  }

  it("achou o manual na web: lê com o cartão de leitura e segue", async () => {
    const s = servicosFalsos();
    const docs = [{ nome: "API Sankhya", texto: "manual", url: "https://developer.sankhya.com.br" }];
    s.procurarManual.mockResolvedValueOnce({ ok: true, encontrado: true, documentos: docs });
    await ateOManual(s);
    expect((await ultimo("conversa-andamento")).textContent).toContain("Lendo o manual do Sankhya. Falta menos de 1 minuto.");
    await waitFor(() => expect(s.analisar).toHaveBeenCalledWith({ sistema: null, sistema_nome: "Sankhya", documentos: docs, ferramenta_id: ID_FALSO }));
    // Chave de outro sistema: o passo a passo genérico e o valor puro.
    await temFala("Você já tem a chave de acesso do Sankhya?");
    await tocar("botoes-resposta-ajuda");
    expect((await ultimo("cartao-guia")).textContent).toContain("Entre no Sankhya com um usuário de administrador.");
    await escrever("abc-12345678");
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalledWith(expect.objectContaining({ valor: "abc-12345678" })));
  });

  it("M3: fora do catálogo, sem `host` e com um só host aprovado: a chave vai só para ele (em \"Ver detalhes\" do campo)", async () => {
    const s = servicosFalsos();
    s.procurarManual.mockResolvedValueOnce({ ok: true, encontrado: true, documentos: [{ nome: "API Sankhya", texto: "manual" }] });
    s.analisar.mockResolvedValueOnce({ ...analiseFalsa("Sankhya"), host: undefined, hosts: ["api.unico.sankhya.com.br"] });
    await ateOManual(s);
    await temFala("Você já tem a chave de acesso do Sankhya?");
    expect(screen.getByTestId("conversa-campo-ajuda")).toHaveTextContent("Fica guardada com segurança e só vai para o Sankhya.");
    expect(screen.getByTestId("conversa-campo-detalhe")).toHaveTextContent("Endereço: api.unico.sankhya.com.br");
  });

  it("fora do catálogo: o host que a análise devolveu fica embaixo do campo, e o plano vem antes do passo a passo", async () => {
    const s = servicosFalsos();
    s.procurarManual.mockResolvedValueOnce({ ok: true, encontrado: true, documentos: [{ nome: "API Sankhya", texto: "manual" }] });
    s.analisar.mockResolvedValueOnce({
      ...analiseFalsa("Sankhya"),
      host: "api.sankhya.com.br",
      chave: { modo: "chave", nome_no_sistema: "Token", passos: [], plano: "A conexão com outros programas só existe no plano Pro do Sankhya." },
    });
    await ateOManual(s);
    await temFala("Você já tem a chave de acesso do Sankhya?");
    expect(screen.getByTestId("conversa-campo-detalhe")).toHaveTextContent("Endereço: api.sankhya.com.br");
    // B5: o plano antes do passo a passo.
    await tocar("botoes-resposta-ajuda");
    const guia = await ultimo("cartao-guia");
    const plano = falaQue("A conexão com outros programas só existe no plano Pro do Sankhya.");
    expect(antes(plano, guia)).toBe(true);
    // O host não é segredo: fica na jornada para a retomada.
    expect(jornadasGravadas(s)).toContain('"host":"api.sankhya.com.br"');
  });

  it("não achou: mostra a mensagem ao suporte e aceita o texto colado", async () => {
    const s = servicosFalsos();
    await ateOManual(s);
    await temFala("Não achei o manual do Sankhya na internet. Quem tem é o suporte do Sankhya, e eu já escrevi o pedido.");
    const msg = await ultimo("cartao-mensagem-texto");
    expect(msg.textContent).toContain("Sou cliente do Sankhya na empresa Almir Materiais.");
    expect(msg.textContent).toContain("Almir");
    await temFala("Quando responderem, cole aqui o que mandarem, ou envie o arquivo. Eu guardo onde paramos.");
    await ultimo("cartao-arquivo");
    expect(await ultimo("botoes-resposta-fazer_depois")).toHaveTextContent("Fazer depois");
    // C5: um recado curto não é "manual ilegível".
    await escrever("o suporte disse que vai mandar amanhã");
    await temFala("Combinado. Eu guardo onde paramos. Quando o suporte responder, cole aqui o que mandarem, ou envie o arquivo.");
    expect(falas().some((f) => f.includes("Não consegui ler"))).toBe(false);
    const colado = "Manual de integração. ".repeat(20);
    await escrever(colado);
    await waitFor(() => expect(s.analisar).toHaveBeenCalledWith({ sistema: null, sistema_nome: "Sankhya", documentos: [{ nome: "Texto colado", texto: colado.trim() }], ferramenta_id: ID_FALSO }));
  });

  it("D-16: depois que a análise dá certo, o texto colado sai da jornada (as correções desta visita ainda o usam)", async () => {
    const s = servicosFalsos();
    s.conferir.mockResolvedValueOnce({ ok: false, motivo: "receita_invalida", erro: "x", trace: [] });
    await ateOManual(s);
    await temFala("Quando responderem");
    const colado = "Manual de integração do Sankhya. O token é TOKEN-SECRETO-123 no cabeçalho. ".repeat(4);
    await escrever(colado);
    await waitFor(() => expect(s.analisar).toHaveBeenCalled());
    await temFala("Você já tem a chave de acesso do Sankhya?");
    await escrever("abc-12345678");
    // A correção desta visita ainda lê o texto colado...
    await waitFor(() => expect(s.corrigir).toHaveBeenCalledWith(expect.objectContaining({ documentos: [{ nome: "Texto colado", texto: colado.trim() }] })));
    await temFala("Deu certo");
    await new Promise((r) => setTimeout(r, 20));
    // ...mas, depois da análise, nenhuma gravação da jornada leva o texto.
    const depois = s.gravarLinha.mock.calls.map((c) => JSON.stringify(c[1])).filter((t) => t.includes('"analise"'));
    expect(depois.length).toBeGreaterThan(0);
    for (const t of depois) expect(t).not.toContain("TOKEN-SECRETO-123");
    expect(depois.at(-1)).toContain('"manual":{"fonte":"colado","documentos":[]}');
  });

  it("D-16: retomada depois da análise, sem o texto colado: não lê de novo, só prepara", async () => {
    const s = servicosFalsos(linha({
      passo: "manual", sistema: { id: null, nome: "Sankhya" }, manual: { fonte: "colado", documentos: [] },
      analise: { ganhos: analiseFalsa("Sankhya").ganhos, chave: analiseFalsa("Sankhya").chave }, receita: RECEITA_FALSA, preparada: false,
    }, { nome: "Sankhya", sistema: null }));
    montar(s, { ferramentaId: ID_FALSO });
    await temFala("Bem-vindo de volta, Almir. Paramos no acesso do Sankhya.");
    await temFala("Você já tem a chave de acesso do Sankhya?");
    expect(s.preparar).toHaveBeenCalledTimes(1);
    expect(s.analisar).not.toHaveBeenCalled();
    expect(s.procurarManual).not.toHaveBeenCalled();
  });

  it("D-16: o texto colado nunca vai para a jornada no banco, nem durante a leitura nem depois de uma falha (só o tamanho)", async () => {
    const s = servicosFalsos();
    let terminarLeitura: (r: Awaited<ReturnType<typeof s.analisar>>) => void = () => {};
    s.analisar.mockImplementationOnce(() => new Promise((r) => { terminarLeitura = r; }));
    await ateOManual(s);
    await temFala("Quando responderem");
    const colado = "Manual de integração do Sankhya. O token é TOKEN-SECRETO-123 no cabeçalho. ".repeat(5);
    await escrever(colado);
    await waitFor(() => expect(s.analisar).toHaveBeenCalledWith(expect.objectContaining({ documentos: [{ nome: "Texto colado", texto: colado.trim() }] })));
    // Durante a leitura (~1 min), a gravação da jornada já saiu: sem o texto, só que ele colou e o tamanho.
    await waitFor(() => expect(jornadasGravadas(s)).toContain(`"colado":{"tamanho":${colado.trim().length}}`));
    expect(jornadasGravadas(s)).not.toContain("TOKEN-SECRETO-123");
    expect(jornadasGravadas(s)).not.toContain("Manual de integração");
    // A leitura falha: o cartão de erro, e nada do texto vai para o banco.
    await act(async () => { terminarLeitura({ ok: false, motivo: "sem_manual" }); });
    expect((await ultimo("cartao-erro-mensagem")).textContent).toContain("Não consegui ler esse manual.");
    await new Promise((r) => setTimeout(r, 20));
    expect(jornadasGravadas(s)).not.toContain("TOKEN-SECRETO-123");
    expect(jornadasGravadas(s)).not.toContain("Manual de integração");
  });

  it("D-16: retomada depois de colar (a leitura falhou ou ele saiu no meio): pede para colar de novo, sem procurar nem ler", async () => {
    const parado = { passo: "manual" as const, sistema: { id: null, nome: "Sankhya" }, manual: { fonte: "colado" as const, documentos: [], colado: { tamanho: 393 } } };
    const s = servicosFalsos(linha(parado, { nome: "Sankhya", sistema: null }));
    montar(s, { ferramentaId: ID_FALSO });
    await temFala("Bem-vindo de volta, Almir. Paramos no acesso do Sankhya.");
    await temFala("Por segurança, eu não guardo o texto que você colou. Cole de novo aqui embaixo, ou envie o arquivo.");
    await ultimo("cartao-arquivo");
    expect(falas().filter((f) => f.includes("Paramos"))).toHaveLength(1);
    expect(falas().some((f) => f.includes("Ainda não conheço"))).toBe(false);
    expect(s.procurarManual).not.toHaveBeenCalled();
    expect(s.analisar).not.toHaveBeenCalled();
    const colado = "Manual de integração do Sankhya, de novo. ".repeat(8);
    await escrever(colado);
    await waitFor(() => expect(s.analisar).toHaveBeenCalledWith({ sistema: null, sistema_nome: "Sankhya", documentos: [{ nome: "Texto colado", texto: colado.trim() }], ferramenta_id: ID_FALSO }));
  });

  it("não achou: o link vai para procurar_manual { url }", async () => {
    const s = servicosFalsos();
    await ateOManual(s);
    await temFala("Quando responderem");
    s.procurarManual.mockResolvedValueOnce({ ok: true, encontrado: true, documentos: [{ nome: "Doc", texto: "manual do link", url: "https://docs.sankhya.com.br/api" }] });
    await escrever("https://docs.sankhya.com.br/api");
    await waitFor(() => expect(s.procurarManual).toHaveBeenLastCalledWith({ sistema_nome: "Sankhya", url: "https://docs.sankhya.com.br/api" }));
    await waitFor(() => expect(s.analisar).toHaveBeenCalledWith(expect.objectContaining({ documentos: [expect.objectContaining({ texto: "manual do link" })] })));
  });

  it("não achou: o PDF é lido no navegador", async () => {
    const s = servicosFalsos();
    await ateOManual(s);
    await temFala("Quando responderem");
    await enviarArquivo(new File(["%PDF-1.4"], "manual-sankhya.pdf", { type: "application/pdf" }));
    await waitFor(() => expect(s.analisar).toHaveBeenCalledWith({
      sistema: null,
      sistema_nome: "Sankhya",
      documentos: [{ nome: "manual-sankhya.pdf", texto: expect.stringContaining("Manual da API do Sankhya") }],
      ferramenta_id: ID_FALSO,
    }));
    expect(respostas()).toContain("Arquivo: manual-sankhya.pdf");
  });

  it("manual ilegível: o erro aprovado, outro jeito de enviar e a planilha", async () => {
    const s = servicosFalsos();
    s.procurarManual.mockResolvedValueOnce({ ok: true, encontrado: true, documentos: [{ nome: "x", texto: "y" }] });
    s.analisar.mockResolvedValueOnce({ ok: false, motivo: "sem_manual" });
    await ateOManual(s);
    expect((await ultimo("cartao-erro-mensagem")).textContent).toBe(
      "Não consegui ler esse manual. Tente enviar o PDF ou copiar e colar o texto. Se o Sankhya não tiver esse manual, os seus clientes também podem vir por planilha.",
    );
    expect((await ultimo("cartao-erro-acao")).textContent).toBe("Enviar de outro jeito");
    expect((await ultimo("cartao-erro-extra")).textContent).toBe("Trazer por planilha");
    await tocar("cartao-erro-acao");
    await temFala("Quando responderem");
    await ultimo("cartao-arquivo");
  });

  it("item 6: sem_manual (o texto não é manual de API): \"Trazer por planilha\" leva à importação de planilha", async () => {
    const aoIrPara = vi.fn();
    const s = servicosFalsos();
    s.procurarManual.mockResolvedValueOnce({ ok: true, encontrado: true, documentos: [{ nome: "x", texto: "y" }] });
    s.analisar.mockResolvedValueOnce({ ok: false, motivo: "sem_manual" });
    montar(s, { aoIrPara });
    await escolherOutro("Sankhya");
    await tocar("cartao-erro-extra");
    expect(aoIrPara).toHaveBeenCalledWith(ROTA_DA_PLANILHA);
  });

  it("item 6: no cartão do manual ilegível, um manual colado que cita \"planilha\" é lido como manual (não sai para a planilha)", async () => {
    const aoIrPara = vi.fn();
    const s = servicosFalsos();
    s.procurarManual.mockResolvedValueOnce({ ok: true, encontrado: true, documentos: [{ nome: "x", texto: "y" }] });
    s.analisar.mockResolvedValueOnce({ ok: false, motivo: "sem_manual" });
    montar(s, { aoIrPara });
    await escolherOutro("Sankhya");
    await ultimo("cartao-erro-extra");
    const manual = "Manual da API do Sankhya. Clientes em GET /clientes e produtos em GET /produtos, com o token no cabeçalho. Também dá para exportar uma planilha pela tela, mas a API é o caminho para outros programas. Cada chamada leva o token de acesso e devolve os dados em JSON.";
    await escrever(manual);
    await waitFor(() => expect(s.analisar).toHaveBeenCalledTimes(2));
    expect(aoIrPara).not.toHaveBeenCalled();
  });
});

/** O Client ID e o Client Secret que ele cola nos testes: nunca podem ir para a jornada. */
const CLIENT_ID = "id-do-app-bling-1234";
const CLIENT_SECRET = "segredo-do-app-bling-5678";

/** Cola o Client ID e o Client Secret no campo secreto, um por vez. */
async function colarAplicativo() {
  await temFala("Quando o aplicativo estiver pronto, cole o “Client ID”, o nome do aplicativo para o Bling, aqui embaixo.");
  expect((await campo()).type).toBe("password");
  await escrever(CLIENT_ID);
  await temFala("Agora cole o “Client Secret”, a senha do aplicativo, aqui embaixo.");
  expect((await campo()).type).toBe("password");
  await escrever(CLIENT_SECRET);
}

/** No passo a passo do aplicativo (5 partes): o Client ID e o Client Secret colados no campo, que os esconde. */
async function colarNoPassoAPasso() {
  await escreverEscondido(CLIENT_ID);
  await temFala("Agora o “Client Secret”, a senha do aplicativo.");
  await escreverEscondido(CLIENT_SECRET);
}

/** O Bling parado no passo 4, com o aplicativo já guardado (a retomada vai direto ao botão). */
const BLING_NA_CHAVE: Partial<EstadoJornada> = {
  ...NA_CONFERENCIA, passo: "chave", sistema: { id: "bling", nome: "Bling" }, chaveGuardada: false, appGuardado: true,
};
const linhaBling = (j: Partial<EstadoJornada> | null, extra: Partial<LinhaConexao> = {}) => linha(j, { nome: "Bling", sistema: "bling", ...extra });

describe("ConversaConexao: Bling, aplicativo próprio", () => {
  it("de ponta a ponta: a fala do aplicativo, as 5 partes com o link de volta para copiar, os dois campos, Entrar, volta, conferir e fim", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    try {
      const { s } = montar();
      await tocar("cartao-sistema-bling");
      await temFala("Vamos conectar o Bling. Leva uns 15 minutos.");

      // A fala do aplicativo próprio e o passo a passo por partes, sem cartão de ganhos nem pergunta da chave.
      await temFala("O Bling pede um passo a mais: criar um “aplicativo” seu dentro dele. É uma autorização com nome, e você só faz isso uma vez.");
      expect(screen.queryByTestId("cartao-ganhos")).toBeNull();
      expect(falas().some((f) => f.includes("chave de acesso"))).toBe(false);
      const guia = await ultimo("cartao-guia");
      expect(guia.textContent).toContain("Como criar o aplicativo no Bling");
      expect(guia.textContent).toContain("Área do Integrador");
      expect((await ultimo("cartao-guia-parte")).textContent).toBe("Parte 1 de 5");

      // B5: o plano do Bling fica na dica de "Não achei" da primeira parte.
      await tocar("cartao-guia-nao-achei");
      await temFala("o seu plano do Bling pode não ter a conexão com outros programas");
      await tocar("botoes-resposta-tentar");

      // O link de volta, na parte 3, com "Copiar" e o aviso para o leitor de tela.
      await tocar("cartao-guia-abrir");
      await tocar("cartao-guia-pronto");
      await waitFor(async () => expect((await ultimo("cartao-guia-parte")).textContent).toBe("Parte 3 de 5"));
      expect(screen.getAllByTestId("cartao-guia-valor").map((v) => v.textContent)).toContain(LINK_DE_VOLTA);
      const copiar = screen.getAllByTestId("cartao-guia-copiar").find((b) => b.getAttribute("aria-label")?.includes("Link de redirecionamento"))!;
      await act(async () => { fireEvent.click(copiar); });
      expect(writeText).toHaveBeenCalledWith(LINK_DE_VOLTA);
      await waitFor(() => expect(screen.getByTestId("cartao-guia-copiado")).toHaveTextContent("Copiado."));

      // Os dois campos, colados no próprio passo a passo.
      await colarNoPassoAPasso();
      await waitFor(() => expect(s.guardarChave).toHaveBeenCalledWith({
        servico: "conexao_abcdef12", valor: JSON.stringify({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET }), rotulo: "Bling (aplicativo)",
      }));
      expect(respostas().filter((r) => r === "••••••••")).toHaveLength(2);

      // O botão "Entrar com o Bling".
      await temFala("Agora é só autorizar. Toque em “Entrar com o Bling”, entre com o seu usuário e toque em “Autorizar”. O Bling volta para cá sozinho.");
      expect(screen.getByTestId("botoes-resposta-autorizar")).toHaveTextContent("Entrar com o Bling");
      await tocar("botoes-resposta-autorizar");
      await waitFor(() => expect(s.iniciarAutorizacao).toHaveBeenCalledWith({ ferramenta_id: ID_FALSO, app_origin: window.location.origin }));
      await waitFor(() => expect(s.irPara).toHaveBeenCalledWith("https://www.bling.com.br/Api/v3/oauth/authorize?state=x"));
      const gravado = jornadasGravadas(s);
      expect(gravado).toContain('"appGuardado":true');
      expect(gravado).toContain('"autorizando":true');
      // Nenhum valor do aplicativo no estado gravado nem na tela.
      expect(gravado).not.toContain(CLIENT_ID);
      expect(gravado).not.toContain(CLIENT_SECRET);
      expect(document.body.textContent).not.toContain(CLIENT_SECRET);

      // A volta: a página abre de novo com o que foi gravado, finaliza, confere, pergunta o que a IA faz e liga.
      const ultimaJornada = s.gravarLinha.mock.calls.filter((c) => "jornada" in (c[1] as object)).at(-1)![1].jornada as EstadoJornada;
      cleanup();
      const s2 = servicosFalsos(linhaBling(ultimaJornada));
      montar(s2, { ferramentaId: ID_FALSO, retorno: { state: "estado-1", code: "codigo-30s", erro: null } });
      await temFala("O Bling autorizou.");
      await waitFor(() => expect(s2.conferir).toHaveBeenCalledWith({ ferramenta_id: ID_FALSO }));
      await temFala("Deu certo, Almir!");
      await tocar("botoes-resposta-nao");
      await waitFor(() => expect(s2.ativar).toHaveBeenCalledWith({ ferramenta_id: ID_FALSO }));
      await temFala("Pronto! O Bling está conectado.");
      expect(s2.guardarChave).not.toHaveBeenCalled();
      expect(s2.iniciarAutorizacao).not.toHaveBeenCalled();
      expect(jornadasGravadas(s2)).not.toContain(CLIENT_SECRET);
    } finally {
      if (original) Object.defineProperty(navigator, "clipboard", original);
      else delete (navigator as { clipboard?: unknown }).clipboard;
    }
  });

  it("retomada com o aplicativo guardado: vai direto ao botão, sem pedir os campos de novo", async () => {
    const s = servicosFalsos(linhaBling(BLING_NA_CHAVE));
    montar(s, { ferramentaId: ID_FALSO });
    // B11: no aplicativo próprio não há chave: a retomada fala do acesso, nunca da "chave de acesso".
    await temFala("Bem-vindo de volta, Almir. Paramos no acesso do Bling.");
    expect(falas().some((f) => f.includes("chave de acesso"))).toBe(false);
    await temFala("Agora é só autorizar.");
    // A1: "Colar o aplicativo de novo" junto do "Entrar com o Bling".
    expect(screen.getByTestId("botoes-resposta-recolar")).toHaveTextContent("Colar o aplicativo de novo");
    // Sem ter ido à tela do Bling antes, nada de "se o Bling mostrou um erro".
    expect(falas().some((f) => f.includes("mostrou um erro"))).toBe(false);
    await tocar("botoes-resposta-autorizar");
    await waitFor(() => expect(s.irPara).toHaveBeenCalled());
    expect(falas().some((f) => f.includes("Client ID") || f.includes("pede um passo a mais"))).toBe(false);
    expect(screen.queryByTestId("cartao-mensagem")).toBeNull();
    expect(screen.queryByTestId("cartao-guia")).toBeNull();
    expect(s.guardarChave).not.toHaveBeenCalled();
  });

  it("retomada sem o aplicativo guardado: o passo a passo e os dois campos antes do botão", async () => {
    const s = servicosFalsos(linhaBling({ ...BLING_NA_CHAVE, appGuardado: undefined }));
    montar(s, { ferramentaId: ID_FALSO });
    await temFala("O Bling pede um passo a mais");
    expect((await ultimo("cartao-guia-parte")).textContent).toBe("Parte 1 de 5");
    await colarNoPassoAPasso();
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalledTimes(1));
    await tocar("botoes-resposta-autorizar");
    await waitFor(() => expect(s.iniciarAutorizacao).toHaveBeenCalledTimes(1));
  });

  it("\"Não achei\" na parte do Client ID diz onde ficam, sem mandar nada ao cofre", async () => {
    const s = servicosFalsos(linhaBling({ ...BLING_NA_CHAVE, appGuardado: undefined }));
    montar(s, { ferramentaId: ID_FALSO });
    await tocar("cartao-guia-abrir");
    for (let i = 0; i < 3; i++) await tocar("cartao-guia-pronto");
    await waitFor(async () => expect((await ultimo("cartao-guia-parte")).textContent).toBe("Parte 5 de 5"));
    await tocar("cartao-guia-nao-achei");
    await temFala("“Informações do app” aparece depois que o aplicativo é salvo.");
    expect(await ultimo("botoes-resposta-__pedir_ajuda")).toHaveTextContent("Pedir ajuda");
    expect(s.guardarChave).not.toHaveBeenCalled();
  });

  it("\"Não achei\" nos campos de colar de novo diz onde ficam, sem mandar nada ao cofre", async () => {
    const s = servicosFalsos(linhaBling({ ...BLING_NA_CHAVE, autorizando: true }));
    montar(s, { ferramentaId: ID_FALSO });
    await tocar("botoes-resposta-recolar");
    await temFala("Quando o aplicativo estiver pronto, cole o “Client ID”, o nome do aplicativo para o Bling, aqui embaixo.");
    await tocar("botoes-resposta-nao_achei");
    await temFala("O “Client ID”, o nome do aplicativo, e o “Client Secret”, a senha do aplicativo, aparecem no Bling, na tela do aplicativo que você criou.");
    expect(s.guardarChave).not.toHaveBeenCalled();
  });

  it("nos campos de colar de novo, o que não é o valor recebe o \"quando tiver\" do campo daquela hora", async () => {
    const s = servicosFalsos(linhaBling({ ...BLING_NA_CHAVE, autorizando: true }));
    montar(s, { ferramentaId: ID_FALSO });
    await tocar("botoes-resposta-recolar");
    await temFala("Quando o aplicativo estiver pronto, cole o “Client ID”, o nome do aplicativo para o Bling, aqui embaixo.");
    await escrever("ok");
    await temFala("Quando tiver o “Client ID”, o nome do aplicativo, cole aqui embaixo.");
    await escrever(CLIENT_ID);
    await temFala("Agora cole o “Client Secret”, a senha do aplicativo, aqui embaixo.");
    await escrever("ok");
    await temFala("Quando tiver o “Client Secret”, a senha do aplicativo, cole aqui embaixo.");
    expect(s.guardarChave).not.toHaveBeenCalled();
    await escrever(CLIENT_SECRET);
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalledWith(expect.objectContaining({ valor: JSON.stringify({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET }) })));
  });

  it("iniciar diz sem_aplicativo: pede os dois campos de novo e abre a tela", async () => {
    const s = servicosFalsos(linhaBling(BLING_NA_CHAVE));
    s.iniciarAutorizacao.mockRejectedValueOnce(new ErroServico("sem_aplicativo"));
    montar(s, { ferramentaId: ID_FALSO });
    await tocar("botoes-resposta-autorizar");
    expect((await ultimo("cartao-erro-mensagem")).textContent).toBe(
      "Não achei guardados aqui o “Client ID”, o nome do aplicativo do Bling, e o “Client Secret”, a senha do aplicativo. Cole os dois de novo para continuar.",
    );
    expect((await ultimo("cartao-erro-acao")).textContent).toBe("Colar de novo");
    // O cofre não tem o aplicativo: a jornada deixa de dizer que tem.
    await waitFor(() => expect(jornadasGravadas(s)).toContain('"appGuardado":false'));
    await tocar("cartao-erro-acao");
    await colarAplicativo();
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(s.iniciarAutorizacao).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(s.irPara).toHaveBeenCalled());
  });

  it("iniciar diz sem_endereco: pede para abrir pelo endereço publicado, e Tentar de novo tenta outra vez", async () => {
    const s = servicosFalsos(linhaBling(BLING_NA_CHAVE));
    s.iniciarAutorizacao.mockRejectedValueOnce(new ErroServico("sem_endereco", "x", { erro: "Abra o Flow CRM pelo endereço publicado e tente de novo." }));
    montar(s, { ferramentaId: ID_FALSO });
    await tocar("botoes-resposta-autorizar");
    expect((await ultimo("cartao-erro-mensagem")).textContent).toBe(
      "Para entrar com o Bling, abra o Flow CRM pelo endereço publicado, o mesmo que você usa no dia a dia, e não pela prévia do Lovable. Depois, tente de novo.",
    );
    expect((await ultimo("cartao-erro-acao")).textContent).toBe("Tentar de novo");
    expect(s.irPara).not.toHaveBeenCalled();
    await tocar("cartao-erro-acao");
    await waitFor(() => expect(s.iniciarAutorizacao).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(s.irPara).toHaveBeenCalled());
    expect(s.guardarChave).not.toHaveBeenCalled();
  });

  it("a volta com credenciais_recusadas: confere Client ID, Secret e link; \"Colar de novo\" mostra o link e os campos; \"Pedir ajuda\" junto", async () => {
    const s = servicosFalsos(linhaBling({ ...BLING_NA_CHAVE, autorizando: true }));
    s.finalizarAutorizacao.mockResolvedValueOnce({ ok: false, motivo: "credenciais_recusadas" });
    montar(s, { ferramentaId: ID_FALSO, retorno: { state: "estado-1", code: "codigo-30s", erro: null } });
    expect((await ultimo("cartao-erro-mensagem")).textContent).toBe(
      "O Bling não aceitou o aplicativo. No Bling, abra o aplicativo e confira o “Client ID”, o nome do aplicativo, o “Client Secret”, a senha do aplicativo, e o link de volta, o “Link de redirecionamento”. Depois, cole o “Client ID” e o “Client Secret” de novo.",
    );
    expect((await ultimo("cartao-erro-acao")).textContent).toBe("Colar de novo");
    expect((await ultimo("cartao-erro-ajuda")).textContent).toBe("Pedir ajuda");
    await tocar("cartao-erro-acao");
    expect((await ultimo("cartao-mensagem-texto")).textContent).toBe(LINK_DE_VOLTA);
    // Quem sai antes de colar de novo não volta a um aplicativo "guardado" que o Bling recusou.
    await waitFor(() => expect(jornadasGravadas(s)).toContain('"appGuardado":false'));
    await colarAplicativo();
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalledTimes(1));
    await tocar("botoes-resposta-autorizar");
    await waitFor(() => expect(s.iniciarAutorizacao).toHaveBeenCalledTimes(1));
    expect(s.conferir).not.toHaveBeenCalled();
    expect(jornadasGravadas(s)).not.toContain(CLIENT_SECRET);
  });

  it("a volta com sem_aplicativo: \"Colar de novo\" pede só os dois campos (sem o guia) e volta ao botão", async () => {
    const s = servicosFalsos(linhaBling({ ...BLING_NA_CHAVE, autorizando: true }));
    s.finalizarAutorizacao.mockResolvedValueOnce({ ok: false, motivo: "sem_aplicativo" });
    montar(s, { ferramentaId: ID_FALSO, retorno: { state: "estado-1", code: "codigo-30s", erro: null } });
    expect((await ultimo("cartao-erro-mensagem")).textContent).toContain("Não achei guardados aqui o “Client ID”");
    await tocar("cartao-erro-acao");
    await colarAplicativo();
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalledTimes(1));
    await tocar("botoes-resposta-autorizar");
    await waitFor(() => expect(s.iniciarAutorizacao).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId("cartao-guia")).toBeNull();
    expect(falas().some((f) => f.includes("só conecta por um aplicativo"))).toBe(false);
  });

  it("Me explica de novo, no aplicativo próprio: explica o aplicativo e mostra o link de volta (o passo a passo já está na tela)", async () => {
    montar(servicosFalsos(linhaBling({ ...BLING_NA_CHAVE, appGuardado: undefined })), { ferramentaId: ID_FALSO });
    const guia = await ultimo("cartao-guia");
    expect(guia.textContent).toContain("Como criar o aplicativo no Bling");
    expect(guia.textContent).toContain("Área do Integrador");
    expect(screen.queryByTestId("cartao-mensagem")).toBeNull();
    await tocar("conexao-ajuda");
    await tocar("conexao-ajuda-explicar");
    await temFala("O Bling só conecta por um “aplicativo” seu, uma autorização com nome que você cria dentro do Bling. No aplicativo vai o link de volta, que eu mostro de novo aqui embaixo.");
    // A1: o link de volta aparece de novo, com "Copiar link" (e o aviso "Link copiado." para o leitor de tela).
    await temFala("Quando o Bling pedir o link de volta");
    expect((await ultimo("cartao-mensagem-texto")).textContent).toBe(LINK_DE_VOLTA);
    expect(await ultimo("cartao-mensagem-copiar")).toHaveAccessibleName("Copiar link");
  });

  it("Me explica de novo, com o aplicativo já guardado: a fala promete o link de volta, e ele aparece", async () => {
    montar(servicosFalsos(linhaBling(BLING_NA_CHAVE)), { ferramentaId: ID_FALSO });
    await ultimo("botoes-resposta-autorizar");
    await tocar("conexao-ajuda");
    await tocar("conexao-ajuda-explicar");
    await temFala("que eu mostro de novo aqui embaixo");
    expect((await ultimo("cartao-mensagem-texto")).textContent).toBe(LINK_DE_VOLTA);
  });

  it("A1: retomada depois de abrir a tela do Bling (sem volta): \"Colar o aplicativo de novo\" mostra o link de volta e pede os dois campos", async () => {
    const s = servicosFalsos(linhaBling({ ...BLING_NA_CHAVE, autorizando: true }));
    montar(s, { ferramentaId: ID_FALSO });
    await temFala("Bem-vindo de volta, Almir. Paramos no acesso do Bling.");
    await temFala("Se o Bling mostrou um erro na tela dele, toque em “Colar o aplicativo de novo”.");
    expect(screen.getByTestId("botoes-resposta-autorizar")).toHaveTextContent("Entrar com o Bling");
    await tocar("botoes-resposta-recolar");
    expect(respostas()).toContain("Colar o aplicativo de novo");
    // O link de volta, para conferir no aplicativo, e os dois campos.
    expect((await ultimo("cartao-mensagem-texto")).textContent).toBe(LINK_DE_VOLTA);
    expect(jornadasGravadas(s)).toContain('"appGuardado":false');
    await colarAplicativo();
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalledWith({
      servico: "conexao_abcdef12", valor: JSON.stringify({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET }), rotulo: "Bling (aplicativo)",
    }));
    expect(s.iniciarAutorizacao).not.toHaveBeenCalled();
    // De volta ao botão, sem oferecer colar outra vez (acabou de colar).
    await waitFor(() => expect(screen.queryAllByTestId("botoes-resposta-autorizar").filter((b) => !(b as HTMLButtonElement).disabled)).toHaveLength(1));
    const vivos = screen.queryAllByTestId("botoes-resposta-recolar").filter((b) => !(b as HTMLButtonElement).disabled);
    expect(vivos).toHaveLength(0);
    await tocar("botoes-resposta-autorizar");
    await waitFor(() => expect(s.iniciarAutorizacao).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(s.irPara).toHaveBeenCalled());
    expect(jornadasGravadas(s)).not.toContain(CLIENT_SECRET);
  });

  it("A1: escrever \"quero colar o aplicativo de novo\" vai para o mesmo caminho (não abre o Bling)", async () => {
    const s = servicosFalsos(linhaBling({ ...BLING_NA_CHAVE, autorizando: true }));
    montar(s, { ferramentaId: ID_FALSO });
    await ultimo("botoes-resposta-recolar");
    await escrever("quero colar o aplicativo de novo");
    expect((await ultimo("cartao-mensagem-texto")).textContent).toBe(LINK_DE_VOLTA);
    await colarAplicativo();
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalledTimes(1));
    expect(s.iniciarAutorizacao).not.toHaveBeenCalled();
    expect(s.irPara).not.toHaveBeenCalled();
  });

  it("A1: o laço da revisão não acontece mais: o Bling falha na tela dele, ele volta sem motivo e sempre tem como colar de novo", async () => {
    // 1ª visita: o aplicativo guardado, ele entra com o Bling, e o Bling mostra o erro lá (não volta para cá).
    const s = servicosFalsos(linhaBling(BLING_NA_CHAVE));
    montar(s, { ferramentaId: ID_FALSO });
    await tocar("botoes-resposta-autorizar");
    await waitFor(() => expect(s.irPara).toHaveBeenCalledTimes(1));
    const gravada = s.gravarLinha.mock.calls.filter((c) => "jornada" in (c[1] as object)).at(-1)![1].jornada as EstadoJornada;
    expect(gravada.autorizando).toBe(true);
    cleanup();
    // 2ª visita, pelo endereço, sem `erro=`: antes só havia "Entrar com o Bling" (que repetia o erro sem fim).
    const s2 = servicosFalsos(linhaBling(gravada));
    montar(s2, { ferramentaId: ID_FALSO });
    await temFala("Se o Bling mostrou um erro na tela dele");
    await tocar("botoes-resposta-recolar");
    await colarAplicativo();
    await waitFor(() => expect(s2.guardarChave).toHaveBeenCalledTimes(1));
    await tocar("botoes-resposta-autorizar");
    await waitFor(() => expect(s2.irPara).toHaveBeenCalledTimes(1));
  });

  it("M1: sem_permissao no aplicativo próprio: manda marcar as permissões (escopos) no aplicativo, salvar e entrar de novo", async () => {
    const s = servicosFalsos(linhaBling({ ...NA_CONFERENCIA, sistema: { id: "bling", nome: "Bling" }, appGuardado: true }));
    s.conferir.mockResolvedValueOnce({ ok: false, motivo: "sem_permissao", area: "clientes" });
    montar(s, { ferramentaId: ID_FALSO });
    expect((await ultimo("cartao-erro-mensagem")).textContent).toBe(
      "O Bling autorizou, mas o aplicativo não pode ver os clientes. No Bling, abra o aplicativo que você criou e marque as permissões (os “escopos”) de Clientes. Salve o aplicativo e toque em “Entrar com o Bling”.",
    );
    expect((await ultimo("cartao-erro-mensagem")).textContent).not.toContain("tela do Bling");
    expect((await ultimo("cartao-erro-acao")).textContent).toBe("Entrar com o Bling");
    expect((await ultimo("cartao-erro-extra")).textContent).toBe("Trazer por planilha");
  });

  it("B4: no passo do aplicativo, a mensagem pronta para o suporte do Bling pede ajuda para criar o aplicativo e as permissões, não uma chave", async () => {
    montar(servicosFalsos(linhaBling(BLING_NA_CHAVE)), { ferramentaId: ID_FALSO });
    await ultimo("botoes-resposta-autorizar");
    await tocar("conexao-ajuda");
    await tocar("conexao-ajuda-suporte");
    const texto = (await ultimo("cartao-mensagem-texto")).textContent ?? "";
    expect(texto).toContain('o passo a passo para criar um aplicativo privado e pegar o "Client ID" e o "Client Secret" dele;');
    expect(texto).toContain('quais permissões ("escopos") o aplicativo precisa');
    expect(texto).toContain("na empresa Almir Materiais");
    expect(texto).not.toMatch(/chave de acesso|token/i);
  });

  it("M6: sem o endereço do servidor no app, não há link de volta: a parte 3 diz como pedir o link", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "");
    const s = servicosFalsos(linhaBling({ ...BLING_NA_CHAVE, appGuardado: undefined }));
    montar(s, { ferramentaId: ID_FALSO });
    await tocar("cartao-guia-abrir");
    await tocar("cartao-guia-pronto");
    await waitFor(async () => expect((await ultimo("cartao-guia-parte")).textContent).toBe("Parte 3 de 5"));
    expect((await ultimo("cartao-guia")).textContent).toContain(
      "Link de redirecionamento, o endereço para onde o Bling volta depois da autorização: ainda não tenho esse link. Toque em “Precisa de ajuda?”, lá no alto, e o suporte do Flow CRM te passa o link.",
    );
    expect(screen.getAllByTestId("cartao-guia-valor").map((v) => v.textContent)).toEqual(["Flow CRM"]);
    expect(screen.queryByTestId("cartao-mensagem")).toBeNull();
  });

  it("M12: na conexão do Bling já ligada, \"Entrar com o Bling\" abre a tela direto, sem pedir o aplicativo de novo", async () => {
    const s = servicosFalsos(linhaBling(null, { status: "conectada", origem: "conversa", segredo: "conexao_abcdef12", temLeituras: true }));
    montar(s, { ferramentaId: ID_FALSO });
    await temFala("O Bling já está conectado.");
    expect(screen.getByTestId("botoes-resposta-trocar")).toHaveTextContent("Entrar com o Bling");
    await tocar("botoes-resposta-trocar");
    await waitFor(() => expect(s.iniciarAutorizacao).toHaveBeenCalledWith({ ferramenta_id: ID_FALSO, app_origin: window.location.origin }));
    await waitFor(() => expect(s.irPara).toHaveBeenCalled());
    expect(falas().some((f) => f.includes("Client ID") || f.includes("só conecta por um aplicativo"))).toBe(false);
    expect(s.guardarChave).not.toHaveBeenCalled();
  });

  it("M1 (religar): desconectado, \"Conectar de novo\" pede o aplicativo outra vez (desconectar apagou o Client ID e o Secret)", async () => {
    const s = servicosFalsos(linhaBling({ ...NA_CONFERENCIA, sistema: { id: "bling", nome: "Bling" }, appGuardado: true, passo: "fim", ativada: true, conferencia: {} }, { status: "desconectada" }));
    montar(s, { ferramentaId: ID_FALSO });
    await temFala("A conexão com o Bling está desligada. Vamos ligar de novo?");
    await tocar("botoes-resposta-religar");
    await temFala("O Bling pede um passo a mais");
    await waitFor(() => expect(jornadasGravadas(s)).toContain('"appGuardado":false'));
    await colarNoPassoAPasso();
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalledTimes(1));
    expect(s.iniciarAutorizacao).not.toHaveBeenCalled();
  });

  it("N6: ativar diz falta_conferir (o aviso da renovação): pede para entrar de novo, sem repetir o ligar", async () => {
    const s = servicosFalsos(linhaBling({ ...NA_CONFERENCIA, sistema: { id: "bling", nome: "Bling" }, appGuardado: true }));
    s.ativar.mockRejectedValueOnce(new ErroServico("falta_conferir"));
    montar(s, { ferramentaId: ID_FALSO });
    expect((await ultimo("cartao-erro-mensagem")).textContent).toBe("Antes de ligar, entre de novo com o Bling. A autorização precisa ser renovada.");
    expect((await ultimo("cartao-erro-acao")).textContent).toBe("Entrar com o Bling");
    await tocar("cartao-erro-acao");
    await waitFor(() => expect(s.iniciarAutorizacao).toHaveBeenCalledTimes(1));
    expect(s.ativar).toHaveBeenCalledTimes(1);
    expect(jornadasGravadas(s)).toContain('"chaveGuardada":false');
  });
});

describe("ConversaConexao: Bling pede autorização", () => {
  const naChave: Partial<EstadoJornada> = { ...NA_CONFERENCIA, passo: "chave", sistema: { id: "bling", nome: "Bling" }, chaveGuardada: false, autorizando: true, appGuardado: true };

  const VOLTA = { state: "estado-1", code: "codigo-30s", erro: null };

  it("OAuth: volta com oauth_state chama finalizar antes de tudo, limpa o endereço e confere", async () => {
    const { s, aoLimparRetorno } = montar(servicosFalsos(linha(naChave, { nome: "Bling", sistema: "bling" })), {
      ferramentaId: ID_FALSO, retorno: VOLTA,
    });
    await temFala("O Bling autorizou.");
    // Na volta do Bling, o guia em vídeo não abre sozinho por cima da conversa.
    expect(screen.queryByTestId("guia-popup")).toBeNull();
    expect(s.finalizarAutorizacao).toHaveBeenCalledTimes(1);
    expect(s.finalizarAutorizacao).toHaveBeenCalledWith({ state: "estado-1", code: "codigo-30s" });
    // O código do Bling vale 30 s: nada antes do finalizar (nem ler a linha).
    expect(s.finalizarAutorizacao.mock.invocationCallOrder[0]).toBeLessThan(s.carregar.mock.invocationCallOrder[0]);
    expect(aoLimparRetorno).toHaveBeenCalled();
    await waitFor(() => expect(s.conferir).toHaveBeenCalledWith({ ferramenta_id: ID_FALSO }));
    expect(screen.getByTestId("conexao-painel-acesso")).toHaveTextContent("liberado");
    expect(jornadasGravadas(s)).toContain('"chaveGuardada":true');
    expect(s.iniciarAutorizacao).not.toHaveBeenCalled();
  });

  it("retomada no passo da chave: o guia não abre sozinho; \"Ver em vídeo\" (no cartão ou na ajuda) abre o do Bling", async () => {
    montar(servicosFalsos(linha({ ...naChave, autorizando: false, appGuardado: false }, { nome: "Bling", sistema: "bling" })), { ferramentaId: ID_FALSO });
    await waitFor(() => expect(screen.getAllByTestId("cartao-guia-parte").length).toBeGreaterThan(0));
    expect(screen.queryByTestId("guia-popup")).toBeNull();
    expect(screen.queryByTestId("guia-reabrir")).toBeNull();
    await tocar("cartao-guia-video");
    expect(screen.getByTestId("guia-video").getAttribute("src")).toMatch(/guia-bling\.mp4$/);
    fireEvent.click(screen.getByTestId("guia-fechar"));
    await tocar("conexao-ajuda");
    await tocar("conexao-ajuda-video");
    expect(screen.getByTestId("guia-video").getAttribute("src")).toMatch(/guia-bling\.mp4$/);
  });

  it("na conferência, o guia já não aparece", async () => {
    montar(servicosFalsos(linha(NA_CONFERENCIA)), { ferramentaId: ID_FALSO });
    await waitFor(() => expect(screen.getByTestId("conexao-painel-acesso")).toHaveTextContent("liberado"));
    expect(screen.queryByTestId("guia-popup")).toBeNull();
    expect(screen.queryByTestId("guia-reabrir")).toBeNull();
  });

  it.each([
    ["expirou", "A autorização no Bling venceu antes de terminar.", "Entrar de novo"],
    ["outra_pessoa", "A autorização no Bling foi feita por outra pessoa. Ela precisa ser feita por quem está usando o Flow CRM aqui.", "Tentar de novo"],
    // N9: o finalizar não manda mais chave_recusada (agora é credenciais_recusadas): cai na fala geral.
    ["chave_recusada", "Não deu para autorizar a conexão no Bling.", "Tentar de novo"],
    ["outro", "Não deu para autorizar a conexão no Bling.", "Tentar de novo"],
  ] as const)("OAuth: finalizar com ok:false e motivo %s: a fala certa e o botão abre a tela de novo", async (motivo, trecho, botao) => {
    const s = servicosFalsos(linha(naChave, { nome: "Bling", sistema: "bling" }));
    s.finalizarAutorizacao.mockResolvedValueOnce({ ok: false, motivo });
    montar(s, { ferramentaId: ID_FALSO, retorno: VOLTA });
    expect((await ultimo("cartao-erro-mensagem")).textContent).toContain(trecho);
    expect((await ultimo("cartao-erro-acao")).textContent).toBe(botao);
    expect(falas().some((f) => f.includes("O Bling autorizou."))).toBe(false);
    await tocar("cartao-erro-acao");
    await waitFor(() => expect(s.iniciarAutorizacao).toHaveBeenCalled());
    expect(s.conferir).not.toHaveBeenCalled();
    expect(jornadasGravadas(s)).not.toContain('"chaveGuardada":true');
  });

  it.each([
    ["recusou", "Não deu para conectar: na tela do Bling, o “Autorizar” não foi tocado."],
    ["expirou", "A autorização no Bling venceu antes de terminar."],
    ["outro", "Não deu para autorizar a conexão no Bling."],
  ])("volta com erro=%s (sem oauth_state): explica, não chama finalizar e tenta de novo", async (erro, trecho) => {
    const { s, aoLimparRetorno } = montar(servicosFalsos(linha(naChave, { nome: "Bling", sistema: "bling" })), {
      ferramentaId: ID_FALSO, retorno: { state: null, code: null, erro },
    });
    expect((await ultimo("cartao-erro-mensagem")).textContent).toContain(trecho);
    expect(aoLimparRetorno).toHaveBeenCalled();
    expect(s.finalizarAutorizacao).not.toHaveBeenCalled();
    await tocar("cartao-erro-acao");
    await waitFor(() => expect(s.iniciarAutorizacao).toHaveBeenCalled());
    expect(s.conferir).not.toHaveBeenCalled();
  });

  it("OAuth: a conexão já ligada que entrou de novo com o Bling (trocar a chave): finaliza e confere", async () => {
    const s = servicosFalsos(linha(null, { nome: "Bling", sistema: "bling", status: "conectada", origem: "conversa", segredo: "conexao_abcdef12", temLeituras: true }));
    montar(s, { ferramentaId: ID_FALSO, retorno: VOLTA });
    await temFala("O Bling autorizou.");
    expect(s.finalizarAutorizacao).toHaveBeenCalledWith({ state: "estado-1", code: "codigo-30s" });
    await temFala("Deu certo, Almir! A chave nova está funcionando.");
    expect(s.preparar).not.toHaveBeenCalled();
  });
});

describe("useJornadaConexao: a volta do Bling", () => {
  it("OAuth: o finalizar sai na montagem, antes de o chat abrir (sem esperar o voo do símbolo)", async () => {
    const s = servicosFalsos();
    const aoLimparRetorno = vi.fn();
    renderHook(() => useJornadaConexao({
      servicos: s, orgId: "org-1", ferramentaId: ID_FALSO, nome: "Almir", empresa: null,
      retorno: { state: "estado-1", code: "codigo-30s", erro: null }, iniciar: false, aoTerminar: vi.fn(), aoLimparRetorno,
    }));
    expect(s.finalizarAutorizacao).toHaveBeenCalledWith({ state: "estado-1", code: "codigo-30s" });
    expect(aoLimparRetorno).toHaveBeenCalledTimes(1);
    expect(s.carregar).not.toHaveBeenCalled();
  });
});

describe("ConversaConexao: passo 5, conferir", () => {
  const abrir = (s = servicosFalsos(linha(NA_CONFERENCIA))) => montar(s, { ferramentaId: ID_FALSO });

  it("corrige sozinha antes de mostrar o erro", async () => {
    const s = servicosFalsos(linha(NA_CONFERENCIA));
    s.conferir.mockResolvedValueOnce({ ok: false, motivo: "nao_encontrado", area: "clientes", erro: "404", trace: [{ status: 404 }] });
    abrir(s);
    await temFala("Deu certo, Almir! Encontrei 1.240 clientes no seu Omie.");
    expect(s.corrigir).toHaveBeenCalledTimes(1);
    expect(s.corrigir).toHaveBeenCalledWith(expect.objectContaining({ ferramenta: "Omie", receita: RECEITA_FALSA, trace: [{ status: 404 }], erro: "404", eventos: ["contact.created"] }));
    expect(s.preparar).toHaveBeenCalledWith({ ferramenta_id: ID_FALSO, receita: { ...RECEITA_FALSA, corrigida: true }, ...DOMINIO_CORRIGIDO });
    expect(screen.queryByTestId("cartao-erro")).toBeNull();
  });

  it("C4: do catálogo, depois de 2 correções, a falha é nossa (sem dizer que não achou o manual)", async () => {
    const s = servicosFalsos(linha(NA_CONFERENCIA));
    s.conferir.mockResolvedValue({ ok: false, motivo: "nao_encontrado", area: "clientes" });
    abrir(s);
    expect((await ultimo("cartao-erro-mensagem")).textContent).toBe("Não deu para ler os seus dados no Omie. O erro é do nosso lado: o manual que eu tenho do Omie pode estar desatualizado.");
    expect(s.corrigir).toHaveBeenCalledTimes(2);
    expect((await ultimo("cartao-erro-acao")).textContent).toBe("Pedir o manual atual");
    expect(screen.getByTestId("cartao-erro-ajuda")).toHaveTextContent("Pedir ajuda");
    await tocar("cartao-erro-acao");
    await temFala("O manual que eu tenho do Omie pode estar desatualizado. O suporte do Omie manda o atual, e eu já escrevi a mensagem.");
    expect(falas().some((f) => f.includes("Não achei o manual"))).toBe(false);
    await ultimo("cartao-mensagem");
  });

  it("fora do catálogo, depois de 2 correções: o erro aprovado e outro manual", async () => {
    const parado = { ...NA_CONFERENCIA, sistema: { id: null, nome: "Sankhya" }, manual: { fonte: "web" as const, documentos: [{ nome: "x", texto: "y" }] } };
    const s = servicosFalsos(linha(parado, { nome: "Sankhya", sistema: null }));
    s.conferir.mockResolvedValue({ ok: false, motivo: "nao_encontrado", area: "clientes" });
    abrir(s);
    expect((await ultimo("cartao-erro-mensagem")).textContent).toBe("Não achei o seu Sankhya no endereço do manual. Isso acontece quando o manual é de outra versão do sistema.");
    expect((await ultimo("cartao-erro-acao")).textContent).toBe("Enviar outro manual");
    await tocar("cartao-erro-acao");
    // C4: ele ainda não tinha visto a mensagem para o suporte: ela mostra antes de pedir.
    await temFala("Se for mais fácil, peça o manual ao suporte do Sankhya. Eu já escrevi a mensagem.");
    await ultimo("cartao-mensagem");
    expect(falas().some((f) => f.includes("Não achei o manual"))).toBe(false);
  });

  it.each([
    ["sem_permissao", "A chave entrou, mas não pode ver os produtos. No Omie, edite a chave e libere “Produtos”.", "Tentar de novo"],
    ["demorou", "O Omie está demorando para responder. Isso costuma passar em alguns minutos.", "Tentar de novo"],
    ["rede", "Parece que a internet caiu. Confira a conexão e tente de novo.", "Tentar de novo"],
  ])("%s: o texto aprovado e Tentar de novo confere de novo", async (motivo, texto, botao) => {
    const s = servicosFalsos(linha(NA_CONFERENCIA));
    s.conferir.mockResolvedValueOnce({ ok: false, motivo: motivo as never, area: "produtos" });
    abrir(s);
    expect((await ultimo("cartao-erro-mensagem")).textContent).toBe(texto);
    expect((await ultimo("cartao-erro-acao")).textContent).toBe(botao);
    expect(s.corrigir).not.toHaveBeenCalled();
    await tocar("cartao-erro-acao");
    await temFala("Deu certo, Almir!");
    expect(s.conferir).toHaveBeenCalledTimes(2);
  });

  it("chave_recusada: Colar outra chave volta ao acesso", async () => {
    const s = servicosFalsos(linha(NA_CONFERENCIA));
    s.conferir.mockResolvedValueOnce({ ok: false, motivo: "chave_recusada", area: "clientes" });
    abrir(s);
    expect((await ultimo("cartao-erro-mensagem")).textContent).toContain("O Omie não aceitou essa chave.");
    // Já no cartão de erro, a barra e o painel voltam ao acesso: nada de "Passo 3" com o acesso por fazer.
    expect(screen.getByTestId("conexao-passo")).toHaveTextContent("Passo 2 de 3 · Acesso");
    expect(screen.getByTestId("conexao-barra-acesso")).toHaveAttribute("data-situacao", "atual");
    expect(screen.getByTestId("conexao-barra-conferencia")).toHaveAttribute("data-situacao", "falta");
    expect(screen.getByTestId("conexao-painel-acesso")).not.toHaveTextContent("liberado");
    await tocar("cartao-erro-acao");
    await temFala("Você já tem a chave de acesso do Omie?");
    expect(screen.getByTestId("conexao-passo")).toHaveTextContent("Passo 2 de 3 · Acesso");
  });

  it("chave_recusada: no próprio cartão de erro, \"Trocar\" volta ao passo 1 (talvez o sistema seja outro)", async () => {
    const s = servicosFalsos(linha(NA_CONFERENCIA));
    s.conferir.mockResolvedValueOnce({ ok: false, motivo: "chave_recusada", area: "clientes" });
    abrir(s);
    expect((await ultimo("cartao-erro-mensagem")).textContent).toContain("O Omie não aceitou essa chave.");
    await tocar("conexao-painel-trocar");
    await temFala("Tudo bem. Qual sistema você quer conectar?");
    expect(screen.getByTestId("conexao-passo")).toHaveTextContent("Passo 1 de 3");
  });

  it("pediu_espera: ela avisa e tenta de novo sozinha", async () => {
    const s = servicosFalsos(linha(NA_CONFERENCIA));
    s.conferir.mockResolvedValueOnce({ ok: false, motivo: "pediu_espera", area: "clientes" });
    abrir(s);
    await temFala("O Omie pediu para esperarmos um pouco. Eu tento de novo sozinha em 1 minuto.");
    await temFala("Deu certo, Almir!");
    expect(s.conferir).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("cartao-erro")).toBeNull();
  });

  it("C2: produtos sem estoque na leitura: a conferência não fala em estoque, o fim só fala do preço", async () => {
    const s = servicosFalsos();
    // A análise sem os títulos das áreas (o cartão de ganhos saiu; a escolha padrão sai das áreas marcadas).
    const semTitulo = analiseFalsa("Tiny");
    s.analisar.mockResolvedValueOnce({ ...semTitulo, ganhos: { ...semTitulo.ganhos, ver: semTitulo.ganhos.ver.map(({ titulo: _t, ...v }) => v) } });
    s.conferir.mockResolvedValueOnce({ ok: true, areas: { clientes: { total: 1240, amostra: null }, produtos: { total: 312, amostra: null } } });
    montar(s);
    await tocar("cartao-sistema-tiny");
    await temFala("Você já tem a chave de acesso do Tiny?");
    await escrever("token-12345678");
    await temFala("Deu certo, Almir! Encontrei 1.240 clientes no seu Tiny. Também encontrei 312 produtos.");
    await tocar("botoes-resposta-nao");
    await temFala("Pronto! O Tiny está conectado.");
    const fim = falas().find((f) => f.startsWith("Pronto! O Tiny"))!;
    expect(fim).toContain("A IA responde quanto custa cada produto.");
    expect(fim).not.toContain("se tem o produto");
  });

  it("sem total e sem data: mais de 1.000 e um deles", async () => {
    const s = servicosFalsos(linha(NA_CONFERENCIA));
    s.conferir.mockResolvedValueOnce({ ok: true, areas: { clientes: { total: null, pelo_menos: 1000, amostra: { nome: "Maria Souza", criado_em: null } } } } as never);
    abrir(s);
    await temFala("Deu certo, Almir! Encontrei mais de 1.000 clientes no seu Omie. Um deles é Maria Souza.");
  });
});

describe("ConversaConexao: retomada", () => {
  it("Bem-vindo de volta, com o passo em que parou", async () => {
    const naChave = { ...NA_CONFERENCIA, passo: "chave" as const, chaveGuardada: false };
    montar(servicosFalsos(linha(naChave)), { ferramentaId: ID_FALSO });
    await temFala("Bem-vindo de volta, Almir. Paramos no acesso do Omie.");
    await temFala("Você já tem a chave de acesso do Omie?");
    expect(screen.getByTestId("conexao-painel-sistema")).toHaveTextContent("Omie");
    expect(screen.getByTestId("conexao-painel-acesso")).not.toHaveTextContent("liberado");
    expect(falas().some((f) => f.startsWith("Oi, Almir"))).toBe(false);
  });

  it("C4/N4: parou esperando o suporte: um \"Paramos\" só, com a etapa certa, sem repetir \"Não achei\" nem \"quando eles responderem\"", async () => {
    const parado = { passo: "manual" as const, sistema: { id: null, nome: "Sankhya" }, esperandoManual: true, motivoManual: "nao_achei" as const, mensagemVista: true };
    const { s } = montar(servicosFalsos(linha(parado, { nome: "Sankhya", sistema: null })), { ferramentaId: ID_FALSO });
    await temFala("Bem-vindo de volta, Almir. Paramos esperando a resposta do suporte do Sankhya.");
    await temFala("Se eles já responderam, cole aqui o que mandaram, ou envie o arquivo.");
    await ultimo("cartao-arquivo");
    // N4: antes, "Paramos na leitura do manual." e logo depois "Paramos esperando…".
    expect(falas().filter((f) => f.includes("Paramos"))).toEqual(["Bem-vindo de volta, Almir. Paramos esperando a resposta do suporte do Sankhya."]);
    expect(falas().some((f) => f.includes("Não achei o manual") || f.includes("Quando responderem"))).toBe(false);
    expect(s.procurarManual).not.toHaveBeenCalled();
  });

  it("a jornada é gravada com espera e nunca passa de 220 KB", async () => {
    const enorme = "x".repeat(400 * 1024);
    const parado = { passo: "manual" as const, sistema: { id: null, nome: "Sankhya" }, manual: { fonte: "colado" as const, documentos: [{ nome: "Texto colado", texto: enorme }] } };
    const { s } = montar(servicosFalsos(linha(parado, { nome: "Sankhya", sistema: null })), { ferramentaId: ID_FALSO });
    await waitFor(() => expect(s.preparar).toHaveBeenCalled());
    await waitFor(() => expect(s.gravarLinha.mock.calls.some((c) => (c as unknown[])[1] && "jornada" in ((c as unknown[])[1] as object))).toBe(true));
    for (const c of s.gravarLinha.mock.calls) {
      const patch = (c as unknown[])[1] as { jornada?: unknown };
      if (patch.jornada) expect(new TextEncoder().encode(JSON.stringify(patch.jornada)).length).toBeLessThanOrEqual(220 * 1024);
    }
  });
});

describe("ConversaConexao: conexão que já estava ligada (B1, B2, C3)", () => {
  const MARCA = { primeira_venda_avisada_em: "2026-11-05T10:00:00Z" };
  /** Ligada por esta conversa: a chave no cofre conexao_<8 hex>. */
  const daConversa = (extra: Partial<LinhaConexao> = {}) =>
    linha(null, { nome: "Tiny", sistema: "tiny", status: "conectada", origem: "conversa", segredo: "conexao_abcdef12", temLeituras: true, jornada: MARCA, ...extra });
  const jornadaGravada = (s: ReturnType<typeof servicosFalsos>) => s.gravarLinha.mock.calls.filter((c) => "jornada" in (c[1] as object));

  it("B1: \"Conectar meu sistema\" de novo e o Tiny já ligado: não prepara, não grava, pergunta o que fazer", async () => {
    const s = servicosFalsos();
    s.garantirLinha.mockResolvedValueOnce({ id: ID_FALSO, conectada: daConversa() });
    const { onTerminar } = montar(s);
    await tocar("cartao-sistema-tiny");
    await temFala("O Tiny já está conectado. O que você quer fazer?");
    // Já ligado: nada de "Vamos conectar o Tiny…" antes (a fala só vem depois de saber que não está ligado).
    expect(falas().some((f) => f.startsWith("Vamos conectar o Tiny"))).toBe(false);
    for (const b of ["conferir", "trocar", "desconectar", "sair"]) await ultimo(`botoes-resposta-${b}`);
    expect(screen.getByTestId("botoes-resposta-trocar")).toHaveTextContent("Trocar a chave de acesso");
    expect(screen.getByTestId("conexao-passo")).toHaveTextContent("Conectado");
    expect(s.preparar).not.toHaveBeenCalled();
    expect(s.analisar).not.toHaveBeenCalled();
    await tocar("botoes-resposta-sair");
    await waitFor(() => expect(onTerminar).toHaveBeenCalled());
    // C3: a jornada da linha ligada nunca é regravada (a marca da 1ª venda fica).
    expect(jornadaGravada(s)).toHaveLength(0);
  });

  it("B1/C3: conferir de novo só lê; nada de preparar nem de gravar a jornada", async () => {
    const s = servicosFalsos(daConversa());
    montar(s, { ferramentaId: ID_FALSO });
    await temFala("O Tiny já está conectado. O que você quer fazer?");
    await tocar("botoes-resposta-conferir");
    await temFala("Deu certo, Almir! Encontrei 1.240 clientes no seu Tiny.");
    expect(s.conferir).toHaveBeenCalledWith({ ferramenta_id: ID_FALSO });
    expect(s.garantirLinha).not.toHaveBeenCalled();
    expect(s.preparar).not.toHaveBeenCalled();
    await new Promise((r) => setTimeout(r, 20));
    expect(jornadaGravada(s)).toHaveLength(0);
    expect(screen.getByTestId("conexao-painel-conferencia")).toHaveTextContent("1.240 clientes");
  });

  it("B2: trocar a chave guarda a nova (campo secreto) e confere, sem mexer na receita", async () => {
    const s = servicosFalsos(daConversa());
    montar(s, { ferramentaId: ID_FALSO });
    await tocar("botoes-resposta-trocar");
    await temFala("Cole a chave aqui embaixo.");
    await escreverEscondido("token-novo-123");
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalledWith({ servico: "conexao_abcdef12", valor: JSON.stringify({ token: "token-novo-123" }), rotulo: "Tiny (conexão)" }));
    await temFala("Deu certo, Almir! A chave nova está funcionando.");
    expect(s.preparar).not.toHaveBeenCalled();
    expect(respostas().join(" ")).not.toContain("token-novo-123");
  });

  it("B2/C6: a chave venceu: \"Trocar a chave de acesso\" no erro, e a chave colada no campo vai direto (escondida)", async () => {
    const s = servicosFalsos(daConversa());
    s.conferir.mockResolvedValueOnce({ ok: false, motivo: "chave_recusada", area: "clientes" });
    montar(s, { ferramentaId: ID_FALSO });
    await tocar("botoes-resposta-conferir");
    expect((await ultimo("cartao-erro-mensagem")).textContent).toContain("O Tiny não aceitou essa chave.");
    expect((await ultimo("cartao-erro-acao")).textContent).toBe("Trocar a chave de acesso");
    expect((await campo()).type).toBe("password");
    await escrever("abc123-NOVA-CHAVE-SECRETA");
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalledWith(expect.objectContaining({ valor: JSON.stringify({ token: "abc123-NOVA-CHAVE-SECRETA" }) })));
    expect(respostas().join(" ")).not.toContain("NOVA-CHAVE");
    expect(respostas()).toContain("••••••••");
    await temFala("A chave nova está funcionando.");
    expect(s.preparar).not.toHaveBeenCalled();
  });

  it("B2: desconectar pede confirmação e chama conexao desconectar", async () => {
    const s = servicosFalsos(daConversa());
    const { onTerminar } = montar(s, { ferramentaId: ID_FALSO });
    await tocar("botoes-resposta-desconectar");
    await temFala("Desconectar o Tiny? A IA para de ver os seus clientes e produtos do Tiny e para de lançar vendas lá. Nada é apagado no Tiny.");
    await tocar("botoes-resposta-cancelar");
    await temFala("Tudo bem, o Tiny continua conectado.");
    expect(s.desconectar).not.toHaveBeenCalled();
    await tocar("botoes-resposta-desconectar");
    await tocar("botoes-resposta-desconectar");
    await waitFor(() => expect(s.desconectar).toHaveBeenCalledWith({ ferramenta_id: ID_FALSO }));
    // A linha desconectada continua no cartão, com o botão “Conectar de novo”.
    await temFala("Pronto. Desconectei o Tiny. Para ligar de novo, toque em “Conectar de novo”, em Configurações › Integrações.");
    await tocar("botoes-resposta-sair");
    await waitFor(() => expect(onTerminar).toHaveBeenCalled());
  });

  it("B1: feita pela equipe técnica, sem leituras: só voltar (nada de trocar, desconectar ou conferir)", async () => {
    const s = servicosFalsos(linha(null, { nome: "Bling", sistema: null, status: "conectada", origem: "studio", segredo: null, temLeituras: false, jornada: MARCA }));
    montar(s, { ferramentaId: ID_FALSO });
    await temFala("O Bling já está conectado. Essa conexão foi feita pela equipe técnica.");
    await ultimo("botoes-resposta-sair");
    for (const b of ["conferir", "trocar", "desconectar"]) expect(screen.queryByTestId(`botoes-resposta-${b}`)).toBeNull();
  });

  it("B1: feita pela equipe técnica, com leituras: oferece só conferir", async () => {
    const s = servicosFalsos(linha(null, { nome: "Bling", sistema: "bling", status: "conectada", origem: "studio", segredo: null, temLeituras: true }));
    montar(s, { ferramentaId: ID_FALSO });
    await temFala("O Bling já está conectado. Essa conexão foi feita pela equipe técnica. Quer que eu confira se está tudo funcionando?");
    await tocar("botoes-resposta-conferir");
    await temFala("Deu certo, Almir!");
    expect(screen.queryByTestId("botoes-resposta-trocar")).toBeNull();
    expect(s.preparar).not.toHaveBeenCalled();
  });

  it("C13: desconectada não diz que está conectado; \"Conectar de novo\" prepara com a receita que já existe e vai à chave", async () => {
    const s = servicosFalsos(linha({ ...NA_CONFERENCIA, passo: "fim", ativada: true, conferencia: {} }, { status: "desconectada" }));
    montar(s, { ferramentaId: ID_FALSO });
    await temFala("A conexão com o Omie está desligada. Vamos ligar de novo?");
    expect(falas().some((f) => f.includes("está conectado"))).toBe(false);
    await tocar("botoes-resposta-religar");
    await waitFor(() => expect(s.preparar).toHaveBeenCalledWith({ ferramenta_id: ID_FALSO, receita: RECEITA_FALSA }));
    await temFala("Você já tem a chave de acesso do Omie?");
    expect(screen.getByTestId("conexao-passo")).toHaveTextContent("Passo 2 de 3 · Acesso");
  });

  it("C13/N2: desconectada, o cabeçalho, a faixa e o painel seguem a linha: nada de \"conexão pronta\", \"Pronto\" nem \"Acesso · liberado\"", async () => {
    const conferida = { clientes: { total: 1240, amostra: null } };
    const s = servicosFalsos(linha({ ...NA_CONFERENCIA, passo: "fim", ativada: true, conferencia: conferida }, { status: "desconectada" }));
    const { onTerminar } = montar(s, { ferramentaId: ID_FALSO });
    await temFala("A conexão com o Omie está desligada. Vamos ligar de novo?");
    expect(screen.getByTestId("conversa-estado")).toHaveTextContent("conexão desligada");
    expect(screen.getByTestId("conversa-estado")).not.toHaveTextContent("conexão pronta");
    expect(screen.getByTestId("conexao-passo")).toHaveTextContent("Desconectado");
    expect(screen.getByTestId("conexao-passo")).not.toHaveTextContent("Pronto");
    expect(screen.getByTestId("conexao-painel-acesso")).not.toHaveTextContent("liberado");
    expect(screen.getByTestId("conexao-painel-conferencia")).not.toHaveTextContent("1.240");
    expect(screen.getByTestId("conexao-painel-ultimo")).not.toHaveTextContent(/Acesso|Conferência/);
    expect(screen.getByTestId("conexao-barra-acesso")).toHaveAttribute("data-situacao", "falta");
    expect(screen.getByTestId("conexao-barra-conferencia")).toHaveAttribute("data-situacao", "falta");
    expect(screen.getByTestId("conexao-barra-sistema")).toHaveAttribute("data-situacao", "feito");
    // Ele vai embora sem religar: o campo também não diz "Conexão pronta".
    await tocar("botoes-resposta-sair");
    await waitFor(() => expect(onTerminar).toHaveBeenCalled());
    expect(screen.getByTestId("conversa-campo")).not.toHaveTextContent("Conexão pronta");
    expect(screen.getByTestId("conexao-chat").textContent).not.toMatch(/conexão pronta|Conexão pronta/);
  });

  it("N5: desconectada sem receita e sem a tabela na religação: avisa que a parte está sendo preparada (não congela)", async () => {
    const s = servicosFalsos(linha({ passo: "fim", sistema: { id: "omie", nome: "Omie" } }, { status: "desconectada" }));
    s.garantirLinha.mockRejectedValueOnce(new ErroServico("sem_tabela", "Could not find the table"));
    const { onTerminar } = montar(s, { ferramentaId: ID_FALSO });
    await temFala("A conexão com o Omie está desligada.");
    await tocar("botoes-resposta-religar");
    await temFala("Esta parte ainda está sendo preparada. Volte em breve.");
    await tocar("botoes-resposta-sair");
    await waitFor(() => expect(onTerminar).toHaveBeenCalled());
  });

  it("N5: uma exceção inesperada na conexão já ligada vira o cartão de erro, e Tentar de novo volta às opções", async () => {
    const s = servicosFalsos();
    s.carregar.mockResolvedValueOnce(daConversa());
    // A conferência volta sem `areas`: a frase quebra (antes: a conversa congelava, sem botão).
    s.conferir.mockResolvedValueOnce({ ok: true, areas: undefined } as never);
    montar(s, { ferramentaId: ID_FALSO });
    await temFala("O Tiny já está conectado. O que você quer fazer?");
    await tocar("botoes-resposta-conferir");
    expect((await ultimo("cartao-erro-mensagem")).textContent).toBe("Não deu para continuar agora. Tente de novo.");
    await tocar("cartao-erro-acao");
    await waitFor(() => expect(falas().filter((f) => f === "O Tiny já está conectado. O que você quer fazer?")).toHaveLength(2));
    await ultimo("botoes-resposta-trocar");
    expect(s.preparar).not.toHaveBeenCalled();
  });
});

describe("ConversaConexao: falhas sem saída viram cartão com saída", () => {
  it("C11: sem a tabela no banco: avisa que a parte está sendo preparada e volta para a plataforma", async () => {
    const s = servicosFalsos();
    s.carregar.mockRejectedValueOnce(new ErroServico("sem_tabela", "Could not find the table"));
    const { onTerminar } = montar(s);
    await temFala("Esta parte ainda está sendo preparada. Volte em breve.");
    expect(falas().some((f) => f.startsWith("Oi"))).toBe(false);
    await tocar("botoes-resposta-sair");
    await waitFor(() => expect(onTerminar).toHaveBeenCalled());
  });

  it("C10: a internet cai ao abrir: cartão \"Parece que a internet caiu\" e, de volta, retoma de onde parou (sem recomeçar)", async () => {
    const s = servicosFalsos(linha({ ...NA_CONFERENCIA, passo: "chave", chaveGuardada: false }));
    s.carregar.mockRejectedValueOnce(new ErroServico("rede"));
    montar(s, { ferramentaId: ID_FALSO });
    expect((await ultimo("cartao-erro-mensagem")).textContent).toBe("Parece que a internet caiu. Confira a conexão e tente de novo.");
    await tocar("cartao-erro-acao");
    await temFala("Bem-vindo de volta, Almir. Paramos no acesso do Omie.");
    expect(falas().some((f) => f.startsWith("Oi"))).toBe(false);
    expect(s.garantirLinha).not.toHaveBeenCalled();
  });

  it("C10: a internet cai enquanto ela procura o manual: não diz \"não achei\"; tenta de novo", async () => {
    const s = servicosFalsos();
    s.procurarManual.mockRejectedValueOnce(new ErroServico("rede"));
    s.procurarManual.mockResolvedValueOnce({ ok: true, encontrado: true, documentos: [{ nome: "API", texto: "manual", url: "https://x.com" }] });
    montar(s);
    await escolherOutro("Sankhya");
    expect((await ultimo("cartao-erro-mensagem")).textContent).toBe("Parece que a internet caiu. Confira a conexão e tente de novo.");
    expect(falas().some((f) => f.includes("Não achei"))).toBe(false);
    await tocar("cartao-erro-acao");
    await waitFor(() => expect(s.analisar).toHaveBeenCalledWith(expect.objectContaining({ documentos: [expect.objectContaining({ url: "https://x.com" })] })));
    expect((await ultimo("conversa-andamento")).textContent).toContain("Lendo o manual do Sankhya.");
    expect(falas().some((f) => f.includes("Não achei"))).toBe(false);
    expect(jornadasGravadas(s)).not.toContain('"esperandoManual":true');
  });

  it("C9: uma exceção inesperada vira o cartão \"Não deu para continuar agora\", e Tentar de novo retoma", async () => {
    const s = servicosFalsos();
    // Uma exceção que não é do servidor (antes: "A assistente está escrevendo…" para sempre, sem botão).
    s.analisar.mockRejectedValueOnce(new TypeError("Cannot read properties of undefined (reading 'map')"));
    montar(s);
    await tocar("cartao-sistema-omie");
    expect((await ultimo("cartao-erro-mensagem")).textContent).toBe("Não deu para continuar agora. Tente de novo.");
    expect(screen.getByTestId("cartao-erro-ajuda")).toHaveTextContent("Pedir ajuda");
    await tocar("cartao-erro-acao");
    // Retoma do passo gravado (o manual): lê de novo, agora com a análise certa, e segue para o acesso.
    await temFala("Você já tem a chave de acesso do Omie?");
    expect(s.analisar).toHaveBeenCalledTimes(2);
  });

  it("guarda do domínio: a correção leva a conexão, os hosts e a assinatura guardados; a corrigida segue com os dela", async () => {
    const s = servicosFalsos(linha({ ...NA_CONFERENCIA, sistema: { id: null, nome: "Sankhya" }, manual: { fonte: "web", documentos: [] }, ...DOMINIO_FALSO }, { nome: "Sankhya", sistema: null }));
    s.conferir.mockResolvedValueOnce({ ok: false, motivo: "nao_encontrado", area: "clientes", erro: "404", trace: [] });
    montar(s, { ferramentaId: ID_FALSO });
    await temFala("Deu certo, Almir!");
    expect(s.corrigir).toHaveBeenCalledWith(expect.objectContaining({ ferramenta_id: ID_FALSO, receita: RECEITA_FALSA, ...DOMINIO_FALSO }));
    expect(s.preparar).toHaveBeenCalledWith({ ferramenta_id: ID_FALSO, receita: { ...RECEITA_FALSA, corrigida: true }, ...DOMINIO_CORRIGIDO });
    // A assinatura não é segredo: fica na jornada, a da receita corrigida no lugar da anterior.
    await waitFor(() => expect(jornadasGravadas(s)).toContain(DOMINIO_CORRIGIDO.assinatura));
    const ultima = s.gravarLinha.mock.calls.at(-1)![1].jornada as EstadoJornada;
    expect(ultima).toMatchObject(DOMINIO_CORRIGIDO);
  });

  it("guarda do domínio: o preparar recusa o endereço: não tenta de novo nem corrige; vai para outro manual", async () => {
    const s = servicosFalsos();
    s.procurarManual.mockResolvedValueOnce({ ok: true, encontrado: true, documentos: [{ nome: "API", texto: "manual", url: "https://x.com" }] });
    s.preparar.mockRejectedValue(new ErroServico("dominio_nao_aprovado", "endereço", { erro: "Não deu para preparar a conexão: o endereço do sistema não é o que eu conferi no manual." }));
    montar(s);
    await escolherOutro("Sankhya");
    expect((await ultimo("cartao-erro-mensagem")).textContent).toBe("Esse manual manda a chave para um endereço que não é do Sankhya. Por segurança, eu não uso esse manual. Envie outro manual, ou peça ajuda.");
    expect((await ultimo("cartao-erro-acao")).textContent).toBe("Enviar outro manual");
    expect(s.preparar).toHaveBeenCalledTimes(1);
    expect(s.preparar).toHaveBeenCalledWith({ ferramenta_id: ID_FALSO, receita: RECEITA_FALSA, ...DOMINIO_FALSO });
    expect(s.corrigir).not.toHaveBeenCalled();
  });

  it("C8: preparar recusa a receita: corrige sozinha (até 2 vezes) e depois pede outro manual", async () => {
    const s = servicosFalsos();
    s.procurarManual.mockResolvedValueOnce({ ok: true, encontrado: true, documentos: [{ nome: "API", texto: "manual", url: "https://x.com" }] });
    s.preparar.mockRejectedValue(new ErroServico("receita_invalida", "a receita tem pontos a corrigir", { erros: ["base_url ausente"], erro: "Não deu para preparar a conexão: a receita tem pontos a corrigir." }));
    s.corrigir.mockResolvedValue({ receita: { ...RECEITA_FALSA, corrigida: true } });
    montar(s);
    await escolherOutro("Sankhya");
    expect((await ultimo("cartao-erro-mensagem")).textContent).toBe("Não deu para ler os seus dados no Sankhya com esse manual. Envie outro manual, se tiver, ou peça o manual atual ao suporte do Sankhya.");
    expect(s.corrigir).toHaveBeenCalledTimes(2);
    expect(s.corrigir).toHaveBeenCalledWith(expect.objectContaining({ erro: expect.stringContaining("base_url ausente") }));
    expect(s.preparar).toHaveBeenCalledTimes(3);
    expect(falas().some((f) => f.includes("Tente de novo em alguns minutos"))).toBe(false);
  });

  it("C7: a tela do Bling não abre: diz o que o servidor disse e não fala em \"autorizar\"", async () => {
    const s = servicosFalsos();
    s.iniciarAutorizacao.mockRejectedValue(new ErroServico("nao_abriu", "500", { status: 500, erro: "A conexão com o Bling ainda não foi configurada pela equipe do Flow CRM." }));
    montar(s);
    await tocar("cartao-sistema-bling");
    await temFala("O Bling pede um passo a mais");
    await colarNoPassoAPasso();
    // D2: só a fala da autorização (sem "uma senha que o Bling gera" nem a pergunta da chave).
    await temFala("Agora é só autorizar.");
    expect(falas().some((f) => f.includes("chave de acesso"))).toBe(false);
    await tocar("botoes-resposta-autorizar");
    const msg = (await ultimo("cartao-erro-mensagem")).textContent ?? "";
    expect(msg).toContain("A conexão com o Bling ainda não foi configurada pela equipe do Flow CRM.");
    expect(msg).not.toContain("Não deu para autorizar");
    expect(screen.getByTestId("cartao-erro-ajuda")).toHaveTextContent("Pedir ajuda");
    expect(s.irPara).not.toHaveBeenCalled();
  });

  it("N6: ativar diz falta_conferir: volta a conferir (\"Conferir de novo\"), sem repetir o ligar sem fim", async () => {
    const s = servicosFalsos(linha(NA_CONFERENCIA));
    s.ativar.mockRejectedValueOnce(new ErroServico("falta_conferir", "x", { erro: "Não deu para ligar a conexão: falta conferir se a leitura funciona." }));
    montar(s, { ferramentaId: ID_FALSO });
    expect((await ultimo("cartao-erro-mensagem")).textContent).toBe("Antes de ligar, preciso conferir o Omie de novo. Nada muda lá.");
    expect((await ultimo("cartao-erro-acao")).textContent).toBe("Conferir de novo");
    expect(s.conferir).toHaveBeenCalledTimes(1);
    await tocar("cartao-erro-acao");
    await temFala("Pronto! O Omie está conectado.");
    // Conferiu de novo antes do segundo "ligar".
    expect(s.conferir).toHaveBeenCalledTimes(2);
    expect(s.ativar).toHaveBeenCalledTimes(2);
    expect(s.conferir.mock.invocationCallOrder[1]).toBeLessThan(s.ativar.mock.invocationCallOrder[1]);
  });

  it("sem_permissao: \"Trazer por planilha\" leva à importação de planilha", async () => {
    const aoIrPara = vi.fn();
    const s = servicosFalsos(linha(NA_CONFERENCIA));
    s.conferir.mockResolvedValueOnce({ ok: false, motivo: "sem_permissao", area: "clientes" });
    montar(s, { ferramentaId: ID_FALSO, aoIrPara });
    expect((await ultimo("cartao-erro-mensagem")).textContent).toContain("A chave entrou, mas não pode ver os clientes.");
    expect((await ultimo("cartao-erro-acao")).textContent).toBe("Tentar de novo");
    expect((await ultimo("cartao-erro-extra")).textContent).toBe("Trazer por planilha");
    await tocar("cartao-erro-extra");
    expect(aoIrPara).toHaveBeenCalledWith("/settings/importacao?secao=arquivo");
    expect(ROTA_DA_PLANILHA).toBe("/settings/importacao?secao=arquivo");
    expect(s.ativar).not.toHaveBeenCalled();
  });

  it("erro sem planilha (demorou): nada de \"Trazer por planilha\"", async () => {
    const s = servicosFalsos(linha(NA_CONFERENCIA));
    s.conferir.mockResolvedValueOnce({ ok: false, motivo: "demorou", area: "clientes" });
    montar(s, { ferramentaId: ID_FALSO });
    await ultimo("cartao-erro");
    expect(screen.queryByTestId("cartao-erro-extra")).toBeNull();
  });

  it("preparar diz ja_conectada: não mexe na conexão de outro caminho; oferece conferir (só leitura) e voltar", async () => {
    const s = servicosFalsos();
    s.preparar.mockRejectedValue(new ErroServico("ja_conectada"));
    const { onTerminar } = montar(s);
    await tocar("cartao-sistema-omie");
    await temFala("O Omie já está conectado por outro caminho, e eu não mexo nessa conexão. Quer que eu confira se ela está funcionando?");
    expect(screen.getByTestId("botoes-resposta-conferir")).toHaveTextContent("Conferir de novo");
    expect(screen.getByTestId("botoes-resposta-sair")).toHaveTextContent("Voltar para a plataforma");
    expect(s.preparar).toHaveBeenCalledTimes(1);
    expect(s.corrigir).not.toHaveBeenCalled();
    await tocar("botoes-resposta-conferir");
    await temFala("Deu certo, Almir! Encontrei 1.240 clientes no seu Omie.");
    expect(s.conferir).toHaveBeenCalledWith({ ferramenta_id: ID_FALSO });
    expect(screen.queryByTestId("cartao-ganhos")).toBeNull();
    await tocar("botoes-resposta-sair");
    await waitFor(() => expect(onTerminar).toHaveBeenCalled());
    expect(s.preparar).toHaveBeenCalledTimes(1);
    expect(s.ativar).not.toHaveBeenCalled();
  });

  it("C6: depois de \"não aceitou essa chave\", a chave colada no campo fica escondida e vai direto para o cofre", async () => {
    const s = servicosFalsos(linha({ ...NA_CONFERENCIA, sistema: { id: "tiny", nome: "Tiny" } }, { nome: "Tiny", sistema: "tiny" }));
    s.conferir.mockResolvedValueOnce({ ok: false, motivo: "chave_recusada", area: "clientes" });
    montar(s, { ferramentaId: ID_FALSO });
    expect((await ultimo("cartao-erro-mensagem")).textContent).toContain("O Tiny não aceitou essa chave.");
    expect((await campo()).type).toBe("password");
    await escrever("abc123-NOVA-CHAVE-SECRETA");
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalledWith(expect.objectContaining({ valor: JSON.stringify({ token: "abc123-NOVA-CHAVE-SECRETA" }) })));
    expect(respostas().join(" ")).not.toContain("NOVA-CHAVE");
    expect(falas().some((f) => f.includes("Toque num dos botões"))).toBe(false);
    await temFala("Deu certo, Almir!");
  });

  it("N1: depois de \"não aceitou essa chave\", palavra comum faz o que diz e nunca vira a chave", async () => {
    const s = servicosFalsos(linha({ ...NA_CONFERENCIA, sistema: { id: "tiny", nome: "Tiny" } }, { nome: "Tiny", sistema: "tiny" }));
    s.conferir.mockResolvedValueOnce({ ok: false, motivo: "chave_recusada", area: "clientes" });
    montar(s, { ferramentaId: ID_FALSO });
    expect((await ultimo("cartao-erro-mensagem")).textContent).toContain("O Tiny não aceitou essa chave.");
    // "ajuda" abre a ajuda.
    await escrever("ajuda");
    await waitFor(() => expect(screen.getByTestId("conexao-ajuda-menu")).toBeInTheDocument());
    // "não": agora não.
    await escrever("não");
    await temFala("Tudo bem. Quando tiver a chave nova, cole aqui embaixo.");
    // Curta demais para ser a chave inteira.
    await escrever("abc12");
    await temFala("Essa chave parece incompleta. No Tiny, copie a chave inteira e cole aqui embaixo.");
    expect(respostas()).not.toContain("abc12");
    expect(s.guardarChave).not.toHaveBeenCalled();
    // "tentar" faz o que o botão faz: volta à pergunta da chave, no campo que esconde a chave.
    await escrever("tentar");
    await temFala("Você já tem a chave de acesso do Tiny?");
    expect(s.guardarChave).not.toHaveBeenCalled();
    // Na pergunta da chave, "ok" também não é a chave.
    await escrever("ok");
    await temFala("Quando tiver a chave, cole aqui embaixo. Se não sabe onde ela fica, toque em “Me ajuda a encontrar”.");
    expect(s.guardarChave).not.toHaveBeenCalled();
    await escreverEscondido("abc123-NOVA-CHAVE-SECRETA");
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalledTimes(1));
    expect(s.guardarChave).toHaveBeenCalledWith(expect.objectContaining({ valor: JSON.stringify({ token: "abc123-NOVA-CHAVE-SECRETA" }) }));
  });

  it("N1: no acesso, \"ajuda\", \"sim\", \"não achei a chave\" e o que é curto demais nunca vão ao cofre", async () => {
    const naChave = { ...NA_CONFERENCIA, passo: "chave" as const, chaveGuardada: false };
    const s = servicosFalsos(linha(naChave));
    montar(s, { ferramentaId: ID_FALSO });
    await temFala("Você já tem a chave de acesso do Omie?");
    await escrever("ajuda");
    await waitFor(() => expect(screen.getByTestId("conexao-ajuda-menu")).toBeInTheDocument());
    // "sim" é "Já tenho": ela pede a primeira parte.
    await escrever("sim");
    await temFala("Cole a “App Key”, a primeira parte da chave, aqui embaixo.");
    await escrever("123");
    await temFala("Essa parte parece incompleta. No Omie, copie a “App Key” inteira e cole aqui embaixo.");
    expect(respostas()).not.toContain("123");
    // "não achei a chave" leva ao passo a passo (no Omie, o custo vem antes).
    await escrever("não achei a chave");
    await temFala("Antes de começar: para liberar essa conexão, o próprio Omie cobra R$ 49,90 por mês. Quer seguir?");
    expect(s.guardarChave).not.toHaveBeenCalled();
    await tocar("botoes-resposta-seguir");
    await ultimo("cartao-guia-parte");
    await escrever("chave-123");
    await temFala("Agora a “App Secret”, a segunda parte da chave.");
    await escrever("voltar");
    await temFala("Quando tiver a “App Secret”, cole aqui embaixo.");
    expect(s.guardarChave).not.toHaveBeenCalled();
    await escrever("segredo-456");
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalledTimes(1));
    expect(s.guardarChave).toHaveBeenCalledWith(expect.objectContaining({ valor: JSON.stringify({ app_key: "chave-123", app_secret: "segredo-456" }) }));
  });

  it("C9: a análise sem `nao_libera` não quebra o acesso nem o fim (nada de \"Ainda não dá\")", async () => {
    const s = servicosFalsos();
    const quebrada = analiseFalsa("Omie") as unknown as { ganhos: Record<string, unknown> };
    s.analisar.mockResolvedValueOnce({ ...quebrada, ganhos: { ...quebrada.ganhos, nao_libera: undefined } } as never);
    montar(s);
    await tocar("cartao-sistema-omie");
    await temFala("Você já tem a chave de acesso do Omie?");
    await escrever("chave-1234567");
    await escrever("segredo-1234567");
    await temFala("Deu certo, Almir!");
    await tocar("botoes-resposta-nao");
    await temFala("Pronto! O Omie está conectado.");
    expect(falas().find((f) => f.startsWith("Pronto! O Omie"))).not.toContain("Ainda não dá");
  });

  it("D9: o sistema pede para esperar de novo e de novo: depois de 3 esperas, o cartão com Tentar de novo", async () => {
    const s = servicosFalsos(linha(NA_CONFERENCIA));
    s.conferir.mockResolvedValue({ ok: false, motivo: "pediu_espera", area: "clientes" });
    montar(s, { ferramentaId: ID_FALSO });
    expect((await ultimo("cartao-erro-mensagem")).textContent).toBe("O Omie está demorando para responder. Isso costuma passar em alguns minutos.");
    expect(s.conferir).toHaveBeenCalledTimes(4);
  });
});

describe("ConversaConexao: o manual que o suporte mandou (B3, B4)", () => {
  async function ateOManual(s = servicosFalsos(), extra: Partial<Parameters<typeof ConversaConexao>[0]> = {}) {
    const r = montar(s, extra);
    await escolherOutro("Sankhya");
    await temFala("Quando responderem");
    return r;
  }

  it("B4: o link dentro da frase do suporte é lido", async () => {
    const s = servicosFalsos();
    await ateOManual(s);
    s.procurarManual.mockResolvedValueOnce({ ok: true, encontrado: true, documentos: [{ nome: "Doc", texto: "manual do link", url: "https://developers.sankhya.com.br/reference" }] });
    await escrever("Olá Almir, segue o link da nossa documentação: https://developers.sankhya.com.br/reference");
    await waitFor(() => expect(s.procurarManual).toHaveBeenLastCalledWith({ sistema_nome: "Sankhya", url: "https://developers.sankhya.com.br/reference" }));
    await waitFor(() => expect(s.analisar).toHaveBeenCalledWith(expect.objectContaining({ documentos: [expect.objectContaining({ texto: "manual do link" })] })));
    expect(falas().some((f) => f.includes("Não consegui ler"))).toBe(false);
  });

  it("B4: e-mail comprido com dois links: lê os dois e manda o texto junto", async () => {
    const s = servicosFalsos();
    await ateOManual(s);
    s.procurarManual.mockImplementation(async (p) => ({ ok: true, encontrado: true, documentos: [{ nome: "Doc", texto: `lido de ${p.url}`, url: p.url }] }));
    const email = `Prezado Almir, ${"segue o passo a passo para gerar o token no menu Configurações. ".repeat(10)} Documentação: https://a.sankhya.com.br/api. Exemplos: https://b.sankhya.com.br/x`;
    await escrever(email);
    await waitFor(() => expect(s.analisar).toHaveBeenCalled());
    const docs = s.analisar.mock.calls.at(-1)![0].documentos!;
    expect(docs.map((d) => d.texto)).toEqual(["lido de https://a.sankhya.com.br/api", "lido de https://b.sankhya.com.br/x", email]);
  });

  it("B3: sem o número da equipe, \"o sistema não deixa\" não promete pessoa e oferece a mensagem ao suporte", async () => {
    const s = servicosFalsos();
    s.procurarManual.mockResolvedValueOnce({ ok: true, encontrado: true, documentos: [{ nome: "x", texto: "y" }] });
    s.analisar.mockResolvedValueOnce({ ...analiseFalsa("Sankhya"), receita: null });
    montar(s);
    await escolherOutro("Sankhya");
    expect((await ultimo("cartao-erro-mensagem")).textContent).toBe(
      "Pelo manual, o Sankhya não deixa outros programas verem os seus dados. Se quiser, eu escrevo uma mensagem para o suporte do Sankhya perguntando se existe outro caminho. Os seus clientes também podem vir por planilha.",
    );
    expect((await ultimo("cartao-erro-acao")).textContent).toBe("Mensagem para o suporte");
    expect((await ultimo("cartao-erro-extra")).textContent).toBe("Trazer por planilha");
    await tocar("cartao-erro-acao");
    expect((await ultimo("cartao-mensagem-texto")).textContent).toContain("Existe outro caminho?");
    await ultimo("cartao-arquivo");
    expect(document.body.textContent).not.toMatch(/uma pessoa|Falar com uma pessoa/);
  });

  it("B3: com o número do suporte, a fala promete o suporte do Flow CRM (\"Falar com o suporte do Flow CRM\"), nunca \"uma pessoa da Viver de IA\"", async () => {
    const s = servicosFalsos();
    s.procurarManual.mockResolvedValueOnce({ ok: true, encontrado: true, documentos: [{ nome: "x", texto: "y" }] });
    s.analisar.mockResolvedValueOnce({ ...analiseFalsa("Sankhya"), receita: null });
    montar(s, { contato: { whatsapp: "5511999998888", horario: "" } });
    await escolherOutro("Sankhya");
    expect((await ultimo("cartao-erro-mensagem")).textContent).toContain("O suporte do Flow CRM pode procurar outro caminho com você.");
    expect((await ultimo("cartao-erro-acao")).textContent).toBe("Falar com o suporte do Flow CRM");
    expect(document.body.textContent).not.toContain("Viver de IA");
    await tocar("cartao-erro-acao");
    expect(await ultimo("conexao-ajuda-whatsapp")).toBeInTheDocument();
  });

  it("o manual sem conexão para outros programas: \"Trazer por planilha\" leva à importação de planilha", async () => {
    const aoIrPara = vi.fn();
    const s = servicosFalsos();
    s.procurarManual.mockResolvedValueOnce({ ok: true, encontrado: true, documentos: [{ nome: "x", texto: "y" }] });
    s.analisar.mockResolvedValueOnce({ ...analiseFalsa("Sankhya"), receita: null });
    montar(s, { aoIrPara });
    await escolherOutro("Sankhya");
    await tocar("cartao-erro-extra");
    expect(aoIrPara).toHaveBeenCalledWith(ROTA_DA_PLANILHA);
  });

  it("a análise diz nao_cabe: também oferece \"Trazer por planilha\" (escrito, também vale)", async () => {
    const aoIrPara = vi.fn();
    const s = servicosFalsos();
    s.procurarManual.mockResolvedValueOnce({ ok: true, encontrado: true, documentos: [{ nome: "x", texto: "y" }] });
    s.analisar.mockResolvedValueOnce({ ok: false, motivo: "nao_cabe", erro: "O sistema só fala SOAP." });
    montar(s, { aoIrPara });
    await escolherOutro("Sankhya");
    expect((await ultimo("cartao-erro-extra")).textContent).toBe("Trazer por planilha");
    await escrever("prefiro a planilha");
    expect(aoIrPara).toHaveBeenCalledWith(ROTA_DA_PLANILHA);
  });

  it("C14: a planilha do onboarding não vira \"o planilha\": explica e leva à importação de planilha", async () => {
    const aoIrPara = vi.fn();
    const s = servicosFalsos(linha(null, { nome: "planilha", sistema: null, status: "a_conectar" }));
    montar(s, { ferramentaId: ID_FALSO, aoIrPara });
    await temFala("Oi, Almir! Você me contou que usa a planilha. Planilha não precisa desta conexão: os seus clientes entram pela importação de planilha.");
    expect(document.body.textContent).not.toContain("o planilha");
    await tocar("botoes-resposta-planilha");
    expect(aoIrPara).toHaveBeenCalledWith("/settings/importacao?secao=arquivo");
    expect(s.garantirLinha).not.toHaveBeenCalled();
  });
});

describe("ConversaConexao: Precisa de ajuda?", () => {
  it("está sempre no alto e explica o passo de novo", async () => {
    montar(servicosFalsos(linha({ ...NA_CONFERENCIA, passo: "chave", chaveGuardada: false })), { ferramentaId: ID_FALSO });
    await temFala("Bem-vindo de volta");
    await tocar("conexao-ajuda");
    const menu = screen.getByTestId("conexao-ajuda-menu");
    expect(within(menu).queryByTestId("conexao-ajuda-whatsapp")).toBeNull();
    await tocar("conexao-ajuda-explicar");
    await temFala("A chave de acesso é como uma senha feita só para a IA.");
    expect(screen.queryByTestId("conexao-ajuda-menu")).toBeNull();
    // C16: o foco volta ao "Precisa de ajuda?" quando o menu fecha.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("conexao-ajuda")));
    await tocar("conexao-ajuda");
    await tocar("conexao-ajuda-suporte");
    expect((await ultimo("cartao-mensagem-texto")).textContent).toContain("Sou cliente do Omie");
    await temFala("Onde mandar: Chat do suporte do Omie");
  });

  it("C16: escreveu com o cartão dos sistemas ainda esperando: o foco continua no campo", async () => {
    montar();
    await ultimo("cartao-sistemas");
    await escrever("não sei");
    await temFala("Sem problema. Abra o programa que você usa para lançar pedidos ou emitir notas.");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("conversa-campo").querySelector("input, textarea")));
  });

  it("com o número da equipe, o WhatsApp leva o sistema, o passo e o que deu errado", async () => {
    const s = servicosFalsos(linha(NA_CONFERENCIA));
    s.conferir.mockResolvedValueOnce({ ok: false, motivo: "demorou", area: "clientes" });
    montar(s, { ferramentaId: ID_FALSO, contato: { whatsapp: "55 11 99999-8888", horario: "de segunda a sexta, das 9h às 18h" } });
    await ultimo("cartao-erro");
    await tocar("cartao-erro-ajuda");
    const link = await ultimo("conexao-ajuda-whatsapp");
    // B3: o suporte do Flow CRM, para não confundir com a "Mensagem pronta para o suporte do Omie" logo abaixo.
    expect(link.textContent).toBe("Falar com o suporte do Flow CRM");
    expect(screen.getByTestId("conexao-ajuda-suporte")).toHaveTextContent("Mensagem pronta para o suporte do Omie");
    const href = decodeURIComponent(link.getAttribute("href") ?? "");
    expect(href).toContain("https://wa.me/5511999998888?text=");
    expect(href).toContain("o Omie");
    expect(href).toContain("Parei no passo 3 de 3 (Conferência).");
    expect(href).toContain("O que apareceu: O Omie está demorando para responder.");
    expect(screen.getByTestId("conexao-ajuda-menu")).toHaveTextContent("Atendimento de segunda a sexta, das 9h às 18h.");
  });
});
