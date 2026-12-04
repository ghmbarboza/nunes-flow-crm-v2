/**
 * O passo a passo de acesso dos sistemas do catálogo, por partes, como a
 * pessoa vê no cartão "Onde fica a chave do Omie" (ou "Como criar o aplicativo
 * no Bling"): uma parte por vez, com "Abrir o Omie", os valores para copiar, a
 * dica de "Não achei" e a parte que pede o campo. Os textos são os do doc
 * "Jornada com a assistente: diagnóstico e proposta" (seção "Proposta").
 *
 * Fica no front, à parte do catálogo de `supabase/functions/_shared/sistemas`:
 * o servidor não usa nada disto, e mudar aqui não pede publicar function. Os
 * passos foram reagrupados a partir do catálogo e ainda precisam ser
 * conferidos numa conta real (os prints entram em `imagem`, quando vierem).
 */
import type { PassoDoGuia } from "@/components/conversa";
import type { ChaveDaAnalise } from "./jornada";
import { artigo } from "./textos";

/** Uma parte do passo a passo. */
export interface ParteDoGuia extends PassoDoGuia {
  /** O que dizer quando ele toca em "Não achei" nesta parte. Sem ela, a fala genérica. */
  seNaoAchar?: string;
  /**
   * Uma segunda colagem na mesma parte (o Bling: o Client ID e depois o
   * Client Secret, os dois em "Informações do app"): o texto que a parte
   * passa a mostrar e o campo.
   */
  depois?: { texto: string; campo: { nome: string; rotulo: string } };
}

export interface GuiaDeAcesso {
  /** O id do catálogo ("omie"). */
  sistema: string;
  /** "Onde fica a chave do Omie" ou "Como criar o aplicativo no Bling". */
  titulo: string;
  partes: ParteDoGuia[];
  /**
   * A pergunta do custo, antes da primeira parte, só quando o próprio sistema
   * cobra pela conexão ("Antes de começar: … Quer seguir?").
   */
  custo?: string;
}

/** Os endereços de entrada, conferidos na web em 15/11/2026 (a fonte de cada um está ao lado). */
const ENTRADA = {
  // A ajuda do Omie ("Realizando o login no Omie") manda entrar por aqui.
  omie: "https://app.omie.com.br/login",
  // A Central de Ajuda da Olist ("Como acessar minha conta") manda entrar por aqui.
  tiny: "https://erp.tiny.com.br/login/",
  // A "Área do Integrador" não tem endereço público: fica no menu, depois de entrar. Este é o "Login" do site do Bling.
  bling: "https://www.bling.com.br/login",
} as const;

const CUSTO_OMIE = "Antes de começar: para liberar essa conexão, o próprio Omie cobra R$ 49,90 por mês. Quer seguir?";

/** A parte 3 do Bling sem o endereço do servidor no app: o link vem do suporte do Flow CRM. */
const SEM_LINK_DE_VOLTA =
  "ainda não tenho esse link. Toque em “Precisa de ajuda?”, lá no alto, e o suporte do Flow CRM te passa o link.";

function guiaDoOmie(): GuiaDeAcesso {
  return {
    sistema: "omie",
    titulo: "Onde fica a chave do Omie",
    custo: CUSTO_OMIE,
    partes: [
      {
        texto: "Entre no Omie com o usuário de administrador. Só ele vê a chave.",
        abrir: { rotulo: "Abrir o Omie", url: ENTRADA.omie },
        // Da ajuda do Omie: dá para entrar com e-mail e senha, com o Google ou com a Apple.
        seNaoAchar: "Dá para entrar com o e-mail e a senha, com a conta do Google ou com a da Apple.",
      },
      {
        texto: "Em “Meus Aplicativos”, toque na engrenagem do cartão da sua empresa. Depois, toque em “Resumo do App”.",
        seNaoAchar: "Se “Meus Aplicativos” não aparece, o seu usuário não é o administrador. Quem criou a conta do Omie consegue ver.",
      },
      {
        texto: "No fim da página, em “Chave de Integração (API)”, está a chave de acesso. Copie a “App Key”, a primeira parte, e cole aqui embaixo.",
        campo: { nome: "app_key", rotulo: "App Key" },
        // Sem dica própria: o outro caminho ("Developer") não foi conferido na ajuda do Omie; vale a fala de pedir ajuda.
      },
      {
        texto: "Toque em “exibir”, copie a “App Secret”, a segunda parte, e cole aqui embaixo.",
        campo: { nome: "app_secret", rotulo: "App Secret" },
        // Do catálogo (onde_achar do campo).
        seNaoAchar: "A “App Secret”, a segunda parte da chave, fica logo abaixo da “App Key”, a primeira parte. Ela só aparece depois de tocar em “exibir”.",
      },
    ],
  };
}

