/**
 * O conteúdo rico da conversa de conectar o sistema da empresa: o que a
 * assistente mostra além de texto, num balão dela. Diferente do onboarding
 * (setup/conversa/dialogo.ts, onde nada é clicável), aqui os cartões são
 * tocáveis: escolher o sistema, copiar a mensagem, enviar o arquivo, liberar o
 * que a IA ganha, responder com um botão. Escrever no campo continua valendo.
 *
 * Só apresentação: quem monta a conversa (components/conexao/) traduz o que vem
 * do servidor (`integration-studio`, `conexao`) para estes tipos e decide o que
 * cada toque faz. Os textos aqui já são os que o Almir lê: pt-BR, sem termo
 * técnico, sem travessão.
 */

/** Um sistema do catálogo (Bling, Omie, Tiny). Sem logo de marca: o cartão mostra o nome e a inicial. */
export interface OpcaoSistema {
  /** Chave do catálogo ("bling"). */
  id: string;
  nome: string;
}

/** O valor que `CartaoSistemas` devolve quando a pessoa toca em "Outro sistema". */
export const OUTRO_SISTEMA = "outro";

export interface PassoDoGuia {
  texto: string;
  /** Print do passo, quando a equipe mandar. Sem imagem, o passo é só texto. */
  imagem?: { src: string; alt: string };
  /**
   * Abre o sistema numa aba nova ("Abrir o Omie"). É um link de verdade (o
   * navegador não bloqueia), e tocar nele também conta como "Pronto".
   */
  abrir?: { rotulo: string; url: string };
  /** Valores prontos para copiar ("Nome: Flow CRM", o link de volta), cada um com o seu "Copiar". */
  copiar?: { rotulo: string; valor: string }[];
  /**
   * A parte pede para colar no campo da conversa (a chave, o Client ID): `nome`
   * é o do campo no cofre ("app_key", "client_id"), `rotulo` é como o sistema
   * chama ("App Key"). Ela não tem "Pronto": colar avança.
   */
  campo?: { nome: string; rotulo: string };
}

/** O que a pessoa tocou no cartão do passo a passo por partes. */
export type AcaoDoGuia = "pronto" | "nao_achei" | "abrir" | "video";

/** Uma área que a IA passa a ver (clientes, produtos). */
export interface AreaParaVer {
  /** Chave da área ("clientes"). */
  area: string;
  /** Como o Almir lê ("Seus clientes"). */
  rotulo: string;
  /** O que vem dessa área ("Nome, telefone, e-mail e cidade de cada cliente."). */
  dados: string;
  /** Um exemplo do que a IA faz com isso. */
  exemplo?: string;
  marcado: boolean;
}

/** Uma ação que a IA pode fazer no sistema dele (lançar a venda, cadastrar o cliente). */
export interface AcaoParaFazer {
  /** Chave da ação ("lancar_venda"). */
  acao: string;
  titulo: string;
  exemplo?: string;
  marcado: boolean;
}

/** O que esta conexão não libera, com o porquê e o que fazer. */
export interface ItemNaoLibera {
  titulo: string;
  motivo: string;
  oQueFazer?: string;
}

/** O que a pessoa deixou marcado no cartão de ganhos: as chaves das áreas e das ações. */
export interface EscolhaGanhos {
  ver: string[];
  fazer: string[];
}

/** Uma linha da conferência: a área e quantos itens ela achou no sistema dele. */
export interface LinhaConferencia {
  area: string;
  rotulo: string;
  /** Nulo quando o sistema não diz o total. */
  numero: number | null;
  /** "O mais recente é Maria Souza, cadastrada ontem." */
  detalhe?: string;
}

/** Uma etapa do trabalho em andamento ("Abrindo o manual"). A primeira não feita é a de agora. */
export interface EtapaDoAndamento {
  texto: string;
  feita: boolean;
}

