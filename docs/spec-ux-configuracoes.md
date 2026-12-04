# Spec: Configurações, uma página dentro da outra

Pedido do Pedro ("o menu de Configurações tem muitos campos e o usuário não vai usar todos"); perguntas em 23/11; "ok" às 09:53, com as 4 recomendações. Branch `feat/ux-configuracoes`. Sem migration. Muda o catálogo de telas do assistente (`_shared/assistente/telas.ts`), o link da empresa (`_shared/assistente/configIa.ts`) e o mapa da plataforma das instruções (`_shared/assistente/instrucoes.ts`): **a function `assistente` precisa ser publicada** junto com o front.

## Decisões

1. **Entrada** (`/settings`): o título "Configurações" e os 6 grupos (Conta, Vendas, Atendimento, Automação, Conexões, Começar), cada item num cartão com o ícone, o título e uma linha do que ele faz. Abaixo de 900 px, cada grupo vira uma lista num cartão (uma linha por item, com a seta). O menu de 17 itens sai.
2. **Página do item** (`/settings/<item>`): "Configurações" com a seta, para voltar à entrada; o título do item (h1); o conteúdo. Sem menu do lado. O item abre no topo, ou na seção da âncora (`#seguranca`, `#demonstracao`); voltar devolve a entrada aonde ela estava (`rolagem.ts`).
3. **Geral vira dois itens:** "Seu perfil" (`/settings/perfil`: nome, foto, telefone e senha) e "Empresa" (`/settings/empresa`: sobre a empresa e o contato do suporte). `/settings/general` leva a "Seu perfil".
4. **Acabamento completo** em Seu perfil, Empresa, Usuários, Notificações, Canais, IA, Agenda, Respostas rápidas e E-mail. Funil, Formulários, Importação, Automações, Campanhas, Biblioteca, Integrações, API e Primeiros passos ganham a página nova e o hover que faltava; o resto do acabamento deles vai na próxima PR.
5. **O assistente passa sempre pela entrada:** o `ir` de `/settings` vira `exato` nos três roteiros (abrir tela, prompt da IA e fato), e o `naTela` compara o caminho exato (`/settings` é a entrada e não vale mais como Geral). O cartão de cada item leva o alvo `config-aba-<item>`. No prompt e no fato, o clique no cartão da IA vira um `ir` (exato, esperando o cartão), e o executor pula o `ir` seguido de outro `ir` já feito: com a IA aberta, o cursor não sai dela (nem perde o que a pessoa escreveu), e o continuar depois de uma pausa segue de onde parou.

## Premissas

- Os endereços de hoje seguem valendo: o mesmo segmento por item (menos `general`), os redirecionamentos de `ROTA_LEGADA` e de `destinoDoLinkAntigo`, o `?aba=` da IA, o `?integration=` das Integrações, o `?secao=` das Automações e as âncoras (`#seguranca`, `#demonstracao`). Segmento desconhecido volta à entrada.
- A rota continua só de administrador (`SoAdmin`). Abrir Seu perfil, Notificações e a própria Agenda para o membro (CFG-2, decidido em 20/11) é a próxima PR; o catálogo mantém as marcas de administrador de hoje, e Empresa entra como de administrador (o banco recusa o membro ali).
- Nada muda no que é gravado. Bug de dado ou de permissão da varredura de 20/11 (`auditoria/varredura-2026-11-20/configuracoes.md`: CFG-4, 5, 11, 16, 17, 19, 24, 26) é da trilha Bugs: quem mexer no mesmo trecho não muda o comportamento.
- O padrão de Vendas e Atendimento: `Pagina` + `CabecalhoDaTela`; cada seção num `Cartao` com `CartaoTopo` (a ação da seção no `acao`); seletor à vista (`Segmentado`) no lugar de abas; `Tabela` nas listas; `Campo`, `AreaTexto` e `Botao` do kit, com 40 px; ação que não se desfaz pede confirmação; avisos pela regra de Vendas.
- O conteúdo do item não traz `Pagina` nem título de página: começa nas seções (`CartaoTopo` com `nivel={2}`). Cartão dentro de cartão, não (bloco interno com `tom="canvas"`).
- Telemetria: `data-via-event` e `data-via-mask` ficam nos mesmos controles.
- Textos: pt-BR, curtos, sem travessão, sem jargão (CFG-20, cada parte nas telas dela). "Prompt" fica: é o nome que o Pedro e o assistente usam.
- O interruptor desligado fica em `--via-borda-campo` parado (3,1:1 sobre o branco; o hover escurece), no app todo.

