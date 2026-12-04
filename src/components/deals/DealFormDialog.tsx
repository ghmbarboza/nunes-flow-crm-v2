import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useCreateCompany } from "@/hooks/useCompanies";
import { useContact, useCreateContact } from "@/hooks/useContacts";
import { useOrganization } from "@/hooks/useSetup";
import {
  CHAVE_BUSCA_DE_CONTATOS, CHAVE_BUSCA_DE_EMPRESAS, useBuscaDeContatos, useBuscaDeEmpresas,
  type OpcaoDeVinculo,
} from "@/hooks/useBuscaDeVinculos";
import { escondeEmpresa, exigeEmpresa } from "@/lib/produtos";
import { diaDeBrasilia } from "@/lib/painel";
import { erroDaPrevisao, limitesDaPrevisao, mensagemDaPrevisao } from "@/lib/previsaoDeFechamento";
import { CampoDeVinculo } from "@/components/deals/CampoDeVinculo";
import { useOrgMembers } from "@/hooks/useOrgMembers";
import type { Salvo } from "@/hooks/useResultadoNaLista";
import { usePipelines } from "@/hooks/usePipelines";
import { etapaDoFormulario } from "@/lib/funis";
import {
  contactName, useCreateDeal, useStages, useUpdateDeal, type Deal,
} from "@/hooks/useDeals";

const NONE = "__none__";

export const MSG_SEM_TITULO = "Informe o título do negócio.";
export const MSG_SEM_CONTATO = "Escolha o contato do negócio.";
export const MSG_SEM_EMPRESA = "Escolha a empresa do negócio.";

type Vinculo = { id: string; nome: string };
type CampoComErro = "title" | "close_date" | "contact" | "company";
// Na ordem da tela: o foco vai para o primeiro com erro.
const ORDEM_DOS_ERROS: CampoComErro[] = ["title", "close_date", "contact", "company"];

/** "Ana Maria Souza" vira first_name "Ana" e last_name "Maria Souza". */
function nomeDoContato(nome: string): { first_name: string; last_name: string | null } {
  const [primeiro, ...resto] = nome.trim().split(/\s+/);
  return { first_name: primeiro ?? "", last_name: resto.join(" ") || null };
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Quando presente, o diálogo edita em vez de criar. */
  deal?: Deal | null;
  /** Etapa inicial ao criar (ex.: botão "+" no topo de uma coluna do Kanban). */
  defaultStageId?: string | null;
  /** Funil inicial ao criar (o que está aberto no Kanban); sem ele, o padrão. */
  defaultPipelineId?: string | null;
  /** Contato já vinculado (criar negócio a partir da ficha ou da conversa). */
  defaultContactId?: string | null;
  /** Título sugerido, para quem chega pelo contato não escrever do zero. */
  defaultTitle?: string;
  /** Responsável inicial ao criar: o do filtro da tela, para o negócio novo não sumir dele. */
  defaultOwnerId?: string | null;
  /**
   * Quem abriu mostra o resultado (a tela de Negócios destaca o cartão ou a linha).
   * Com ela, a janela não dá aviso de sucesso; sem ela, avisa como sempre.
   */
  aoSalvar?: (salvo: Salvo) => void;
  /**
   * O campo que recebe o foco ao abrir (o "Preencher" do negócio completo leva direto ao
   * que falta). Sem ele, o foco vai para o primeiro campo, como sempre.
   */
  focoInicial?: "value" | "close_date" | "contact" | "company";
}

