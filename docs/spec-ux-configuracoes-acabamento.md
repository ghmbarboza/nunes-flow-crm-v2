# Configurações: o acabamento dos 9 itens que só ganharam a página nova

Pedido do Pedro em 24/11, às 11:55 ("Página nova em Configurações"): o acabamento completo de Funil, Formulários, Importação, Automações, Campanhas, Biblioteca, Integrações, API e Primeiros passos, o que a #75 deixou para a próxima PR (`docs/spec-ux-configuracoes.md`, decisão 4). Perguntas às 11:57; ok às 11:59, com as 3 recomendações. Branch `feat/ux-configuracoes-acabamento`.

## Decisões

1. **Uma PR com as 9 telas**, construída em paralelo (7 partes, abaixo), com uma rodada de revisão e uma publicação.
2. **Os achados da varredura de 20/11 que são de tela entram aqui** (`auditoria/varredura-2026-11-20/`): INT-18 (confirmação no que quebra uma integração na hora), INT-24 (o construtor de automação pede a etapa numa lista e não salva ação incompleta), INT-25 (a lixeira das sequências à vista no celular e no teclado), INT-26 (textos) e INT-27 (miúdos de erro e estado), cada um nas telas desta PR (o `/conexao/zernio`, a Distribuição dos Canais e o "Testar" do ElevenLabs, que é function, ficam com a trilha Bugs), e a parte de tela do CFG-1 (no Kit inicial, com follow-up já montado, ele vem desmarcado e com o aviso de que substitui e desliga a cadência atual). O que é de dado fica com a trilha Bugs (o ESTADO avisa).
3. **"Importar histórico de outras ferramentas" vai para Importação**, como a opção "Conversas" (`?secao=conversas`). Integrações fica só com o que fica conectado. `/settings/integrations?integration=import-history` leva a `/settings/importacao?secao=conversas`, com o `#`.

## Premissas

- Os endereços de hoje seguem valendo: `?secao=` de Importação (`arquivo`, `crm`, `historico`, e agora `conversas`) e de Automações (`regras`, `cadencias`), `?tab=templates` de Campanhas, `?categoria=` da Biblioteca, `?integration=` das Integrações e as âncoras de Primeiros passos (`#demonstracao`, `#kit`).
- Nada muda no que é gravado (as mesmas chamadas e os mesmos valores), salvo o que a decisão 2 pede na tela (não salvar ação incompleta; a seleção inicial do kit). Bug de dado da varredura de 20/11 é da trilha Bugs: quem mexer no mesmo trecho não muda o comportamento.
- O padrão da #75: o conteúdo começa nas seções (`Cartao` + `CartaoTopo` com `nivel={2}`; a ação da seção no `acao`); sem cartão dentro de cartão (bloco interno com `tom="canvas"`); `Segmentado` no lugar de abas e de filtros de categoria; `Tabela` nas listas (no celular, a lista num cartão); `Campo`, `AreaTexto`, `CampoDeEscolha` e `Botao` do kit, com 40 px; ação que não se desfaz pede confirmação (`Confirmar`); avisos pela regra de Vendas (sucesso só quando nada na tela mostra a mudança).
- As janelas que abrem dessas telas entram no acabamento (etapa, formulário, automação, campanha, modelo, chave, webhook, ERP, importação). O estúdio de integração (`/integracoes/studio`, página própria) fica de fora; só o "Vault" dele vira "cofre".
- Peças usadas fora destas telas seguem funcionando lá: os importadores (`src/components/importacao/**`) na configuração inicial (`setup/dados/TelaDados.tsx`); o `TemplateFormDialog` em `EmailTemplatesPage`; o `CredenciaisServico` na Ajuda (`StatusDaConta`); o `ApiKeyTutorialDialog` no WhatsApp; o `LinkBiblioteca` (ninguém mexe).
- Telemetria: `data-via-event` e `data-via-mask` ficam nos mesmos controles. Os `data-testid` de hoje ficam; o e2e que quebrar é acertado pela parte dona da tela.
- Textos: pt-BR, curtos, sem travessão, sem inglês nem jargão ("Templates" vira "Modelos", "Slug" vira "endereço", "Bearer Token" vira "token", "Deal ganho" vira "Negócio ganho", "embed" vira "código para o site"); o título repetido sob o h1 sai (o "Formulários" de `CaptureFormsSettings`).
- Sem migration e sem function.

