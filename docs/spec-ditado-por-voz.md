# Spec: responder falando (ditado no onboarding e no painel do assistente)

Pedido do Pedro em 19/11, às 15:05: "já colocamos a opção do usuário responder por áudio?". Não existia. Ok às 15:07, com todas as recomendações. Trilha Ajustes, branch `feat/ditado-por-voz`. Correções da revisão da fundação e da revisão final aplicadas em 19/11.

## 1. Decisões

- **Ditado do navegador** (Web Speech API, `SpeechRecognition` ou `webkitSpeechRecognition`), em `pt-BR` (`IDIOMA_DO_DITADO`), com resultados parciais: a pessoa toca no microfone, fala e vê o texto aparecer no campo. Não custa nada, não precisa de chave e não passa pelo nosso servidor. **Mas o áudio sai do aparelho:** o Chrome manda ao Google e o Safari à Apple (é o serviço de ditado do navegador).
- **Onde:** no compositor das conversas (`src/components/conversa/Compositor.tsx`, que o onboarding e a conversa de conexão usam) e no compositor do painel do assistente (`AssistentePainel.tsx`). Quem chama `useDitado` é o compositor; o `BotaoDeDitado` só desenha o botão.
- **Não envia sozinho:** no início do ditado, o texto do campo vira a base; o falado entra depois dela (com `juntarTexto`, que cola a pontuação `, . ; : ! ?` sem espaço), e a pessoa confere e envia. Tocar de novo pede para parar (o que já foi dito ainda chega); parar de falar também para (`continuous = false`).
- **Safari sem o fim depois do `stop`:** o segundo toque com a parada pendente para na hora (`abort`), e 3 s depois do `stop` (`ESPERA_DO_FIM_MS`), se o fim não veio, o ditado se encerra do mesmo jeito.
- **Campo controlado:** o hook guarda num `Set` todos os textos que o reconhecedor atual escreveu (sem a base; o render de um parcial pode chegar depois do próximo `onresult`, que é evento nativo). Se o `valor` chega fora desse conjunto (a pessoa editou ou enviou), ele chama `abort()` e ignora o que ainda chegar daquele reconhecedor: fica a edição, e o texto enviado não volta. `valor` e `aoMudar` ficam em ref.
- **O reconhecedor:** sempre `continuous = false`, `interimResults = true`, `lang = "pt-BR"`. O falado é a soma de todos os `results[i][0].transcript`, emendados com `juntarTexto`; o trecho que começa com o já somado o substitui e o que o somado já traz no fim é pulado (o Chrome no Android e o Safari repetem), comparando palavra inteira, sem maiúscula nem espaço. Resultado vazio é ignorado. No fim, o último texto escrito fica (sem depender de `isFinal`). Um reconhecedor novo a cada início, protegido contra toque duplo; o `start()` roda direto no clique, sem `await` antes (o iPhone exige o gesto).
- **Para sozinho:** com a página escondida (`visibilitychange`), `abort()` e `ouvindo` falso na hora, sem esperar o `onend`; ao desmontar, `abort()`; no `Compositor`, ao travar (`travado`); no painel, ao fechar ou virar a barra do show.
- **Sem microfone** quando o ditado não funcionaria: sem a API (Firefox), fora de contexto seguro (`isSecureContext`) ou com o microfone bloqueado na página (`document.permissionsPolicy?.allowsFeature("microphone")`, ou `featurePolicy`, quando o navegador informa). O botão não aparece, nada quebra. **Nunca** com `pergunta.secreto` ou `pergunta.esconderChave` (qualquer valor, também na pergunta de várias linhas): chave não se dita.
- **Avisos curtos** (sem travessão), num `<p>` visível que descreve o campo (`aria-describedby`), e numa região só para leitor de tela (`<span class="sr" role="status">`) sempre montada nos dois compositores: no `Compositor`, no lugar da dica (`pergunta.ajuda`), também quando a pergunta não tem dica; no painel, como o aviso do show. `not-allowed` dá "Permita o microfone no navegador para ditar."; `service-not-allowed`, `audio-capture`, `network` e `language-not-supported` dão "Não consegui ouvir. Tente de novo."; `no-speech` e `aborted` só param, sem aviso. O `end` que chega depois de um erro não apaga o aviso. O aviso some no próximo toque, quando a pessoa digita e no `parar()` (o painel que fecha com aviso reabre sem ele).
- **Tela:** ícone de microfone antes do enviar, sem margem própria (o `Compositor` passa `className` com a margem do enviar da conversa; no painel, o compositor já alinha embaixo), `type="button"` (no painel o enviar é submit dentro de form) e `onMouseDown` com `preventDefault` (o teclado do celular não fecha). Rótulo fixo "Ditar" com `aria-pressed`. Ouvindo, um anel ciano pulsando em volta do botão (o ciano só no anel, nunca no ícone, que é navy); com movimento reduzido, o anel fica parado.
- **Limite do campo:** `useDitado` recebe `max`. O texto que passaria dele é cortado no último espaço antes do limite (ou no limite, sem espaço), o ditado para e avisa "O texto chegou ao limite."; com o campo já cheio, tocar não começa e dá o mesmo aviso. O painel passa `max: 2000` (o `maxLength` não limita o valor posto por código); o `Compositor` não passa (o contador do limite já avisa).

