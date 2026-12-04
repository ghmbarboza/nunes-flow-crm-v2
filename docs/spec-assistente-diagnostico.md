# Spec: diagnóstico primeiro e ajuste pontual (Fase 1 das propostas)

O Pedro deu o ok em 18/11, às 17:49, às 4 recomendações e às premissas. Sobre o vídeo do cursor, ele tinha dito: "você não sabe o que ele respondeu de errado, editou o prompt inteiro, precisa primeiro entender a dor para ajustar". Esta parte entra na PR `feat/assistente-propostas`, antes do commit. A spec da Fase 1 continua valendo: `docs/spec-assistente-propostas.md`.

## Decisões
1. **Reclamação vira diagnóstico.**
   - A assistente pergunta o caso numa frase ("Com qual cliente, ou sobre qual assunto?").
   - Com a resposta, lê as respostas da IA naquela conversa; se a pessoa não lembrar, lê as últimas.
   - Mostra a resposta errada: cita a frase da IA, dá o link da conversa (com `conversa=` e `mensagem=`, de onde sai o `mensagem_id` no turno do sim) e pergunta "Foi isto? Qual seria o certo?".
   - Só propõe depois do sim. O servidor garante: uma reclamação sozinha nunca vira proposta nem fato. Isso refina a regra (b) aprovada às 15:48: a reclamação continua sendo pedido, mas só depois do diagnóstico.
2. **Ajuste pontual.**
   - Mudam só as linhas ligadas ao erro; o resto fica byte a byte.
   - O modelo devolve trocas de trechos, nunca o prompt inteiro. O servidor aplica as trocas.
   - O servidor recusa mais de 10 linhas mudadas e tenta de novo uma vez.
   - O card mostra o trecho que muda, aberto.
   - O prompt inteiro só é revisto quando a pessoa pede a revisão geral ("melhore o prompt", a sugestão de /settings, ou "inteiro" ou "completo" no pedido). Quem decide é o servidor (`lerPedido`), não o modelo.
3. **O destino da correção.**
   - Informação errada ou que faltou (preço, prazo, horário, política) vira um Fato. Na Fase 1, ele chega num card com "Abrir em Fatos", que abre o formulário preenchido; nada é salvo até "Salvar fato".
   - Comportamento vira ajuste no prompt.
4. **O que a revisão final fechou (2 rodadas).** Nenhum caminho pula o diagnóstico:
   - nem o "sim" a uma oferta depois de uma reclamação, mesmo com o caso no meio;
   - nem um pedido genérico ("Sim, ajuste a IA") depois de uma reclamação;
   - nem um fato sem conteúdo ("Sim, crie o fato").

   O pedido explícito ("revise o prompt inteiro") e o específico ("ajuste a IA para responder em 3 linhas") valem. Uma pergunta sobre a IA ("O que a IA não está sabendo responder?") muda o assunto: a oferta que vem depois dela e o "sim" reveem o prompt inteiro, como na Fase 1. Limites conhecidos:
   - o servidor não reconhece reclamação sem termo da IA ("ela responde errado") nem em forma de pergunta; quem segura esses casos é a instrução do modelo;
   - uma reclamação a mais de 6 falas da pessoa deixa de contar.
5. **Premissas.**
   - O texto do cliente é dado não confiável: nunca vira o certo.
   - O certo vem da pessoa ou dos Fatos.
   - A leitura usa o JWT de quem pergunta (o RLS vale).
   - Demonstração e nota interna não contam.

## Contratos (as assinaturas e os contratos completos estão nos arquivos)
**Back** (`supabase/functions/_shared/assistente/`):
- **`conversasDaIa.ts`** (novo, puro e sem import): os tipos e `montarRespostas`, que monta os pares cliente, IA e reação, mais recentes primeiro.
- **`leituraDasConversas.ts`** (novo, lê o banco com o JWT da pessoa; os testes o carregam por caminho em variável, como o `configIa.ts`):
  - `respostasDaIA(ctx, args)`: a ferramenta `respostas_da_ia`, só de administrador, com os filtros `conversa_id`, `contato` e `assunto`;
  - `lerCaso(ctx, id)`.
- **`ajuste.ts`** (novo, puro):
  - `PROMPT_DO_AJUSTE` e `montarPedidoDoAjuste`;
  - `lerSaidaDoAjuste`, `aplicarTrocas` e `contarLinhasMudadas`;
  - os tetos: `MAX_LINHAS_DO_AJUSTE` = 10, `MAX_TROCAS` = 5 e `MAX_TOKENS_DO_AJUSTE` = 10.000 (no Gemini 2.5 Pro, o raciocínio conta dentro do limite; a cobrança é pelo que sai).