## Contratos (fundação)

```ts
// src/components/via/CampoDeEscolha.tsx (kit; exportado no index): o rótulo e a mensagem de um Select de
// formulário, no desenho do Campo. O <label htmlFor={id}> dá o nome ao SelectTrigger, que leva o mesmo `id`
// e `classesCampo.gatilho` (sem aria-label). O rótulo leva id `${id}-rotulo`; a dica e o erro, `${id}-dica` e `${id}-erro`.
export function CampoDeEscolha(p: { id: string; rotulo: string; dica?: ReactNode; erro?: string;
  largura?: "media"; className?: string; children: ReactNode }): JSX.Element;
// Com `erro`, quem chama põe no gatilho `aria-invalid` e `aria-describedby={`${id}-erro`}`: o kit pinta a borda do erro
// (`.gatilho[aria-invalid='true']`) e o leitor de tela ouve a mensagem.
// Os três de hoje passam a ser ele: `CampoDeEscolha` de ai/pecas.tsx e de agenda/pecas.tsx (reexportados) e
// `Escolha` de canais/Escolha.tsx. IA e Agenda ficam iguais na tela (conferido por pixel); nos Canais, a dica sob a
// escolha passa à altura de linha do kit (3 px mais junta).

// src/components/settings/Confirmar.tsx: a pergunta antes do que não se desfaz. Título em pergunta, uma frase
// do efeito, "Voltar" e a ação. `testId` na janela; o botão que confirma leva `${testId}-sim`.
// Espera o aoConfirmar e só então fecha; enquanto espera, os botões travam (clique duplo não repete). Para a janela
// ficar aberta na falha, o aoConfirmar avisa e relança (throw). O botão tem o desenho das outras confirmações do app.
export function Confirmar(p: { aberto: boolean; titulo: string; descricao: ReactNode; acao: string;
  carregando?: boolean; aoConfirmar: () => void | Promise<void>; aoFechar: () => void; testId?: string }): JSX.Element;
// `ConfirmarApagar` (ai/pecas.tsx) passa a usar o Confirmar, sem mudar o que a IA mostra.

// Importação: a opção "conversas" (o `ImportHistorySettings`, com o diálogo) entra em `ImportSettings`;
// o cartão sai de `IntegrationsTab`; `destinoDoLinkAntigo` (catalogo.ts) leva o link antigo.
```

## Partes (em paralelo; nenhum arquivo em duas partes)

Cada parte acerta os testes e os e2e das telas dela, só no que a mudança dela quebra, e mostra cada critério com um teste que falha se ele sair. Ninguém mexe no kit (`src/components/via/`), em `Confirmar.tsx`, `catalogo.ts`, `SettingsPage.tsx`, `PaginaDeConfiguracao`, `EntradaDasConfiguracoes`, `LinkBiblioteca`, `src/test/**`, nas telas acabadas na #75 nem na área do assistente.

**A. Funil e Formulários.** `FunilSettings`, `HistoricoSettings`, `NegocioAutomaticoSwitch`, `PipelineSettings`, `pipeline/**`, `CaptureFormsSettings` e os testes; `e2e/funil-etapas.spec.ts`, `e2e/funis.spec.ts`, `e2e/forms.spec.ts` e `e2e/hard/formularios.spec.ts`, na parte de tela.
- [ ] Cada seção é `Cartao` + `CartaoTopo nivel={2}`, sem cartão dentro de cartão; as etapas na `Tabela` (no celular, uma por linha, com mover, editar e excluir); as janelas de etapa com os campos do kit.
- [ ] Formulários: a lista na `Tabela`, sem o título repetido; o construtor com os campos do kit; "Slug (URL pública)" e "embed" em português (INT-26); excluir segue pedindo confirmação, agora com o `Confirmar`.

