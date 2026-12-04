# Teste ao vivo (20/11/2026, 10:55 a 11:20)

Site publicado (`adaptable-saas-launchpad.lovable.app`), no Chrome do Pedro (perfil Trabalho), conta de admin, numa aba própria. A telemetria ficou desligada o tempo todo (`via:optout`, confirmado pelo script: "opt-out ativo neste navegador"; nenhum envio para `/coletar`). A versão publicada já tem a PR #57 (o "Mais ações" em Contatos e Produtos, o seletor Pendentes/Concluídas/Todas em Tarefas e a vista no endereço em Negócios).

Antes de gravar, conferi que nada dispara para fora nessa conta: nenhuma automação, nenhum canal, nenhum webhook, ERP desativado, e-mail, agenda (Nylas e Cal.com), ElevenLabs e Twilio não configurados.

Criados e apagados no fim, todos com "TESTE BUGS 20/11": um contato, uma empresa, um negócio, um produto e uma tarefa. A reunião de teste não tem "Excluir": ficou **cancelada e sem contato** no sábado, 21/11 (ver AOV-6).

## Achados novos

### AOV-1 Valor em reais com ponto de milhar grava errado: "1.500,50" vira R$ 1,50
- Gravidade: CORRIGIR (alta: grava valor errado sem aviso)
- Onde: Novo negócio, campo "Valor (R$)"; Novo item, "Preço (R$)" e "Taxa de adesão (R$)"; também os campos de número do negócio completo (produtos) e de Metas.
- Passos: em Negócios, "Novo negócio", digitar "1.500,50" no valor e criar.
- Acontece: o campo é `type="number"`. No Chrome em português, o ponto vira a vírgula decimal e a vírgula some: o campo mostra "1.50050" e o negócio é gravado com **R$ 1,50** (o total do topo subiu R$ 1,50). No produto, "1.999,90" vira "1.99990" e o navegador barra com "Insira um valor válido. Os dois valores válidos mais próximos são 1,99 e 2.". "1999,90", sem o ponto, funciona.
- Deveria: aceitar o jeito brasileiro de escrever dinheiro ("1.500,50", "R$ 1.500") e mostrar o valor lido antes de salvar.
- Causa: `src/components/deals/DealFormDialog.tsx:291`, `src/components/products/ProductFormDialog.tsx:213` e `:237`, `src/components/deals/DealProductsSection.tsx:113` e `:150`, `src/components/metas/MetaFormDialog.tsx:136` (`<Input type="number" step="0.01">`).
- Correção sugerida: um campo de moeda único (texto com `inputMode="decimal"`, lido por `normalizarValor` de `src/lib/importacao.ts`), usado em todos esses lugares.
- Confiança: confirmado ao vivo.

### AOV-2 Nova reunião com data inválida mostra "Invalid time value"
- Gravidade: DETALHE
- Onde: Agenda, "Nova reunião", campo "Início".
- Passos: digitar um ano com mais de 4 dígitos no campo de data (o navegador aceita) e tocar em "Marcar".
- Acontece: aviso em inglês, o erro cru do JavaScript. Nada é gravado.
- Deveria: "Confira a data e a hora da reunião.", e limite de ano, como no negócio.
- Causa: `src/pages/AgendaPage.tsx:418`, `deInputLocal(form.starts_at).toISOString()` lança `RangeError`.
- Confiança: confirmado ao vivo.

### AOV-3 O convite do canto cobre o fim das listas e, no celular, um quarto da tela
- Gravidade: DETALHE
- Onde: toda tela interna, enquanto há uma conexão por terminar ("Vamos terminar de conectar o Bling? … Continuar | Agora não").
- Acontece: o cartão fica em toda tela até "Agora não", por cima das últimas linhas das listas (o "…" da última empresa fica no limite dele) e por cima do fundo escuro das janelas abertas. Numa moldura de 390 px, cobre cerca de um quarto da tela, sobre a lista.
- Deveria: aparecer uma vez por sessão ou só no Dashboard, recolher depois de alguns segundos e ficar abaixo das janelas.
- Confiança: confirmado ao vivo.

### AOV-4 Busca sem resultado mostra o texto de lista vazia
- Gravidade: DETALHE
- Onde: Contatos, busca sem resultado.
- Acontece: "Nenhum contato com este filtro" e, embaixo, "Crie o primeiro ou importe a sua base", com 40 contatos na lista.
- Deveria: "Nenhum contato com esse nome. Confira a grafia ou limpe a busca", com "Limpar busca".

