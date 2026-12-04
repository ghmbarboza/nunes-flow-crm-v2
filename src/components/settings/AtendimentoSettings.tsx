import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { MessageSquareText, Pencil, Plus, Trash2, Upload } from "lucide-react";
import {
  AreaTexto, Botao, Campo, Cartao, CartaoTopo, CONSULTA_DO_CELULAR, Esqueleto, EstadoVazio, Selo, Tabela,
  useMidia, type ColunaDaTabela,
} from "@/components/via";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  normalizarAtalho, useDeleteQuickReply, useImportQuickReplies, useQuickReplies, useSaveQuickReply,
  type QuickReply,
} from "@/hooks/useQuickReplies";
import { useResultadoNaLista, type Salvo } from "@/hooks/useResultadoNaLista";
import { SLA_CHANNELS, useSaveSlaConfig, useSlaConfig } from "@/hooks/useSla";
import { NPS_CHANNELS, useNpsConfig, useSaveNpsConfig } from "@/hooks/useNps";
import { ConnectedChannelsFieldset } from "@/components/settings/ConnectedChannelsFieldset";
import { Interruptor, Variavel } from "./agenda/pecas";
import { s } from "./agenda/estilos";
import { parseCsv } from "@/lib/csv";
import { FRASE_DAS_COLUNAS, fraseDaImportacao } from "./atendimento/importacao";

/**
 * Tempo de resposta (o SLA): limites de primeira resposta e resolução, percentual de
 * alerta e canais cobertos. O registro em si é gravado por gatilhos no banco; a
 * conversa usa esta configuração para colorir o relógio. Grava só no "Salvar".
 */
function SlaSection() {
  const { data: config, isLoading } = useSlaConfig();
  const salvar = useSaveSlaConfig();

  const [form, setForm] = useState({
    is_active: true,
    first_response_minutes: "30",
    resolution_hours: "24",
    alert_threshold_percent: "80",
    active_channels: ["whatsapp"] as string[],
  });

  useEffect(() => {
    if (!config) return;
    setForm({
      is_active: config.is_active,
      first_response_minutes: String(config.first_response_minutes),
      resolution_hours: String(config.resolution_hours),
      alert_threshold_percent: String(config.alert_threshold_percent),
      active_channels: config.active_channels ?? ["whatsapp"],
    });
  }, [config]);

  const alternarCanal = (channel: string, marcado: boolean) => {
    setForm((f) => ({
      ...f,
      active_channels: marcado
        ? [...f.active_channels, channel]
        : f.active_channels.filter((c) => c !== channel),
    }));
  };

  // Fica o aviso: nada na tela muda ao salvar um formulário.
  const submeter = async () => {
    try {
      await salvar.mutateAsync({
        is_active: form.is_active,
        first_response_minutes: Math.max(1, Number(form.first_response_minutes) || 30),
        resolution_hours: Math.max(1, Number(form.resolution_hours) || 24),
        alert_threshold_percent: Math.min(100, Math.max(1, Number(form.alert_threshold_percent) || 80)),
        active_channels: form.active_channels,
      });
      toast.success("Tempo de resposta salvo.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar o tempo de resposta.");
    }
  };

  const topo = (
    <CartaoTopo
      id="atendimento-sla-titulo"
      titulo="Tempo de resposta"
      apoio="A conversa esperando resposta ganha um relógio: verde no prazo, amarelo no alerta e vermelho quando passa. No painel, é o SLA."
    />
  );

  if (isLoading) {
    return (
      <Cartao ariaLabelledby="atendimento-sla-titulo">
        {topo}
        <Esqueleto forma="bloco" altura={160} rotulo="Carregando o tempo de resposta" />
      </Cartao>
    );
  }

  return (
    <Cartao ariaLabelledby="atendimento-sla-titulo" data-testid="atendimento-sla">
      {topo}
      <Interruptor
        id="sla-ativo"
        rotulo="Acompanhar o tempo de resposta"
        ligado={form.is_active}
        aoMudar={(v) => setForm({ ...form, is_active: v })}
        testId="sla-ativo"
      />

      <div className={s.grade} data-colunas="3">
        <Campo
          id="sla-first-response"
          rotulo="Primeira resposta (minutos)"
          type="number"
          inputMode="numeric"
          min="1"
          value={form.first_response_minutes}
          onChange={(e) => setForm({ ...form, first_response_minutes: e.target.value })}
          data-testid="sla-first-response"
        />
        <Campo
          id="sla-resolution"
          rotulo="Resolver em até (horas)"
          type="number"
          inputMode="numeric"
          min="1"
          value={form.resolution_hours}
          onChange={(e) => setForm({ ...form, resolution_hours: e.target.value })}
        />
        <Campo
          id="sla-threshold"
          rotulo="Alertar ao chegar em (% do prazo)"
          type="number"
          inputMode="numeric"
          min="1"
          max="100"
          value={form.alert_threshold_percent}
          onChange={(e) => setForm({ ...form, alert_threshold_percent: e.target.value })}
        />
      </div>

      <ConnectedChannelsFieldset
        legend="Canais acompanhados"
        allowed={SLA_CHANNELS}
        selected={form.active_channels}
        onToggle={(channel, checked) => alternarCanal(channel, checked)}
        testIdPrefix="sla"
      />

      <div className={s.botoes}>
        <Botao onClick={submeter} carregando={salvar.isPending} data-testid="sla-salvar">
          Salvar tempo de resposta
        </Botao>
      </div>
    </Cartao>
  );
}