**B. Importação.** `ImportacaoSettings`, `ImportSettings`, `CrmConnectPanel`, `ImportHistorySettings`, `ImportHistoryDialog`, `src/components/importacao/**` e os testes (os de `setup/dados/` só no que quebrar); `e2e/importacao.spec.ts`, `e2e/crm-conectores.spec.ts` e `e2e/hard/importacao.spec.ts`, na parte de tela.
- [ ] As 4 opções num `Segmentado` com o `?secao=` de hoje: "Planilha" (`arquivo`), "Outro CRM" (`crm`), "Conversas" (`conversas`) e "Histórico" (`historico`); o `data-testid="import-section"` em cada uma.
- [ ] Seções do kit; o histórico na `Tabela`, com "Desfazer" pedindo confirmação (hoje apaga num toque o que a importação trouxe); o importador de conversas com os campos do kit, o botão "Importar conversas" e sem travessão (INT-26); os testes de `setup/dados/` passam sem mudança de comportamento.

**C. Automações.** `AutomationsTab`, `AutomationsSettings`, `FollowupSettings`, `FollowupExecucoes`, `SequencesSettings`, `automations/AutomationBuilderDialog`, `src/hooks/useAutomations.ts` e `src/hooks/useFollowup.ts` (só textos) e os testes; `e2e/automations.spec.ts` e `e2e/hard/automacoes.spec.ts`, na parte de tela.
- [ ] "Regras" e "Cadências" num `Segmentado` com o `?secao=` de hoje; as listas na `Tabela`.
- [ ] O construtor: a etapa escolhida numa lista com o nome do funil; não salva ação sem o que ela precisa (menos a abordagem da IA, que é opcional); o "Ativa" da lista avisa quando falha (INT-24).
- [ ] "Remover etapa" do follow-up pede confirmação (INT-18); a lixeira das sequências à vista no celular e no teclado (INT-25); "Sem condições — roda sempre" e "Notificar um agente" em português da tela (INT-26).

**D. Campanhas e Biblioteca.** `CampaignsPage`, `src/components/campaigns/**`, `LibraryPage`, `library/TemplatePreviewDialog`, `src/hooks/useLibraryTemplates.ts` (só rótulos) e os testes; `e2e/library.spec.ts`, `e2e/whatsapp-template.spec.ts` e `e2e/email-templates.spec.ts`, no que quebrar.
- [ ] Campanhas: "Campanhas" e "Modelos" num `Segmentado` com o `?tab=` de hoje; listas na `Tabela`; as janelas com os campos do kit; o aviso de provedor oficial sem travessão.
- [ ] Biblioteca: as categorias num `Segmentado` com o `?categoria=` de hoje e nomes sem inglês ("Sequências de e-mail", "Modelos", "Meus modelos"); os cartões dos modelos com o hover do kit; a prévia sem travessão.

**E1. Integrações: a página e as conexões.** `IntegrationsTab`, `IntegrationCard`, `IntegrationHeader`, `ProvedoresIACard`, `CredenciaisServico`, `ApiKeysList`, `ApiKeyDialog`, `NewApiKeyButton`, `ApiKeyTutorialDialog`, `GmailSetup`, `CalcomSettings`, `DesconectarIntegracao`, `sistemas/**` (só se precisar), `integracoes/studio/EtapaSegredos.tsx` (só o "Vault") e os testes; `e2e/integracoes-ia.spec.ts` e `e2e/hard/calcom.spec.ts`, na parte de tela.
- [ ] O corpo de cada cartão com os campos do kit; "Chaves cadastradas" na `Tabela`, com o nome do serviço legível (não `twilio_account_sid`); "Desconectar" e remover chave com o `Confirmar` ("Voltar"); o `DesconectarIntegracao` muda só por dentro (os Webhooks, da parte E2, usam as mesmas props: `titulo`, `consequencia`, `rotulo`, `onConfirmar`, `disabled`, `testId`).
- [ ] INT-26 nos textos daqui (Cal.com e Gmail); INT-27: o "Copiar" do Gmail avisa quando o navegador nega; a "Nova chave" guarda o que foi digitado depois de uma recusa; "Remover integração" do Cal.com só com o link salvo.