export interface OpcaoResposta {
  valor: string;
  rotulo: string;
  /** A resposta esperada fica navy; as outras, em contorno. No máximo uma. */
  principal?: boolean;
  /** Um caminho a mais, sem peso ("Fazer depois"): botão de texto, depois dos outros. */
  discreto?: boolean;
}

export type ConteudoConexao =
  /** Grade tocável dos sistemas, mais "Outro sistema". */
  | { tipo: "sistemas"; sistemas: OpcaoSistema[] }
  /**
   * Passos numerados (onde criar a chave de acesso), com imagem opcional por passo.
   * Com `atual`, é o passo a passo por partes: a lista inteira à vista, uma
   * linha por parte, e só a parte `atual` aberta (o texto, o print, "Abrir",
   * "Copiar", e [Pronto] [Não achei], ou nada quando a parte pede o campo).
   * As anteriores ficam com o check. `atual` igual ao total: tudo feito.
   * Sem `atual`, a lista simples de sempre. `video`: "Ver em vídeo" no alto.
   */
  | { tipo: "guia"; titulo?: string; passos: PassoDoGuia[]; atual?: number; video?: boolean }
  /**
   * Texto pronto (para o suporte do sistema, ou o link de volta do aplicativo), com "Copiar mensagem" ou `rotuloCopiar`.
   * `avisoCopiado`: o que o leitor de tela ouve ao copiar ("Link copiado."); sem ele, "Mensagem copiada.".
   */
  | { tipo: "mensagem"; titulo?: string; texto: string; rotuloCopiar?: string; avisoCopiado?: string }
  /** Botão de enviar arquivo (o manual em PDF ou texto). */
  | { tipo: "arquivo"; aceita: string[]; descricao: string; maxBytes?: number; rotulo?: string }
  /**
   * O que a IA ganha: ver por área (interruptor "Liberar") e fazer (caixa).
   * `escolha`: o que ele já marcou (retomada); manda sobre o `marcado` de cada
   * item e o cartão acompanha quando muda. `rotuloConfirmar`: o botão do fim
   * ("Liberar o que marquei", por padrão).
   */
  | {
      tipo: "ganhos";
      sistema: string;
      ver: AreaParaVer[];
      fazer: AcaoParaFazer[];
      naoLibera: ItemNaoLibera[];
      escolha?: EscolhaGanhos;
      rotuloConfirmar?: string;
      /**
       * Deixar tudo desmarcado também vale (o "Mudar o que a IA faz" da conexão
       * ligada, só com as ações: nada marcado = a IA só lê). Sem ele, o botão
       * desliga com tudo desmarcado, como hoje.
       */
      permiteNada?: boolean;
    }
  /** O que ela leu no sistema, só leitura: uma linha por área. */
  | { tipo: "conferencia"; sistema: string; titulo?: string; linhas: LinhaConferencia[] }
  /**
   * Algo deu errado: a mensagem por motivo, o remédio e "Pedir ajuda". `extra`:
   * um segundo caminho (ex.: "Trazer por planilha"), que volta como resposta com `valor`.
   * `detalhe`: o lado técnico (o que o sistema respondeu, o endereço, a hora),
   * recolhido em "Ver detalhes", para quem quiser. Nunca a chave.
   */
  | { tipo: "erro"; mensagem: string; acao?: string; extra?: { valor: string; rotulo: string }; detalhe?: string }
  /**
   * 1 a 3 respostas rápidas (até `maximo`, no máximo 5, quando a conversa precisa
   * de mais). As `discreto` vêm depois das outras e não contam no `maximo`.
   */
  | { tipo: "respostas"; opcoes: OpcaoResposta[]; maximo?: number }
  /**
   * Trabalho em andamento ("Lendo o manual…"): um balão comum. Com `etapas`, o
   * balão lista cada uma embaixo do texto, com a de agora em destaque.
   */
  | { tipo: "andamento"; texto: string; etapas?: EtapaDoAndamento[] }
  | { tipo: "link"; url: string; rotulo: string };

export type TipoConteudoConexao = ConteudoConexao["tipo"];
