import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrgId } from "@/hooks/useOrgId";
import type { Database } from "@/integrations/supabase/types";
import { PREFIXO_FUNIL, juntarMarcas, marcasDoRefazer } from "@/components/setup/dados/marcas";

export type Organization = Database["public"]["Tables"]["organizations"]["Row"];
export type SetupProgress = Database["public"]["Tables"]["setup_progress"]["Row"];

/**
 * Etapas do wizard, na ordem em que aparecem.
 *
 * `peso` existe porque as etapas não valem o mesmo: sem canal conectado a IA
 * não atende ninguém, enquanto as demais só deixam o atendimento mais genérico.
 * Esconder essa diferença fazia o usuário pular a única que realmente bloqueia.
 *
 * `historia` é o fio que liga uma etapa à seguinte. A sequência conta uma
 * história — quem você é, o que vende, para quem, como a IA fala, como o funil
 * anda, por onde o cliente chega e, por último, se ela responde falando. Sem
 * isso cada etapa parecia um formulário solto e o usuário não sabia por que
 * estava respondendo aquilo.
 *
 * A ORDEM importa: a voz vinha no meio, entre a IA e o pipeline, e travava o
 * caminho até o canal — que é a única etapa que bloqueia o atendimento. Ela é
 * refinamento do que já funciona, então vem depois do canal conectado.
 *
 * `dados` abre a lista: trazer os clientes de outro lugar (ou começar do zero)
 * vem antes da conversa, porque o funil importado muda o que ela pergunta.
 */
export const SETUP_STEPS = [
  {
    key: "dados", label: "Seus dados", peso: "personalizacao",
    historia: "Primeiro, os clientes que você já tem: eles vêm junto, ou você começa do zero.",
  },
  {
    key: "voce", label: "Você", peso: "personalizacao",
    historia: "Primeiro, quem está no comando. É o seu nome que aparece nas notificações e no histórico dos atendimentos.",
  },
  {
    key: "empresa", label: "Empresa", peso: "melhora_ia",
    historia: "Agora o negócio: o que você vende e qual problema resolve. É daqui que a IA tira o assunto das conversas.",
  },
  {
    key: "publico", label: "Público", peso: "melhora_ia",
    historia: "Para quem você vende e em que tom falar. É a diferença entre uma resposta que soa como a sua equipe e uma genérica.",
  },
  {
    key: "ia", label: "IA", peso: "melhora_ia",
    historia: "Com o que você contou, montamos as instruções da sua agente. Leia antes de aprovar — ela vai atender no seu nome.",
  },
  {
    key: "pipeline", label: "Pipeline", peso: "personalizacao",
    historia: "Toda conversa vira negócio, e todo negócio anda por etapas. Estas são as suas.",
  },
  {
    key: "canal", label: "Canal", peso: "essencial",
    historia: "Falta o caminho até o cliente. Sem um canal conectado, a IA não recebe nem responde mensagem nenhuma.",
  },
  {
    key: "voz", label: "Voz", peso: "personalizacao",
    historia: "Com o atendimento de pé, o último toque: sua agente também pode responder falando, não só escrevendo.",
  },
  {
    key: "email", label: "E-mail", peso: "personalizacao",
    historia: "Nem todo cliente chega pelo WhatsApp. Conectando o Gmail, os e-mails entram no mesmo histórico do contato.",
  },
  {
    key: "kit", label: "Kit inicial", peso: "personalizacao",
    historia: "Para não começar do zero: a IA monta automações, réguas e modelos com a cara da sua empresa. Você escolhe o que fica.",
  },
  {
    key: "concluido", label: "Pronto", peso: "personalizacao",
    historia: "É isso. Veja o que ficou pronto e o que dá para ajustar depois.",
  },
] as const;

/** Rótulo curto do peso, usado como badge no cabeçalho da etapa. */
export const PESO_LABEL: Record<string, string> = {
  essencial: "Essencial para atender",
  melhora_ia: "Melhora a IA",
  personalizacao: "Personalização",
};