**E2. ERP e Webhooks.** `ErpSettings`, `WebhooksSettings`, `EnvioDaEntrega` (com os textos), `src/hooks/useErpIntegration.ts` (só rótulos) e os testes; `e2e/hard/erp.spec.ts` e `e2e/hard/webhooks.spec.ts`, na parte de tela.
- [ ] Os campos do kit; os destinos e os registros na `Tabela`; "Trocar" o segredo do webhook e "Regenerar" o token do ERP pedem confirmação, dizendo o que para de funcionar (INT-18).
- [ ] Textos do ERP sem travessão nem inglês ("Negócio ganho", "token", "usuário e senha", "chave no cabeçalho"; o aviso de sucesso sem emoji) (INT-26); "Criar chave" do webhook só com o nome preenchido (INT-27).

**F. API e Primeiros passos.** `ApiSettings`, `PrimeirosPassosSettings`, `DemonstrationSettings`, `KitInicialSettings`, `OnboardingSettings`, `SeuCRMSettings`, `src/hooks/useStarterKit.ts` (só a seleção inicial) e os testes; `e2e/api-settings.spec.ts`, `e2e/hard/api.spec.ts` e `e2e/hard/kit-inicial.spec.ts`, na parte de tela.
- [ ] API: as chaves e as últimas chamadas na `Tabela`; os escopos com nome legível (não `contacts:read`) (INT-26); "Revogar" pede confirmação (INT-18); os exemplos com "Copiar".
- [ ] Primeiros passos: cada seção é `Cartao` + `CartaoTopo nivel={2}`, sem cartão dentro de cartão, com as âncoras de hoje; o Kit inicial com follow-up já montado vem com ele desmarcado e o aviso de que substitui e desliga a cadência atual (CFG-1, a parte de tela); "Limpar dados de demonstração" segue pedindo confirmação, agora com o `Confirmar`.

**Fundação (sessão principal, antes das partes):** os contratos acima com testes; a mudança de lugar da decisão 3, com os testes de `catalogo`, `ImportSettings` e `IntegrationsTab`; IA, Agenda e Canais iguais nos prints. Depois, 1 revisor.

## O que roda em paralelo

Fundação, depois o revisor dela; depois as 7 partes juntas, cada uma numa pasta própria; a sessão principal junta, roda tudo e tira os prints (1280 e 390, com dados de exemplo); depois 1 revisor por área, 1 corretor e a checagem do corrigido (no máximo 2 rodadas).

## Fora do escopo

O estúdio de integração (só o "Vault"); o membro em Configurações (CFG-2); do INT-26 e do INT-27, o `/conexao/zernio`, a Distribuição dos Canais e o "Testar" do ElevenLabs (function); a quarta cópia do `CampoDeEscolha`, em `src/components/voz/pecas.tsx` (Voz, fora de Configurações); os bugs de dado da varredura de 20/11 nessas telas (CFG-1 na parte de dado, CFG-14, INT-3 a INT-17, INT-19 a INT-23), que seguem com a trilha Bugs.

## Depois da junção (sessão principal)

