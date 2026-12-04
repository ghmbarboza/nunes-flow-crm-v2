import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, ArrowRight, BellRing, Pencil, Plus, Power, QrCode, RefreshCw, Unplug } from "lucide-react";
import {
  AreaTexto, Aviso, Botao, BotaoIcone, Campo, Cartao, CartaoTopo, Esqueleto, Estado, EstadoVazio, Selo,
  type TomEstado,
} from "@/components/via";
import { Switch } from "@/components/ui/switch";
import { classesCampo } from "@/components/via/Campo";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import { Escolha } from "@/components/settings/canais/Escolha";
import { s } from "@/components/settings/canais/estilos";
import { ProviderWizard } from "@/components/whatsapp/ProviderWizard";
import { channelMeta } from "@/components/whatsapp/ChannelBadge";
import { useAuth } from "@/hooks/useAuth";
import {
  PAPEL_LABEL, rotuloDaConta, useChannelAccounts, useDisconnectChannelAccount, useReactivateChannelAccount,
  useSetNotificationsAccount, useUpdateChannelAccount,
  type ContaDeCanal, type EstadoDaConta, type ModoFunilDaConta, type PapelDaConta,
} from "@/hooks/useChannelAccounts";
import type { WhatsAppProvider } from "@/hooks/useWhatsAppConfig";
import { useZernioConfig, useZernioPedeLogin } from "@/hooks/useZernioConfig";
import { guiaDoEndereco, pendenciaDaConta, textosDaPendencia, type PendenciaDoCanal } from "@/lib/channelStatus";

const PROVIDER_LABEL: Record<WhatsAppProvider, string> = {
  evolution: "Evolution API",
  meta_official: "API oficial da Meta",
  zernio: "Zernio",
};

const PAPEIS: { value: PapelDaConta; label: string; hint: string }[] = [
  { value: "passivo", label: PAPEL_LABEL.passivo, hint: "Atende quem escreve e nunca inicia conversa. Todo número novo começa assim." },
  { value: "ativo", label: PAPEL_LABEL.ativo, hint: "Inicia conversas (abordagem e campanhas) e também responde." },
  { value: "ambos", label: PAPEL_LABEL.ambos, hint: "Responde e inicia conversas." },
];

const MODOS_FUNIL: { value: ModoFunilDaConta; label: string }[] = [
  { value: "inherit", label: "Igual ao geral" },
  { value: "auto", label: "Mover sozinha" },
  { value: "suggest", label: "Só sugerir" },
];

/** O estado da conta: o texto diz, a cor do ícone reforça. */
const ESTADO: Record<EstadoDaConta, { rotulo: string; tom: TomEstado }> = {
  conectada: { rotulo: "Conectada", tom: "sucesso" },
  aguardando: { rotulo: "Aguardando pareamento", tom: "atencao" },
  desconectada: { rotulo: "Desconectada", tom: "erro" },
  desligada: { rotulo: "Desligada", tom: "neutro" },
};

function estadoDaConta(estado: string) {
  return ESTADO[estado as EstadoDaConta] ?? ESTADO.aguardando;
}

const ICONE_MENU = "mr-2 h-4 w-4";

/** O assistente de conexão aberto: sem `provider`, na escolha do jeito de conectar. */
type GuiaAberto = { provider?: WhatsAppProvider; instanciaId?: string | null };

/** Qual jeito de conectar resolve a pendência da conta (e a instância da Evolution cujo QR reabrir). */
function guiaDaConta(p: PendenciaDoCanal): GuiaAberto {
  switch (p.tipo) {
    case "webhook_meta":
      return { provider: "meta_official" };
    case "qr_evolution":
    case "evolution_caiu":
      return { provider: "evolution", instanciaId: p.configId ?? null };
    case "zernio_login":
    case "zernio_sem_canal":
      return { provider: "zernio" };
  }
}

/**
 * Configurações > Canais > Contas conectadas.
 *
 * Uma linha por número ou conta (16/10/2026: "o número define a abordagem").
 * Papel, IA e número dos avisos mudam aqui mesmo; nome, instrução própria e
 * modo de funil abrem no diálogo. "Adicionar canal" reusa o assistente de
 * conexão inteiro, quantas vezes for preciso: Evolution + Zernio + Meta ao
 * mesmo tempo é o cenário normal, não a exceção.
 *
 * Avisos de sucesso: só o da janela "Regras deste número" (a instrução e o modo do
 * funil não aparecem na linha). O resto aparece na hora na linha (o papel, o
 * interruptor, o selo dos avisos, a conta indo para Desligadas). Erro avisa sempre.
 *
 * As contas ficam numa lista própria, não na `Tabela` do kit: cada linha tem seletor,
 * interruptor e botões, que a lista do celular da Tabela (título, detalhe e um lado)
 * não comporta.
 */