- **`fato.ts`** (novo, puro): `sugerirFato(args, conversa)`, a ferramenta `sugerir_fato`, só de administrador e sem gravar nada. Ela traz um `aviso` quando o texto tem número, valor, link ou contato que não veio das mensagens da pessoa.
- **`otimizador.ts`:**
  - `lerPedido`, que diz o tipo do pedido (diagnóstico, reclamação, direto ou confirmação), o texto que vai ao otimizador e o escopo (`escopoDoPedido`, inteiro ou trecho); o (d), que confirma o diagnóstico, é avaliado primeiro;
  - os auxiliares exportados `analiseDoTexto`, `normalizarAnalise` e `conferirPromptNovo`. O comportamento de `lerSaidaDoOtimizador` não muda.
- **`proposta.ts`:**
  - `iniciarOtimizacao(deps, conversa, opcoes?)`, com `{ mensagemId? }`; recusa a reclamação sozinha;
  - `gerarAjuste`;
  - as deps novas `lerCaso` e `chamarAjuste`.
- **`ferramentas.ts`:**
  - `respostas_da_ia` entra nas ferramentas da tela de IA;
  - `otimizar_prompt_ia` ganha `mensagem_id`;
  - entra `FERRAMENTA_SUGERIR_FATO`.
- **`instrucoes.ts`:** o protocolo do diagnóstico, no lugar da `LINHA_DA_RECLAMACAO`. As 3 regras do anexo ficam palavra por palavra.
- **`assistente/index.ts`:**
  - as deps novas e as opções do otimizar;
  - `sugerir_fato`;
  - a resposta passa a ser `{ ok, resposta, proposta?, fato? }`.

**Front:**
- **`src/lib/assistente/propostas.ts`:** `FatoSugerido`, `fatoValido` e `LINHAS_DO_AJUSTE` = 10.
- **`src/lib/diffDeLinhas.ts`:** `trechosDoDiff` (linhas iguais longe da mudança viram "N linhas iguais") e `linhasMudadas`.
- **`PropostaCard`:** o trecho que muda, aberto quando mudam de 1 a 10 linhas.
- **`FatoSugeridoCard`** (novo): o botão "Abrir em Fatos" navega com `state.fatoSugerido`, nunca por parâmetro de URL.
- **`AssistenteContext` e `AssistentePainel`:** o `fato` vai na mensagem.
- **`AISettings`:**
  - a cada `location.key`, lê o `state`, guarda o fato num estado do React e apaga o `state` do histórico na hora: recarregar ou voltar não preenche de novo;
  - abre Conhecimento › Fatos, mesmo com a tela já aberta, com o formulário preenchido e a nota "Sugerido pela assistente. Confira e clique em Salvar fato.";
  - o `FatosPanel` ganha `nota?`.

## Tarefas e critério de aceite (sim ou não, cada um com teste)
1. `montarRespostas`:
   - pareia certo;
   - deixa fora a demonstração, a nota interna e a mensagem vazia;
   - corta em 500 caracteres;
   - filtra por assunto sem acento;
   - fica no teto de 15.
2. `lerCaso` devolve null para mensagem que não é da IA, de outra empresa, de demonstração ou nota interna.
3. `aplicarTrocas`:
   - troca, insere pela âncora e apaga;
   - o resto fica byte a byte, inclusive o `\r\n`;
   - recusa trecho não achado, repetido e sobreposto.
4. `lerSaidaDoAjuste`:
   - sem troca: `sem_troca`;
   - mais de 10 linhas: `mudou_demais`;
   - perdeu bloco: `perdeu_blocos`;
   - mudança sem explicação: `incompleta`.
5. A guarda (d):
   - passa com a pergunta do diagnóstico, uma reclamação recente da pessoa e um "sim";
   - não passa com "não", nem sem a reclamação da pessoa;
   - texto de ferramenta nunca conta.
6. `iniciarOtimizacao`:
   - a reclamação sozinha não cria proposta;
   - o padrão é o ajuste; o pedido geral revê o prompt inteiro, e o argumento do modelo não decide;
   - um `mensagem_id` que não foi achado não cria proposta;
   - o ajuste recusado tenta de novo uma vez, se sobrarem 40 s;
   - as falhas são gravadas com uma frase para a pessoa.
7. `sugerirFato`:
   - sem pedido da pessoa, ou com a reclamação sozinha, recusa;
   - o aviso aparece para o "90%" que ela não escreveu;
   - para o membro, recusa.
8. As instruções:
   - o administrador tem o protocolo e `respostas_da_ia`; o membro não;
   - as 3 regras do anexo continuam iguais.
9. O front:
   - o card do fato abre Fatos preenchido pelo `state`, e a URL sozinha não preenche;
   - o card da proposta mostra o trecho de 1 a 10 linhas, aberto, com os pulos;
   - o fato vale depois de recarregar a conversa.
10. Entrega:
    - vitest, tsc, eslint, build e `deno check` da function `assistente` verdes;
    - prints em 1280 e 390.

## O que roda em paralelo
O construtor do back (itens 1 a 8) e o do front (item 9) rodam em worktrees separadas. O único contrato entre os dois é o `fato` da resposta: `titulo`, `texto`, `pergunta` e `aviso`.
