import { useMemo, useState } from "react";
import { Copy, ShieldCheck, User, UserCheck, UserMinus, UserPlus, UserX } from "lucide-react";
import { toast } from "sonner";
import { useTeamManagement, type TeamMember } from "@/hooks/useTeamManagement";
import {
  Avatar, Botao, BotaoIcone, Campo, CartaoTopo, CONSULTA_DO_CELULAR, Estado, EstadoVazio, Segmentado, Tabela, useMidia,
  type ColunaDaTabela, type TomEstado,
} from "@/components/via";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import { FILTRO } from "@/components/listas/filtros";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { AppRole } from "@/types/auth";
import { AssignedChannelsCell } from "@/components/settings/AssignedChannelsCell";
import { ROTULO_DO_PAPEL, rotuloDoPapel } from "@/components/settings/usuarios/papeis";

type Situacao = "pending" | "active" | "inactive";
type FiltroDeSituacao = "all" | Situacao;
type FiltroDePapel = "all" | AppRole;

const ICONE_MENU = "mr-2 h-4 w-4";

/** Quem não foi aprovado é pendente, inclusive o rejeitado (o selo próprio é o CFG-5, da trilha Bugs). */
function situacaoDe(m: TeamMember): Situacao {
  if (!m.is_approved) return "pending";
  return m.is_active ? "active" : "inactive";
}

const ESTADO_DA_SITUACAO: Record<Situacao, { tom: TomEstado; rotulo: string }> = {
  pending: { tom: "atencao", rotulo: "Pendente" },
  active: { tom: "sucesso", rotulo: "Ativo" },
  inactive: { tom: "neutro", rotulo: "Inativo" },
};

const nomeDe = (m: TeamMember) => m.full_name?.trim() || m.email || "Sem nome";

/** O que cada confirmação pergunta e o efeito dela, em uma frase (CFG-6). */
const CONFIRMACOES = {
  desativar: {
    titulo: "Desativar esta pessoa?",
    efeito: (nome: string) => `${nome} perde o acesso na hora e sai da plataforma. Você pode reativar depois.`,
    acao: "Desativar",
  },
  rejeitar: {
    titulo: "Rejeitar este cadastro?",
    efeito: (nome: string) => `${nome} não entra na plataforma e o login fica bloqueado.`,
    acao: "Rejeitar",
  },
} as const;

type Confirmacao = { acao: keyof typeof CONFIRMACOES; membro: TeamMember };

/**
 * Configurações › Usuários › Equipe: quem está na plataforma, o papel, os canais
 * que cada pessoa atende e a situação. As ações da linha ficam no "..."; desativar
 * e rejeitar pedem confirmação antes, porque a pessoa perde o acesso na hora. A
 * lista é de pessoas: a telemetria não lê o rótulo dos cliques nela (`data-via-mask`).
 */
