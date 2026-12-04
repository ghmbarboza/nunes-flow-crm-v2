import { useEffect, useState } from "react";
import { CircleAlert } from "lucide-react";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { AreaTexto, Botao, Campo, Cartao, CartaoTopo, Esqueleto } from "@/components/via";
import { classesCampo as c } from "@/components/via/Campo";
import { useQueryClient } from "@tanstack/react-query";
import { useOrgId } from "@/hooks/useOrgId";
import {
  HORARIO_MAX, MSG_AJUDA_NAO_GUARDOU, ajudaDaOrgValida, ajudaParaGravar, chaveDaAjuda,
  gravarAjudaDaOrg, useAjudaDaOrg,
} from "@/lib/ajuda";
import {
  BUSINESS_SECTORS, COMPANY_SIZES, useOrganization, useUpdateOrganization,
} from "@/hooks/useSetup";
import { toast } from "sonner";
import { MelhorarComIA } from "@/components/ai/MelhorarComIA";

/** Enquanto a seção carrega: um cartão com a forma dela, para a tela não pular. */
function SecaoCarregando({ rotulo }: { rotulo: string }) {
  return (
    <Cartao>
      <Esqueleto forma="texto" linhas={2} largura="60%" rotulo={rotulo} />
      <Esqueleto forma="bloco" altura={160} />
    </Cartao>
  );
}

/** Texto longo de "Sobre a empresa", com o "Melhorar com IA" logo abaixo, à direita. */
function TextoLongo({
  id, rotulo, valor, aoMudar, contexto, max,
}: {
  id: string;
  rotulo: string;
  valor: string;
  aoMudar: (texto: string) => void;
  contexto: string;
  max: number;
}) {
  return (
    <div className="grid gap-1 sm:col-span-2">
      <AreaTexto
        id={id}
        rotulo={rotulo}
        linhas={3}
        maxCaracteres={max}
        value={valor}
        onChange={(e) => aoMudar(e.target.value)}
      />
      <div className="flex justify-end">
        <MelhorarComIA valor={valor} onChange={aoMudar} contexto={contexto} maxChars={max} />
      </div>
    </div>
  );
}

/**
 * Sobre a empresa: os MESMOS registros que a configuração inicial grava em
 * `organizations` (etapas Empresa e Público). Editar aqui reflete lá e vice-versa;
 * fonte única, não cópia. Só admin edita a organização (RLS).
 */
