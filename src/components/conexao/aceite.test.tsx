import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConversaConexao } from "./ConversaConexao";
import { analiseFalsa, ID_FALSO, servicosFalsos } from "./servicos.falso";
import { guiaDeAcesso, guiaDoManual } from "./guiasDeAcesso";
import { erroPorMotivo, TEXTOS } from "./textos";
import type { LinhaConexao } from "./servicos";
import type { EstadoJornada } from "./jornada";

/**
 * Os testes de aceite da jornada nova (tarefa C5). Cada caminho roda inteiro,
 * uma vez, com um gravador que guarda tudo o que a tela mostrou no caminho
 * (as falas, os cartões, as linhas do campo). Os aceites leem o que ficou
 * gravado: uma pergunta por fala, termo técnico só entre aspas e com a
 * tradução, a Camila em até 5 ações, a chave nunca às claras e sem travessão.
 */

vi.mock("pdfjs-dist", () => ({ GlobalWorkerOptions: {}, getDocument: () => ({ promise: Promise.resolve({ numPages: 0, getPage: async () => ({}) }) }) }));

const AGORA = () => new Date("2026-11-06T15:00:00Z");

beforeEach(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://projeto-teste.supabase.co");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

// ---------------------------------------------------------------------------
// O gravador: tudo o que a tela mostrou, do começo ao fim do caminho.
// ---------------------------------------------------------------------------

/** Ficam de fora dos termos técnicos: o "Ver detalhes" dos erros e a mensagem pronta para o suporte. */
const FORA_DOS_TERMOS = ['[data-testid="cartao-erro-detalhe"]', '[data-testid="cartao-mensagem-texto"]'];

interface Registro {
  /** O texto de cada balão de fala da assistente (sem repetir). */
  falas: string[];
  /** Cada cartão da assistente, como apareceu em algum momento: o texto todo e o texto sem o que fica fora dos termos. */
  cartoes: { testid: string; todo: string; termos: string }[];
  /** As linhas do campo: o placeholder, a "ajuda" e o "Ver detalhes" do campo. */
  campo: string[];
  /** O texto inteiro da tela e os atributos que se leem (placeholder, aria-label, title, alt), fora o valor que está sendo digitado. */
  tela: string[];
  /** As ações dela: cada mensagem escrita e cada toque. */
  acoes: number;
}

/** O texto de um elemento, sem o que casa com `fora`. */
function textoSem(el: Element, fora: string[]): string {
  const andar = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let saida = "";
  for (let n = andar.nextNode(); n; n = andar.nextNode()) {
    const pai = n.parentElement;
    if (pai && fora.some((f) => { const c = pai.closest(f); return c !== null && el.contains(c); })) continue;
    saida += n.textContent ?? "";
  }
  return saida;
}

function gravador() {
  const falas = new Set<string>();
  const cartoes = new Map<string, { testid: string; todo: string; termos: string }>();
  const campo = new Set<string>();
  const tela = new Set<string>();
  const registro: Registro = { falas: [], cartoes: [], campo: [], tela: [], acoes: 0 };

  const colher = () => {
    for (const f of document.querySelectorAll('[data-testid="conversa-fala"]')) falas.add(f.textContent ?? "");
    for (const c of document.querySelectorAll('[data-de="plataforma"][data-testid^="conversa-conteudo-"]')) {
      const todo = textoSem(c, []);
      const termos = textoSem(c, FORA_DOS_TERMOS);
      cartoes.set(todo, { testid: c.getAttribute("data-testid") ?? "", todo, termos });
    }
    const caixa = document.querySelector('[data-testid="conversa-campo"]');
    const entrada = caixa?.querySelector("input, textarea");
    const ph = entrada?.getAttribute("placeholder");
    if (ph) campo.add(ph);
    for (const id of ["conversa-campo-ajuda", "conversa-campo-detalhe"]) {
      const el = document.querySelector(`[data-testid="${id}"]`);
      if (el?.textContent) campo.add(el.textContent);
    }
    // O valor que a pessoa está digitando não conta: só o que a tela mostra.
    tela.add(textoSem(document.body, ["textarea"]));
    for (const el of document.body.querySelectorAll("[placeholder], [aria-label], [title], [alt]")) {
      for (const a of ["placeholder", "aria-label", "title", "alt"]) {
        const v = el.getAttribute(a);
        if (v) tela.add(v);
      }
    }
  };

  const olho = new MutationObserver(colher);
  olho.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });

  return {
    registro,
    desligar: () => olho.disconnect(),
    parar() {
      colher();
      olho.disconnect();
      registro.falas = [...falas];
      registro.cartoes = [...cartoes.values()];
      registro.campo = [...campo];
      registro.tela = [...tela];
      return registro;
    },
  };
}

