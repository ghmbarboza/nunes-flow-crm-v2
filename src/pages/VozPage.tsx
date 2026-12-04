import { useMemo, useState, type CSSProperties } from "react";
import { useSearchParams } from "react-router-dom";
import { Eye, Megaphone, Pause, PhoneCall, PhoneOff, Play, XCircle } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AreaTexto, Botao, CabecalhoDaTela, Campo, Cartao, Esqueleto, Estado, EstadoVazio, Pagina, Tabela, type ColunaDaTabela,
} from "@/components/via";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import { ErrorState } from "@/components/ErrorState";
import { AgenteDeVoz } from "@/components/voz/AgenteDeVoz";
import { ConectarVoz } from "@/components/voz/ConectarVoz";
import { DetalheDaLigacao } from "@/components/voz/DetalheDaLigacao";
import { NumerosDaVoz } from "@/components/voz/NumerosDaVoz";
import { SeletorDeSecao } from "@/components/voz/SeletorDeSecao";
import {
  andamentoDaCampanha, avisarErro, categoriaDaLigacao, dataEHora, direcaoDaLigacao, duracaoLegivel, estadoDaCampanha, estadoDaLigacao,
  ligacaoViva, nomeDaLigacao, podeLigar, resumoDaVoz, secaoDoEndereco, vozPronta, type Secao,
} from "@/components/voz/formato";
import { ESCOLHA, s } from "@/components/voz/estilos";
import { CampoDeEscolha, TopoDoBloco } from "@/components/voz/pecas";
import { useAuth } from "@/hooks/useAuth";
import { useContactOptions } from "@/hooks/useAgenda";
import {
  useCalls, useCreateVoiceCampaign, useRecordingUrl, useSetCampaignStatus, useVoiceAction, useVoiceCampaigns, useVoiceStatus,
  type Call, type VoiceCampaign, type VoiceStatus,
} from "@/hooks/useVoz";
import { dataCurta } from "@/lib/format";

const SEM_CONTATO = "__none__";
const QUALQUER_NUMERO = "__any__";
const ICONE_MENU = "mr-2 h-4 w-4";

/** O nome completo de um contato da busca. */
function nomeDoContato(c: { first_name: string; last_name: string | null }) {
  return [c.first_name, c.last_name].filter(Boolean).join(" ");
}

/** Voz: números Twilio ligados ao ElevenLabs, o agente de voz, as ligações (ao vivo) e as campanhas. */
export default function VozPage() {
  const [params, setParams] = useSearchParams();
  const secao = secaoDoEndereco(params.get("secao"));
  // Trocar de seção não é um passo no histórico: o "voltar" sai da Voz.
  const trocar = (v: Secao) => {
    const p = new URLSearchParams(params);
    p.set("secao", v);
    setParams(p, { replace: true });
  };
  const { data: status, isLoading, error } = useVoiceStatus();
  const pronta = !!status && vozPronta(status);

  return (
    <AppShell>
      <div data-testid="voz-page">
        <Pagina>
          <CabecalhoDaTela titulo="Voz" resumo={status ? resumoDaVoz(status) : undefined}>
            {pronta ? <SeletorDeSecao valor={secao} aoMudar={trocar} /> : null}
          </CabecalhoDaTela>

          <div data-entrada style={{ "--via-ordem": 2 } as CSSProperties}>
            {error ? (
              <ErrorState title="Não foi possível carregar a voz" error={error} />
            ) : isLoading || !status ? (
              <Esqueleto forma="bloco" altura={160} raio="card" rotulo="Carregando a voz" />
            ) : !pronta ? (
              <ConectarVoz status={status} />
            ) : secao === "numeros" ? (
              <NumerosDaVoz status={status} />
            ) : secao === "agente" ? (
              <AgenteDeVoz status={status} />
            ) : secao === "campanhas" ? (
              <Campanhas status={status} />
            ) : (
              <Ligacoes status={status} />
            )}
          </div>
        </Pagina>
      </div>
    </AppShell>
  );
}

/**
 * Ligar e acompanhar. Sem aviso de sucesso: a ligação nova aparece no topo da lista
 * (ao vivo) e brilha. A linha abre a ligação inteira (resumo, transcrição, gravação).
 */