function guiaDoTiny(): GuiaDeAcesso {
  return {
    sistema: "tiny",
    titulo: "Onde fica a chave do Tiny",
    partes: [
      {
        texto: "Entre no Tiny com um usuário de administrador.",
        abrir: { rotulo: "Abrir o Tiny", url: ENTRADA.tiny },
      },
      {
        texto:
          "Toque em “Menu”, em “Início” e em “Extensões da Olist”. Em “Vendas”, ache “Token API”, a extensão que cria a chave de acesso, e toque em “Instalar”. Confirme.",
        seNaoAchar: "Se “Token API”, a extensão da chave de acesso, não aparece, o seu plano do Tiny pode ser o Começar, que não tem essa conexão.",
      },
      {
        texto: "Toque em “Menu” de novo e em “Configurações”. Abra a aba “E-commerce” e toque em “Token API”.",
        // Do catálogo: a tela só existe depois de instalar a extensão (parte 2).
        seNaoAchar: "A tela “Token API”, a da chave de acesso, só aparece depois que a extensão foi instalada, na parte anterior.",
      },
      {
        texto: "Copie o que está no campo “Token”, que é a chave de acesso, e cole aqui embaixo.",
        campo: { nome: "token", rotulo: "Token" },
      },
    ],
  };
}

function guiaDoBling(linkDeVolta: string | null): GuiaDeAcesso {
  // O nome e o link vão no "Copiar" de cada um: o texto só diz o que fazer com eles.
  const copiar = [{ rotulo: "Nome", valor: "Flow CRM" }];
  if (linkDeVolta) copiar.push({ rotulo: "Link de redirecionamento", valor: linkDeVolta });
  const preencha = linkDeVolta
    ? "Preencha assim. Nome: Flow CRM. Link de redirecionamento, o endereço para onde o Bling volta depois da autorização: o link abaixo. Categoria e descrição: as que você quiser."
    : `Preencha assim. Nome: Flow CRM. Link de redirecionamento, o endereço para onde o Bling volta depois da autorização: ${SEM_LINK_DE_VOLTA} Categoria e descrição: as que você quiser.`;
  return {
    sistema: "bling",
    titulo: "Como criar o aplicativo no Bling",
    partes: [
      {
        texto: "Abra a “Área do Integrador” do Bling e entre com o usuário de administrador.",
        abrir: { rotulo: "Abrir o Bling", url: ENTRADA.bling },
        seNaoAchar:
          "Se a “Área do Integrador” não aparece, o seu usuário pode não ser o administrador, ou o seu plano do Bling pode não ter a conexão com outros programas (a “API”).",
      },
      {
        texto: "Toque em “Criar aplicativo” e escolha “privado”.",
        // Da documentação do Bling ("Aplicativos"): criar aplicativo pede essa permissão do usuário.
        seNaoAchar:
          "Se “Criar aplicativo” não aparece, o seu usuário precisa da permissão “Cadastro de aplicativos”. O administrador libera em Preferências › Sistema › Usuários.",
      },
      { texto: preencha, copiar },
      {
        texto: "Em “Lista de escopos”, que são as permissões do aplicativo, marque Contatos, Produtos e Estoque. Depois, salve.",
        // Da documentação do Bling: "Salvar" só liga depois de ao menos um escopo.
        seNaoAchar: "Se “Salvar” não funciona, falta marcar as permissões: toque em “Adicionar”, marque Contatos, Produtos e Estoque e confirme.",
      },
      {
        texto: "Abra “Informações do app”. Copie o “Client ID”, o nome do aplicativo para o Bling, e cole aqui embaixo.",
        campo: { nome: "client_id", rotulo: "Client ID" },
        depois: { texto: "Agora o “Client Secret”, a senha do aplicativo.", campo: { nome: "client_secret", rotulo: "Client Secret" } },
        // Da documentação do Bling: a aba aparece depois de salvar o aplicativo.
        seNaoAchar: "“Informações do app” aparece depois que o aplicativo é salvo. Se não aparece, volte à parte anterior e salve.",
      },
    ],
  };
}

