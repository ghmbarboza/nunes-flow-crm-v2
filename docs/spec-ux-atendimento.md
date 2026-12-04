# Spec: banho de UX, PR 3: Atendimento

Perguntas mandadas ao Pedro em 20/11, às 09:36; "ok" às 09:47, com as 4 recomendações. Branch `feat/ux-atendimento`. Só front: sem function e sem migration. Usa o kit das PRs #53 (moldura e Dashboard) e #57 (Vendas).

## Decisões

1. **Conversas no celular:** tocar numa conversa abre a conversa na tela inteira, com "Voltar" para a lista; o "voltar" do navegador também volta (a conversa fica no endereço, `?conversa=`).
2. **Topo da conversa:** à vista só a ação do momento (Assumir quando a IA atende; Devolver para IA quando uma pessoa atende); Transferir e Encerrar vão para o "...".
3. **Nome da tela:** o título vira "Conversas", como o atalho do celular (a caixa recebe WhatsApp, Instagram e Telegram). O menu segue "WhatsApp" por enquanto: trocar o menu fica para uma PR combinada com a outra sessão, porque o assistente usa esse nome.
4. **Comprar número (Voz):** pede confirmação antes, dizendo que a compra é cobrada na conta do Twilio.

## Premissas

- 4 telas: Conversas (`/whatsapp`), E-mail (`/inbox`), Modelos de e-mail (`/email-templates`) e Voz (`/voz`), com as janelas delas. A conexão do WhatsApp (o assistente que aparece sem número) só ganha o acabamento.
- O padrão de Vendas: `Pagina` + `CabecalhoDaTela`, seletor à vista no lugar das abas, `Tabela` nas listas, controles de 40 px, a regra dos avisos (sai quando o resultado aparece na hora).
- O E-mail tem a mesma lista com detalhe das Conversas: a mesma peça, no computador e no celular.
- Ação que não se desfaz pede confirmação: comprar e remover número (Voz) e desconectar a conta de e-mail.
- Telemetria: os `data-via-event` ficam nos mesmos botões (`assumir_conversa`, `devolver_para_ia` e os outros), e as listas e as mensagens seguem com `data-via-mask`. A conta de `src/test/telemetria.marcas.test.ts` não muda por arquivo.
- O cartão "Evolution API" responde ao hover (o resto da varredura de 19/11).
- Não mexe na área do assistente (`src/components/assistente/`, `src/lib/assistente/`), travada pela outra sessão.
- Textos: pt-BR, curtos, sem travessão e sem jargão ("Email" vira "E-mail"; "Templates" vira "Modelos").

## Contratos (fundação)

```ts
// src/hooks/useDetalheNoEndereco.ts
// O item aberto ao lado da lista (a conversa, o e-mail) guardado no endereço: o link abre direto e
// recarregar mantém. No celular o detalhe ocupa a tela: abrir cria um passo no histórico, e o "voltar"
// volta para a lista. No computador a lista fica à vista: trocar de item só troca o endereço.
export function useDetalheNoEndereco(
  parametro: string,                               // "conversa", "email"
  opcoes?: { limparAoTrocar?: readonly string[] }, // parâmetros do item anterior (o "mensagem" da conversa)
): { aberto: string | null; abrir: (id: string) => void; fechar: () => void };

// src/components/listas/ListaEDetalhe.tsx
// No computador, a lista à esquerda e o detalhe (ou o vazio) à direita, cada um rolando por dentro.
// Abaixo de 900 px, um de cada vez: a lista (na página, num cartão) ou o detalhe, preso entre o
// topo e a reserva do dock (o campo de escrever fica acima do dock e do botão da assistente),
// com o "Voltar" em cima. A árvore é a mesma nos dois tamanhos: girar não apaga rascunho nem busca.
export function ListaEDetalhe(p: {
  rotuloLista: string;            // nome da região da lista para o leitor de tela: "Conversas"
  rotuloDetalhe: string;          // nome da região do item aberto: "Conversa aberta"
  lista: ReactNode;
  detalhe: ReactNode | null;      // o item aberto, ou null
  vazio: ReactNode;               // no computador, sem nada aberto
  aoVoltar: () => void;           // o "Voltar" do celular (o fechar do hook)
  rotuloVoltar: string;           // "Voltar para as conversas"
  className?: string; testId?: string;
}): JSX.Element;
```