export default function TeamSettings() {
  const { members, isLoading, approveMember, rejectMember, changeRole, deactivateMember, reactivateMember, setAssignedChannels } = useTeamManagement();
  const [roleFilter, setRoleFilter] = useState<FiltroDePapel>("all");
  const [statusFilter, setStatusFilter] = useState<FiltroDeSituacao>("all");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [confirmando, setConfirmando] = useState<Confirmacao | null>(null);
  const noCelular = useMidia(CONSULTA_DO_CELULAR);
  const signupUrl = `${window.location.origin}/auth`;

  const copySignupLink = async () => {
    // O navegador pode recusar a área de transferência (permissão, página sem foco): avisa (CFG-27).
    try {
      await navigator.clipboard.writeText(signupUrl);
      toast.success("Link copiado");
    } catch {
      toast.error("Não deu para copiar. Selecione o link e copie à mão.");
    }
  };

  const doPapel = useMemo(
    () => members.filter((m) => roleFilter === "all" || m.role === roleFilter),
    [members, roleFilter],
  );
  const filtered = useMemo(
    () => doPapel.filter((m) => statusFilter === "all" || situacaoDe(m) === statusFilter),
    [doPapel, statusFilter],
  );
  const total = (s: Situacao) => doPapel.filter((m) => situacaoDe(m) === s).length;
  const filtrando = roleFilter !== "all" || statusFilter !== "all";

  const roleColor = (r: AppRole | null) =>
    // O selo do admin é navy: o `accent` agora é o fundo claro do hover.
    r === "admin" ? "bg-primary text-primary-foreground"
      : "bg-secondary text-secondary-foreground";

  const confirmar = () => {
    if (!confirmando) return;
    const { acao, membro } = confirmando;
    if (acao === "desativar") deactivateMember.mutate(membro.id);
    else rejectMember.mutate(membro.id);
    setConfirmando(null);
  };

  const estadoNaCelula = (m: TeamMember) => {
    const { tom, rotulo } = ESTADO_DA_SITUACAO[situacaoDe(m)];
    return <Estado tom={tom} rotulo={rotulo} />;
  };

  // Só quem está ativo atende: os canais aparecem para ele. No celular, só o ícone: o
  // botão com o texto cortava o nome e a situação.
  const canais = (m: TeamMember) =>
    situacaoDe(m) === "active" ? (
      <AssignedChannelsCell
        channels={m.assigned_channels ?? []}
        onSave={(channels) => setAssignedChannels.mutate({ userId: m.id, channels })}
        nome={nomeDe(m)}
        soIcone={noCelular}
      />
    ) : null;

  const colunas: ColunaDaTabela<TeamMember>[] = [
    {
      id: "nome",
      titulo: "Nome",
      principal: true,
      // O e-mail sob o nome, em qualquer largura (uma coluna própria sumia abaixo de 1280).
      celula: (m) => (
        <span className="flex min-w-0 items-center gap-2">
          <Avatar nome={nomeDe(m)} src={m.avatar_url} tamanho="p" />
          <span className="grid min-w-0">
            <span className="truncate">{nomeDe(m)}</span>
            {m.email && m.email !== nomeDe(m) ? (
              <span className="truncate text-[length:var(--via-fs-apoio)] font-normal text-[color:var(--via-tinta-2)]" data-testid="usuario-email">
                {m.email}
              </span>
            ) : null}
          </span>
        </span>
      ),
    },
    {
      id: "papel",
      titulo: "Papel",
      interativa: true,
      celula: (m) => (
        <Select value={m.role ?? "member"} onValueChange={(v) => changeRole.mutate({ userId: m.id, newRole: v as AppRole })}>
          <SelectTrigger className="w-[180px]" aria-label={`Papel de ${nomeDe(m)}`}>
            <Badge className={roleColor(m.role)}>{rotuloDoPapel(m.role)}</Badge>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="admin">{ROTULO_DO_PAPEL.admin}</SelectItem>
            <SelectItem value="member">{ROTULO_DO_PAPEL.member}</SelectItem>
          </SelectContent>
        </Select>
      ),
    },
    { id: "canais", titulo: "Canais", interativa: true, celula: canais },
    { id: "situacao", titulo: "Situação", celula: estadoNaCelula },
  ];

  const acoes = (m: TeamMember) => {
    const situacao = situacaoDe(m);
    const outroPapel: AppRole = m.role === "admin" ? "member" : "admin";
    return (
      <MenuDaLinha rotulo={`Ações para ${nomeDe(m)}`} testId="usuario-acoes">
        {situacao === "pending" && (
          <>
            <DropdownMenuItem onSelect={() => approveMember.mutate(m.id)}>
              <UserCheck className={ICONE_MENU} strokeWidth={1.5} />
              Aprovar
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setConfirmando({ acao: "rejeitar", membro: m })}>
              <UserX className={ICONE_MENU} strokeWidth={1.5} />
              Rejeitar
            </DropdownMenuItem>
          </>
        )}
        {situacao === "active" && (
          <DropdownMenuItem onSelect={() => setConfirmando({ acao: "desativar", membro: m })}>
            <UserMinus className={ICONE_MENU} strokeWidth={1.5} />
            Desativar
          </DropdownMenuItem>
        )}
        {situacao === "inactive" && (
          <DropdownMenuItem onSelect={() => reactivateMember.mutate(m.id)}>
            <UserCheck className={ICONE_MENU} strokeWidth={1.5} />
            Reativar
          </DropdownMenuItem>
        )}
        {/* No celular a coluna do papel some: a troca vem para o menu. */}
        {noCelular && (
          <DropdownMenuItem onSelect={() => changeRole.mutate({ userId: m.id, newRole: outroPapel })}>
            {outroPapel === "admin"
              ? <ShieldCheck className={ICONE_MENU} strokeWidth={1.5} />
              : <User className={ICONE_MENU} strokeWidth={1.5} />}
            {outroPapel === "admin" ? "Tornar administrador" : "Tornar membro"}
          </DropdownMenuItem>
        )}
      </MenuDaLinha>
    );
  };

  const limparFiltros = () => {
    setRoleFilter("all");
    setStatusFilter("all");
  };

  const texto = confirmando ? CONFIRMACOES[confirmando.acao] : null;

  return (
    <section className="grid gap-4" aria-labelledby="usuarios-equipe-titulo" data-testid="usuarios-equipe">
      <CartaoTopo
        nivel={2}
        id="usuarios-equipe-titulo"
        titulo="Equipe"
        apoio="Aprove quem pediu acesso e escolha o papel e os canais de cada pessoa."
        acao={
          <Botao variante="contorno" icone={<UserPlus size={18} strokeWidth={1.75} />} onClick={() => setInviteOpen(true)}>
            Convidar pessoa
          </Botao>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <Segmentado<FiltroDeSituacao>
          rotulo="Situação"
          valor={statusFilter}
          aoMudar={setStatusFilter}
          opcoes={[
            { valor: "all", rotulo: "Todos", total: doPapel.length },
            { valor: "pending", rotulo: "Pendentes", total: total("pending") },
            { valor: "active", rotulo: "Ativos", total: total("active") },
            { valor: "inactive", rotulo: "Inativos", total: total("inactive") },
          ]}
        />
        <Select value={roleFilter} onValueChange={(v) => setRoleFilter(v as FiltroDePapel)}>
          <SelectTrigger className={FILTRO} aria-label="Filtrar por papel"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos os papéis</SelectItem>
            <SelectItem value="admin">Administradores</SelectItem>
            <SelectItem value="member">Membros</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Tabela<TeamMember>
        rotulo="Equipe"
        linhas={filtered}
        chave={(m) => m.id}
        colunas={colunas}
        carregando={isLoading}
        acoes={acoes}
        celular={{
          inicio: (m) => <Avatar nome={nomeDe(m)} src={m.avatar_url} tamanho="p" />,
          titulo: nomeDe,
          detalhe: (m) => [rotuloDoPapel(m.role), ESTADO_DA_SITUACAO[situacaoDe(m)].rotulo, m.email].filter(Boolean).join(" · "),
          lado: canais,
        }}
        atributosDaLinha={(m) => ({ "data-testid": "usuario-linha", "data-situacao": situacaoDe(m) })}
        apagada={(m) => situacaoDe(m) === "inactive"}
        data-via-mask
        vazio={
          <EstadoVazio
            forma="tabela"
            oQueFalta="Ninguém na equipe ainda"
            porQueImporta="Convide as pessoas da empresa para atender e vender pela plataforma."
            acao={null}
            nivelTitulo={3}
            filtrado={
              filtrando
                ? {
                    texto: "Ninguém com este filtro",
                    aoLimpar: (
                      <Botao variante="contorno" tamanho="compacto" onClick={limparFiltros}>
                        Limpar filtros
                      </Botao>
                    ),
                  }
                : undefined
            }
          />
        }
      />

      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Convidar uma pessoa</DialogTitle>
            <DialogDescription>
              Mande este link para a pessoa se cadastrar. Depois do cadastro, ela aparece na lista da equipe. Se a
              aprovação de novas contas estiver ligada, aprove a pessoa por aqui.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-end gap-2">
            <Campo id="convite-link" rotulo="Link de cadastro" readOnly value={signupUrl} className="min-w-0 flex-1" />
            <BotaoIcone
              rotulo="Copiar o link"
              icone={<Copy size={20} strokeWidth={1.5} />}
              onClick={() => void copySignupLink()}
              data-testid="convite-copiar"
            />
          </div>
          <DialogFooter>
            <Botao onClick={() => setInviteOpen(false)}>Fechar</Botao>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!confirmando} onOpenChange={(aberto) => !aberto && setConfirmando(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{texto?.titulo}</AlertDialogTitle>
            <AlertDialogDescription>{confirmando && texto ? texto.efeito(nomeDe(confirmando.membro)) : null}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction onClick={confirmar} data-testid="usuario-confirmar">
              {texto?.acao}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