function Ligacoes({ status }: { status: VoiceStatus }) {
  const { data: ligacoes, isLoading } = useCalls();
  const acao = useVoiceAction();
  const gravacao = useRecordingUrl();
  const [busca, setBusca] = useState("");
  const { data: contatos } = useContactOptions(busca);
  const [contato, setContato] = useState("");
  const [instrucao, setInstrucao] = useState("");
  const [ligando, setLigando] = useState(false);
  const [encerrando, setEncerrando] = useState<string | null>(null);
  const [destaque, setDestaque] = useState<string | null>(null);
  const [abertaId, setAbertaId] = useState<string | null>(null);
  const pronto = podeLigar(status);
  // A janela lê da lista ao vivo: a ligação em andamento muda de estado com ela aberta.
  const aberta = (ligacoes ?? []).find((c) => c.id === abertaId) ?? null;

  const ligar = async () => {
    setLigando(true);
    try {
      const r = await acao.mutateAsync({ action: "call_outbound", contact_id: contato, instruction: instrucao });
      setInstrucao("");
      if (typeof r.call_id === "string") setDestaque(r.call_id);
    } catch (e) {
      avisarErro("Não foi possível ligar.", e);
    } finally {
      setLigando(false);
    }
  };

  const ouvir = async (c: Call) => {
    if (!c.recording_path) return;
    try {
      window.open(await gravacao.mutateAsync(c.recording_path), "_blank", "noopener,noreferrer");
    } catch (e) {
      avisarErro("Não foi possível abrir a gravação.", e);
    }
  };

  const encerrar = async (c: Call) => {
    setEncerrando(c.id);
    try {
      await acao.mutateAsync({ action: "call_cancel", call_id: c.id });
    } catch (e) {
      avisarErro("Não foi possível encerrar a ligação.", e);
    } finally {
      setEncerrando(null);
    }
  };

  const estadoNaCelula = (c: Call) => {
    const { tom, rotulo } = estadoDaLigacao(c);
    return (
      <span className="flex items-center">
        <Estado tom={tom} rotulo={rotulo} />
      </span>
    );
  };

  const colunas: ColunaDaTabela<Call>[] = [
    {
      id: "contato",
      titulo: "Contato",
      principal: true,
      celula: (c) => (
        <span className={s.celulaDupla}>
          <span className={s.celulaTitulo}>{nomeDaLigacao(c)}</span>
          {c.summary ? <span className={s.celulaApoio}>{c.summary}</span> : null}
        </span>
      ),
    },
    { id: "tipo", titulo: "Tipo", esconderAbaixoDe: 1280, celula: direcaoDaLigacao },
    { id: "quando", titulo: "Quando", celula: (c) => dataEHora(c.created_at) },
    { id: "duracao", titulo: "Duração", numero: true, celula: (c) => duracaoLegivel(c.duration_seconds) },
    { id: "situacao", titulo: "Situação", celula: estadoNaCelula },
    { id: "resultado", titulo: "Resultado", esconderAbaixoDe: 1440, celula: (c) => categoriaDaLigacao(c) ?? "" },
  ];

  return (
    <div className={s.secao} data-testid="voz-ligacoes">
      <Cartao ariaLabelledby="voz-ligar-titulo">
        <TopoDoBloco
          id="voz-ligar-titulo"
          titulo="Ligar para um contato"
          apoio={pronto ? "A IA liga agora e registra a conversa na ficha." : "Para ligar, conecte um número ao agente em Números e sincronize o agente de voz."}
        />
        <div className={s.grade} data-colunas="3">
          <Campo
            id="voz-ligar-busca"
            rotulo="Buscar contato"
            placeholder="Primeiro nome"
            autoComplete="off"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            data-testid="voz-ligar-busca"
          />
          <CampoDeEscolha id="voz-ligar-contato" rotulo="Contato">
            <Select value={contato || SEM_CONTATO} onValueChange={(v) => setContato(v === SEM_CONTATO ? "" : v)}>
              <SelectTrigger id="voz-ligar-contato" className={ESCOLHA} aria-label="Contato" data-testid="voz-ligar-contato">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={SEM_CONTATO}>Escolha o contato</SelectItem>
                {(contatos ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{nomeDoContato(c)}</SelectItem>)}
              </SelectContent>
            </Select>
          </CampoDeEscolha>
          <Campo
            id="voz-ligar-motivo"
            rotulo="Motivo da ligação (opcional)"
            autoComplete="off"
            value={instrucao}
            onChange={(e) => setInstrucao(e.target.value)}
          />
        </div>
        <div className={s.botoes}>
          <Botao
            icone={<PhoneCall size={18} strokeWidth={1.75} />}
            onClick={ligar}
            disabled={!pronto || !contato}
            carregando={ligando}
            data-testid="voz-ligar"
          >
            Ligar pela IA
          </Botao>
        </div>
      </Cartao>

      <section className={s.secao} aria-labelledby="voz-ligacoes-titulo">
        <TopoDoBloco id="voz-ligacoes-titulo" titulo="Ligações" apoio="As em andamento e o histórico." />
        <Tabela<Call>
          rotulo="Ligações"
          linhas={ligacoes ?? []}
          chave={(c) => c.id}
          colunas={colunas}
          carregando={isLoading}
          destaque={destaque}
          aoAbrir={(c) => setAbertaId(c.id)}
          vazio={
            <EstadoVazio
              forma="tabela"
              oQueFalta="Nenhuma ligação ainda"
              porQueImporta="As ligações feitas e recebidas pela IA aparecem aqui, com resumo e transcrição."
              acao={null}
              nivelTitulo={3}
            />
          }
          acoes={(c) => (
            <MenuDaLinha rotulo={`Ações para a ligação com ${nomeDaLigacao(c)}`} testId="voz-ligacao-acoes">
              <DropdownMenuItem onSelect={() => setAbertaId(c.id)}>
                <Eye className={ICONE_MENU} strokeWidth={1.5} />
                Ver a ligação
              </DropdownMenuItem>
              {c.recording_path ? (
                <DropdownMenuItem onSelect={() => void ouvir(c)}>
                  <Play className={ICONE_MENU} strokeWidth={1.5} />
                  Ouvir gravação
                </DropdownMenuItem>
              ) : null}
              {ligacaoViva(c) ? (
                <DropdownMenuItem onSelect={() => void encerrar(c)}>
                  <PhoneOff className={ICONE_MENU} strokeWidth={1.5} />
                  Encerrar ligação
                </DropdownMenuItem>
              ) : null}
            </MenuDaLinha>
          )}
          celular={{
            titulo: nomeDaLigacao,
            detalhe: (c) => [direcaoDaLigacao(c), dataEHora(c.created_at), duracaoLegivel(c.duration_seconds)].filter(Boolean).join(" · "),
            lado: estadoNaCelula,
          }}
          atributosDaLinha={(c) => ({ "data-testid": `voz-ligacao-${c.id}` })}
          data-via-mask
          testId="voz-lista-ligacoes"
        />
      </section>

      <DetalheDaLigacao
        ligacao={aberta}
        aoFechar={() => setAbertaId(null)}
        aoOuvir={ouvir}
        aoEncerrar={encerrar}
        ouvindo={gravacao.isPending}
        encerrando={!!aberta && encerrando === aberta.id}
      />
    </div>
  );
}

