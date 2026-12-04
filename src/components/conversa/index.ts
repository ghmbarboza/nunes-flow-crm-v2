/* A conversa com a assistente, em peças. O onboarding (setup/conversa/) e a
   conversa de conectar o sistema (conexao/) montam a tela com elas:

   <section className={s.pagina} data-identidade="via" [data-leitura="ampla"]>
     <div className={s.grade}>
       <PainelSaber … />                       ← vem antes no DOM (no celular fica em cima)
       <div id={ID_PAINEL_CHAT} className={s.painel} data-chat=…>
         <CabecalhoConversa … />
         <div className={s.corpo}>
           <ListaDeMensagens … renderConteudo={…} />
           <div className={s.base}><Compositor key={pergunta.chave} … /></div>

   O voo do símbolo, os tempos e o motor ficam com cada tela. `data-leitura="ampla"`
   na página põe o texto dos balões e do campo em 18 px, o resto em 16 px no mínimo
   e o botão de enviar com 56 px. O cabeçalho mostra sempre o rosto da assistente e
   aceita `extra` (passo, barra de etapas e ajuda). Cartões tocáveis em ./cartoes.
   Fora da conversa, o rosto vem de ./AvatarAssistente direto: este índice leva o
   CSS da conversa junto (ver ./ids.ts). */
export { AvatarAssistente, AVATAR_ASSISTENTE } from "./AvatarAssistente";
export { Balao, BolhaDeTexto, type Autor, type MensagemDaConversa } from "./Balao";
export { iniciosDeTurno, porGrupo } from "./mensagens";
export { CabecalhoConversa } from "./CabecalhoConversa";
export { Compositor, type PerguntaDoCompositor } from "./Compositor";
export { Digitando } from "./Digitando";
export { ListaDeMensagens } from "./ListaDeMensagens";
export { PainelSaber, type ItemDoPainel, type SituacaoDoItem } from "./PainelSaber";
export { ID_AVATAR_CHAT, ID_ENTRADA_CHAT, ID_PAINEL_CHAT, s as classesDaConversa } from "./estilos";
export * from "./conteudo";
export * from "./cartoes";