**Para testar de verdade:** no site publicado, ou com a prévia do Lovable aberta em aba própria. Dentro do iframe da prévia o microfone costuma estar bloqueado, e o botão some.

## 2. Contratos

```ts
// src/lib/ditado.ts (puro)
export const TEXTOS_DO_DITADO: { ditar: string; semPermissao: string; erro: string; limite: string };
export const IDIOMA_DO_DITADO = "pt-BR";
export interface Reconhecedor {                      // o TypeScript do projeto não traz a Web Speech API
  lang: string; continuous: boolean; interimResults: boolean;
  start(): void; stop(): void; abort(): void;
  onresult: ((e: EventoDeResultadoDoDitado) => void) | null;
  onerror: ((e: EventoDeErroDoDitado) => void) | null;
  onend: (() => void) | null;
}
export function reconhecedorDoNavegador(w?: Window): (new () => Reconhecedor) | null; // API + contexto seguro + microfone liberado
export function juntarTexto(base: string, falado: string): string;  // espaço certo, nunca duplo
export function textoDosResultados(results: ArrayLike<TrechoDoDitado>): string; // soma dos trechos, sem repetição
export function cortarNoLimite(texto: string, max: number, minimo?: number): string; // sem partir palavra nem a base
export function avisoDoErro(codigo: string): string | null;         // o mapa acima

// src/hooks/useDitado.ts
export interface Ditado { suportado: boolean; ouvindo: boolean; alternar: () => void; parar: () => void; aviso: string | null }
export function useDitado(opcoes: { valor: string; aoMudar: (texto: string) => void; max?: number }): Ditado;
// alternar: começa, ou pede para parar (stop); com a parada pendente, aborta. parar: aborta na hora, descarta o resto e limpa o aviso.

// src/components/ditado/BotaoDeDitado.tsx
export function BotaoDeDitado(props: { ditado: Ditado; travado?: boolean; className?: string }): JSX.Element | null; // null sem suporte

// src/test/reconhecedorFalso.ts: ReconhecedorFalso (falar, errar, terminar) e instalarReconhecedorFalso()
```

## 3. Tarefas e critério de aceite

| # | Tarefa | Aceite (sim ou não) |
|---|---|---|
| T1 | `ditado.ts`, `useDitado` e testes (com o reconhecedor falso) | Parcial aparece e o final fica; junta com o que já estava escrito; para ao tocar de novo e ao fim da fala; sem permissão dá o aviso; desmontar para de ouvir; sem API, `suportado` é falso; editar durante para e mantém a edição; enviar durante não devolve o texto; página escondida para na hora; `start()` no clique. Cada um com teste que falha se a regra sair. |
| T2 | `BotaoDeDitado` no `Compositor` e no painel, e testes | Some sem API e no campo da chave ou secreto; não envia o formulário nem sozinho; o texto ditado vai para o campo dos dois compositores; travar para o ditado; o aviso aparece no `<p>` que descreve o campo e na região `role="status"` sempre montada; prints em 1280 e 390. |

**Em paralelo:** nada; T2 depende de T1.

## 4. Fica de fora

Gravar áudio e transcrever no servidor (ElevenLabs) como reserva para o Firefox.
