# Guias em vídeo do canal: Zernio, Meta e Evolution

Pedido do Pedro em 20/11, às 14:39: no passo Canal do onboarding, um vídeo para cada forma de conectar, com a mesma ideia dos guias em vídeo das conexões de CRM, feito com a skill /brag. Ok às 14:44, com as 3 recomendações.

## 1. Decisões

- **Formato dos 13 guias de hoje.** 1280×720, 30 quadros por segundo, H.264, sem som. Capa com o selo "Flow CRM · Guia de conexão", o título e uma frase; legenda embaixo com "Passo N de M"; cursor que clica; a tela de fora como ilustração, com "Ilustração da tela de …"; fim com o check verde e "WhatsApp conectado".
- **Feito com a /brag-slim.** A /brag 0.6.0 (latent-spaces/brag) manda para a /brag-slim no Opus 5.5. Fica dela: ler o projeto e usar a tela de verdade (os componentes de conexão, com dados falsos), o plano com o roteiro e as durações, stills de cada cena e de cada transição antes do render, a conferência do arquivo e a capa no quadro 0. Fica de fora, porque o vídeo é guia dentro do produto e abre mudo: música, efeitos e texto de divulgação. A duração passa dos 25 s, como a skill permite com `--duration`.
- **Quando abre.** No Canal, quando a pessoa escolhe a forma de conectar, depois da apresentação da marca. Abre sozinho na primeira vez de cada forma enquanto a tela está aberta. Na segunda vez (Voltar e a mesma forma), fica só o botão "Ver o guia em vídeo". Fechado, o guia fica no botão do canto (o `GuiaEmVideo` de hoje).
- **Também no `ProviderWizard`** (Configurações › Canais e a tela do WhatsApp sem canal): abre quando o passo do formulário aparece, com a mesma regra. Não tem apresentação da marca.
- **O vídeo começa no formulário**, que é o mesmo nos dois lugares, e não na lista do onboarding.
- **Ponto de partida.** Zernio: a conta já criada. Meta: a conta Business já verificada (a verificação leva dias e é da Meta). Evolution: o servidor já no ar.
- **Dados falsos em tudo.** Chaves mascaradas, IDs, número e nomes inventados. Sem logo de terceiros.
- **Além do combinado (avisar o Pedro):** o tutorial escrito da Meta (`apiKeyTutorials.ts`) troca "crie um app do tipo Empresa" pelo caso de uso do WhatsApp, como na documentação da Meta de hoje e no vídeo.

## 2. Contratos

```ts
// src/lib/guias.ts
/** O guia de uma forma de conectar o canal (Zernio, Meta ou Evolution). null: sem vídeo. */
export function guiaDoCanal(provedor: string | null | undefined): Guia | null;
// "zernio"        → id "canal-zernio",    "Como conectar o WhatsApp pela Zernio"
// "meta_official" → id "canal-meta",      "Como conectar o WhatsApp pela API oficial da Meta"
// "evolution"     → id "canal-evolution", "Como conectar o WhatsApp pela Evolution"
// arquivos: public/guias/guia-canal-<zernio|meta|evolution>.mp4 e .jpg
```

- `TelaCanal`: o guia sai da `vista` (com o atraso do `useTrocaSuave`), e não de `escolhido`: `guia={vista !== "lista" && vista !== "sucesso" ? guiaDoCanal(vista) : null}`.
- A decisão de abrir sozinho é tomada no `escolher`, e não quando o popup abre: `abreNestaVisita = !jaAbriu.has(p)` num estado, e a forma entra no `jaAbriu` (um ref) ali mesmo. `abrirSozinho={abreNestaVisita && !apresentando}`. Marcar a forma quando o popup abre muda a "vez" do `GuiaEmVideo` e fecha o popup na hora.
- O foco: sem a marca na frente (`APRESENTACAO_MS = 0`), o popup abre junto com o painel, e o `focoPendente` não leva o foco ao "Voltar" (roubaria o foco do X, atrás do modal). Com a marca, o "Voltar" segura o foco até o popup abrir, para ele não cair no body. Depois, o X do popup; fechado, o botão do canto (como o `GuiaEmVideo` já faz). (Ajuste do construtor, 20/11.)
- `ProviderWizard`: no passo `setup`, a mesma regra (decide ao escolher a forma, com o ref de formas que já abriram), sem a apresentação.
- `GuiaEmVideo` e os 13 guias de hoje não mudam.

## 3. Tarefas e critérios (sim ou não)

1. **Fundação** (sessão principal): `guiaDoCanal` e os testes dela (id, título, caminhos; null para outra forma e para null).
2. **Os 3 vídeos** (sessão principal). Para cada um:
   - existem `guia-canal-<forma>.mp4` e `.jpg` em `public/guias/`, e o teste de `guias.test.ts` confere os dois no disco para as 3 formas (como nos CRMs);
   - até 2 MB cada vídeo; se passar, o CRF sobe até 30; o teto é 3 MB (a Meta é a mais longa);
   - 1280×720, 30 fps, yuv420p, sem faixa de áudio, com `+faststart`;
   - número de quadros = duração × 30; o quadro 0 é a capa, e o `.jpg` é esse quadro, em 1280×720;
   - os passos e as frases são os do plano (`brag-plan.md` de cada vídeo), e cada frase fica parada ao menos 0,3 s por palavra;
   - stills de cada cena e do meio de cada transição conferidos (ficam em `/home/claude/video-guias/<forma>/work/stills/`): nada cortado, nada sobreposto, texto legível;
   - nenhum dado real; a tela de fora diz "Ilustração da tela de …"; nenhum logo de terceiros.
