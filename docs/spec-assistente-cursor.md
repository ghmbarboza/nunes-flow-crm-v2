# Spec: o cursor da assistente opera a plataforma (Fase 2)

Pedido do Pedro em 18/11, às 15:46 e às 16:44: mostrar a assistente mexendo na plataforma, com o cursor andando, clicando e digitando, como a extensão do Claude, com efeito WOW. Ele deu ok às 16:46 para as 4 recomendações; o ritmo e os quadros foram aprovados às 17:59, depois do protótipo v2. A Fase 1 entrou na `main` em 18/11, às 20:25 (#47), e foi publicada em 19/11 de manhã. No teste de 19/11, às 10:01, o Pedro pediu "Melhore o prompt do meu agente", viu o botão de aplicar e não viu o cursor: "não teve o efeito WOW". Esta PR é a que traz o cursor. Branch `feat/assistente-cursor`, da `origin/main`.

## O que já existe e vai ser reaproveitado
- **O tour da plataforma** (`src/components/casca/tour/`):
  - acha o alvo em ordem de preferência, e vale o primeiro visível (`primeiroAlvoVisivel` em `paradas.ts`);
  - o realce do alvo (`data-tour-realce`) e a regra que ignora clique dentro da camada do guia. O realce mora no `Tour.module.css` (`:global`): a construção confere se ele está carregado fora do tour.
- **A casa do cursor:** o centro do botão da assistente (`centroDoCanto`, em `src/components/assistente/posicaoDoCanto.ts`). O cursor sai de lá e volta para lá.
- **Da Fase 1:**
  - a proposta e o seu acompanhamento (`useProposta`, `useAplicarProposta` e `useAcompanharPropostas`, em `src/hooks/usePropostaAssistente.ts`);
  - `diffDeLinhas` e `linhasMudadas` (`src/lib/diffDeLinhas.ts`), que dizem onde o cursor seleciona e digita;
  - o receptor do fato (`receberFato` no `AISettings` e `SugestaoDeFato` em `FatosDaAssistente.tsx`);
  - a RPC de aplicar;
  - o brilho de ação.

## Decisões
1. **Ordem:** primeiro a PR da Fase 1 (propostas, aprovação e banco); o cursor vem numa PR em cima dela.
2. **Cursor de verdade:**
   - clica de fato no menu, nas abas e no campo, e digita de fato no campo do prompt;
   - cada ação segue um roteiro fixo no código, e o modelo nunca escolhe onde clicar;
   - só clica em elemento marcado com `data-assistente-alvo`;
   - quem grava é a função do banco da Fase 1 (`aplicar_proposta_assistente`).
3. **O clique que salva:** o cursor para no "Aplicar" do campo, apontando, com "É só clicar para aplicar". A pessoa clica, ou responde "pode" no painel e o cursor clica.
   - O "pode" é reconhecido no navegador, sem passar pelo modelo, e é estrito (`confirmaAplicar`): tirando as palavras de confirmação (aplic*, pode, sim, ok, claro, isso, por favor, pfv, ai), não pode sobrar nada; qualquer "não", "nunca", "mas", "espera" ou "cancela" recusa. Quando o cursor clica, o texto não vai para a function.
   - Se a pessoa editar o texto depois que o cursor digitou, a proposta vai como editada (`_prompt`).
4. **O show segue o diagnóstico** (ok de 17:49; `docs/spec-assistente-diagnostico.md`, na Fase 1):
   - Primeiro, o cursor abre o WhatsApp na conversa do caso e marca a resposta errada da IA, com a legenda "Foi isto?". O realce fica até o próximo enviar do painel ou o "Parar".
   - Depois do sim, há dois caminhos:
     - **comportamento:** Configurações › IA › Personalidade; o cursor rola até a linha da causa, seleciona só ela, digita a troca e para no Aplicar;
     - **informação:** Conhecimento › Fatos; o formulário abre preenchido, o cursor passa pelos campos e para em "Salvar fato".
   - **Revisão geral** (o pedido genérico, como "Melhore o prompt do meu agente", que foi o teste do Pedro): sem conversa para mostrar, o cursor vai direto a Configurações › IA › Personalidade e passa pelos trechos que mudam, na ordem do prompt: seleciona o trecho velho e digita o novo.
   - No ajuste e na revisão, até 3 trechos entram digitando. Os outros viram um bloco só, do início do 4º ao fim do último, que entra de uma vez, com a legenda "e mais N trechos". Depois o cursor para no Aplicar.
   - Cada trecho leva no máximo 2,5 s para entrar: texto longo entra em pedaços maiores, sempre a 30 Hz.
   - Enquanto a proposta gera, o cursor já vai ao campo e espera ali (até `PROPOSTA_VENCE_EM_MS`, porque a revisão leva até 140 s). Pronta, o ajuste ou a revisão continuam dali, sem voltar para casa.
5. **Os quadros** (retorno de 17:40, trecho aprovado às 17:59):
   - o movimento roda na Web Animations, só com transform, numa camada própria;
   - nada mede a tela a cada quadro;
   - a digitação é feita a 30 Hz;
   - o motor do produto segue o protótipo v2 (`/tmp/prints/cursor-prototipo.js`).

## Premissas
- **O cursor:** o símbolo da VIA (seta navy, ponto ciano) com uma legenda navy. Cada movimento faz uma curva e leva menos de 1 s; o clique mostra uma onda ciano. O cursor é `aria-hidden`: a barra e o painel repetem a legenda em `aria-live="polite"`.
- **Celular:** um círculo de toque no lugar da seta. Enquanto o cursor anda, o painel vira uma barra embaixo ("A assistente está mexendo na tela · Parar"). Com o "Foi isto?" na tela, o painel fica, porque a pessoa responde nele.
- **Interrupção:**
  - enquanto o cursor anda ou espera, clique ou tecla da pessoa na página (fora do painel) pausa o show, e o painel pergunta "Continuo?";
  - parado no Aplicar ou no "Foi isto?", clique e tecla não pausam: a pessoa vai clicar, editar ou responder;
  - Esc ou "Parar" encerram em qualquer fase, e o campo volta ao que estava salvo;
  - nada fica gravado pela metade.
- **Movimento reduzido:** o cursor salta, sem curva; o texto entra de uma vez; a onda aparece sem animação; as rolagens usam `behavior: "auto"`.
- **Só administrador nesta PR:** `iniciar` e o executor recusam qualquer roteiro para membro. O "onde fica" do membro fica para depois (precisa de ferramenta nova).
- **Brilho:** fica ligado durante o show inteiro (ação "mostrar:<id>"), além de gerar e aplicar.
- **Fora desta PR:** o "Adicionar os N" dos fatos, as pendências respondidas no painel e o "onde fica".

## Resolvido na fundação (19/11)
1. **A resposta da function `assistente` ganha dois campos:** `proposta: { id, caminho }` (`"inteiro"` ou `"ajuste"`, que o servidor já calcula) e `caso: { conversa_id, mensagem_id }`. O `caso` sai de `casoDaResposta` (módulo novo em `_shared/assistente/`): o primeiro link `/whatsapp?conversa=&mensagem=` do texto final, só se o par veio do `respostas_da_ia` deste pedido, e só para admin. O front não lê link do texto. A `assistente` precisa ser publicada depois do merge.
2. **Sem caminho** (proposta que já estava em andamento): depois de pronta, `linhasMudadas <= LINHAS_DO_AJUSTE` vai para o ajuste, o resto para a revisão. Precedência da resposta: fato, depois proposta, depois caso (`roteiroDaResposta`).
3. **Clique:** o executor dispara pointerdown, mousedown, mouseup e click, porque as abas Radix trocam no mousedown.
4. **Fato:** o clique do cursor não leva o `state` da navegação. Com um show de caminho "fato" em curso, o `AISettings` chama `receberFato({ fato: show.roteiro.fato, chave: show.id })`, e o formulário abre preenchido.
5. **Rotas:** o passo `ir` não usa `dock-mais`. Ele clica no item do menu ou do dock; se a localização ainda não está na rota, faz `navigate(rota, { replace: true })`; sem o item à vista, navega pela rota. A conversa do caso vai por `rotaDoCaso`: a caixa de entrada passa a ler `mensagem=` e, com ele, não rola para o fim.
6. **Alvos que gravam** (`ALVOS_QUE_GRAVAM`: o Aplicar do campo e o "Salvar fato") só valem em `pararNoAplicar`. Num clicar, ir ou passar, o roteiro inteiro é recusado antes do primeiro passo.
7. **A decisão:** o `AISettings` (dono do `AplicarNoCampo`) e o `PropostaCard` chamam `registrarDecisao`. Aplicada, o cursor mostra a aba Versões; recusada (`prompt_mudou` e outras), o show fica no Aplicar com o aviso; descartada, o show para.
8. **O campo:** antes de digitar, o executor espera até `TETO_DO_ALVO_MS` o campo mostrar o texto esperado (ele começa vazio até a configuração carregar); se não mostrar, ou se o trecho não está onde deveria, para com `campoDiferente`. Ao continuar depois de uma pausa, confere de novo. Posições em unidades UTF-16 (as do `setSelectionRange`), no texto com `\n`; "editada" compara com `\r\n` normalizado.
9. **Foco:** o executor não tira o foco do painel (a pessoa pode estar escrevendo nele) e devolve o foco ao terminar.
10. **Durante o show,** "Salvar configuração" fica desligado: o clique gravaria o texto pela metade.
11. **Desempenho:** a construção mede o `AISettings` redesenhando a 30 Hz com um prompt de 20 mil caracteres; acima de 16 ms por quadro, isola o campo num componente memorizado ou baixa o ritmo.

A construção muda estes arquivos: `AssistenteContext.tsx`, `AssistentePainel.tsx`, `Assistente.module.css` (a barra), `PropostaCard.tsx`, `App.tsx`, `MenuLateral.tsx`, `Dock.tsx`, `SettingsPage.tsx`, `AISettings.tsx`, `FatosDaAssistente.tsx`, `ConhecimentoPanel.tsx`, `ConversationList.tsx`, `MessagePanel.tsx`, `Inbox.tsx`, `supabase/functions/assistente/index.ts` e o novo `supabase/functions/_shared/assistente/casoDaResposta.ts`.

**Celular, parado no Aplicar (decidido em 19/11):** a barra continua. O painel ocupa a tela toda e esconderia o Aplicar que o cursor aponta. A barra diz "É só tocar em Aplicar" e tem "Parar"; o "pode" pelo painel vale no computador.

## Contratos (em código; cada arquivo diz o dono)
- **(a) puro:** `src/lib/assistente/roteiro.ts` (os passos `ir | clicar | passar | selecionar | digitarNoTrecho | marcarMensagem | esperarProposta | pararNoAplicar | legenda`, `ALVOS`, `ALVOS_QUE_GRAVAM`, `rotaDoCaso`, `estaNaRota`, `trocasDoDiff`, `roteiroDoDiagnostico`, `roteiroDaEspera`, `roteiroDoAjuste`, `roteiroDaRevisao`, `roteiroDoFato` e `pedacosDaDigitacao`) e `src/lib/assistente/show.ts` (`ShowEmCurso`, `ControleDoShow`, `ResultadoDoRoteiro`, `TEXTO_DA_PARADA`, `RespostaDoAssistente`, `casoValido`, `roteiroDaResposta`, `roteiroDaPropostaPronta`, `passoAtual` e `confirmaAplicar`).
- **(b) a tela:** `src/components/assistente/cursor/alvos.ts` (`acharAlvoDoPasso`, `conferirRoteiro`), `useRoteiro.ts` (o executor) e `CursorDaAssistente.tsx` com o CSS: a seta, a legenda (vira para a esquerda perto da borda) e a onda do clique, numa camada fixa acima do brilho (z-index 10001, `pointer-events: none`).
- **(c) a integração e o servidor:** o `AssistenteContext` ganha `show` e `controleDoShow`; o painel vira barra; `AplicarNoCampo` ("Aplicar" e "Descartar" logo abaixo do campo do prompt, só durante o show); os atributos nos alvos (Configurações e WhatsApp no menu e no dock, a aba IA, as abas Personalidade, Conhecimento e Versões, a sub-aba Fatos, o campo do prompt, o título e o texto do fato, o Aplicar do campo, o "Salvar fato", a conversa e a mensagem); `casoDaResposta` e os campos novos da resposta.

## Critérios de aceite (cada um com teste e dono)
1. **(a, c)** Vindo de um admin, o cursor anda pelos três caminhos, e nada é gravado até o clique da pessoa ou o "pode":
   - **diagnóstico** ("a IA respondeu errado o cliente"): abre o WhatsApp na conversa, marca a resposta errada com "Foi isto?"; depois do sim, seleciona a linha da causa em Personalidade, digita a troca e para no Aplicar;
   - **revisão geral** ("Melhore o prompt do meu agente"): vai a Personalidade, passa pelos trechos que mudam (até 3 digitados, o resto de uma vez) e para no Aplicar;
   - **informação:** abre Conhecimento › Fatos com o formulário preenchido e para em "Salvar fato".
2. **(a, c)** "pode" com o show parado no Aplicar faz o cursor clicar, e o texto não vai para a function. Depois a função do banco grava a versão, com a nota do assistente, e o cursor mostra a aba Versões. "pode não" não clica.
3. **(b)** Clique ou tecla da pessoa na página pausa o show enquanto o cursor anda; parado no Aplicar ou no "Foi isto?", não pausa. Esc ou "Parar" encerram com o campo como estava salvo.
4. **(b)** O cursor nunca clica fora dos alvos marcados: um teste injeta um roteiro com um alvo desconhecido, e ele é recusado; outro põe o Aplicar (ou o "Salvar fato") num clicar, e o roteiro inteiro é recusado antes do primeiro passo.
5. **(b, c)** Membro: nenhum show; `iniciar` e o executor recusam o roteiro.
6. **(b)** Com movimento reduzido, não há animação de caminho; a digitação é imediata.
7. **(c)** O servidor só devolve `caso` para admin e com um par que o `respostas_da_ia` deste pedido trouxe.
8. **(c)** Prints em 1280 e 390 e o vídeo final do fluxo, com a telemetria bloqueada.