### AOV-5 Exemplo do WhatsApp parece valor preenchido
- Gravidade: DETALHE
- Onde: Novo contato e Editar contato, campo WhatsApp ("5511999999999").
- Acontece: o texto de exemplo tem quase a mesma cor de um valor digitado; parece que o campo já vem preenchido.

### AOV-6 Agenda: "Realizada" e "Não veio" valem antes da reunião, e não existe "Excluir"
- Gravidade: DETALHE
- Onde: Agenda, "…" de uma reunião de amanhã.
- Acontece: o menu oferece "Realizada" e "Não veio" para uma reunião que ainda não aconteceu. Não há como apagar uma reunião criada por engano: ela só pode ser cancelada e fica na agenda. Ao excluir o contato, a reunião fica "Sem contato".

### AOV-7 A linha do tempo do negócio fica vazia depois de perder e reabrir
- Gravidade: DETALHE
- Onde: negócio completo, "Timeline".
- Acontece: depois de "Perdido", "Reabrir" e "Perdido" de novo, o negócio diz "Nada registrado ainda"; o histórico do contato mostra os três eventos.

### AOV-8 Textos da tela fora do padrão
- Gravidade: DETALHE
- Travessão: "Agendamento — Cal.com" e "Importar histórico — outras ferramentas" (Integrações), "O contexto preenchido no onboarding — a IA usa isso…" (Geral), "… e mais — tudo em um só inbox" (WhatsApp).
- Jargão e inglês: "qualificação BANT e histórico de deals similares" (probabilidade do negócio), "inbox", "Email" no menu e no título (o padrão é "E-mail"), o X das janelas lido como "Close" (já conhecido).
- Genérico: excluir tarefa pergunta "Excluir este registro?".
- O menu do celular diz "Início" e "Conversas"; o do computador, "Dashboard" e "WhatsApp".

### AOV-9 Cada ação do próprio admin vira notificação para ele mesmo
- Gravidade: DETALHE (decisão de produto)
- Acontece: criar contato, criar negócio, perder e reabrir, e marcar reunião levaram o sino de 4 para 8 avisos, todos de ações feitas pela própria pessoa.

## Achados dos agentes confirmados ao vivo
- **VEN-5:** o negócio perdido fica na coluna "Agendamento" sem marca nenhuma, com o "12%" da previsão no cartão. O topo diz "212 em aberto · R$ 662.832,60", e a coluna, "232" e "R$ 752.442,80". O Dashboard repete a diferença: "Negócios abertos 212" e, logo abaixo, "Agendamento 232 negócios".
- **VEN-8:** renomeei o contato para "João Editado Ávila"; o cartão do Kanban continuou "João Ávila" até recarregar.
- **VEN-11:** depois de "Reabrir", o negócio volta "Em aberto" com probabilidade 0% (a etapa vale 25%).
- **VEN-17:** "joao avila" não acha "João Ávila"; "joão ávila" acha. ("patricia" acha "Patrícia" só porque o e-mail dela tem "patricia".)
- **VEN-28:** o aviso de excluir contato fala de negócios, atividades e conversas, mas não da reunião, que fica "Sem contato".
- **"Close"** no X das janelas (já conhecido em `docs/ESTADO.md`).

## O que funcionou bem
Criar, editar e excluir contato, empresa, negócio, produto e tarefa; os avisos de exclusão com o efeito explicado; o destaque da linha salva; "Atrasada" pelo dia de Brasília; cancelar reunião com confirmação; os números do Dashboard e a resposta da assistente ("212 negócios abertos, R$ 662.832,60", certo, em menos de 10 segundos); o tour (Esc fecha e marca como visto); a tela de entrada (campo vazio, e-mail inválido, "Esqueceu a senha?" sem dizer se a conta existe); a janela de novo contato rola numa tela de 390 px.

## O que não deu para testar ao vivo
Canais, conversas, campanhas e e-mail (nada conectado nessa conta); importação de planilha (pede arquivo); o que um membro vê (pede uma conta de membro); a tela de 390 px de verdade (a janela do Chrome não desce de 962 px com o painel lateral; usei uma moldura de 390 px dentro da página); senha errada e o caminho do login até o Dashboard (dependem do Pedro digitar a senha).