3. **Ligação** (1 construtor). `TelaCanal` e `ProviderWizard` como no contrato, com testes que falham sem o comportamento:
   - o popup não aparece enquanto `setup-canal-apresentacao` está na tela e aparece quando ela sai (com os tempos de verdade, `tempos.reais`);
   - depois de abrir, o popup continua aberto quando os relógios andam (não fecha sozinho);
   - fechado, o foco vai para `guia-reabrir`;
   - na lista e no sucesso não há popup nem `guia-reabrir`;
   - Voltar e a mesma forma: só o botão do canto; outra forma: abre sozinho;
   - no `ProviderWizard`, abre no passo do formulário com o título da forma; Voltar e a mesma forma: só o botão;
   - o teste "com os tempos de verdade" do `TelaCanal.test.tsx` (por volta da linha 240) passa a esperar o foco no X quando o popup abre, e no `guia-reabrir` depois de fechar;
   - os e2e que escolhem uma forma (`e2e/setup-wizard.spec.ts`, Evolution e Zernio) esperam `guia-popup` visível e clicam em `guia-fechar` logo depois de `setup-canal-cartao` aparecer (a abertura é atrasada, então não basta "fechar se estiver aberto");
   - o tutorial escrito da Meta atualizado.
4. **Entrega:** vitest, tsc, eslint e build verdes; prints do Canal com o popup em 1280 e 390, e em 390 com o popup fechado e a página no fim (o botão do canto não pode cobrir o formulário nem o "Fazer depois"; se cobrir, folga embaixo no `.secao` do Canal, sem mexer no `GuiaEmVideo`); os 3 vídeos mandados ao Pedro.

## 4. O que roda em paralelo

Depois da fundação revisada (10 pontos, em 20/11, já nesta spec), os vídeos (sessão principal) e a ligação (1 construtor) andam juntos. A ligação só entra na branch junto com os arquivos dos vídeos. Na revisão final, 1 revisor do código e 1 dos vídeos, em paralelo.

## 5. Roteiros (o detalhe fica no plano de cada vídeo)

- **Zernio, 4 passos (cerca de 60 s):** criar a chave em API Keys; copiar o ID em Profiles; no Flow CRM, colar e clicar em "Verificar e conectar"; "Conectar" no WhatsApp, entrar com o Facebook na aba que abre e escolher a empresa e o número; de volta, "Conectado" e "Continuar".
- **Meta, 6 passos (cerca de 2 min):** criar o app com o caso de uso do WhatsApp; copiar os dois IDs em Configuração da API; em Usuários do sistema, dar acesso ao app e à conta do WhatsApp e gerar o token com as permissões do WhatsApp; copiar a chave secreta do app em Configurações do app › Básico; no Flow CRM, colar os quatro e clicar em "Verificar conta"; copiar a URL e o token de verificação e cadastrar o webhook em WhatsApp › Configuração, assinando `messages`.
- **Evolution, 4 passos (cerca de 65 s):** entrar no Manager com o endereço e a chave global; no Flow CRM, colar o endereço sem o `/manager` e a chave e clicar em "Testar conexão"; "Criar nova instância", o nome e "Criar e gerar QR"; no celular, Aparelhos conectados › Conectar aparelho e ler o QR Code; de volta, "WhatsApp conectado" e "Continuar".

## 6. Revisão final (20/11)

Dois revisores (código e vídeos), um corretor e a checagem. O que mudou:

- **Meta, conferido na documentação de hoje:** no app criado pelo caso de uso do WhatsApp, a Configuração da API e a Configuração ficam em Casos de uso › Personalizar; o vídeo escolhe o número da empresa, e não o de teste; e ganhou o fim do passo 6, publicar o app no modo Ao vivo (em desenvolvimento, parte dos webhooks não chega; a Meta pede a URL da política de privacidade). A ajuda do webhook no `MetaSetup` e o tutorial escrito dizem o mesmo.
- **Zernio:** a chave inteira aparece uma vez só, na janela de criar; o vídeo copia ali e diz que ela não aparece de novo.
- **Evolution:** a legenda do celular cita também o Android ("Dispositivos conectados").
- **Telas:** o guia só entra quando a marca do provedor sai (o botão do canto não pisca por baixo dela); no celular, o Canal ganha folga embaixo para o botão do guia não cobrir o "Fazer depois".
- **Tutoriais escritos:** o da Meta pede a chave secreta do app; nenhum tutorial tem travessão.
- **Vídeos:** a janela de cima fica opaca na hora; as beiras do formulário esmaecem em vez de cortar; números mascarados e domínio de exemplo.
- **Para a trilha Bugs (anotado no ESTADO):** confirmar se o `meta-verify` precisa assinar a conta do WhatsApp no app (`POST /<WABA_ID>/subscribed_apps`); no `ProviderWizard`, o foco cai no body depois de escolher a forma quando o guia não abre.