/**
 * Pesquisa de satisfação (o NPS) ao encerrar a conversa: pergunta, agradecimento,
 * espera e canais. O envio é o nps-dispatcher (a cada minuto); a nota de 0 a 10 é
 * registrada por gatilho no banco. Grava só no "Salvar".
 */
function NpsSection() {
  const { data: config, isLoading } = useNpsConfig();
  const salvar = useSaveNpsConfig();

  const [form, setForm] = useState({
    is_active: false,
    message: "De 0 a 10, qual a chance de você recomendar {{company}} para um amigo?",
    thank_you_message: "Obrigado pelo seu feedback!",
    delay_minutes: "5",
    active_channels: ["whatsapp"] as string[],
  });

  useEffect(() => {
    if (!config) return;
    setForm({
      is_active: config.is_active,
      message: config.message,
      thank_you_message: config.thank_you_message,
      delay_minutes: String(config.delay_minutes),
      active_channels: config.active_channels ?? ["whatsapp"],
    });
  }, [config]);

  const alternarCanal = (channel: string, marcado: boolean) => {
    setForm((f) => ({
      ...f,
      active_channels: marcado
        ? [...f.active_channels, channel]
        : f.active_channels.filter((c) => c !== channel),
    }));
  };

  // Fica o aviso: nada na tela muda ao salvar um formulário.
  const submeter = async () => {
    if (!form.message.trim()) {
      toast.error("Escreva a pergunta da pesquisa.");
      return;
    }
    try {
      await salvar.mutateAsync({
        is_active: form.is_active,
        message: form.message.trim(),
        thank_you_message: form.thank_you_message.trim() || "Obrigado pelo seu feedback!",
        delay_minutes: Math.max(1, Number(form.delay_minutes) || 5),
        active_channels: form.active_channels,
      });
      toast.success("Pesquisa de satisfação salva.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar a pesquisa de satisfação.");
    }
  };

  const topo = (
    <CartaoTopo
      id="atendimento-nps-titulo"
      titulo="Pesquisa de satisfação"
      apoio="Ao encerrar a conversa, o contato recebe a pergunta de 0 a 10. A nota vai para o relatório de NPS do painel."
    />
  );

  if (isLoading) {
    return (
      <Cartao ariaLabelledby="atendimento-nps-titulo">
        {topo}
        <Esqueleto forma="bloco" altura={160} rotulo="Carregando a pesquisa de satisfação" />
      </Cartao>
    );
  }

  return (
    <Cartao ariaLabelledby="atendimento-nps-titulo" data-testid="atendimento-nps">
      {topo}
      <Interruptor
        id="nps-ativo"
        rotulo="Enviar a pesquisa ao encerrar a conversa"
        ligado={form.is_active}
        aoMudar={(v) => setForm({ ...form, is_active: v })}
        testId="nps-ativo"
      />

      <AreaTexto
        id="nps-message"
        rotulo="Pergunta"
        linhas={2}
        dica={<><Variavel nome="company" /> vira o nome da empresa.</>}
        value={form.message}
        onChange={(e) => setForm({ ...form, message: e.target.value })}
        data-testid="nps-message"
      />

      <div className={s.grade} data-colunas="2">
        <Campo
          id="nps-delay"
          rotulo="Esperar depois de encerrar (minutos)"
          type="number"
          inputMode="numeric"
          min="1"
          value={form.delay_minutes}
          onChange={(e) => setForm({ ...form, delay_minutes: e.target.value })}
        />
        <Campo
          id="nps-thanks"
          rotulo="Agradecimento depois da nota"
          value={form.thank_you_message}
          onChange={(e) => setForm({ ...form, thank_you_message: e.target.value })}
        />
      </div>

      <ConnectedChannelsFieldset
        legend="Canais onde a pesquisa é enviada"
        allowed={NPS_CHANNELS}
        selected={form.active_channels}
        onToggle={(channel, checked) => alternarCanal(channel, checked)}
        testIdPrefix="nps"
      />

      <div className={s.botoes}>
        <Botao onClick={submeter} carregando={salvar.isPending} data-testid="nps-salvar">
          Salvar pesquisa
        </Botao>
      </div>
    </Cartao>
  );
}