export type SetupStepKey = (typeof SETUP_STEPS)[number]["key"];

/** Onde o assistente começa (e onde o Refazer volta): os dados. */
const PRIMEIRA_ETAPA: SetupStepKey = SETUP_STEPS[0].key;

/**
 * Uma etapa pulada é registrada como `pulado:<etapa>` no mesmo array de
 * `completed_steps`. Assim o wizard sabe que o usuário passou por ali sem que o
 * checklist final minta dizendo que a etapa está pronta.
 */
export const SKIPPED_PREFIX = "pulado:";

export function etapaConcluida(steps: string[] | null | undefined, key: SetupStepKey): boolean {
  return (steps ?? []).includes(key);
}

export function etapaPulada(steps: string[] | null | undefined, key: SetupStepKey): boolean {
  return (steps ?? []).includes(`${SKIPPED_PREFIX}${key}`);
}

/** Faixas de tamanho da empresa (organizations.company_size). */
export const COMPANY_SIZES = [
  { value: "so_eu", label: "Só eu" },
  { value: "2-5", label: "2–5 pessoas" },
  { value: "6-20", label: "6–20 pessoas" },
  { value: "21-50", label: "21–50 pessoas" },
  { value: "51-200", label: "51–200 pessoas" },
  { value: "200+", label: "Mais de 200" },
] as const;

export const BUSINESS_SECTORS = [
  { value: "imobiliario", label: "Imobiliário", icon: "🏠" },
  { value: "saude", label: "Saúde", icon: "🏥" },
  { value: "educacao", label: "Educação", icon: "📚" },
  { value: "varejo", label: "Varejo", icon: "🛍️" },
  { value: "servicos", label: "Serviços", icon: "⚙️" },
  { value: "tecnologia", label: "Tecnologia", icon: "💻" },
  { value: "juridico", label: "Jurídico", icon: "⚖️" },
  { value: "financeiro", label: "Financeiro", icon: "💰" },
  { value: "alimentacao", label: "Alimentação", icon: "🍕" },
  { value: "beleza", label: "Beleza", icon: "💅" },
  { value: "outro", label: "Outro", icon: "📦" },
] as const;

export const BRAND_TONES = [
  { value: "profissional", label: "Profissional", exemplo: "Podemos agendar uma reunião para apresentar nossa proposta?" },
  { value: "consultivo", label: "Consultivo", exemplo: "Me conta mais sobre o que você precisa — assim consigo te ajudar melhor." },
  { value: "amigavel", label: "Amigável", exemplo: "Oi! Que bom falar com você. Me conta o que está buscando? 😊" },
  { value: "tecnico", label: "Técnico", exemplo: "Nossa solução utiliza arquitetura em microsserviços com SLA de 99,9%." },
  { value: "descontraido", label: "Descontraído", exemplo: "E aí! Bora resolver isso juntos? Me fala o que tá rolando." },
] as const;

/** Etapas de pipeline sugeridas por setor. */
export const PIPELINE_BY_SECTOR: Record<string, string[]> = {
  imobiliario: ["Prospecção", "Qualificação", "Visita agendada", "Proposta", "Negociação", "Fechamento"],
  saude: ["Contato inicial", "Consulta agendada", "Avaliação", "Proposta de tratamento", "Em tratamento", "Alta"],
  educacao: ["Lead", "Interesse confirmado", "Visita/Demo", "Matrícula", "Aluno ativo"],
  varejo: ["Lead", "Orçamento", "Proposta", "Negociação", "Fechamento"],
  servicos: ["Prospecção", "Diagnóstico", "Proposta", "Contrato", "Em execução", "Entregue"],
  tecnologia: ["MQL", "SQL", "Demo", "Proposta", "Negociação", "Fechamento"],
  juridico: ["Consulta inicial", "Análise do caso", "Proposta de honorários", "Contrato assinado", "Em andamento"],
  financeiro: ["Lead", "Qualificação", "Análise", "Proposta", "Fechamento"],
  alimentacao: ["Contato", "Degustação/Visita", "Proposta", "Negociação", "Fechamento"],
  beleza: ["Agendamento", "Atendimento", "Pós-atendimento", "Fidelização"],
  outro: ["Prospecção", "Qualificação", "Proposta", "Negociação", "Fechamento"],
};

