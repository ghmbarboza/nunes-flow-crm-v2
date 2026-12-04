/* Kit da identidade Viver de IA (jornada). Cada componente tem o seu CSS Module ao
   lado e lê só os tokens --via-* de src/styles/jornada.css.

   Uso rápido
   - Escopo: a raiz da superfície nova leva `data-identidade="via"` (ou use `Pagina`).
     Nunca no `<main>` das telas internas. Entrada de tela: `data-entrada` com
     `style={{ "--via-ordem": n }}` (0 a 3, 60 ms cada); barra que preenche: `data-preencher`.
   - Botao / BotaoLink (react-router `to`) / AncoraBotao (href externo):
     variante principal (navy, 1 por bloco) · contorno · suave (ciano claro, texto navy)
     · discreto · perigo; tamanho compacto 36 · padrao (= normal) 44 · grande 50;
     `largo`, `icone`, `iconeDepois`, `carregando` (giro + desabilita + aria-busy).
   - BotaoIcone: `rotulo` obrigatório (aria-label + Dica); contorno · suave · discreto ·
     principal; `pressionado`, `ponto`; `sobrePalco` (no menu navy).
   - CabecalhoDaTela (título, resumo, ações e a barra de filtros das telas internas) e
     Segmentado (escolha única à vista, com o fundo que desliza; `total` opcional).
   - Tabela: a lista das telas internas (folha sem caixa no computador, lista num cartão
     abaixo de 900 px), com `destaque` para o que acabou de ser salvo e `arrastar` para
     mudar a ordem pela linha (só no computador; no toque a tela dá outro caminho, como
     as setas no menu da linha); `useMidia`.
   - Dentro da plataforma, os controles têm canto de 10 (`--via-r-controle`) e, a partir
     de 900 px, altura de 40 (Casca.module.css). A pílula (`--via-r-pilula`) é para o
     que precisa ser redondo.
   - Campo / CampoSenha ("Mostrar"/"Ocultar") / AreaTexto: `id` e `rotulo` obrigatórios;
     `erro`, `dica`. CampoDeEscolha: o rótulo e a mensagem de um Select de formulário (o
     gatilho leva o mesmo `id` e `classesCampo.gatilho`, sem aria-label). Cartao (tom branco · canvas · ciano; raio card 20 · painel 28) +
     CartaoTopo + CartaoLink. Selo (menta · areia · lilas · ciano · neutro; categoria,
     nunca estado). Estado (texto + ícone). Aviso (info · atencao · erro · sucesso).
     Avatar (navy padrão · ciano · neutro). Esqueleto, EstadoVazio, Giro (só dentro de
     controle), BarraProgresso / AnelProgresso, Recolhivel, Dica, Chip.
   - Símbolo e voo: `./simbolo` (Simbolo, VooSimboloProvider, useVooSimbolo...).

   A regra do ciano: `--via-ciano` só como preenchimento com conteúdo navy ou ponto
   sobre navy; `--via-ciano-forte` para indicador, ícone ativo, foco e barra sobre
   branco. O ciano NUNCA é cor de texto e nunca leva texto branco por cima: texto,
   link e botão são navy (`--via-tinta`). `:active` só muda cor; hover de card só
   troca a sombra; `prefers-reduced-motion` vai ao estado final. */
export { AreaTexto } from "./AreaTexto";
export { Avatar } from "./Avatar";
export { Aviso, type TomAviso } from "./Aviso";
export { Botao, type PropsBotao, type TamanhoBotao, type VarianteBotao } from "./Botao";
export { BotaoIcone } from "./BotaoIcone";
export { AncoraBotao, BotaoLink } from "./BotaoLink";
export { CabecalhoDaTela } from "./CabecalhoDaTela";
export { Campo, MensagemCampo, type PropsCampo } from "./Campo";
export { CampoDeEscolha } from "./CampoDeEscolha";
export { CampoSenha } from "./CampoSenha";
export { Cartao, CartaoLink, CartaoTopo } from "./Cartao";
export { Chip } from "./Chip";
export { Dica } from "./Dica";
export { Esqueleto } from "./Esqueleto";
export { Estado, type TomEstado } from "./Estado";
export { EstadoVazio } from "./EstadoVazio";
export { Giro } from "./Giro";
export { Pagina } from "./Pagina";
export { AnelProgresso, BarraProgresso } from "./Progresso";
export { Recolhivel } from "./Recolhivel";
export { Segmentado } from "./Segmentado";
export { Selo, type TomSelo } from "./Selo";
export { CLASSE_DE_DESTAQUE, rolarAteDestaque } from "./destaque";
export { CONSULTA_DO_CELULAR, Tabela, type ColunaDaTabela, type PropsTabela } from "./Tabela";
export { cx, type Classes } from "./cx";
export { iniciais } from "./iniciais";
export { useMidia } from "./useMidia";
export * from "./simbolo";