const FORM_VAZIO = { name: "", instruction: "", phone_number_id: "", max_concurrent: 2, busca: "", selecionados: [] as string[] };

/**
 * Criar, acompanhar, pausar e retomar campanhas. Sem aviso de sucesso: a campanha nova
 * aparece na lista e brilha, e pausar ou retomar troca a situação na linha. Cancelar não
 * se desfaz: pede confirmação.
 */
function Campanhas({ status }: { status: VoiceStatus }) {
  const { isAdmin } = useAuth();
  const { data: campanhas, isLoading } = useVoiceCampaigns();
  const criar = useCreateVoiceCampaign();
  const mudar = useSetCampaignStatus();
  const [form, setForm] = useState(FORM_VAZIO);
  const [destaque, setDestaque] = useState<string | null>(null);
  const [cancelando, setCancelando] = useState<VoiceCampaign | null>(null);
  const { data: contatos } = useContactOptions(form.busca);
  const numeros = useMemo(() => status.numbers.filter((n) => n.elevenlabs_phone_number_id && n.outbound_enabled), [status.numbers]);

  const gravar = async () => {
    try {
      const id = await criar.mutateAsync({
        name: form.name,
        instruction: form.instruction,
        phone_number_id: form.phone_number_id || null,
        contact_ids: form.selecionados,
        max_concurrent: form.max_concurrent,
      });
      setForm(FORM_VAZIO);
      setDestaque(id);
    } catch (e) {
      avisarErro("Não foi possível criar a campanha.", e);
    }
  };

  const trocarStatus = async (c: VoiceCampaign, novo: "running" | "paused" | "canceled", oQueFalhou: string) => {
    try {
      await mudar.mutateAsync({ id: c.id, status: novo });
    } catch (e) {
      avisarErro(oQueFalhou, e);
    }
  };

  const confirmarCancelamento = () => {
    const alvo = cancelando;
    setCancelando(null);
    if (alvo) void trocarStatus(alvo, "canceled", "Não foi possível cancelar a campanha.");
  };

  const marcar = (id: string) =>
    setForm((f) => ({
      ...f,
      selecionados: f.selecionados.includes(id) ? f.selecionados.filter((x) => x !== id) : [...f.selecionados, id],
    }));

  const estadoNaCelula = (c: VoiceCampaign) => {
    const { tom, rotulo } = estadoDaCampanha(c.status);
    return (
      <span className="flex items-center">
        <Estado tom={tom} rotulo={rotulo} />
      </span>
    );
  };

  const colunas: ColunaDaTabela<VoiceCampaign>[] = [
    {
      id: "nome",
      titulo: "Campanha",
      celula: (c) => (
        <span className={s.celulaDupla}>
          <span className={s.celulaTitulo}>{c.name}</span>
          {c.instruction ? <span className={s.celulaApoio}>{c.instruction}</span> : null}
        </span>
      ),
    },
    { id: "andamento", titulo: "Andamento", celula: andamentoDaCampanha },
    { id: "criada", titulo: "Criada", esconderAbaixoDe: 1280, celula: (c) => dataCurta(c.created_at) },
    { id: "situacao", titulo: "Situação", celula: estadoNaCelula },
  ];

  const podeMudar = (c: VoiceCampaign) => isAdmin && (c.status === "running" || c.status === "paused");
  const qtd = form.selecionados.length;

  return (
    <div className={s.secao} data-testid="voz-campanhas">
      {isAdmin ? (
        <Cartao ariaLabelledby="voz-campanha-titulo">
          <TopoDoBloco
            id="voz-campanha-titulo"
            titulo="Nova campanha de ligações"
            apoio={`A IA liga para cada contato escolhido, até ${form.max_concurrent} ao mesmo tempo, e registra o resultado na ficha.`}
          />
          <div className={s.grade} data-colunas="3">
            <Campo
              id="voz-campanha-nome"
              rotulo="Nome"
              autoComplete="off"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              data-testid="voz-campanha-nome"
            />
            <CampoDeEscolha id="voz-campanha-numero" rotulo="Número">
              <Select
                value={form.phone_number_id || QUALQUER_NUMERO}
                onValueChange={(v) => setForm({ ...form, phone_number_id: v === QUALQUER_NUMERO ? "" : v })}
              >
                <SelectTrigger id="voz-campanha-numero" className={ESCOLHA} aria-label="Número" data-testid="voz-campanha-numero">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={QUALQUER_NUMERO}>Qualquer número pronto</SelectItem>
                  {numeros.map((n) => <SelectItem key={n.id} value={n.id}>{n.e164}</SelectItem>)}
                </SelectContent>
              </Select>
            </CampoDeEscolha>
            <Campo
              id="voz-campanha-simultaneas"
              rotulo="Ligações ao mesmo tempo"
              type="number"
              inputMode="numeric"
              min={1}
              max={10}
              value={form.max_concurrent}
              onChange={(e) => setForm({ ...form, max_concurrent: Number(e.target.value) || 2 })}
            />
          </div>
          <AreaTexto
            id="voz-campanha-instrucao"
            rotulo="O que a IA deve fazer nesta ligação"
            linhas={2}
            value={form.instruction}
            onChange={(e) => setForm({ ...form, instruction: e.target.value })}
            placeholder="Ex.: convidar para o evento de sábado e confirmar presença"
          />
          <fieldset className="grid min-w-0 gap-2">
            <legend className={s.rotulo}>
              Contatos <span className={s.apoio}>({qtd === 1 ? "1 escolhido" : `${qtd} escolhidos`})</span>
            </legend>
            <Campo
              id="voz-campanha-busca"
              rotulo="Buscar contatos"
              rotuloOculto
              placeholder="Buscar pelo primeiro nome"
              autoComplete="off"
              value={form.busca}
              onChange={(e) => setForm({ ...form, busca: e.target.value })}
              data-testid="voz-campanha-busca"
            />
            {(contatos ?? []).length === 0 ? (
              <p className={s.apoio}>Nenhum contato com esse nome.</p>
            ) : (
              <ul className={s.escolhas} aria-label="Contatos para a campanha" data-testid="voz-campanha-contatos" data-via-mask>
                {(contatos ?? []).map((c) => (
                  <li key={c.id}>
                    <label className={s.escolha}>
                      <input type="checkbox" checked={form.selecionados.includes(c.id)} onChange={() => marcar(c.id)} />
                      {nomeDoContato(c)}
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </fieldset>
          <div className={s.botoes}>
            <Botao
              icone={<Megaphone size={18} strokeWidth={1.75} />}
              onClick={gravar}
              disabled={!form.name.trim() || qtd === 0}
              carregando={criar.isPending}
              data-testid="voz-campanha-criar"
            >
              Iniciar campanha
            </Botao>
          </div>
        </Cartao>
      ) : (
        <p className={s.apoio}>Só um administrador cria campanhas. Aqui você acompanha o andamento.</p>
      )}

      <section className={s.secao} aria-labelledby="voz-campanhas-titulo">
        <TopoDoBloco id="voz-campanhas-titulo" titulo="Campanhas" />
        <Tabela<VoiceCampaign>
          rotulo="Campanhas"
          linhas={campanhas ?? []}
          chave={(c) => c.id}
          colunas={colunas}
          carregando={isLoading}
          destaque={destaque}
          vazio={
            <EstadoVazio
              forma="tabela"
              oQueFalta="Nenhuma campanha ainda"
              porQueImporta="Uma campanha liga para uma lista de contatos, alguns de cada vez."
              acao={null}
              nivelTitulo={3}
            />
          }
          acoes={isAdmin ? (c) =>
            podeMudar(c) ? (
              <MenuDaLinha rotulo={`Ações para ${c.name}`} testId="voz-campanha-acoes">
                {c.status === "running" ? (
                  <DropdownMenuItem onSelect={() => void trocarStatus(c, "paused", "Não foi possível pausar a campanha.")}>
                    <Pause className={ICONE_MENU} strokeWidth={1.5} />
                    Pausar campanha
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem onSelect={() => void trocarStatus(c, "running", "Não foi possível retomar a campanha.")}>
                    <Play className={ICONE_MENU} strokeWidth={1.5} />
                    Retomar campanha
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={() => setCancelando(c)}>
                  <XCircle className={ICONE_MENU} strokeWidth={1.5} />
                  Cancelar campanha
                </DropdownMenuItem>
              </MenuDaLinha>
            ) : null : undefined
          }
          celular={{
            titulo: (c) => c.name,
            detalhe: andamentoDaCampanha,
            lado: estadoNaCelula,
          }}
          atributosDaLinha={(c) => ({ "data-testid": `voz-campanha-${c.id}` })}
          testId="voz-lista-campanhas"
        />
      </section>

      <AlertDialog open={!!cancelando} onOpenChange={(aberto) => !aberto && setCancelando(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancelar esta campanha?</AlertDialogTitle>
            <AlertDialogDescription>
              {cancelando ? `"${cancelando.name}" para de ligar. As ligações já feitas continuam no histórico.` : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction onClick={confirmarCancelamento} data-testid="voz-campanha-cancelar-confirmar">
              Cancelar campanha
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