const LOSS_REASONS_DEFAULT = [
  "Preço acima do orçamento",
  "Escolheu concorrente",
  "Não era o momento certo",
  "Sem resposta",
  "Fora do perfil",
];

export const LOSS_REASONS_BY_SECTOR: Record<string, string[]> = {
  imobiliario: ["Preço acima do orçamento", "Não encontrou o imóvel ideal", "Escolheu outra imobiliária", "Financiamento não aprovado", "Desistiu da compra"],
  saude: ["Preço", "Escolheu outro profissional", "Não tinha disponibilidade", "Plano de saúde não cobre"],
  educacao: ["Preço da mensalidade", "Escolheu outra instituição", "Mudou de planos", "Não passou na avaliação"],
  juridico: ["Honorários acima do esperado", "Escolheu outro escritório", "Desistiu da ação", "Caso fora da área de atuação"],
  tecnologia: ["Preço", "Escolheu concorrente", "Faltou funcionalidade", "Projeto adiado", "Sem budget aprovado"],
};

export function lossReasonsForSector(sector: string | null | undefined): string[] {
  return LOSS_REASONS_BY_SECTOR[sector ?? ""] ?? LOSS_REASONS_DEFAULT;
}

export function pipelineForSector(sector: string | null | undefined): string[] {
  return PIPELINE_BY_SECTOR[sector ?? ""] ?? PIPELINE_BY_SECTOR.outro;
}

/** Organização atual, com todo o contexto coletado no setup. */
export function useOrganization() {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ["organization", orgId],
    enabled: !!orgId,
    queryFn: async (): Promise<Organization | null> => {
      const { data, error } = await supabase
        .from("organizations").select("*").eq("id", orgId!).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

/**
 * Atualiza o contexto da organização FORA do wizard (Configurações > Geral >
 * Sobre a empresa e Configurações > IA > tom/proibições/exemplo). Mesmo
 * registro que o onboarding grava — fonte única, não cópia.
 */
export function useUpdateOrganization() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (patch: Partial<Database["public"]["Tables"]["organizations"]["Update"]>) => {
      if (!orgId) throw new Error("Organização não carregada. Recarregue a página.");
      const { error } = await supabase
        .from("organizations")
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq("id", orgId);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["organization", orgId] }),
  });
}

/**
 * Progresso do wizard. A linha é criada na primeira leitura — assim o wizard
 * não precisa se preocupar em existir antes de gravar o primeiro passo.
 */
export function useSetupProgress() {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ["setup-progress", orgId],
    enabled: !!orgId,
    queryFn: async (): Promise<SetupProgress | null> => {
      const { data } = await supabase
        .from("setup_progress").select("*").eq("org_id", orgId!).maybeSingle();
      if (data) return data;

      const { data: criado, error } = await supabase
        .from("setup_progress")
        .insert({ org_id: orgId!, completed_steps: [], current_step: SETUP_STEPS[0].key })
        .select("*")
        .maybeSingle();
      if (error) throw error;
      return criado;
    },
  });
}

/**
 * Escreve no cache o progresso que acabou de ser gravado. invalidateQueries
 * não espera o refetch, e a tela seguinte lê o cache na hora: sem isto, ela
 * abriria com o progresso antigo (sem as marcas do funil, por exemplo).
 */
function escreverProgressoNoCache(
  queryClient: ReturnType<typeof useQueryClient>,
  orgId: string | null | undefined,
  feitos: string[],
  proxima: SetupStepKey,
) {
  queryClient.setQueryData(
    ["setup-progress", orgId],
    (anterior: Record<string, unknown> | undefined) =>
      anterior ? { ...anterior, completed_steps: feitos, current_step: proxima } : anterior,
  );
}