// ---------------------------------------------------------------------------
// Como dirigir a conversa (os mesmos de jornadaNova.test.tsx), contando as ações.
// ---------------------------------------------------------------------------

let atual: Registro | null = null;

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
const temFala = (trecho: string) => waitFor(() => expect(falas().some((f) => f.includes(trecho))).toBe(true));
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
  if (atual) atual.acoes++;
  await act(async () => { fireEvent.click(vivos[vivos.length - 1]); });
};
const escrever = async (texto: string) => {
  await waitFor(() => expect(screen.getByTestId("conversa-campo").querySelector("input:not(:disabled), textarea:not(:disabled)")).not.toBeNull());
  const c = screen.getByTestId("conversa-campo").querySelector("input, textarea") as HTMLInputElement;
  if (atual) atual.acoes++;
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

// As chaves dos testes: cada uma é procurada na tela e nas chamadas dos serviços.
const APP_KEY = "1234567890123";
const APP_SECRET = "abcdef0123456789abcdef0123456789";
const TOKEN_TINY = "tok-tiny-c5-7a1b9c";
const TOKEN_RECUSADO_1 = "tok-recusado-c5-111aaa";
const TOKEN_RECUSADO_2 = "tok-recusado-c5-222bbb";
const TOKEN_TERCEIRO = "tok-certo-c5-333ccc";
const CLIENT_ID = "client-id-c5-123456";
const CLIENT_SECRET = "client-secret-c5-abcdef";
const CHAVE_CAMILA = "ng_live_9f8e7d6c5b4a3f2e1d0c";
const CHAVE_NA_BUSCA = "ng_live_c5b0b0b0a1a1a1a1a1";

type Servicos = ReturnType<typeof servicosFalsos>;

interface Caminho {
  registro: Registro;
  s: Servicos;
  /** As chaves coladas neste caminho. */
  chaves: string[];
}

/** Roda um caminho inteiro com o gravador ligado. */
async function percorrer(chaves: string[], dirigir: () => Promise<Servicos>): Promise<Caminho> {
  const g = gravador();
  atual = g.registro;
  try {
    const s = await dirigir();
    return { registro: g.parar(), s, chaves };
  } finally {
    g.desligar();
    atual = null;
  }
}

// ---------------------------------------------------------------------------
// Os caminhos.
// ---------------------------------------------------------------------------

const CAMINHOS: Record<string, () => Promise<Caminho>> = {
  "Almir no Omie, com o passo a passo": () => percorrer([APP_KEY, APP_SECRET], async () => {
    const { s, onTerminar } = montar(servicosFalsos(doOnboarding("Omie", "omie")), { ferramentaId: ID_FALSO });
    await temFala("Você já tem a chave de acesso do Omie?");
    await tocar("botoes-resposta-ajuda");
    await temFala("Antes de começar: para liberar essa conexão, o próprio Omie cobra R$ 49,90 por mês. Quer seguir?");
    await tocar("botoes-resposta-seguir");
    expect(await parte()).toBe("Parte 1 de 4");
    await tocar("cartao-guia-abrir");
    await waitFor(async () => expect(await parte()).toBe("Parte 2 de 4"));
    await tocar("cartao-guia-pronto");
    await waitFor(async () => expect(await parte()).toBe("Parte 3 de 4"));
    await escrever(APP_KEY);
    await waitFor(async () => expect(await parte()).toBe("Parte 4 de 4"));
    await escrever(APP_SECRET);
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalled());
    await temFala("Quer que a IA também cadastre no Omie os clientes novos que chegam pelo WhatsApp?");
    await tocar("botoes-resposta-sim");
    await temFala("Pronto! O Omie está conectado.");
    await tocar("botoes-resposta-sair");
    await waitFor(() => expect(onTerminar).toHaveBeenCalled());
    return s;
  }),

  "Almir no Tiny, com \"Já tenho\"": () => percorrer([TOKEN_TINY], async () => {
    const { s, onTerminar } = montar(servicosFalsos(doOnboarding("Tiny", "tiny")), { ferramentaId: ID_FALSO });
    await temFala("Você já tem a chave de acesso do Tiny?");
    await tocar("botoes-resposta-ja_tenho");
    await temFala("Cole a chave aqui embaixo.");
    await escrever(TOKEN_TINY);
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalled());
    await temFala("Deu certo, Almir!");
    await temFala("Quer que a IA também lance no Tiny as vendas que você fechar no Flow CRM?");
    await tocar("botoes-resposta-sim");
    await temFala("Pronto! O Tiny está conectado.");
    await tocar("botoes-resposta-sair");
    await waitFor(() => expect(onTerminar).toHaveBeenCalled());
    return s;
  }),

  "Almir no Bling, por partes até \"Entrar com o Bling\"": () => percorrer([CLIENT_ID, CLIENT_SECRET], async () => {
    const { s } = montar(servicosFalsos(doOnboarding("Bling", "bling")), { ferramentaId: ID_FALSO });
    await temFala("O Bling pede um passo a mais");
    expect(await parte()).toBe("Parte 1 de 5");
    await tocar("cartao-guia-abrir");
    await waitFor(async () => expect(await parte()).toBe("Parte 2 de 5"));
    await tocar("cartao-guia-pronto");
    await waitFor(async () => expect(await parte()).toBe("Parte 3 de 5"));
    await tocar("cartao-guia-pronto");
    await waitFor(async () => expect(await parte()).toBe("Parte 4 de 5"));
    await tocar("cartao-guia-pronto");
    await waitFor(async () => expect(await parte()).toBe("Parte 5 de 5"));
    await escrever(CLIENT_ID);
    await temFala("Agora o “Client Secret”, a senha do aplicativo.");
    await escrever(CLIENT_SECRET);
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalled());
    await temFala("Agora é só autorizar.");
    await tocar("botoes-resposta-autorizar");
    await waitFor(() => expect(s.irPara).toHaveBeenCalled());
    return s;
  }),

  "Camila fora do catálogo, com o nome, o link e a chave numa mensagem": () => percorrer([CHAVE_CAMILA], async () => {
    const s = servicosFalsos();
    s.procurarManual.mockResolvedValue({ ok: true, encontrado: true, documentos: [{ nome: "API Nuvem Gestão", texto: "manual", url: "https://docs.nuvemgestao.com.br/api" }] });
    const { onTerminar } = montar(s, { nome: "Camila" });
    await temFala("Oi, Camila! Qual sistema você quer conectar?");
    await escrever(`Nuvem Gestão, o manual é https://docs.nuvemgestao.com.br/api e a chave é ${CHAVE_CAMILA}`);
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalled());
    await temFala("Deu certo, Camila!");
    await temFala("Quer que a IA também lance no Nuvem Gestão as vendas que você fechar no Flow CRM?");
    await tocar("botoes-resposta-nao");
    await temFala("Pronto! O Nuvem Gestão está conectado.");
    await tocar("botoes-resposta-sair");
    await waitFor(() => expect(onTerminar).toHaveBeenCalled());
    return s;
  }),

  "o manual que não foi achado, com a mensagem ao suporte": () => percorrer([], async () => {
    const s = servicosFalsos();
    const { onTerminar } = montar(s);
    await temFala("Qual sistema você quer conectar?");
    await escrever("Sankhya");
    await temFala("Não achei o manual do Sankhya na internet.");
    await temFala("Quando responderem, cole aqui o que mandarem, ou envie o arquivo.");
    expect(await ultimo("cartao-mensagem")).toBeInTheDocument();
    await tocar("botoes-resposta-fazer_depois");
    await temFala("Combinado. Eu guardo onde paramos.");
    await tocar("botoes-resposta-sair");
    await waitFor(() => expect(onTerminar).toHaveBeenCalled());
    return s;
  }),

  "a chave recusada duas vezes": () => percorrer([TOKEN_RECUSADO_1, TOKEN_RECUSADO_2, TOKEN_TERCEIRO], async () => {
    const s = servicosFalsos(doOnboarding("Tiny", "tiny"));
    // O primeiro erro traz a chave na resposta e no endereço: o "Ver detalhes" não pode mostrá-la.
    s.conferir
      .mockResolvedValueOnce({
        ok: false, motivo: "chave_recusada",
        trace: [{ id: "c", metodo: "GET", url: `https://api.tiny.com.br/api2/contatos.pesquisa.php?token=${TOKEN_RECUSADO_1}`, status: 401, resposta: `token ${TOKEN_RECUSADO_1} invalido` }],
      })
      .mockResolvedValueOnce({ ok: false, motivo: "chave_recusada" });
    const { onTerminar } = montar(s, { ferramentaId: ID_FALSO });
    await tocar("botoes-resposta-ja_tenho");
    await escrever(TOKEN_RECUSADO_1);
    await waitFor(() => expect(screen.getAllByTestId("cartao-erro").length).toBe(1));
    await tocar("cartao-erro-detalhes");
    await escrever(TOKEN_RECUSADO_2);
    await temFala("Ainda não deu. Vamos achar a chave juntos, uma parte de cada vez?");
    await tocar("botoes-resposta-como");
    expect(await parte()).toBe("Parte 1 de 4");
    // Quem já sabe cola na primeira parte: a terceira chave dá certo.
    await escrever(TOKEN_TERCEIRO);
    await temFala("Deu certo, Almir!");
    await temFala("Quer que a IA também lance no Tiny as vendas que você fechar no Flow CRM?");
    await tocar("botoes-resposta-nao");
    await temFala("Pronto! O Tiny está conectado.");
    await tocar("botoes-resposta-sair");
    await waitFor(() => expect(onTerminar).toHaveBeenCalled());
    return s;
  }),

  "a retomada no meio do passo a passo": () => percorrer([APP_KEY, APP_SECRET], async () => {
    const meio = linha({
      passo: "chave", sistema: { id: "omie", nome: "Omie" }, manual: { fonte: "catalogo", documentos: [] },
      analise: { ganhos: analiseFalsa("Omie").ganhos, chave: analiseFalsa("Omie").chave }, receita: { versao: 1 }, preparada: true,
      escolha: { ver: ["clientes"], fazer: [] }, parte: 2,
    });
    const { s, onTerminar } = montar(servicosFalsos(meio), { ferramentaId: ID_FALSO });
    await temFala("Bem-vindo de volta, Almir. Paramos no acesso do Omie, na parte 3 de 4.");
    expect(await parte()).toBe("Parte 3 de 4");
    await escrever(APP_KEY);
    await temFala("Agora a “App Secret”, a segunda parte da chave.");
    await escrever(APP_SECRET);
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalled());
    await temFala("Deu certo, Almir!");
    await temFala("Quer que a IA também cadastre no Omie os clientes novos que chegam pelo WhatsApp?");
    await tocar("botoes-resposta-nao");
    await temFala("Pronto! O Omie está conectado.");
    await tocar("botoes-resposta-sair");
    await waitFor(() => expect(onTerminar).toHaveBeenCalled());
    return s;
  }),

  "a conexão já ligada: o menu e \"Mudar o que a IA faz\"": () => percorrer([], async () => {
    const ligada = linha(
      { passo: "fim", sistema: { id: "tiny", nome: "Tiny" }, analise: { ganhos: analiseFalsa("Tiny").ganhos, chave: analiseFalsa("Tiny").chave }, ativada: true },
      { nome: "Tiny", sistema: "tiny", status: "conectada", segredo: "conexao_abcdef12", liberacoes: { ver: ["clientes", "produtos"], fazer: [] } },
    );
    const s = servicosFalsos(ligada);
    const { onTerminar } = montar(s, { ferramentaId: ID_FALSO });
    await temFala("O Tiny já está conectado. O que você quer fazer?");
    await tocar("botoes-resposta-mudar");
    await temFala("O que a IA pode fazer no Tiny?");
    const cartao = await ultimo("cartao-ganhos");
    expect(within(cartao).queryByTestId("cartao-ganhos-caixa-lancar_venda")).not.toBeNull();
    await tocar("cartao-ganhos-caixa-lancar_venda");
    await tocar("cartao-ganhos-confirmar");
    await waitFor(() => expect(s.ativar).toHaveBeenCalled());
    await temFala("Pronto. A partir de agora:");
    await tocar("botoes-resposta-sair");
    await waitFor(() => expect(onTerminar).toHaveBeenCalled());
    return s;
  }),

  "a chave colada no meio da busca do manual": () => percorrer([CHAVE_NA_BUSCA], async () => {
    const s = servicosFalsos();
    let achou: (v: Awaited<ReturnType<Servicos["procurarManual"]>>) => void = () => {};
    s.procurarManual.mockImplementation(() => new Promise((r) => { achou = r; }));
    const { onTerminar } = montar(s, { nome: "Camila" });
    await temFala("Qual sistema você quer conectar?");
    await escrever("Nuvem Gestão");
    await temFala("Ainda não conheço o Nuvem Gestão.");
    await waitFor(() => expect(s.procurarManual).toHaveBeenCalled());
    // Enquanto ela procura, o campo fica aberto: a chave colada vale.
    await escrever(CHAVE_NA_BUSCA);
    await act(async () => { achou({ ok: true, encontrado: true, documentos: [{ nome: "API Nuvem Gestão", texto: "manual", url: "https://docs.nuvemgestao.com.br/api" }] }); });
    await waitFor(() => expect(s.guardarChave).toHaveBeenCalled());
    await temFala("Deu certo, Camila!");
    await tocar("botoes-resposta-nao");
    await temFala("Pronto! O Nuvem Gestão está conectado.");
    await tocar("botoes-resposta-sair");
    await waitFor(() => expect(onTerminar).toHaveBeenCalled());
    return s;
  }),
};