export function DealFormDialog({
  open, onOpenChange, deal, defaultStageId, defaultPipelineId, defaultContactId, defaultTitle, defaultOwnerId,
  aoSalvar, focoInicial,
}: Props) {
  const isEdit = !!deal;
  const { data: funis } = usePipelines();
  // Funil das etapas oferecidas: ao editar, o do próprio negócio. null = padrão.
  const [funilId, setFunilId] = useState<string | null>(null);
  // Trocou de funil no formulário: a etapa antiga não vale mais e cai na primeira do novo.
  const [funilTrocado, setFunilTrocado] = useState(false);
  const { data: stages, isLoading: carregandoEtapas } = useStages(funilId);
  const { data: members } = useOrgMembers();
  const createDeal = useCreateDeal();
  const updateDeal = useUpdateDeal();
  const createContact = useCreateContact();
  const createCompany = useCreateCompany();
  const queryClient = useQueryClient();
  const { data: org, isError: erroNaOrg } = useOrganization();
  // Sem a org não dá para saber o modelo: os campos de contato e empresa e o
  // "Criar" esperam, em vez de validar por um modelo chutado (o contato criado
  // no campo depende de a empresa aparecer). Org sem modelo pede empresa.
  const orgPronta = org !== undefined || erroNaOrg;
  const modelo = org?.business_model ?? null;
  const mostraEmpresa = orgPronta && !escondeEmpresa(modelo);

  const [form, setForm] = useState({
    title: "",
    value: "",
    stage_id: NONE,
    owner_id: NONE,
    close_date: "",
    contato: null as Vinculo | null,
    empresa: null as Vinculo | null,
  });
  const [erros, setErros] = useState<Partial<Record<CampoComErro, string>>>({});
  const formRef = useRef<HTMLFormElement>(null);

  // Quem abre pela ficha do contato manda só o id: o nome e a empresa vêm daqui.
  const { data: contatoInicial } = useContact(open && !deal ? defaultContactId ?? null : null);

  useEffect(() => {
    if (!open) return;
    setFunilId(deal ? deal.stage?.pipeline_id ?? null : defaultPipelineId ?? null);
    setFunilTrocado(false);
    setErros({});
    setForm({
      title: deal?.title ?? defaultTitle ?? "",
      value: deal ? String(deal.value ?? "") : "",
      stage_id: deal?.stage_id ?? defaultStageId ?? NONE,
      owner_id: deal ? deal.owner_id ?? NONE : defaultOwnerId ?? NONE,
      close_date: deal?.close_date ?? "",
      contato: deal
        ? deal.contact ? { id: deal.contact.id, nome: contactName(deal.contact) ?? "(sem nome)" } : null
        : defaultContactId ? { id: defaultContactId, nome: "" } : null,
      empresa: deal?.company ? { id: deal.company.id, nome: deal.company.name } : null,
    });
  }, [open, deal, defaultStageId, defaultPipelineId, defaultContactId, defaultTitle, defaultOwnerId]);

  useEffect(() => {
    if (!open || deal || !contatoInicial) return;
    setForm((f) => f.contato?.id !== contatoInicial.id ? f : {
      ...f,
      contato: { id: contatoInicial.id, nome: contactName(contatoInicial) ?? "(sem nome)" },
      empresa: f.empresa ?? (contatoInicial.company ? { id: contatoInicial.company.id, nome: contatoInicial.company.name } : null),
    });
  }, [open, deal, contatoInicial]);

  // Dia de Brasília: perto da meia-noite o dia de UTC já virou.
  const hoje = diaDeBrasilia(new Date());
  const limites = limitesDaPrevisao(hoje, deal?.close_date);

  const limparErro = (campo: CampoComErro) =>
    setErros((e) => (e[campo] ? { ...e, [campo]: undefined } : e));

  const escolherContato = (opcao: OpcaoDeVinculo | null) => {
    setForm((f) => ({
      ...f,
      contato: opcao ? { id: opcao.id, nome: opcao.nome } : null,
      // A empresa do contato entra só se o campo estiver vazio.
      empresa: f.empresa ?? opcao?.empresa ?? null,
    }));
    limparErro("contact");
    if (opcao?.empresa) limparErro("company");
  };

  const escolherEmpresa = (opcao: OpcaoDeVinculo | null) => {
    setForm((f) => ({ ...f, empresa: opcao ? { id: opcao.id, nome: opcao.nome } : null }));
    limparErro("company");
  };

  const criarContato = async (nome: string): Promise<OpcaoDeVinculo> => {
    // Com a empresa já escolhida, o contato nasce ligado a ela.
    const empresa = mostraEmpresa ? form.empresa : null;
    const { id } = await createContact.mutateAsync({ ...nomeDoContato(nome), company_id: empresa?.id ?? null });
    void queryClient.invalidateQueries({ queryKey: [CHAVE_BUSCA_DE_CONTATOS] });
    return { id, nome, company_id: empresa?.id ?? null, empresa };
  };

  const criarEmpresa = async (nome: string): Promise<OpcaoDeVinculo> => {
    const empresa = await createCompany.mutateAsync({ name: nome });
    void queryClient.invalidateQueries({ queryKey: [CHAVE_BUSCA_DE_EMPRESAS] });
    return { id: empresa.id, nome: empresa.name };
  };

  // Etapa que será gravada, sempre do funil mostrado: ao criar sem etapa ou ao
  // trocar de funil, cai na primeira etapa dele. Calculada no desenho, e não
  // por efeito: um efeito rodava com as etapas do funil anterior e gravava o
  // negócio em um funil diferente do que a tela mostrava.
  const precisaDeEtapa = !isEdit || funilTrocado;
  const etapaId = etapaDoFormulario(form.stage_id === NONE ? null : form.stage_id, stages ?? [], !precisaDeEtapa);

  const trocarFunil = (id: string) => {
    setFunilId(id);
    setFunilTrocado(true);
    setForm((f) => ({ ...f, stage_id: NONE }));
  };
  const funilNoSeletor = funilId ?? funis?.find((f) => f.is_default)?.id ?? funis?.[0]?.id ?? "";

  const isSaving = createDeal.isPending || updateDeal.isPending;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!orgPronta) return;

    const novos: Partial<Record<CampoComErro, string>> = {};
    if (!form.title.trim()) novos.title = MSG_SEM_TITULO;
    // Data digitada pela metade chega como "": sem isso passaria como vazia e,
    // na edição, apagaria a data gravada.
    const dataPelaMetade = formRef.current?.querySelector<HTMLInputElement>("#close_date")?.validity.badInput;
    const erroDaData = dataPelaMetade ? mensagemDaPrevisao(hoje) : erroDaPrevisao(form.close_date, hoje, deal?.close_date);
    if (erroDaData) novos.close_date = erroDaData;
    if (!form.contato) novos.contact = MSG_SEM_CONTATO;
    if (mostraEmpresa && exigeEmpresa(modelo) && !form.empresa) novos.company = MSG_SEM_EMPRESA;
    setErros(novos);
    const primeiro = ORDEM_DOS_ERROS.find((c) => novos[c]);
    if (primeiro) {
      formRef.current?.querySelector<HTMLElement>(`#${primeiro}`)?.focus();
      return;
    }

    if (precisaDeEtapa && !etapaId) {
      toast.error("Este funil ainda não tem etapas. Crie as etapas em Configurações, no Funil.");
      return;
    }
    const stageId = etapaId;
    // A probabilidade acompanha a etapa escolhida.
    const stage = stages?.find((s) => s.id === stageId);

    const payload = {
      title: form.title.trim(),
      value: form.value.trim() ? Number(form.value) : 0,
      stage_id: stageId,
      contact_id: form.contato?.id ?? null,
      // No B2C a empresa fica escondida: a da edição continua como estava.
      company_id: mostraEmpresa ? form.empresa?.id ?? null : deal?.company_id ?? null,
      owner_id: form.owner_id === NONE ? null : form.owner_id,
      close_date: form.close_date || null,
      ...(stage ? { probability: stage.win_probability } : {}),
    };

    // Antes de gravar: a lista só decide o destaque depois de recarregar a partir daqui.
    const desde = Date.now();
    try {
      let id: string | undefined;
      if (isEdit && deal) {
        await updateDeal.mutateAsync({ id: deal.id, ...payload });
        id = deal.id;
      } else {
        id = (await createDeal.mutateAsync(payload))?.id;
      }
      if (aoSalvar && id) aoSalvar({ id, criado: !isEdit, desde });
      else toast.success(isEdit ? "Negócio atualizado." : "Negócio criado.");
      onOpenChange(false);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? `Não foi possível salvar: ${error.message}`
          : "Não foi possível salvar o negócio. Tente novamente.",
      );
    }
  };

  const propsDoErro = (campo: CampoComErro) =>
    erros[campo]
      ? { "aria-invalid": true as const, "aria-describedby": `${campo}-erro` }
      : {};
  const textoDoErro = (campo: CampoComErro) =>
    erros[campo] ? <p id={`${campo}-erro`} className="text-sm text-destructive">{erros[campo]}</p> : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* No celular a janela rola por dentro: o "Criar negócio" fica ao alcance em 390 × 844. */}
      <DialogContent
        className="max-h-[90dvh] max-w-lg overflow-y-auto"
        data-testid="deal-dialog"
        onOpenAutoFocus={(e) => {
          const alvo = focoInicial ? formRef.current?.querySelector<HTMLElement>(`#${focoInicial}`) : null;
          // Campo desativado (o contato antes da organização chegar) não recebe foco: o
          // foco sairia da janela. Aí fica o foco de sempre.
          if (!alvo || alvo.matches(":disabled")) return;
          e.preventDefault();
          alvo.focus();
        }}
      >
        <form ref={formRef} onSubmit={handleSubmit} noValidate>
          <DialogHeader>
            <DialogTitle>{isEdit ? "Editar negócio" : "Novo negócio"}</DialogTitle>
            <DialogDescription>
              O valor pode vir dos produtos do negócio. Aqui é uma estimativa.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-4 sm:grid-cols-2">
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="title">Título</Label>
              <Input
                id="title"
                value={form.title}
                onChange={(e) => {
                  setForm({ ...form, title: e.target.value });
                  limparErro("title");
                }}
                // Com foco pedido, quem foca é a abertura da janela (o título roubaria o foco).
                autoFocus={!focoInicial}
                {...propsDoErro("title")}
              />
              {textoDoErro("title")}
            </div>
            <div className="space-y-2">
              <Label htmlFor="value">Valor (R$)</Label>
              <Input
                id="value"
                type="number"
                min="0"
                step="0.01"
                value={form.value}
                onChange={(e) => setForm({ ...form, value: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="close_date">Previsão de fechamento</Label>
              <Input
                id="close_date"
                type="date"
                min={limites.min}
                max={limites.max}
                value={form.close_date}
                onChange={(e) => {
                  setForm({ ...form, close_date: e.target.value });
                  limparErro("close_date");
                }}
                {...propsDoErro("close_date")}
              />
              {textoDoErro("close_date")}
            </div>
            {(funis?.length ?? 0) > 1 && (
              <div className="space-y-2">
                <Label htmlFor="funil">Funil</Label>
                <Select value={funilNoSeletor} onValueChange={trocarFunil}>
                  <SelectTrigger id="funil" data-testid="deal-funil">
                    <SelectValue placeholder="Funil" />
                  </SelectTrigger>
                  <SelectContent>
                    {(funis ?? []).map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="stage">Etapa</Label>
              <Select
                value={etapaId ?? NONE}
                onValueChange={(value) => setForm({ ...form, stage_id: value })}
              >
                <SelectTrigger id="stage">
                  <SelectValue placeholder="Etapa" />
                </SelectTrigger>
                <SelectContent>
                  {(stages ?? []).map((stage) => (
                    <SelectItem key={stage.id} value={stage.id}>
                      {stage.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="owner">Responsável</Label>
              <Select
                value={form.owner_id}
                onValueChange={(value) => setForm({ ...form, owner_id: value })}
              >
                <SelectTrigger id="owner">
                  <SelectValue placeholder="Sem responsável" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Sem responsável</SelectItem>
                  {(members ?? []).map((member) => (
                    <SelectItem key={member.id} value={member.id}>
                      {member.full_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <CampoDeVinculo
              id="contact"
              rotulo="Contato"
              testId="deal-contact"
              marca="(obrigatório)"
              vazio="Escolha o contato"
              desabilitado={!orgPronta}
              valor={form.contato}
              aoEscolher={escolherContato}
              usarBusca={useBuscaDeContatos}
              criar={criarContato}
              rotuloDeCriar={(t) => `Criar contato “${t}”`}
              erro={erros.contact}
            />
            {mostraEmpresa && (
              <CampoDeVinculo
                id="company"
                rotulo="Empresa"
                testId="deal-company"
                marca={exigeEmpresa(modelo) ? "(obrigatória)" : undefined}
                vazio="Escolha a empresa"
                valor={form.empresa}
                aoEscolher={escolherEmpresa}
                usarBusca={useBuscaDeEmpresas}
                criar={criarEmpresa}
                rotuloDeCriar={(t) => `Criar empresa “${t}”`}
                erro={erros.company}
              />
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={isSaving || !orgPronta || (precisaDeEtapa && carregandoEtapas)} data-testid="deal-submit" data-via-event="salvar_negocio">
              {isSaving ? "Salvando…" : isEdit ? "Salvar" : "Criar negócio"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