/**
 * O passo a passo de um sistema do catálogo, ou null (fora do catálogo, a
 * conversa usa os passos que a leitura do manual trouxe). `linkDeVolta`: o
 * endereço que o Bling pede no aplicativo (sem ele, a parte diz como pedir).
 */
export function guiaDeAcesso(id: string | null | undefined, extras: { linkDeVolta?: string | null } = {}): GuiaDeAcesso | null {
  if (id === "omie") return guiaDoOmie();
  if (id === "tiny") return guiaDoTiny();
  if (id === "bling") return guiaDoBling(extras.linkDeVolta?.trim() || null);
  return null;
}

/**
 * As 3 partes de quando o manual não trouxe os passos. `primeira`: a chave tem
 * mais de uma parte, e a última pede a primeira pelo nome ("Copie a “App Key”,
 * a primeira parte da chave…"); as outras a conversa pede depois.
 */
function partesGenericas(nome: string, primeira: string | null): string[] {
  const copie = primeira
    ? `Copie ${artigo(primeira)} “${primeira}”, a primeira parte da chave, e cole aqui embaixo.`
    : "Copie a chave inteira e cole aqui embaixo.";
  return [
    `Entre no ${nome} com um usuário de administrador.`,
    "Procure em “Configurações”, ou no seu nome no alto da tela, por “API”, “Token” ou “Integrações”. É assim que muitos sistemas chamam a chave de acesso.",
    `Se ele pedir, crie uma chave nova. ${copie}`,
  ];
}

/**
 * O passo a passo de um sistema fora do catálogo: os passos que a leitura do
 * manual trouxe (`chave.passos`) ou, sem eles, as 3 partes genéricas da
 * proposta. A última parte pede o primeiro campo (`chave.campos[0]`, ou a
 * chave inteira: `{ nome: "_", rotulo: "chave" }`); os outros campos a
 * conversa pede depois, um por vez. `titulo`: "Onde fica a chave do {nome}".
 */
export function guiaDoManual(nome: string, chave: ChaveDaAnalise | null | undefined): GuiaDeAcesso {
  const sistema = nome.trim() || "sistema";
  const lidos = (chave?.passos ?? []).map((p) => p.trim()).filter(Boolean);
  const primeiro = chave?.campos?.[0];
  const variasPartes = (chave?.campos?.length ?? 0) > 1 && !!primeiro?.rotulo?.trim();
  const textos = lidos.length > 0 ? lidos : partesGenericas(sistema, variasPartes ? primeiro!.rotulo.trim() : null);
  const campo = primeiro ? { nome: primeiro.nome, rotulo: primeiro.rotulo } : { nome: "_", rotulo: "chave" };
  // A dica de "Não achei" da última parte é onde o manual diz que o campo fica.
  const onde = primeiro?.onde_achar?.trim();
  const partes: ParteDoGuia[] = textos.map((texto) => ({ texto }));
  const ultima = partes[partes.length - 1];
  ultima.campo = campo;
  if (onde) ultima.seNaoAchar = onde;
  return { sistema: "", titulo: `Onde fica a chave do ${sistema}`, partes };
}

/** Quanto tempo leva, em minutos: Omie e Tiny 5, Bling 15, fora do catálogo 10 (a conferir na conta real). */
export function minutosDoSistema(id: string | null | undefined): number {
  if (id === "bling") return 15;
  if (id === "omie" || id === "tiny") return 5;
  return 10;
}