// Cada caminho roda uma vez só; os aceites leem o que ficou gravado.
const feitos = new Map<string, Promise<Caminho>>();
const caminho = (nome: string) => {
  let p = feitos.get(nome);
  if (!p) { p = CAMINHOS[nome](); feitos.set(nome, p); }
  return p;
};
const NOMES = Object.keys(CAMINHOS);
const BLING = "Almir no Bling, por partes até \"Entrar com o Bling\"";
const CAMILA = "Camila fora do catálogo, com o nome, o link e a chave numa mensagem";

// Primeiro, cada caminho tem de rodar até o fim. Se um quebrar, um `it.fails` lá
// embaixo passaria sem querer: este teste é o que avisa.
describe("os caminhos rodam inteiros", () => {
  it.each(NOMES)("%s", async (nome) => {
    const c = await caminho(nome);
    expect(c.registro.falas.length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// Aceite 1: uma pergunta por fala.
// ---------------------------------------------------------------------------

describe("aceite 1: nenhuma fala da assistente tem mais de uma pergunta", () => {
  it.each(NOMES)("%s", async (nome) => {
    const { registro } = await caminho(nome);
    const comMaisDeUma = registro.falas.filter((f) => (f.match(/\?/g) ?? []).length > 1);
    expect(comMaisDeUma).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Aceite 2: termo técnico só entre aspas, e com a tradução ao lado.
// ---------------------------------------------------------------------------

interface Termo { nome: string; acha: RegExp; traducao: RegExp }

const TERMOS: Termo[] = [
  { nome: "API", acha: /\bAPI\b/, traducao: /conexão com outros programas|chave de acesso/ },
  { nome: "token", acha: /\btokens?\b/i, traducao: /chave de acesso/ },
  { nome: "App Key", acha: /\bApp Key\b/i, traducao: /primeira parte/ },
  { nome: "App Secret", acha: /\bApp Secret\b/i, traducao: /segunda parte/ },
  { nome: "Client ID", acha: /\bClient ID\b/i, traducao: /nome do aplicativo/ },
  { nome: "Client Secret", acha: /\bClient Secret\b/i, traducao: /senha do aplicativo/ },
  { nome: "escopos", acha: /\bescopos?\b/i, traducao: /permissões/ },
  { nome: "webhook", acha: /\bwebhooks?\b/i, traducao: /aviso/ },
  { nome: "endpoint", acha: /\bendpoints?\b/i, traducao: /endereço/ },
  { nome: "JSON", acha: /\bJSON\b/i, traducao: /formato/ },
  { nome: "OAuth", acha: /\bOAuth\b/i, traducao: /autoriza/ },
];
/** "aplicativo" só conta no sentido do Bling (o "Meus Aplicativos" do Omie é o nome da tela). */
const APLICATIVO: Termo = { nome: "aplicativo", acha: /\baplicativos?\b/i, traducao: /autorização|permissões/ };

const ENTRE_ASPAS = /“[^”]*”|"[^"]*"/g;
// Endereço não é termo: "conexao-oauth" no link de volta do Bling, "api.tiny.com.br".
const ENDERECO = /https?:\/\/\S+|\b[\w-]+(?:\.[\w-]+)+(?:\/\S*)?/g;

/** Cada termo fora das aspas, e cada termo entre aspas sem a tradução no mesmo texto (a fala ou o cartão). */
function foraDaRegra(textos: string[], termos: Termo[]): string[] {
  const achados: string[] = [];
  for (const t of textos) {
    const fora = t.replace(ENDERECO, " ").replace(ENTRE_ASPAS, " ");
    for (const termo of termos) {
      if (termo.acha.test(fora)) achados.push(`fora das aspas: ${termo.nome} em "${t}"`);
    }
    for (const aspas of t.match(ENTRE_ASPAS) ?? []) {
      for (const termo of termos) {
        if (termo.acha.test(aspas) && !termo.traducao.test(t)) achados.push(`sem tradução: ${termo.nome} em "${t}"`);
      }
    }
  }
  return [...new Set(achados)];
}

const textosDosTermos = (r: Registro) => [...r.falas, ...r.cartoes.map((c) => c.termos)];

describe("aceite 2: termo técnico só entre aspas e com a tradução ao lado", () => {
  it.each(NOMES.filter((n) => n !== BLING))("%s", async (nome) => {
    const { registro } = await caminho(nome);
    expect(foraDaRegra(textosDosTermos(registro), TERMOS)).toEqual([]);
  });

  it(`${BLING}, sem contar "aplicativo"`, async () => {
    const { registro } = await caminho(BLING);
    expect(foraDaRegra(textosDosTermos(registro), TERMOS)).toEqual([]);
  });

  // "aplicativo" é palavra do dia a dia: vale a regra na primeira vez (a fala que
  // apresenta o “aplicativo” do Bling, entre aspas e com a tradução); depois, ele já foi explicado.
  it(`${BLING}, "aplicativo": a primeira vez entre aspas e com a tradução`, async () => {
    const { registro } = await caminho(BLING);
    const primeira = textosDosTermos(registro).find((t) => APLICATIVO.acha.test(t));
    expect(primeira).toBeDefined();
    expect(foraDaRegra([primeira!], [APLICATIVO])).toEqual([]);
  });

  // O texto das partes e as dicas do "Não achei" (que viram fala), mesmo as que os caminhos não abrem.
  const textosDoGuia = (g: NonNullable<ReturnType<typeof guiaDeAcesso>>) => [
    [g.titulo, ...g.partes.flatMap((p) => [p.texto, p.depois?.texto ?? ""])].join(" "),
    ...g.partes.map((p) => p.seNaoAchar ?? ""),
    g.custo ?? "",
  ].filter(Boolean);

  it("o passo a passo de fora do catálogo (as 3 partes genéricas)", () => {
    expect(foraDaRegra(textosDoGuia(guiaDoManual("Nuvem Gestão", null)), TERMOS)).toEqual([]);
  });

  it("o passo a passo do Omie", () => {
    expect(foraDaRegra(textosDoGuia(guiaDeAcesso("omie")!), TERMOS)).toEqual([]);
  });

  it("o passo a passo do Tiny", () => {
    expect(foraDaRegra(textosDoGuia(guiaDeAcesso("tiny")!), TERMOS)).toEqual([]);
  });

  // Item 13 da correção: as falas do Bling que os caminhos não abrem (aplicativo recusado, sumido do cofre, "Colar de novo").
  it("as falas antigas do Bling: “Client ID” e “Client Secret” entre aspas e com a tradução", () => {
    const textos = [
      TEXTOS.ondeFicaOAplicativo("Bling"),
      TEXTOS.seDeuErroLa("Bling"),
      TEXTOS.coleOClientId("Bling"),
      TEXTOS.coleOClientSecret,
      erroPorMotivo("sem_aplicativo", "Bling").mensagem,
      erroPorMotivo("credenciais_recusadas", "Bling").mensagem,
    ];
    expect(foraDaRegra(textos, TERMOS)).toEqual([]);
    expect(erroPorMotivo("credenciais_recusadas", "Bling").mensagem).toContain("o link de volta, o “Link de redirecionamento”");
  });

  // O cartão do Bling vem depois da fala que explica o “aplicativo”: lá, "aplicativo" já foi explicado.
  it("o passo a passo do Bling", () => {
    const g = guiaDeAcesso("bling", { linkDeVolta: "https://projeto-teste.supabase.co/functions/v1/conexao-oauth" })!;
    expect(foraDaRegra(textosDoGuia(g), TERMOS)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Aceite 3: a Camila termina em até 5 ações.
// ---------------------------------------------------------------------------

describe("aceite 3: Camila fora do catálogo em até 5 ações", () => {
  it("o nome, o link e a chave numa mensagem: 3 ações até o \"Voltar para a plataforma\"", async () => {
    const { registro } = await caminho(CAMILA);
    // A mensagem com tudo, o "Agora não" da pergunta do que a IA faz e o "Voltar para a plataforma".
    expect(registro.acoes).toBe(3);
    expect(registro.acoes).toBeLessThanOrEqual(5);
  });
});

// ---------------------------------------------------------------------------
// Aceite 4: a chave nunca aparece em claro e nunca vira nome.
// ---------------------------------------------------------------------------

describe("aceite 4: a chave nunca aparece e só vai para o cofre", () => {
  const comChave = NOMES.filter((n) => n !== "o manual que não foi achado, com a mensagem ao suporte" && !n.startsWith("a conexão já ligada"));

  it.each(comChave)("%s: nada na tela", async (nome) => {
    const { registro, chaves } = await caminho(nome);
    expect(chaves.length).toBeGreaterThan(0);
    const tudo = [...registro.tela, ...registro.campo, ...registro.falas, ...registro.cartoes.map((c) => c.todo)];
    // O gravador viu a resposta dela, escondida: a busca abaixo não é vazia.
    expect(tudo.some((t) => t.includes("••••••••"))).toBe(true);
    for (const chave of chaves) expect(tudo.filter((t) => t.includes(chave))).toEqual([]);
  });

  it.each(comChave)("%s: só o guardarChave leva a chave", async (nome) => {
    const { s, chaves } = await caminho(nome);
    const { guardarChave, ...outros } = s;
    const resto = Object.entries(outros).map(([n, f]) => `${n}: ${JSON.stringify(f.mock.calls)}`).join("\n");
    const cofre = JSON.stringify(guardarChave.mock.calls);
    for (const chave of chaves) {
      expect(resto).not.toContain(chave);
      expect(cofre).toContain(chave);
    }
  });

  it("o nome do sistema da Camila é o nome, não a chave", async () => {
    const { s } = await caminho(CAMILA);
    expect(s.garantirLinha).toHaveBeenCalledWith(expect.objectContaining({ nome: "Nuvem Gestão" }));
    expect(s.guardarChave).toHaveBeenCalledWith(expect.objectContaining({ valor: CHAVE_CAMILA }));
  });

  it("a chave colada no meio da busca vai inteira para o cofre", async () => {
    const { s } = await caminho("a chave colada no meio da busca do manual");
    expect(s.guardarChave).toHaveBeenCalledWith(expect.objectContaining({ valor: CHAVE_NA_BUSCA }));
  });

  it("o \"Ver detalhes\" do erro aparece, sem a chave", async () => {
    const { registro } = await caminho("a chave recusada duas vezes");
    const detalhes = registro.cartoes.filter((c) => c.todo.includes("O sistema respondeu 401"));
    expect(detalhes.length).toBeGreaterThan(0);
    for (const d of detalhes) expect(d.todo).not.toContain(TOKEN_RECUSADO_1);
  });
});

// ---------------------------------------------------------------------------
// Aceite 5: sem travessão.
// ---------------------------------------------------------------------------

describe("aceite 5: sem travessão nas falas, nos cartões e no campo", () => {
  it.each(NOMES)("%s", async (nome) => {
    const { registro } = await caminho(nome);
    const tudo = [...registro.falas, ...registro.cartoes.map((c) => c.todo), ...registro.campo];
    expect(tudo.filter((t) => /[—–]/.test(t))).toEqual([]);
  });
});