/** O atalho é único na organização: é a chave da linha e o que acha a linha salva. */
const chaveDaResposta = (r: QuickReply) => r.shortcut;

/** A lista não tem filtro: o salvo só fica fora dela se a consulta não o trouxe. */
function avisoDaResposta(_registro: QuickReply | null, salvo: Salvo) {
  return salvo.criado ? "Resposta criada." : "Resposta salva.";
}

/**
 * Configurações > Respostas rápidas: primeiro as respostas (o "/" da conversa), depois o
 * tempo de resposta (SLA) e a pesquisa de satisfação (NPS), cada um na sua seção.
 *
 * As respostas são da organização inteira: qualquer pessoa usa, qualquer uma cadastra.
 * Variáveis da mensagem: {{contact.first_name}}, {{contact.last_name}}, {{contact.name}}.
 */
export default function AtendimentoSettings() {
  return (
    <div className={s.secoes}>
      <RespostasRapidas />
      <SlaSection />
      <NpsSection />
    </div>
  );
}

function RespostasRapidas() {
  const { data: respostas, isLoading, dataUpdatedAt } = useQuickReplies();
  const salvar = useSaveQuickReply();
  const excluir = useDeleteQuickReply();
  const importar = useImportQuickReplies();
  const noCelular = useMidia(CONSULTA_DO_CELULAR);

  const [formOpen, setFormOpen] = useState(false);
  const [editando, setEditando] = useState<QuickReply | null>(null);
  const [form, setForm] = useState({ shortcut: "", title: "", message: "", category: "" });
  const [apagando, setApagando] = useState<QuickReply | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const lista = respostas ?? [];

  // Depois de salvar: a linha brilha e vem para a vista, sem aviso solto.
  const { marcar, destaque } = useResultadoNaLista({
    todos: respostas,
    versao: dataUpdatedAt,
    visiveis: lista,
    chave: chaveDaResposta,
    avisoSeEscondido: avisoDaResposta,
  });

  const abrirNova = () => {
    setEditando(null);
    setForm({ shortcut: "", title: "", message: "", category: "" });
    setFormOpen(true);
  };

  const abrirEdicao = (r: QuickReply) => {
    setEditando(r);
    setForm({ shortcut: r.shortcut, title: r.title, message: r.message, category: r.category ?? "" });
    setFormOpen(true);
  };

  const submeter = async () => {
    if (!form.shortcut.trim() || !form.title.trim() || !form.message.trim()) {
      toast.error("Atalho, título e mensagem são obrigatórios.");
      return;
    }
    const desde = Date.now();
    try {
      await salvar.mutateAsync({
        id: editando?.id,
        shortcut: form.shortcut,
        title: form.title.trim(),
        message: form.message,
        category: form.category.trim() || null,
        is_active: editando?.is_active ?? true,
      });
      setFormOpen(false);
      marcar({ id: normalizarAtalho(form.shortcut), criado: !editando, desde });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar a resposta.");
    }
  };

  // Sem aviso de sucesso: a linha some da lista, e isso já diz que deu certo.
  const confirmarExclusao = async () => {
    if (!apagando) return;
    try {
      await excluir.mutateAsync(apagando.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível excluir.");
    } finally {
      setApagando(null);
    }
  };

  // Fica o aviso da importação: ela diz quantas entraram e quantas ficaram de fora.
  const importarCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const { headers, rows } = parseCsv(await file.text());
      const idx = (nome: string) => headers.findIndex((h) => h.trim().toLowerCase() === nome);
      const iShortcut = idx("shortcut");
      const iTitle = idx("title");
      const iMessage = idx("message");
      const iCategory = idx("category");
      if (iShortcut < 0 || iTitle < 0 || iMessage < 0) {
        toast.error(FRASE_DAS_COLUNAS);
        return;
      }
      const { importadas, ignoradas } = await importar.mutateAsync(
        rows.map((r) => ({
          shortcut: r[iShortcut] ?? "",
          title: r[iTitle] ?? "",
          message: r[iMessage] ?? "",
          category: iCategory >= 0 ? r[iCategory] : null,
        })),
      );
      toast.success(fraseDaImportacao(importadas, ignoradas));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível importar a planilha.");
    }
  };

  // O interruptor grava na hora, como hoje (a falha silenciosa é da trilha Bugs: CFG-17).
  const interruptor = (r: QuickReply) => (
    <Switch
      aria-label={`Ativar a resposta /${r.shortcut}`}
      checked={r.is_active}
      onCheckedChange={(v) =>
        salvar.mutate({ id: r.id, shortcut: r.shortcut, title: r.title, message: r.message, category: r.category, is_active: v })
      }
    />
  );

  const colunas: ColunaDaTabela<QuickReply>[] = [
    {
      id: "atalho",
      titulo: "Atalho",
      principal: true,
      celula: (r) => <span className="font-medium">/{r.shortcut}</span>,
    },
    {
      id: "titulo",
      titulo: "Título",
      celula: (r) => <span className="block max-w-56 truncate">{r.title}</span>,
    },
    {
      id: "mensagem",
      titulo: "Mensagem",
      esconderAbaixoDe: 1280,
      celula: (r) => <span className="block max-w-72 truncate">{r.message}</span>,
    },
    {
      id: "categoria",
      titulo: "Categoria",
      celula: (r) => (r.category ? <Selo compacto>{r.category}</Selo> : null),
    },
    { id: "ativa", titulo: "Ativa", interativa: true, celula: interruptor },
  ];

  const vazio = (
    <EstadoVazio
      compacto
      nivelTitulo={3}
      icone={<MessageSquareText size={20} strokeWidth={1.5} />}
      oQueFalta="Nenhuma resposta rápida ainda"
      porQueImporta="Cadastre o que o time manda todo dia, como proposta, preço e o link do site. Na conversa, fica a um / de distância."
      acao={
        <Botao tamanho="compacto" icone={<Plus size={18} strokeWidth={1.75} />} onClick={abrirNova}>
          Criar a primeira
        </Botao>
      }
    />
  );

  return (
    <section className={s.secoes} aria-labelledby="atendimento-respostas-titulo" data-testid="atendimento-respostas">
      <CartaoTopo
        id="atendimento-respostas-titulo"
        titulo="Suas respostas"
        apoio="Na conversa, quem atende digita / e escolhe da lista."
        acao={
          <>
            {/* À vista, com o giro enquanto importa (num menu de um item só, o sinal sumia). */}
            <Botao
              variante="contorno"
              tamanho="compacto"
              icone={<Upload size={18} strokeWidth={1.5} />}
              onClick={() => fileRef.current?.click()}
              carregando={importar.isPending}
              data-testid="quick-reply-importar"
            >
              Importar planilha
            </Botao>
            {/* Com a lista vazia, a ação principal é o "Criar a primeira" do vazio: um botão principal só. */}
            {lista.length > 0 && (
              <Botao
                tamanho="compacto"
                icone={<Plus size={18} strokeWidth={1.75} />}
                onClick={abrirNova}
                data-testid="quick-reply-nova"
              >
                Nova resposta
              </Botao>
            )}
          </>
        }
      />
      <input
        ref={fileRef}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        onChange={importarCsv}
        data-testid="quick-reply-arquivo"
      />

      <Tabela<QuickReply>
        rotulo="Respostas rápidas"
        linhas={lista}
        chave={chaveDaResposta}
        colunas={colunas}
        carregando={isLoading}
        vazio={vazio}
        // No celular a linha não abre: o interruptor mora no lado do item, e botão dentro
        // de botão não vale. Editar fica no "...".
        aoAbrir={noCelular ? undefined : abrirEdicao}
        destaque={destaque}
        acoes={(r) => (
          <MenuDaLinha rotulo={`Ações da resposta /${r.shortcut}`} testId="quick-reply-acoes">
            <DropdownMenuItem onSelect={() => abrirEdicao(r)} data-testid="quick-reply-editar">
              <Pencil className="mr-2 h-4 w-4" strokeWidth={1.5} />
              Editar
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setApagando(r)} data-testid="quick-reply-excluir">
              <Trash2 className="mr-2 h-4 w-4" strokeWidth={1.5} />
              Excluir
            </DropdownMenuItem>
          </MenuDaLinha>
        )}
        celular={{
          titulo: (r) => `/${r.shortcut}`,
          detalhe: (r) => r.title,
          lado: interruptor,
        }}
        atributosDaLinha={() => ({ "data-testid": "quick-reply-row" })}
      />

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editando ? `Editar /${editando.shortcut}` : "Nova resposta rápida"}</DialogTitle>
            <DialogDescription>
              O atalho é o que se digita depois da barra na conversa.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className={s.grade} data-colunas="2">
              <Campo
                id="qr-shortcut"
                rotulo="Atalho"
                placeholder="proposta"
                autoComplete="off"
                value={form.shortcut}
                onChange={(e) => setForm({ ...form, shortcut: e.target.value })}
                data-testid="quick-reply-shortcut"
              />
              <Campo
                id="qr-category"
                rotulo="Categoria (opcional)"
                placeholder="Vendas"
                autoComplete="off"
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
              />
            </div>
            <Campo
              id="qr-title"
              rotulo="Título"
              placeholder="Enviar proposta"
              autoComplete="off"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              data-testid="quick-reply-title"
            />
            <AreaTexto
              id="qr-message"
              rotulo="Mensagem"
              linhas={4}
              placeholder="Olá {{contact.first_name}}! Segue nossa proposta…"
              dica={
                <>
                  <Variavel nome="contact.first_name" />, <Variavel nome="contact.last_name" /> e{" "}
                  <Variavel nome="contact.name" /> viram o nome do contato na hora do envio.
                </>
              }
              value={form.message}
              onChange={(e) => setForm({ ...form, message: e.target.value })}
              data-testid="quick-reply-message"
            />
          </div>
          <DialogFooter className="gap-2">
            <Botao variante="contorno" onClick={() => setFormOpen(false)}>Cancelar</Botao>
            <Botao onClick={submeter} carregando={salvar.isPending} data-testid="quick-reply-salvar">
              {editando ? "Salvar" : "Criar resposta"}
            </Botao>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!apagando} onOpenChange={(open) => !open && setApagando(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir esta resposta?</AlertDialogTitle>
            <AlertDialogDescription>
              A resposta /{apagando?.shortcut} sai da lista da conversa para todo o time.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction onClick={confirmarExclusao} data-testid="quick-reply-excluir-confirmar">
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
