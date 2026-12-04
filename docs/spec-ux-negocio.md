# Spec: banho de UX, PR 4: Negócio completo

Pedido do Pedro em 20/11, às 12:13 (dois prints: a referência de organização e o nosso negócio completo). Perguntas e esboço às 12:16; "ok" às 12:20, com as 4 recomendações e as premissas. Branch `feat/ux-negocio-completo`. Só front: sem function e sem migration. Usa o kit das PRs #53, #57 e #58.

## Decisões

1. **Layout do esboço**, na janela do funil (`JanelaDoNegocio`) e na página (`/deals/:id`): topo com o contato e os alertas; régua de etapas clicável; faixa de números; duas colunas, dados à esquerda e abas à direita (Visão geral, Conversa, Atividades, Histórico). Produtos, Qualificação e a previsão da IA descem para a Visão geral.
2. **Aba Conversa:** o painel das Conversas (`MessagePanel`) dentro da aba, com a conversa mais recente do contato; com mais de uma, um seletor; sem conversa, um aviso com "Abrir as Conversas".
3. **O que fazer agora:** regras fixas, sem IA, no máximo 3, da mais urgente para a menos: tarefa atrasada; sem contato há mais de 3 dias (ou nunca); previsão de fechamento vencida; nenhuma próxima tarefa. O que falta para a próxima etapa vem antes, num aviso com "Preencher".
4. **Dias na etapa:** desde a última mudança de etapa registrada (atividade `stage_change` com título "Movido para ...", como o trigger grava os movimentos; ganho, perdido e reaberto não contam); sem nenhuma, desde a criação. Se o registro de mudanças estiver desligado (ou uma das três origens), se a leitura falhar ou se o negócio estiver fechado, o número não aparece.

## Premissas

- Último contato: o mais novo entre a última mensagem nas conversas do contato, a ligação, reunião ou e-mail concluído no negócio (atividades), o e-mail do negócio ou do contato (`emails`) e a ligação concluída da Voz (`calls`).
- Chance de fechar: a da IA quando houver; sem ela, a da etapa, com o apoio "pela etapa". Negócio fechado mostra "Fechado em" no lugar.
- Ganho, Perdido e Reabrir continuam no `NegocioCompleto.tsx`, com os mesmos `data-testid` e `data-via-event`; Editar vai para o "···" ("Editar negócio"). As ações e o `MessagePanel` nunca ficam dentro de um `data-via-mask` (o clique perderia o nome).
- O status do negócio usa `ESTADO_DO_NEGOCIO` com o `Estado` do kit, como a lista de Negócios.
- Sem contato vinculado, a sugestão de contato é "Vincular contato" (edição do negócio). "Registrar ligação" e "Criar tarefa" abrem a janela de atividade com o tipo travado.
- Se as atividades ou as conversas não vierem (`falhou`), os números e as sugestões não aparecem: no lugar, uma linha dizendo que não deu para carregar.
- O rótulo do campo obrigatório "Data de fechamento" vira "Previsão de fechamento", como no formulário do negócio.
- O dia é o de Brasília (`diaDeBrasilia`, `diaDoPrazo`, `dataCurta`). "Pendente" é atividade não concluída que não é nota nem etapa.
- Na janela estreita e no celular, uma coluna; a régua e a faixa rolam de lado. As colunas abrem pela largura do próprio negócio (container query `negocio`, 780 px), não da tela.
- `data-identidade="via"` na raiz do negócio (a janela é um portal). Textos pt-BR, curtos, sem travessão.
- Fora: o que a referência tem e nós não temos dado (a Passagem); trocar responsável na própria tela; aba no endereço.
- Não mexe na área do assistente (`src/components/assistente/`, `src/lib/assistente/`).

## Contratos (fundação)