/**
 * Salva contexto na organização e marca a etapa como concluída. `marcas` entram
 * junto em `completed_steps` (ex.: `funil:planilha`); uma `funil:` nova troca a anterior.
 */
export function useSaveSetupStep() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      step,
      patch,
      marcas,
    }: {
      step: SetupStepKey;
      patch?: Partial<Database["public"]["Tables"]["organizations"]["Update"]>;
      marcas?: string[];
    }) => {
      if (!orgId) throw new Error("Organização não carregada.");

      if (patch && Object.keys(patch).length > 0) {
        const { error } = await supabase
          .from("organizations")
          .update({ ...patch, updated_at: new Date().toISOString() })
          .eq("id", orgId);
        if (error) throw error;
      }

      // Sem a leitura, o upsert gravaria só esta etapa e apagaria as outras.
      const { data: atual, error: erroLeitura } = await supabase
        .from("setup_progress").select("completed_steps").eq("org_id", orgId).maybeSingle();
      if (erroLeitura) throw erroLeitura;
      const feitos = juntarMarcas(atual?.completed_steps ?? [], [step, ...(marcas ?? [])]);

      // Próxima etapa da lista; na última, fica nela mesma.
      const i = SETUP_STEPS.findIndex((s) => s.key === step);
      const proxima = SETUP_STEPS[Math.min(i + 1, SETUP_STEPS.length - 1)].key;

      const { error } = await supabase
        .from("setup_progress")
        .upsert(
          {
            org_id: orgId,
            completed_steps: feitos,
            current_step: proxima,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "org_id" },
        );
      if (error) throw error;
      return { feitos, proxima };
    },
    onSuccess: ({ feitos, proxima }) => {
      // Quem chama troca de tela logo depois (a conversa lê as marcas do
      // funil): o cache já sai com o que foi gravado, sem esperar o refetch.
      escreverProgressoNoCache(queryClient, orgId, feitos, proxima);
      queryClient.invalidateQueries({ queryKey: ["setup-progress", orgId] });
      queryClient.invalidateQueries({ queryKey: ["organization", orgId] });
    },
  });
}

/**
 * Registra a etapa como PULADA e avança.
 *
 * Nada é gravado na organização: pular tem que ser inócuo, não meio-salvo com
 * campos vazios sobrescrevendo o que já existia.
 *
 * `limparMarcasDoFunil` ("Começar do zero" sem dado importado válido): tira as
 * marcas `funil:` que o Refazer guardou de uma importação já desfeita, para a
 * conversa aplicar o funil do setor.
 */
export function useSkipSetupStep() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ step, limparMarcasDoFunil = false }: { step: SetupStepKey; limparMarcasDoFunil?: boolean }) => {
      if (!orgId) throw new Error("Organização não carregada.");

      // Sem a leitura, o upsert gravaria só esta marca e apagaria as outras.
      const { data: atual, error: erroLeitura } = await supabase
        .from("setup_progress").select("completed_steps").eq("org_id", orgId).maybeSingle();
      if (erroLeitura) throw erroLeitura;

      // Pular remove a marca de concluída: refazer o onboarding e pular uma
      // etapa antes concluída não pode deixar o checklist dizendo "pronto".
      const marcas = new Set(
        (atual?.completed_steps ?? []).filter((s) => s !== step && !(limparMarcasDoFunil && s.startsWith(PREFIXO_FUNIL))),
      );
      marcas.add(`${SKIPPED_PREFIX}${step}`);
      const feitos = [...marcas];

      const i = SETUP_STEPS.findIndex((s) => s.key === step);
      const proxima = SETUP_STEPS[Math.min(i + 1, SETUP_STEPS.length - 1)].key;

      const { error } = await supabase.from("setup_progress").upsert(
        {
          org_id: orgId,
          completed_steps: feitos,
          current_step: proxima,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "org_id" },
      );
      if (error) throw error;
      return { feitos, proxima };
    },
    onSuccess: ({ feitos, proxima }) => {
      escreverProgressoNoCache(queryClient, orgId, feitos, proxima);
      return queryClient.invalidateQueries({ queryKey: ["setup-progress", orgId] });
    },
  });
}