## Contratos (fundação)

```ts
// src/components/settings/catalogo.ts (só dados e os ícones, sem componente: os testes leem)
export const ITENS_DAS_CONFIGURACOES = ["perfil", "empresa", "team", "notifications", "funil", "capture", "importacao",
  "canais", "ia", "agenda", "atendimento", "email", "automations", "campaigns", "library", "integrations", "api", "inicio"] as const;
export type ItemDasConfiguracoes = (typeof ITENS_DAS_CONFIGURACOES)[number];
export interface DadosDoItem {
  titulo: string;                            // "Seu perfil"
  descricao: string;                         // a linha do cartão: uma frase curta, sem jargão
  icone: LucideIcon;
  admin?: boolean;                           // só administrador (vale quando o membro entrar)
  largura: "leitura" | "lista" | "conteudo"; // a largura da página do item
}
export const DADOS_DOS_ITENS: Readonly<Record<ItemDasConfiguracoes, DadosDoItem>>;
export const GRUPOS_DAS_CONFIGURACOES: readonly { titulo: string; itens: readonly ItemDasConfiguracoes[] }[];
export const caminhoDoItem: (item: ItemDasConfiguracoes) => string; // "/settings/<item>"
export const podeAbrir: (item: ItemDasConfiguracoes, ehAdmin: boolean) => boolean;
/** O que o endereço abre: a entrada, um item ou outro endereço (link antigo, segmento desconhecido). */
export function rotaDasConfiguracoes(pathname: string, search: string, hash: string):
  { tipo: "entrada" } | { tipo: "item"; item: ItemDasConfiguracoes } | { tipo: "redirecionar"; para: string };

// src/components/settings/EntradaDasConfiguracoes.tsx: os grupos, só com os itens que a pessoa abre.
// Cada item: data-testid="config-item", data-assistente-alvo={alvoDaAba(item)}, link para caminhoDoItem(item).
export function EntradaDasConfiguracoes(p: { ehAdmin: boolean }): JSX.Element;
// src/components/settings/PaginaDeConfiguracao.tsx: "Configurações" (data-testid="config-voltar"), o h1 e o conteúdo.
export function PaginaDeConfiguracao(p: { item: ItemDasConfiguracoes; children: ReactNode }): JSX.Element;
// src/components/via/Segmentado.tsx: cada opção aceita `alvo?: string` (vira o data-assistente-alvo do botão).
```

`SettingsPage.tsx` só escolhe: a entrada, a página do item (com o aviso `settings-so-admin` no lugar do conteúdo de admin) ou o redirecionamento. As composições saem para arquivos próprios: `UsuariosSettings` (a equipe e "Segurança e acesso"), `ImportacaoSettings` (a frase de cima e a importação) e `PrimeirosPassosSettings`. `GeneralSettings` vira `PerfilSettings` e `EmpresaSettings` (só mover, com os testes).

## Partes (em paralelo; nenhum arquivo em duas partes)

Cada parte acerta os testes e os e2e das telas dela, só no que a mudança dela quebra. Ninguém mexe em `catalogo.ts`, `SettingsPage.tsx`, `PaginaDeConfiguracao`, `EntradaDasConfiguracoes`, no kit (`src/components/via/`), em `DesconectarIntegracao.tsx` nem na área do assistente.