```ts
// src/lib/historico.ts (sai de HistoricoSettings.tsx)
export function lerHistorySettings(bruto: unknown): HistorySettings;
export function registroDeEtapaCompleto(h: HistorySettings): boolean; // stage_changes e as 3 origens

// src/lib/required-fields.ts: as regras que faltam (a lista de rótulos usa ela). "Email" vira "E-mail".
export function missingRequiredRules(rules: RequiredFieldRule[], deal: DealForValidation): RequiredFieldRule[];

// src/hooks/useConversations.ts: as conversas do contato, a mais recente primeiro, com realtime.
// Chave ["conversations", orgId, "do-contato", id]: as mutações das Conversas já invalidam o prefixo.
export function useConversasDoContato(contactId: string | null): UseQueryResult<Conversation[]>;

// src/components/deals/negocio/resumo.ts (puro; a conta toda mora aqui, com teste)
export type AbaDoNegocio = "visao" | "conversa" | "atividades" | "historico";
export function montarResumo(e: EntradasDoResumo): ResumoDoNegocio;
// ResumoDoNegocio: hoje, conversas, pendentes (ordenadas), atrasadas, ultimoContato, diasSemContato,
// diasNaEtapa, chance, origem, posicao {indice, total}, pendencias (próxima etapa), sugestoes (até 3), numeros.

// src/components/deals/negocio/useResumoDoNegocio.ts: junta as consultas (contato, conversas,
// atividades, mudanças de etapa, últimos e-mail e ligação, organização, etapas).
export function useResumoDoNegocio(deal: Deal): {
  resumo: ResumoDoNegocio; contato: Contact | null; etapas: PipelineStage[];
  pronto: boolean; falhou: boolean; carregandoConversas: boolean;
};
// A entrada na etapa é consulta própria (limit 1, chave com a etapa e o updated_at); o último
// e-mail e a última ligação ficam sob ["email-threads", orgId] e ["calls", orgId], que as
// telas de E-mail e Voz já invalidam.

// AlvoDaSugestao: { tipo: "aba"; aba } | { tipo: "nova_atividade"; atividade: "call" | "task" } | { tipo: "editar_negocio" }
```

As partes recebem tudo pronto por props (assinaturas nos arquivos de cada uma, já criados):
`TopoDoNegocio`, `ReguaDeEtapas`, `NumerosDoNegocio`, `DadosDoNegocio`, `VisaoGeral`, `ConversaDoNegocio`, em `src/components/deals/negocio/`. `AbasDoNegocio` e o `NegocioCompleto` são da fundação.

`data-testid` combinados: `negocio-completo`, `deal-value`, `deal-mark-won`, `deal-mark-lost`, `deal-confirm-lost`, `deal-loss-reason`, `deal-mais-acoes`, `deal-editar`, `deal-funil-nome`, `deal-regua`, `deal-etapa` (com `data-etapa-id`; a atual tem `aria-current="step"`), `negocio-numeros`, `negocio-dados`, `negocio-abas`, `negocio-pendencias`, `negocio-o-que-fazer`, `negocio-proximas-tarefas`, `negocio-conversa`.

## Partes (rodam em paralelo; nenhum arquivo em duas partes)

| Parte | Arquivos | Aceite (sim ou não) |
|---|---|---|
| A. Topo, régua e números | `negocio/TopoDoNegocio.*`, `negocio/ReguaDeEtapas.*`, `negocio/NumerosDoNegocio.*` | O h1 é o título e dá nome à janela; contato, e-mail, WhatsApp, empresa e "Criado em" numa linha com `data-via-mask`; "N tarefas atrasadas" só com atrasada em negócio aberto. A régua mostra "Etapa X de N" (e "· N dias na etapa" quando há número); clicar outra etapa chama `aoEscolher`; travada não chama; a atual tem `aria-current`; no estreito rola de lado e a atual aparece. Os números vêm de `numeros`; alerta em tom de erro; sem `pronto`, esqueleto. |
| B. Dados | `negocio/DadosDoNegocio.*`, `src/hooks/useCamposPersonalizados.ts` (+ teste) | Contato (nome com link para a ficha, cargo, nota, e-mail, telefone, WhatsApp) em `data-via-mask`; empresa; responsável; previsão (vencida em tom de atenção, no negócio aberto); "Mais campos (n)" recolhido, só com campo preenchido. Sem contato ou empresa, "Vincular" chama `aoEditar`. |
| C. Visão geral | `negocio/VisaoGeral.*` | Aviso da próxima etapa com "Preencher" (negócio ou contato); "O que fazer agora" com as sugestões e a ação de cada uma; "Tudo em dia" sem sugestão; Próximas tarefas (até 3, marcar como feita, "+ Tarefa", "Ver todas"); depois a previsão da IA, Produtos e Qualificação. A janela de atividade só monta aberta. Negócio fechado: sem aviso e sem sugestões. |
| D. Conversa | `negocio/ConversaDoNegocio.*` | Sem contato: vazio com "Vincular contato". Sem conversa: vazio com "Abrir as Conversas". Com conversa: `MessagePanel` (key pela conversa) numa caixa de altura fixa; seletor com mais de uma; "Abrir nas Conversas" leva a `/whatsapp?conversa=<id>`. |
| Integração (sessão) | `NegocioCompleto.*`, `AbasDoNegocio.*`, `DealDetailPage`, testes antigos, e2e, telemetria, `ESTADO.md` | vitest, tsc, eslint e build verdes; prints em 1280 e 390, na janela e na página. |

Cada parte: teste que falha se o comportamento sair; nada de `toISOString()` para o dia; nada de texto ciano.