/**
 * Reabre o assistente do começo (Configurações > Onboarding > Refazer).
 *
 * Zera SÓ o progresso do wizard (`setup_progress`), menos as marcas `funil:`: o
 * funil que veio com os dados continua no banco, e a conversa refeita não pode
 * aplicar o do setor por cima. `organizations.setup_completed` fica intacto de
 * propósito: o guard do ProtectedRoute usa esse campo, e limpá-lo prenderia
 * todos os admins da organização dentro do wizard de novo.
 */
export function useResetSetup() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (): Promise<string[]> => {
      if (!orgId) throw new Error("Organização não carregada. Recarregue a página.");
      // Ler antes de zerar: sem a leitura, a marca do funil se perderia em silêncio.
      const { data: atual, error: erroLeitura } = await supabase
        .from("setup_progress").select("completed_steps").eq("org_id", orgId).maybeSingle();
      if (erroLeitura) throw erroLeitura;
      const mantidas = marcasDoRefazer(atual?.completed_steps);

      const { error } = await supabase.from("setup_progress").upsert(
        {
          org_id: orgId,
          completed_steps: mantidas,
          current_step: PRIMEIRA_ETAPA,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "org_id" },
      );
      if (error) throw error;
      return mantidas;
    },
    onSuccess: (mantidas) => {
      // O SetupPage lê o passo atual do cache ao montar; escrever antes de
      // invalidar evita ele abrir na última etapa enquanto o refetch está em voo.
      queryClient.setQueryData(
        ["setup-progress", orgId],
        (anterior: Record<string, unknown> | undefined) =>
          anterior ? { ...anterior, completed_steps: mantidas, current_step: PRIMEIRA_ETAPA } : anterior,
      );
      queryClient.invalidateQueries({ queryKey: ["setup-progress", orgId] });
    },
  });
}

/** Cores das etapas, do início ao fim do funil. Mesma escala do seed do Sprint 1. */
const STAGE_COLORS = ["#0A1F3B", "#1E3A5F", "#2A4A6E", "#667085", "#1F8A5B", "#0F766E"];

/**
 * Motivos de perda: acrescenta só os que ainda não existem, para não duplicar
 * quem já rodou o wizard antes. Devolve quantos entraram. Também usado pela
 * conversa quando o funil veio com os dados (as etapas ficam, os motivos do
 * setor entram).
 */
export async function acrescentarMotivosDePerda(orgId: string, lossReasons: string[]): Promise<number> {
  const { data: motivosAtuais } = await supabase
    .from("loss_reasons").select("label").eq("org_id", orgId);
  const jaTem = new Set((motivosAtuais ?? []).map((m) => m.label));
  const novos = [...new Set(lossReasons.map((l) => l.trim()).filter((l) => l && !jaTem.has(l)))];
  if (novos.length === 0) return 0;
  const base = motivosAtuais?.length ?? 0;
  const { error } = await supabase.from("loss_reasons").insert(
    novos.map((label, i) => ({ org_id: orgId, label, order: base + i })),
  );
  if (error) throw error;
  return novos.length;
}

/**
 * Aplica o pipeline escolhido no wizard.
 *
 * REGRA DE SEGURANÇA: só substitui as etapas se a organização não tiver nenhum
 * negócio. Apagar etapa com deal dentro deixaria os negócios órfãos de etapa e
 * sumindo do kanban — perda de dado real por causa de um wizard de configuração.
 * Havendo negócios, as etapas existentes são RENOMEADAS na ordem e as que
 * sobrarem na sugestão são acrescentadas ao fim. Nada é apagado.
 */