**A. Seu perfil e Empresa.** `PerfilSettings.tsx`, `EmpresaSettings.tsx` e os testes; `e2e/settings.spec.ts`.
- [ ] Seções do kit; os `id` (`full_name`, `phone`, `empresa-*`, `suporte-*`) e os `data-testid` de hoje; o salvar de cada seção no fim dela.
- [ ] Foto com o `Avatar` do kit; a senha sem "Prefere redefinir por email?" (CFG-20); sem travessão.

**B. Usuários e Notificações.** `UsuariosSettings`, `EquipeSettings`, `TeamSettings`, `SecuritySettings`, `AssignedChannelsCell`, `NotificationsTab`, `NotificationPreferences`, `NotificationTemplatesSettings`, `NotificationsAccountSelect`, `src/hooks/useTeamManagement.ts` (só textos), os testes e `canaisSemConexao.test.tsx`; `e2e/notifications.spec.ts`.
- [ ] Usuários na `Tabela`; papéis em português ("Administrador", "Membro", "Papel atualizado"); "Desativar" e "Rejeitar" pedem confirmação (CFG-6); o copiar do convite tem nome e avisa a falha (CFG-27).
- [ ] "Segurança e acesso" é a última seção (`id="seguranca"`), sem mudar o que grava.
- [ ] Notificações: o link do telefone vai a "Seu perfil" (`/settings/perfil`), com hover; seções do kit; nome do leitor de tela sem travessão.

**C. Canais e E-mail.** `CanaisSettings`, `ChannelsSettings`, `ChannelAccountsPanel`, `EmailSettings`, os testes e a parte dos Canais de `FunilECanais.test.tsx`; `e2e/canais-tela.spec.ts`, `e2e/email-settings.spec.ts` e a parte dos Canais de `e2e/navegacao-telas.spec.ts`.
- [ ] Abas internas viram `Segmentado`, com os `testId` e o parâmetro do endereço de hoje; listas na `Tabela`.
- [ ] E-mail em seções do kit; "Cadastrar em Integrações" e "Conectar em Integrações" com hover.

**D. IA.** `AISettings`, `src/components/settings/ai/**`, `VoicePicker` e os testes; `e2e/ia-origens.spec.ts`, `e2e/ia-funil-config.spec.ts`, `e2e/conhecimento.spec.ts`.
- [ ] As 6 abas viram `Segmentado` com o `?aba=` de hoje; os alvos `ia-aba-personalidade`, `ia-aba-conhecimento`, `ia-aba-versoes` e `conhecimento-aba-fatos` nos botões; `ia-campo-prompt`, `ia-aplicar-no-campo` e `fato-*` ficam; `AISettings.show.test.tsx` passa sem afrouxar o que confere.
- [ ] Apagar documento, fato ou perfil por origem pede confirmação (CFG-13); sem travessão nem inglês ("fallback", "Template", "(ms)").

**E. Agenda e Respostas rápidas.** `AgendaSettings`, `AtendimentoSettings`, `ConnectedChannelsFieldset` (sem mudar texto nem `testid`) e os testes; `e2e/agenda.spec.ts` e `e2e/hard/agenda.spec.ts`, na parte de Configurações.
- [ ] Respostas rápidas: as respostas primeiro (na `Tabela`, "Nova resposta" no topo da seção), depois o tempo de resposta (SLA) e a pesquisa de satisfação (NPS) (CFG-25); o formato do CSV não muda.
- [ ] Agenda em seções do kit; os textos de lembrete e de não comparecimento em `AreaTexto`.

**F. O resto: hover e nomes.** `IntegrationsTab`, `IntegrationCard`, `ApiSettings`, `ApiKeyDialog`, `ApiKeysList`, `NewApiKeyButton`, `ProvedoresIACard`, `KitInicialSettings`, `PrimeirosPassosSettings`, `ImportacaoSettings`, `src/hooks/useLibraryTemplates.ts` e os testes; os e2e de API, integrações, conectores e biblioteca.
- [ ] Em 1280, os cartões de Integrações mostram o nome e o propósito.
- [ ] Hover em: "IA: provedor e reserva", "Mostrar a chave", o endereço da API e "Criar e atualizar contatos".
- [ ] "Configurações › Empresa" no Kit inicial; os extras de Primeiros passos sem travessão; "cofre" no lugar de "Vault" na tela.
- [ ] A Biblioteca leva o follow-up às cadências e o FAQ e as objeções à IA (CFG-15).