- **O arrastar das etapas volta.** A tela antiga tinha arrastar e setas. O kit `Tabela` ganhou `arrastar={{ aoSoltar(de, para) }}`, só no computador: a linha que vai fica pela metade e um traço navy marca onde ela cai; no celular, Subir e Descer ficam no menu da etapa. O Funil mostra a alça ao lado das setas.
- **Onboarding, Seus dados:** o CSS que pintava todo `input` e todo botão `rounded-md` dos importadores deixa de fora os campos do kit (davam borda dupla).
- **Textos:** os erros do formulário dizem "endereço", não "slug"; a prévia do `CampoComVariaveis` sem travessão; "Modelos de WhatsApp" no kit inicial; o atalho do Salesforce aponta para "Importação › Outro CRM"; a frase de Importação cita Planilha, Outro CRM e Conversas.
- **Importação:** as contas com o ponto do milhar; no celular, a situação e o dia vêm antes do arquivo; sem arquivo nem conexão, só a origem.
- **Integrações:** o `h2` do cartão sem a letra dos títulos grandes, com o nome só do item (o propósito e os selos são a descrição); o cartão sem o respiro dobrado do `via-card`.
- **Cadências:** a lista das conversas no follow-up com `data-via-mask` (nomes de contatos).
- **Campanhas:** o texto do modelo quebra em até duas linhas, sem empurrar a tabela.

## Ajustes da revisão final

Revisão com 4 revisores (Vendas, Automação, Conexões, e API com Primeiros passos e o kit), 4 corretores em paralelo (um por área, cada um na sua pasta) e a checagem do corrigido em duas rodadas. As decisões que mudam o que estava acima:

- **Biblioteca:** as 8 categorias saem do `Segmentado` (numa linha só, escondia "Meus modelos" a 1280 e 5 delas a 390) e viram `Chip` do kit, que quebra linha. O `Chip` ganhou `testId` e o total no nome ("Todos, 7").
- **A próxima ação à vista:** "Disparar" (campanha) e "Enviar para aprovação" (rascunho de modelo) voltam a ser botões na linha; o resto fica no "...".
- **Entram no acabamento de Automações:** o `CampoComVariaveis` (a etapa do follow-up e o "Agendar mensagem" do contato) e o `SequenceSheet` (as etapas de cada sequência: "Remover etapa" pergunta, a falha avisa, os campos do kit). O `EnrollDialog` fica para depois.
- **Estados de erro:** toda lista e toda leitura de configuração destas telas mostram `Aviso tom="erro"` com "Tentar de novo" dentro de `error-state`, e não o vazio. No follow-up, no ERP e no Cal.com, a leitura que falha não mostra mais o formulário com os valores padrão (salvar gravava o padrão por cima da configuração real).
- **Datas:** as listas usam `quandoComHora` e, no celular, `dataCurta` (o dia de Brasília).
- **O `Confirmar`:** `carregando` trava só o botão da ação; o "Voltar" e o Esc só travam enquanto o `aoConfirmar` roda; o botão da ação mostra o `Giro`; a janela guarda o último texto enquanto fecha; `acao: null` deixa só o "Voltar" (a exclusão de etapa que não pode excluir).
- **No kit:** o `discreto` desligado (`Botao` e `BotaoIcone`) fica sem fundo e com o ícone claro (parecia aceso); o gatilho com erro segue vermelho no hover; o arrastar da `Tabela` limpa o traço ao sair do corpo e usa um tipo próprio de dado.
- **Integrações:** o Salesforce também ocupa a largura toda (ERP, Salesforce e Webhooks seguidos); "Chaves cadastradas" aparece sempre, com o "Nova chave" na seção; o nome do sistema nas chaves `conexao_*`.
- **API e Primeiros passos:** as listas da API são seções sem caixa; "O seu CRM" deixa de ser caixa com o planejador aberto.
- **Textos:** "Criar tarefa" (antes "Criar atividade"), "Suas campanhas", "Modelos do WhatsApp", "Editar etapa", "Chance de ganho" em todo lugar, as permissões da API separadas por ponto e vírgula; sai o aviso "Seu CRM foi atualizado." e os de sucesso que a tela já mostra.
- **Aceito como está:** os testids `demo-clear-confirm` (virou `demo-clear-confirmar-sim`, com o e2e acertado) e `erp-url-http` (nenhum e2e usava).
- **Depois da segunda rodada (ok do Pedro às 16:13):** o campo do nome do destino de webhook desconta o topo preso e o dock do celular ao vir para a vista; a "Nova chave" de um serviço que já está na lista avisa que trocou a de antes; "o Consumer Key" nos dois textos do Salesforce; o teste do CSS da linha das conversas no celular.