export function useApplyPipeline() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ stages, lossReasons }: { stages: string[]; lossReasons: string[] }) => {
      if (!orgId) throw new Error("Organização não carregada.");
      if (stages.length === 0) throw new Error("Defina ao menos uma etapa.");

      const [{ count: totalDeals }, { data: pipeline }] = await Promise.all([
        supabase.from("deals").select("id", { count: "exact", head: true }).eq("org_id", orgId),
        supabase.from("pipelines").select("id").eq("org_id", orgId)
          .order("is_default", { ascending: false }).limit(1).maybeSingle(),
      ]);

      let pipelineId = pipeline?.id;
      if (!pipelineId) {
        const { data: criado, error } = await supabase
          .from("pipelines")
          .insert({ org_id: orgId, name: "Pipeline principal", is_default: true })
          .select("id").single();
        if (error) throw error;
        pipelineId = criado.id;
      }

      const { data: existentes } = await supabase
        .from("pipeline_stages")
        .select("id, order")
        .eq("pipeline_id", pipelineId)
        .order("order");

      const atuais = existentes ?? [];
      const temDeals = (totalDeals ?? 0) > 0;

      const linha = (nome: string, i: number) => ({
        org_id: orgId,
        pipeline_id: pipelineId!,
        name: nome,
        order: i,
        color: STAGE_COLORS[Math.min(i, STAGE_COLORS.length - 1)],
        // Probabilidade cresce ao longo do funil; a última etapa fecha em 100%.
        win_probability: Math.round(((i + 1) / stages.length) * 100),
      });

      if (!temDeals) {
        if (atuais.length > 0) {
          const { error } = await supabase
            .from("pipeline_stages").delete().eq("pipeline_id", pipelineId);
          if (error) throw error;
        }
        const { error } = await supabase.from("pipeline_stages").insert(stages.map(linha));
        if (error) throw error;
      } else {
        // Renomeia posicionalmente o que já existe.
        for (let i = 0; i < Math.min(atuais.length, stages.length); i++) {
          const { error } = await supabase
            .from("pipeline_stages")
            .update({ name: stages[i], order: i })
            .eq("id", atuais[i].id);
          if (error) throw error;
        }
        // Acrescenta as etapas que a sugestão tem a mais.
        if (stages.length > atuais.length) {
          const extras = stages.slice(atuais.length).map((nome, k) => linha(nome, atuais.length + k));
          const { error } = await supabase.from("pipeline_stages").insert(extras);
          if (error) throw error;
        }
      }

      await acrescentarMotivosDePerda(orgId, lossReasons);

      return { substituiu: !temDeals, etapas: stages.length };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pipeline-stages"] });
      queryClient.invalidateQueries({ queryKey: ["deals"] });
    },
  });
}

/** Quantos negócios a org tem — decide se o pipeline pode ser substituído. */
export function useDealCount() {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ["deal-count", orgId],
    enabled: !!orgId,
    queryFn: async (): Promise<number> => {
      const { count, error } = await supabase
        .from("deals").select("id", { count: "exact", head: true }).eq("org_id", orgId!);
      if (error) throw error;
      return count ?? 0;
    },
  });
}

/** Fecha o setup: a partir daqui o guard para de redirecionar. */
export function useCompleteSetup() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      if (!orgId) throw new Error("Organização não carregada.");
      const { error } = await supabase
        .from("organizations")
        .update({
          setup_completed: true,
          setup_completed_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", orgId);
      if (error) throw error;
    },
    onSuccess: () => {
      // Escreve no cache ANTES de invalidar, e isso não é otimização.
      //
      // invalidateQueries marca a query como obsoleta mas não espera o refetch.
      // Quem chama esta mutation navega para /dashboard na linha seguinte, e o
      // ProtectedRoute renderiza lendo o cache — que ainda traria
      // setup_completed: false. O guard então devolvia o usuário para /setup,
      // logo depois de ele concluir o onboarding. Coberto por
      // e2e/setup-wizard.spec.ts ("passo 6 conclui o setup").
      queryClient.setQueryData(
        ["organization", orgId],
        (anterior: Record<string, unknown> | undefined) =>
          anterior ? { ...anterior, setup_completed: true } : anterior,
      );
      queryClient.invalidateQueries({ queryKey: ["organization", orgId] });
      queryClient.invalidateQueries({ queryKey: ["setup-progress", orgId] });
    },
  });
}