**Fundação (sessão principal, antes das partes):** os contratos acima com testes; as mudanças só de mover; o assistente (`telas.ts`, `roteiro.ts`, `configIa.ts`) com os testes; o interruptor; os e2e da navegação (`settings`, `navegacao-telas`, `atividades-demo`, `library`, `automations`); "Configurações › Empresa" na conversa de configuração (`negocio.ts`). Depois, 1 revisor.

## Ajustes depois da revisão (23/11)

Os 4 revisores finais acharam; o corretor fez 41 itens, cada um com teste.

- **Kit.** O `Segmentado` traz a opção escolhida para a vista (só o `scrollLeft` do grupo, nunca a página) e, quando as opções não cabem, esmaece o lado que tem mais (`data-mais-antes` e `data-mais-depois`). O `Campo` ganha `classesCampo.gatilho`, a mesma caixa para o `SelectTrigger` dos formulários (os `Select` de filtro ficam como estão). O `Avatar` ganha o tamanho `gg` (64 px), usado em Seu perfil.
- **Navegação.** A entrada sem volta guardada abre no topo, e a volta guardada some ao sair de `/settings`. A âncora espera o conteúdo chegar (procura de novo por até uns 2 s e para se a pessoa rolar, tocar ou usar o teclado); uma âncora nova no mesmo item também rola. `/settings/<item>/<resto>` vai para `/settings/<item>`, com a busca e o `#`. O continuar do assistente volta ao primeiro `ir` de uma sequência (a entrada e o cartão).
- **IA.** As sub-abas do Conhecimento vão no endereço (`?aba=knowledge&sub=faqs`); a Biblioteca leva perguntas frequentes e objeções direto a elas. O item novo de perguntas e objeções brilha como o editado. Os campos em segundos guardam o texto e convertem ao salvar ("1,5" e "1.5"). O "Salvar configuração" aparece nas outras abas quando há mudança sem salvar.
- **Avisos e confirmações.** "Voltar à regra geral" (Canais) pede confirmação. "Conta atualizada." volta na janela "Regras deste número". Os nomes dos avisos sem repetição e sem "agente" ("Reunião confirmada pelo link", "Conversa sem atendente", "Atendente no limite", "Notificar atendente"; só texto, nada gravado muda).
- **Telas.** Usuários no celular: o e-mail sob o nome e os canais num botão de ícone. Respostas rápidas: "Suas respostas", "Importar planilha" num botão com o carregando, e um botão principal só com a lista vazia. Títulos de seção em h2 nos itens que só ganharam a página nova.
- **2ª rodada (a checagem achou 5).** Em 390, os selos de Integrações numa linha própria, de ponta a ponta do cartão (o gatilho vira uma grade abaixo de `sm`). No `Segmentado`, a escolhida não fica debaixo do esmaecido (a folga da rolagem é a largura dele, 32 px). Os `Select` cujo nome não começava pelo rótulo à vista ("Mover o negócio para a etapa", "Como agir" e os dois "Como a IA age no funil", em Canais e em Origens, e "Etapa inicial do negócio") ficam sem `aria-label`: o nome vem do rótulo. A ação de automação "Notificar agente" vira "Notificar atendente" (só o nome). Em E-mail, o link para Integrações alinha com o texto do cartão quando abre a linha, e a frase do domínio pede só o que falta (a chave, o remetente ou os dois).

## Fora do escopo

O membro em Configurações (CFG-2 e CFG-3); o acabamento completo dos itens da decisão 4; o erro interno do `notification-dispatcher` que ainda diz "Geral" (não aparece na tela e exigiria publicar outra function); comentários que citam "Geral" fora dos arquivos tocados.