function SobreAEmpresa() {
  const { data: org, isLoading } = useOrganization();
  const salvar = useUpdateOrganization();

  const [form, setForm] = useState({
    name: "",
    business_sector: "",
    outro_descricao: "",
    company_size: "",
    business_description: "",
    target_audience: "",
    main_problem_solved: "",
  });

  useEffect(() => {
    if (!org) return;
    const setor = org.business_sector ?? "";
    setForm({
      name: org.name ?? "",
      business_sector: setor.startsWith("outro") ? "outro" : setor,
      outro_descricao: setor.startsWith("outro:") ? setor.slice("outro:".length) : "",
      company_size: org.company_size ?? "",
      business_description: org.business_description ?? "",
      target_audience: org.target_audience ?? "",
      main_problem_solved: org.main_problem_solved ?? "",
    });
  }, [org]);

  const submeter = async () => {
    if (!form.name.trim()) {
      toast.error("O nome da empresa não pode ficar vazio.");
      return;
    }
    try {
      // Mesmo formato do onboarding: "outro" com descrição persiste como
      // "outro:<texto>"; fonte única exige o mesmo formato dos dois lados.
      const setor =
        form.business_sector === "outro" && form.outro_descricao.trim()
          ? `outro:${form.outro_descricao.trim()}`
          : form.business_sector;
      await salvar.mutateAsync({
        name: form.name.trim(),
        business_sector: setor || null,
        company_size: form.company_size || null,
        business_description: form.business_description.trim() || null,
        target_audience: form.target_audience.trim() || null,
        main_problem_solved: form.main_problem_solved.trim() || null,
      });
      // O aviso fica: o formulário não muda depois de salvar, e nada mais mostra que gravou.
      toast.success("Dados da empresa atualizados.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    }
  };

  if (isLoading) return <SecaoCarregando rotulo="Carregando os dados da empresa" />;

  return (
    <Cartao ariaLabelledby="empresa-sobre-titulo" data-testid="empresa-sobre">
      <CartaoTopo
        id="empresa-sobre-titulo"
        nivel={2}
        titulo="Sobre a empresa"
        apoio="A IA usa estes dados para se apresentar e vender. São os mesmos da configuração inicial: mudar aqui muda lá também."
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo
          id="empresa-nome"
          rotulo="Nome da empresa"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          maxLength={120}
          data-testid="empresa-nome"
        />
        {/* O Select do shadcn fica; o rótulo e o espaço vêm do desenho do Campo do kit. */}
        <div className={c.campo}>
          <div className={c.topo}>
            <span id="empresa-setor-label" className={c.rotulo}>Setor de atuação</span>
          </div>
          <Select
            value={form.business_sector}
            onValueChange={(v) => setForm({ ...form, business_sector: v })}
          >
            <SelectTrigger aria-labelledby="empresa-setor-label" className={c.gatilho} data-testid="empresa-setor">
              <SelectValue placeholder="Selecionar" />
            </SelectTrigger>
            <SelectContent>
              {BUSINESS_SECTORS.map((s) => (
                <SelectItem key={s.value} value={s.value}>
                  {s.icon} {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {form.business_sector === "outro" && (
          <Campo
            id="empresa-outro"
            rotulo="Descreva seu setor"
            value={form.outro_descricao}
            onChange={(e) => setForm({ ...form, outro_descricao: e.target.value })}
            placeholder="Ex.: pet shop, energia solar…"
            maxLength={80}
            data-testid="empresa-outro"
          />
        )}
        <div className={c.campo}>
          <div className={c.topo}>
            <span id="empresa-tamanho-label" className={c.rotulo}>Tamanho da equipe</span>
          </div>
          <Select
            value={form.company_size}
            onValueChange={(v) => setForm({ ...form, company_size: v })}
          >
            <SelectTrigger aria-labelledby="empresa-tamanho-label" className={c.gatilho} data-testid="empresa-tamanho">
              <SelectValue placeholder="Selecionar" />
            </SelectTrigger>
            <SelectContent>
              {COMPANY_SIZES.map((t) => (
                <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <TextoLongo
          id="empresa-desc"
          rotulo="O que sua empresa vende e para quem?"
          valor={form.business_description}
          aoMudar={(t) => setForm((f) => ({ ...f, business_description: t }))}
          contexto="o que a empresa vende e para quem"
          max={300}
        />
        <TextoLongo
          id="empresa-publico"
          rotulo="Para quem você vende?"
          valor={form.target_audience}
          aoMudar={(t) => setForm((f) => ({ ...f, target_audience: t }))}
          contexto="o público para quem a empresa vende"
          max={200}
        />
        <TextoLongo
          id="empresa-problema"
          rotulo="Qual problema você resolve para seu cliente?"
          valor={form.main_problem_solved}
          aoMudar={(t) => setForm((f) => ({ ...f, main_problem_solved: t }))}
          contexto="o problema que a empresa resolve para o cliente"
          max={200}
        />
      </div>
      <div className="flex justify-end">
        <Botao onClick={submeter} carregando={salvar.isPending} data-testid="empresa-salvar">
          Salvar empresa
        </Botao>
      </div>
    </Cartao>
  );
}

/**
 * O contato do "Pedir ajuda" da conexão de sistemas (`organizations.ajuda`).
 * Cada cópia põe o seu suporte aqui; sem número, vale o contato padrão do
 * código (quando houver). Horário sem número não grava. Só admin vê: o RLS recusaria a gravação de um membro.
 */
function ContatoDoSuporte() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  const { data: ajuda, isLoading } = useAjudaDaOrg();
  const [whatsapp, setWhatsapp] = useState("");
  const [horario, setHorario] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    const atual = ajudaDaOrgValida(ajuda);
    setWhatsapp(atual?.whatsapp ?? "");
    setHorario(atual?.horario ?? "");
  }, [ajuda]);

  const submeter = async () => {
    const pronto = ajudaParaGravar(whatsapp, horario);
    // `in` e não `!pronto.ok`: sem strictNullChecks o TS não estreita pelo booleano.
    if ("erro" in pronto) {
      setErro(pronto.erro);
      return;
    }
    if (!orgId) {
      toast.error("Organização não carregada. Recarregue a página.");
      return;
    }
    setErro(null);
    setSalvando(true);
    try {
      await gravarAjudaDaOrg(orgId, pronto.ajuda);
      await queryClient.invalidateQueries({ queryKey: chaveDaAjuda(orgId) });
      // O aviso fica: o campo segue igual depois de salvar, e nada mais mostra que gravou.
      toast.success(pronto.ajuda ? "Contato do suporte salvo." : "Contato apagado. O botão usa o contato padrão do Flow CRM, quando houver.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : MSG_AJUDA_NAO_GUARDOU);
    } finally {
      setSalvando(false);
    }
  };

  if (isLoading) return <SecaoCarregando rotulo="Carregando o contato do suporte" />;

  return (
    <Cartao ariaLabelledby="suporte-titulo" data-testid="contato-suporte">
      <CartaoTopo
        id="suporte-titulo"
        nivel={2}
        titulo="Contato do suporte"
        apoio={
          <>
            Quem trava ao conectar um sistema toca em “Falar com o suporte do Flow CRM” e cai neste WhatsApp.
            Sem número aqui, o botão usa o contato padrão do Flow CRM, quando houver.
          </>
        }
      />
      <div className="grid gap-4 sm:grid-cols-2">
        {/* O desenho do Campo do kit, montado à mão: o erro precisa do `data-testid` e do
            `role="alert"` de hoje (o leitor de tela anuncia na hora), e o Campo não os repassa. */}
        <div className={c.campo} data-campo data-invalido={erro ? "" : undefined}>
          <div className={c.topo}>
            <label htmlFor="suporte-whatsapp" className={c.rotulo}>WhatsApp do suporte</label>
          </div>
          <div className={c.caixa} data-caixa>
            <input
              id="suporte-whatsapp"
              className={c.entrada}
              inputMode="numeric"
              value={whatsapp}
              onChange={(e) => {
                setWhatsapp(e.target.value);
                setErro(null);
              }}
              placeholder="5511999998888"
              maxLength={25}
              aria-invalid={erro ? true : undefined}
              aria-describedby="suporte-whatsapp-ajuda"
              data-testid="suporte-whatsapp"
            />
          </div>
          {erro ? (
            <p id="suporte-whatsapp-ajuda" role="alert" className={c.erro} data-testid="suporte-whatsapp-erro">
              <CircleAlert size={16} strokeWidth={2} aria-hidden="true" />
              {erro}
            </p>
          ) : (
            <p id="suporte-whatsapp-ajuda" className={c.dica}>
              Só números, com o código do país (55 no Brasil) e o DDD.
            </p>
          )}
        </div>
        <Campo
          id="suporte-horario"
          rotulo="Horário de atendimento (opcional)"
          value={horario}
          onChange={(e) => {
            setHorario(e.target.value);
            setErro(null);
          }}
          placeholder="de segunda a sexta, das 9h às 18h"
          maxLength={HORARIO_MAX}
          data-testid="suporte-horario"
        />
      </div>
      <div className="flex justify-end">
        <Botao onClick={submeter} carregando={salvando} data-testid="suporte-salvar">
          Salvar contato
        </Botao>
      </div>
    </Cartao>
  );
}

/**
 * Empresa (/settings/empresa): o que a IA sabe da empresa e o contato do suporte.
 * Item só de administrador (o catálogo marca): o RLS recusaria a gravação de um membro.
 */
export default function EmpresaSettings() {
  return (
    <div className="grid gap-6">
      <SobreAEmpresa />
      <ContatoDoSuporte />
    </div>
  );
}
