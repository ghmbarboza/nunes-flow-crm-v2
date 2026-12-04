import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { AreaTexto, Botao, Campo, CartaoTopo, Estado, EstadoVazio, Tabela, type ColunaDaTabela } from "@/components/via";
import { Switch } from "@/components/ui/switch";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { classesCampo } from "@/components/via/Campo";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import { ErrorState } from "@/components/ErrorState";
import { useStages } from "@/hooks/useDeals";
import { rotuloOrigem, useContactSources } from "@/hooks/useContactSources";
import {
  useAISourceProfiles, useDeleteAISourceProfile, useSaveAISourceProfile,
  type AISourceProfile, type FunnelModeOrigem,
} from "@/hooks/useAISourceProfiles";
import { CampoDeEscolha, ConfirmarApagar, LinhaDoInterruptor } from "./pecas";
import { ICONE_MENU, s } from "./estilos";

const NONE = "__none__";
const MODOS: { value: FunnelModeOrigem; label: string }[] = [
  { value: "inherit", label: "Igual ao geral" },
  { value: "auto", label: "Mover sozinha" },
  { value: "suggest", label: "Só sugerir" },
];

const nomeDoPerfil = (p: AISourceProfile) => p.label || rotuloOrigem(p.source);
const instrucao = (p: AISourceProfile) => p.instruction || "Sem instrução extra no atendimento.";
const EstadoDoPerfil = ({ p }: { p: AISourceProfile }) =>
  p.is_active ? <Estado tom="sucesso" rotulo="Ativo" /> : <Estado tom="neutro" rotulo="Inativo" />;

/**
 * IA > Por origem: como a IA atende e aborda leads de cada origem (formulário,
 * anúncio, indicação). O que não estiver definido aqui segue o perfil geral.
 */
export function SourceProfilesPanel() {
  const { data: perfis, isLoading, error } = useAISourceProfiles();
  const apagar = useDeleteAISourceProfile();
  const [editando, setEditando] = useState<AISourceProfile | null>(null);
  const [aberto, setAberto] = useState(false);
  const [removendo, setRemovendo] = useState<AISourceProfile | null>(null);
  // A origem do perfil que acabou de ser salvo: a linha dele brilha (sem aviso de sucesso).
  const [salva, setSalva] = useState<string | null>(null);
  const destaque = salva ? (perfis ?? []).find((p) => p.source === salva)?.id ?? null : null;

  const abrir = (p: AISourceProfile | null) => {
    setEditando(p);
    setAberto(true);
  };

  const remover = async () => {
    const p = removendo;
    setRemovendo(null);
    if (!p) return;
    try {
      await apagar.mutateAsync(p.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : `Não foi possível remover o perfil "${nomeDoPerfil(p)}". Tente de novo.`);
    }
  };

  if (error) return <ErrorState title="Não foi possível carregar os perfis" error={error} />;

  const colunas: ColunaDaTabela<AISourceProfile>[] = [
    {
      id: "perfil",
      titulo: "Origem",
      principal: true,
      celula: (p) => (
        <span className={s.celulaDupla}>
          <span className={s.celulaTitulo}>{nomeDoPerfil(p)}</span>
          <span className={s.celulaApoio}>{instrucao(p)}</span>
        </span>
      ),
    },
    { id: "codigo", titulo: "Valor no contato", esconderAbaixoDe: 1280, celula: (p) => <span className="font-mono">{p.source}</span> },
    { id: "funil", titulo: "No funil", celula: (p) => MODOS.find((m) => m.value === p.funnel_mode)?.label ?? "" },
    { id: "situacao", titulo: "Situação", celula: (p) => <EstadoDoPerfil p={p} /> },
  ];

  return (
    <section className={s.secaoDeLista} aria-labelledby="origens-titulo" data-testid="source-profiles">
      <CartaoTopo
        id="origens-titulo"
        titulo="Perfis por origem"
        apoio="A origem vem do contato (formulário, campanha, webhook, importação). Sem perfil, a IA segue o comportamento geral."
        acao={
          <Botao variante="contorno" tamanho="compacto" icone={<Plus size={18} strokeWidth={1.5} />} onClick={() => abrir(null)} data-testid="source-profile-new">
            Novo perfil
          </Botao>
        }
      />
      <Tabela<AISourceProfile>
        rotulo="Perfis por origem"
        linhas={perfis ?? []}
        chave={(p) => p.id}
        colunas={colunas}
        carregando={isLoading}
        destaque={destaque}
        aoAbrir={abrir}
        vazio={
          <EstadoVazio
            forma="tabela"
            oQueFalta="Nenhum perfil por origem"
            porQueImporta="Crie um perfil para a IA falar diferente com quem vem de anúncio, formulário ou indicação."
            acao={<Botao onClick={() => abrir(null)}>Criar primeiro perfil</Botao>}
            nivelTitulo={3}
          />
        }
        acoes={(p) => (
          <MenuDaLinha rotulo={`Ações para ${nomeDoPerfil(p)}`} testId="source-profile-acoes">
            <DropdownMenuItem onSelect={() => abrir(p)}>
              <Pencil className={ICONE_MENU} strokeWidth={1.5} />
              Editar
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setRemovendo(p)} data-testid="source-profile-remover">
              <Trash2 className={ICONE_MENU} strokeWidth={1.5} />
              Remover
            </DropdownMenuItem>
          </MenuDaLinha>
        )}
        celular={{ titulo: nomeDoPerfil, detalhe: instrucao, lado: (p) => <EstadoDoPerfil p={p} /> }}
        atributosDaLinha={(p) => ({ "data-testid": `source-profile-${p.source}` })}
      />

      <SourceProfileDialog open={aberto} onOpenChange={setAberto} perfil={editando} aoSalvar={setSalva} />
      <ConfirmarApagar
        aberto={!!removendo}
        titulo="Remover este perfil?"
        descricao={removendo ? `Quem chega pela origem "${removendo.source}" volta a ser atendido pelo comportamento geral.` : null}
        acao="Remover perfil"
        aoConfirmar={() => void remover()}
        aoFechar={() => setRemovendo(null)}
        testId="source-profile-remover-confirmar"
      />
    </section>
  );
}