export function ChannelAccountsPanel() {
  const { isAdmin } = useAuth();
  const { data: contas, isLoading, error, refetch, isFetching } = useChannelAccounts();
  const pedeLogin = useZernioPedeLogin(isAdmin);
  const { data: zernioConfig } = useZernioConfig();
  const [guia, setGuia] = useState<GuiaAberto | null>(null);
  const adicionando = guia !== null;
  const setAdicionando = (abrir: boolean) => setGuia(abrir ? {} : null);
  const [busca, setBusca] = useSearchParams();

  // O topo de Canais, o fim do tour e o convite do canto abrem o guia pelo endereço
  // (`?guia=`): ele abre no passo que falta, e o parâmetro sai do endereço para não
  // reabrir ao voltar.
  const guiaNoEndereco = busca.get("guia");
  useEffect(() => {
    if (!guiaNoEndereco) return;
    const lido = guiaDoEndereco(busca.toString());
    const resto = new URLSearchParams(busca);
    resto.delete("guia");
    resto.delete("instancia");
    setBusca(resto, { replace: true });
    if (!lido || !isAdmin) return;
    setGuia(lido.guia === "escolher" ? {} : { provider: lido.guia, instanciaId: lido.instancia });
    // `busca`/`setBusca` mudam junto com o endereço; o efeito só reage ao `guia` dele.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guiaNoEndereco, isAdmin]);
  // Guarda só o id: a conta editada é sempre a versão atual da lista, não um
  // snapshot que outra aba pode ter deixado para trás.
  const [editandoId, setEditandoId] = useState<string | null>(null);

  if (adicionando) {
    return (
      <div className={s.pilha} data-testid="channel-accounts-wizard">
        <Botao
          variante="discreto"
          tamanho="compacto"
          icone={<ArrowLeft size={18} strokeWidth={1.5} />}
          onClick={() => setAdicionando(false)}
          className="justify-self-start"
        >
          Voltar para as contas
        </Botao>
        <ProviderWizard
          key={`${guia.provider ?? "escolher"}:${guia.instanciaId ?? ""}`}
          inicial={guia.provider ? { provider: guia.provider, instanciaId: guia.instanciaId } : undefined}
          onDone={() => { setAdicionando(false); refetch(); }}
          // Conectou: relê as contas já na conclusão, para o topo de Canais deixar de
          // dizer o que faltava enquanto a pessoa ainda está no assistente.
          onStepChange={(passo) => { if (passo === "done") refetch(); }}
          doneLabel="Voltar para as contas"
          proximo={{ rotulo: "Próximo: ver as conversas", para: "/whatsapp" }}
        />
      </div>
    );
  }

  const lista = contas ?? [];
  const editando = lista.find((c) => c.id === editandoId) ?? null;
  const ativas = lista.filter((c) => c.is_active);
  const desligadas = lista.filter((c) => !c.is_active);
  const linha = (conta: ContaDeCanal) => (
    <ContaLinha
      key={conta.id}
      conta={conta}
      podeEditar={isAdmin}
      pendencia={pendenciaDaConta(conta, { zernioPedeLogin: pedeLogin })}
      onEditar={() => setEditandoId(conta.id)}
      onReconectar={() => setGuia(conta.provider === "evolution" ? { provider: "evolution", instanciaId: conta.evolution_config_id } : {})}
      onResolver={(p) => setGuia(guiaDaConta(p))}
    />
  );

  return (
    <Cartao ariaLabelledby="contas-conectadas-titulo" data-testid="channel-accounts">
      <CartaoTopo
        id="contas-conectadas-titulo"
        titulo="Contas conectadas"
        apoio="Cada número ou conta tem o próprio papel e as próprias regras da IA. A conversa sempre sai pelo número em que entrou."
        acao={
          <div className={s.botoes}>
            <BotaoIcone
              rotulo="Atualizar contas"
              variante="contorno"
              tamanho="compacto"
              icone={<RefreshCw size={18} strokeWidth={1.5} className={isFetching ? "animate-spin" : undefined} />}
              onClick={() => refetch()}
              disabled={isFetching}
            />
            {isAdmin && lista.length > 0 && (
              <Botao
                // Contorno: a ação navy da tela é a do topo (o que falta para conectar).
                variante="contorno"
                tamanho="compacto"
                icone={<Plus size={18} strokeWidth={1.5} />}
                onClick={() => setAdicionando(true)}
                data-testid="channel-accounts-add"
              >
                Adicionar canal
              </Botao>
            )}
          </div>
        }
      />

      {error ? (
        // O testid de erro é o que os e2e procuram para dizer que a tela quebrou.
        <div data-testid="error-state">
          <Aviso
            tom="erro"
            titulo="Não foi possível carregar as contas"
            acao={<Botao variante="contorno" tamanho="compacto" onClick={() => refetch()}>Tentar de novo</Botao>}
          >
            {error instanceof Error ? error.message : "Tente de novo em alguns minutos."}
          </Aviso>
        </div>
      ) : isLoading ? (
        <div className={s.pilha} role="status" aria-label="Carregando as contas">
          <Esqueleto forma="bloco" altura={96} />
          <Esqueleto forma="bloco" altura={96} />
        </div>
      ) : lista.length === 0 ? (
        zernioConfig ? (
          // A chave da Zernio já está salva: falta só entrar na conta de uma rede.
          <EstadoVazio
            nivelTitulo={3}
            forma="lista"
            oQueFalta="Falta conectar um canal"
            porQueImporta="A chave da Zernio já está salva. Falta entrar na conta do WhatsApp ou de outra rede."
            acao={
              isAdmin ? (
                <Botao onClick={() => setGuia({ provider: "zernio" })} data-testid="channel-accounts-add">
                  Conectar um canal
                </Botao>
              ) : null
            }
          />
        ) : (
          <EstadoVazio
            nivelTitulo={3}
            forma="lista"
            oQueFalta="Nenhum canal conectado"
            porQueImporta="Conecte um número de WhatsApp pelo Evolution, pela API oficial da Meta ou pelo Zernio. Depois, adicione quantos precisar."
            acao={
              isAdmin ? (
                <Botao onClick={() => setAdicionando(true)} data-testid="channel-accounts-add">
                  Conectar o primeiro canal
                </Botao>
              ) : null
            }
          />
        )
      ) : (
        <>
          {ativas.length > 0 && (
            <ul className={s.lista} aria-label="Contas ativas" data-testid="channel-accounts-ativas">
              {ativas.map(linha)}
            </ul>
          )}
          {desligadas.length > 0 && (
            <>
              <h3 className={s.subtitulo} id="contas-desligadas-titulo">Desligadas</h3>
              <ul className={s.lista} aria-labelledby="contas-desligadas-titulo" data-testid="channel-accounts-desligadas">
                {desligadas.map(linha)}
              </ul>
            </>
          )}
        </>
      )}

      <ContaDialog conta={editando} onOpenChange={(aberto) => { if (!aberto) setEditandoId(null); }} />
    </Cartao>
  );
}

function ContaLinha({
  conta, podeEditar, pendencia, onEditar, onReconectar, onResolver,
}: {
  conta: ContaDeCanal;
  podeEditar: boolean;
  /** O que falta nesta conta: troca o "Aguardando pareamento" pelo que falta e mostra o botão que resolve. */
  pendencia: PendenciaDoCanal | null;
  onEditar: () => void;
  onReconectar: () => void;
  onResolver: (p: PendenciaDoCanal) => void;
}) {
  const atualizar = useUpdateChannelAccount();
  const definirAvisos = useSetNotificationsAccount();
  const desconectar = useDisconnectChannelAccount();
  const religar = useReactivateChannelAccount();
  const [confirmando, setConfirmando] = useState(false);
  const { Icon, label: nomeDoCanal } = channelMeta(conta.channel);
  const nome = rotuloDaConta(conta);
  const textos = pendencia ? textosDaPendencia(pendencia) : null;
  const estado = textos
    ? { rotulo: textos.linha, tom: (pendencia?.tipo === "evolution_caiu" ? "erro" : "atencao") as TomEstado }
    : estadoDaConta(conta.estado);
  const ocupado = atualizar.isPending || definirAvisos.isPending || desconectar.isPending || religar.isPending;

  const salvar = async (patch: { role?: PapelDaConta; ai_enabled?: boolean }) => {
    try {
      await atualizar.mutateAsync({ id: conta.id, ...patch });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    }
  };

  const usarParaAvisos = async () => {
    try {
      await definirAvisos.mutateAsync(conta.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível definir o número dos avisos.");
    }
  };

  const desligar = async () => {
    try {
      await desconectar.mutateAsync(conta);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível desligar.");
    }
  };

  const voltar = async () => {
    try {
      await religar.mutateAsync(conta);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível religar.");
    }
  };

  const papel = PAPEIS.find((p) => p.value === conta.role) ?? PAPEIS[2];
  const podeAvisar = conta.is_active && conta.channel === "whatsapp" && !conta.notifications_default;

  return (
    <li
      className={s.linha}
      data-desligada={conta.is_active ? undefined : ""}
      data-testid={`channel-account-${conta.id}`}
    >
      <span className={s.icone} aria-hidden="true">
        <Icon size={18} strokeWidth={1.5} />
      </span>
      <div className={s.textos}>
        <span className={s.nome}>{nome}</span>
        <span className={s.detalhe}>
          {PROVIDER_LABEL[conta.provider]} · {nomeDoCanal}
          {conta.detalhe && conta.label.trim() ? ` · ${conta.detalhe}` : ""}
        </span>
        <span className={s.marcas}>
          <span data-testid="status-conta">
            <Estado tom={estado.tom} rotulo={estado.rotulo} />
          </span>
          {conta.notifications_default && (
            <span data-testid="channel-account-notifications-badge">
              <Selo variante="fato" compacto icone={<BellRing size={14} strokeWidth={1.5} />}>
                Envia os avisos
              </Selo>
            </span>
          )}
        </span>
        {conta.ai_instruction.trim() && (
          <p className={s.regras}>Regras deste número: {conta.ai_instruction}</p>
        )}
      </div>

      {podeEditar && (
        <div className={s.acoes}>
          {conta.is_active && pendencia && textos && (
            <Botao
              variante="contorno"
              tamanho="compacto"
              icone={
                pendencia.tipo === "qr_evolution" || pendencia.tipo === "evolution_caiu" ? (
                  <QrCode size={18} strokeWidth={1.5} />
                ) : (
                  <ArrowRight size={18} strokeWidth={1.5} />
                )
              }
              onClick={() => onResolver(pendencia)}
              disabled={ocupado}
              data-testid="channel-account-resolver"
            >
              {textos.acao}
            </Botao>
          )}
          {conta.is_active ? (
            <Botao
              variante={pendencia ? "discreto" : "contorno"}
              tamanho="compacto"
              icone={<Pencil size={18} strokeWidth={1.5} />}
              onClick={onEditar}
              disabled={ocupado}
              aria-label={`Editar ${nome}`}
              data-testid="channel-account-edit"
            >
              Editar
            </Botao>
          ) : conta.provider === "evolution" ? (
            <Botao
              variante="contorno"
              tamanho="compacto"
              icone={<QrCode size={18} strokeWidth={1.5} />}
              onClick={onReconectar}
              disabled={ocupado}
              data-testid="channel-account-reconnect"
            >
              Reconectar pelo QR
            </Botao>
          ) : (
            <Botao
              variante="contorno"
              tamanho="compacto"
              icone={<Power size={18} strokeWidth={1.5} />}
              onClick={voltar}
              carregando={religar.isPending}
              disabled={ocupado && !religar.isPending}
              data-testid="channel-account-reactivate"
            >
              Religar
            </Botao>
          )}
          <MenuDaLinha rotulo={`Mais ações de ${nome}`} testId="channel-account-menu">
            {podeAvisar && (
              <DropdownMenuItem onSelect={usarParaAvisos} disabled={ocupado} data-testid="channel-account-notifications">
                <BellRing className={ICONE_MENU} strokeWidth={1.5} aria-hidden="true" />
                Usar para avisos
              </DropdownMenuItem>
            )}
            {conta.is_active ? (
              <DropdownMenuItem onSelect={() => setConfirmando(true)} disabled={ocupado} data-testid="channel-account-disconnect">
                <Unplug className={ICONE_MENU} strokeWidth={1.5} aria-hidden="true" />
                Desligar
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onSelect={onEditar} disabled={ocupado} data-testid="channel-account-edit">
                <Pencil className={ICONE_MENU} strokeWidth={1.5} aria-hidden="true" />
                Editar
              </DropdownMenuItem>
            )}
          </MenuDaLinha>
        </div>
      )}

      <div className={s.controles}>
        <Escolha id={`papel-${conta.id}`} rotulo="Papel" dica={papel.hint} largura="media">
          <Select
            value={conta.role}
            onValueChange={(v) => salvar({ role: v as PapelDaConta })}
            disabled={!podeEditar || !conta.is_active || ocupado || conta.channel !== "whatsapp"}
          >
            <SelectTrigger id={`papel-${conta.id}`} className={classesCampo.gatilho} data-testid="channel-account-role" aria-label="Papel do número">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PAPEIS.map((p) => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </Escolha>
        <label className={s.interruptor}>
          <Switch
            checked={conta.ai_enabled}
            onCheckedChange={(v) => salvar({ ai_enabled: v })}
            disabled={!podeEditar || !conta.is_active || ocupado}
            aria-label="IA responde por este número"
            data-testid="channel-account-ai"
          />
          IA responde
        </label>
      </div>

      {/* Desligar não se desfaz por aqui (o Evolution volta só pelo QR): pede confirmação. */}
      <AlertDialog open={confirmando} onOpenChange={setConfirmando}>
        <AlertDialogContent data-testid="channel-account-disconnect-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>Desligar "{nome}"?</AlertDialogTitle>
            <AlertDialogDescription>
              O CRM para de receber e de responder por este número, e a IA fica muda nele. As conversas e a
              configuração ficam salvas, e os outros números seguem funcionando.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction onClick={() => void desligar()} data-testid="channel-account-disconnect-confirm">
              Desligar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}

function ContaDialog({ conta, onOpenChange }: { conta: ContaDeCanal | null; onOpenChange: (aberto: boolean) => void }) {
  const atualizar = useUpdateChannelAccount();
  const [label, setLabel] = useState("");
  const [instrucao, setInstrucao] = useState("");
  const [modo, setModo] = useState<ModoFunilDaConta>("inherit");
  const [papel, setPapel] = useState<PapelDaConta>("ambos");
  const [ia, setIa] = useState(true);
  const aberto = !!conta;

  useEffect(() => {
    if (!conta) return;
    setLabel(conta.label);
    setInstrucao(conta.ai_instruction);
    setModo((conta.ai_funnel_mode as ModoFunilDaConta) ?? "inherit");
    setPapel((conta.role as PapelDaConta) ?? "ambos");
    setIa(conta.ai_enabled);
    // Só o id: recarga da lista no meio da edição não pode apagar o que está sendo digitado.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conta?.id]);

  // Avisa: a instrução e o modo do funil que a janela grava não aparecem na linha.
  const gravar = async () => {
    if (!conta) return;
    try {
      await atualizar.mutateAsync({ id: conta.id, label: label.trim(), ai_instruction: instrucao.trim(), ai_funnel_mode: modo, role: papel, ai_enabled: ia });
      onOpenChange(false);
      toast.success("Conta atualizada.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    }
  };

  return (
    <Dialog open={aberto} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Regras deste número</DialogTitle>
          <DialogDescription>
            {conta ? `${PROVIDER_LABEL[conta.provider]} · ${conta.detalhe ?? channelMeta(conta.channel).label}` : ""}. O que não estiver aqui segue Configurações › IA.
          </DialogDescription>
        </DialogHeader>
        <div className={s.pilha}>
          <Campo
            id="conta-label"
            rotulo="Nome na tela"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Ex.: Comercial, Suporte, Número da loja"
            data-testid="channel-account-label"
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Escolha id="conta-papel" rotulo="Papel">
              <Select value={papel} onValueChange={(v) => setPapel(v as PapelDaConta)} disabled={conta?.channel !== "whatsapp"}>
                <SelectTrigger id="conta-papel" className={classesCampo.gatilho} aria-label="Papel do número"><SelectValue /></SelectTrigger>
                <SelectContent>{PAPEIS.map((p) => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}</SelectContent>
              </Select>
            </Escolha>
            <Escolha id="conta-modo" rotulo="Como a IA age no funil">
              <Select value={modo} onValueChange={(v) => setModo(v as ModoFunilDaConta)}>
                <SelectTrigger id="conta-modo" className={classesCampo.gatilho}><SelectValue /></SelectTrigger>
                <SelectContent>{MODOS_FUNIL.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}</SelectContent>
              </Select>
            </Escolha>
          </div>
          <AreaTexto
            id="conta-instrucao"
            rotulo="Instrução extra da IA neste número"
            linhas={4}
            maxCaracteres={4000}
            value={instrucao}
            onChange={(e) => setInstrucao(e.target.value)}
            placeholder="Ex.: este é o número do suporte. Não ofereça produtos novos; resolva o problema e, se não conseguir, transfira para a equipe."
            dica="Vale por cima das regras gerais da IA e do perfil por origem."
            data-testid="channel-account-instruction"
          />
          <label className={s.interruptor}>
            <Switch checked={ia} onCheckedChange={setIa} aria-label="IA responde por este número" />
            IA responde por este número
          </label>
        </div>
        <DialogFooter className="gap-2">
          <Botao variante="contorno" onClick={() => onOpenChange(false)}>Cancelar</Botao>
          <Botao onClick={gravar} carregando={atualizar.isPending} data-testid="channel-account-save">
            Salvar
          </Botao>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