Como usar a `ListaEDetalhe`:
- A altura no computador é `calc(100dvh - var(--casca-topo) - 10.5rem)`, a conta do cabeçalho de uma linha (16 + 40 + 24 + os 84 do botão da assistente + 4 de folga). Se o que fica acima dela for maior, a tela ajusta com a variável `--altura-da-area` (na classe que passa em `className`).
- O conteúdo do detalhe ocupa a coluna (`flex: 1; min-height: 0` ou `h-full`) e cuida da própria rolagem, ou deixa a coluna rolar (ela tem `overflow-y: auto`). O mesmo vale para a lista.
- Não vai dentro de bloco com `data-entrada`: ela entra sozinha, só na opacidade (um transform no caminho prenderia o detalhe fixo do celular na caixa).
- Os itens da lista são botões: no celular, voltar devolve o foco ao item que abriu e a página ao ponto onde a pessoa estava. Abrir leva o foco ao detalhe, se o conteúdo não pegou o foco antes.
- No celular, só abrir a partir da lista cria um passo no histórico; trocar de item com um já aberto troca o passo atual. Dois toques no "Voltar" voltam um passo só.

## Partes (rodam em paralelo; nenhum arquivo em duas partes)

**A. Conversas.** `src/pages/WhatsAppPage.tsx`; em `src/components/whatsapp/`: `Inbox`, `ConversationList`, `MessagePanel`, `ModoFocoToggle`, `SlaBadge`, `TransferDialog`, `QuickReplyPicker`, `SendTemplateDialog`, `LinkContactDialog`, `ReportAIResponseDialog`, `AudioMessage`, `MediaMessage`, `ChannelBadge`, `WhatsAppStatusBadge` e os testes; `e2e/whatsapp.spec.ts`, `e2e/whatsapp-template.spec.ts`, `e2e/canais-tela.spec.ts` e a parte de Atendimento de `e2e/navegacao-telas.spec.ts`.
- [ ] Título "Conversas", resumo com a contagem (abertas, ou as suas no Modo foco), Modo foco no cabeçalho.
- [ ] `ListaEDetalhe` + `useDetalheNoEndereco("conversa", { limparAoTrocar: ["mensagem"] })`; o link `?conversa=` (assistente, notificações) e o `?mensagem=` continuam funcionando; `inbox-empty` com "Selecione uma conversa" no computador.
- [ ] Topo da conversa: a ação do momento à vista com o `data-via-event` de hoje; Transferir e Encerrar no "..."; no celular o topo cabe numa linha.
- [ ] Lista com busca, filtro de número com `FILTRO`, estados vazios com `EstadoVazio`, 40 px.

**B. Conexão do WhatsApp.** Em `src/components/whatsapp/`: `ProviderWizard`, `EvolutionSetup`, `MetaSetup`, `ZernioSetup` e os testes.
- [ ] Acabamento do kit (cartões, botões, campos de 40 px, textos), sem mudar o que é gravado nem o caminho; o cartão "Evolution API" (e os outros cartões de escolha) troca a sombra no hover e tem anel de foco.

**C. E-mail e Modelos de e-mail.** `src/pages/InboxPage.tsx`, `src/pages/EmailTemplatesPage.tsx`, `src/components/email/ComposeEmailDialog.tsx`, `EmailHtmlFrame.tsx`, `TemplateFormDialog.tsx` e os testes; `e2e/email-templates.spec.ts`.
- [ ] E-mail: título "E-mail", resumo com a conta conectada; "Sincronizar" e "Novo e-mail"; "Desconectar a conta" no "Mais ações", com confirmação; a lista e a conversa em `ListaEDetalhe` + `useDetalheNoEndereco("email")`; sem conta, o `EstadoVazio` de conectar.
- [ ] Modelos de e-mail: título "Modelos de e-mail", "Novo modelo", a `Tabela` com `MenuDaLinha` (Editar, Excluir com a confirmação de hoje), `aoSalvar` na janela e `useResultadoNaLista` na página.

**D. Voz.** `src/pages/VozPage.tsx` (pode dividir em `src/components/voz/`) e os testes; `e2e/voz.spec.ts`.
- [ ] Cabeçalho "Voz" com resumo; as 4 seções no `Segmentado`, com o `?secao=` de hoje; listas na `Tabela`.
- [ ] Comprar número abre a confirmação ("Comprar este número?", "A compra é cobrada na sua conta do Twilio.", "Voltar" e "Comprar número"); remover número também confirma.
- [ ] Avisos pela regra de Vendas; erros continuam avisando.

**Fundação (sessão principal, antes das partes):** os dois contratos acima, com testes; depois, 1 revisor.

## Fora do escopo

Trocar o nome "WhatsApp" do menu; a área do assistente; Análises e Configurações (próximas PRs); as sequências de e-mail (ficam em Configurações).