function SourceProfileDialog({ open, onOpenChange, perfil, aoSalvar }: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  perfil: AISourceProfile | null;
  /** A origem gravada (como o banco guarda), para a lista destacar a linha. */
  aoSalvar: (source: string) => void;
}) {
  const salvar = useSaveAISourceProfile();
  const { data: stages } = useStages();
  const { data: origens } = useContactSources();
  const [source, setSource] = useState("");
  const [label, setLabel] = useState("");
  const [instruction, setInstruction] = useState("");
  const [outreachInstruction, setOutreachInstruction] = useState("");
  const [outreachTemplate, setOutreachTemplate] = useState("");
  const [modo, setModo] = useState<FunnelModeOrigem>("inherit");
  const [etapa, setEtapa] = useState<string>(NONE);
  const [ativo, setAtivo] = useState(true);

  useEffect(() => {
    if (!open) return;
    setSource(perfil?.source ?? "");
    setLabel(perfil?.label ?? "");
    setInstruction(perfil?.instruction ?? "");
    setOutreachInstruction(perfil?.outreach_instruction ?? "");
    setOutreachTemplate(perfil?.outreach_template_name ?? "");
    setModo((perfil?.funnel_mode as FunnelModeOrigem) ?? "inherit");
    setEtapa(perfil?.initial_stage_id ?? NONE);
    setAtivo(perfil?.is_active ?? true);
  }, [open, perfil]);

  const gravar = async () => {
    try {
      await salvar.mutateAsync({
        id: perfil?.id,
        source,
        label: label || null,
        instruction,
        outreach_instruction: outreachInstruction,
        outreach_template_name: outreachTemplate || null,
        funnel_mode: modo,
        initial_stage_id: etapa === NONE ? null : etapa,
        is_active: ativo,
      });
      // O hook grava a origem assim: a lista acha a linha pelo mesmo valor.
      aoSalvar(source.trim().toLowerCase());
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{perfil ? "Editar perfil por origem" : "Novo perfil por origem"}</DialogTitle>
          <DialogDescription>O que muda no atendimento e na abordagem para quem chega por esta origem.</DialogDescription>
        </DialogHeader>
        <div className={s.pilha}>
          <div className={s.grade} data-colunas="2">
            <div>
              <Campo
                id="sp-source" rotulo="Origem (valor gravado no contato)" list="origens-perfil" value={source} onChange={(e) => setSource(e.target.value)}
                placeholder="meta_ads" disabled={!!perfil} data-testid="source-profile-source"
              />
              <datalist id="origens-perfil">
                {(origens ?? []).map((o) => <option key={o} value={o}>{rotuloOrigem(o)}</option>)}
              </datalist>
            </div>
            <Campo id="sp-label" rotulo="Nome amigável" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Anúncios da Meta" />
          </div>
          <AreaTexto
            id="sp-instruction" rotulo="Instrução extra no atendimento" linhas={4} value={instruction} onChange={(e) => setInstruction(e.target.value)}
            placeholder="Ex.: este lead viu o anúncio da promoção de setembro. Confirme o interesse no plano anual e ofereça a demonstração gratuita."
            data-testid="source-profile-instruction"
          />
          <div className={s.grade} data-colunas="2">
            <AreaTexto
              id="sp-outreach" rotulo="Instrução da abordagem ativa (Evolution)" linhas={3} value={outreachInstruction}
              onChange={(e) => setOutreachInstruction(e.target.value)} dica="Vazio: usa a instrução geral."
            />
            <Campo
              id="sp-template" rotulo="Modelo da abordagem (Meta e Zernio)" value={outreachTemplate}
              onChange={(e) => setOutreachTemplate(e.target.value)} dica="Vazio: usa o modelo geral."
            />
          </div>
          <div className={s.grade} data-colunas="2">
            <CampoDeEscolha id="sp-modo" rotulo="Como a IA age no funil">
              <Select value={modo} onValueChange={(v) => setModo(v as FunnelModeOrigem)}>
                <SelectTrigger id="sp-modo" className={classesCampo.gatilho}><SelectValue /></SelectTrigger>
                <SelectContent>{MODOS.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}</SelectContent>
              </Select>
            </CampoDeEscolha>
            <CampoDeEscolha id="sp-etapa" rotulo="Etapa inicial do negócio">
              <Select value={etapa} onValueChange={setEtapa}>
                <SelectTrigger id="sp-etapa" className={classesCampo.gatilho}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Igual ao geral</SelectItem>
                  {(stages ?? []).map((st) => <SelectItem key={st.id} value={st.id}>{st.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </CampoDeEscolha>
          </div>
          <LinhaDoInterruptor texto="Perfil ativo">
            <Switch aria-label="Perfil ativo" checked={ativo} onCheckedChange={setAtivo} />
          </LinhaDoInterruptor>
        </div>
        <DialogFooter className="gap-2">
          <Botao variante="contorno" onClick={() => onOpenChange(false)}>Cancelar</Botao>
          <Botao onClick={gravar} carregando={salvar.isPending} data-testid="source-profile-save">
            {perfil ? "Salvar" : "Criar perfil"}
          </Botao>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
