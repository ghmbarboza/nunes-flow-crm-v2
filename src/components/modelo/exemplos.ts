import { BUSINESS_SECTORS } from "@/hooks/useSetup";

/**
 * Os dados fictícios que a prévia do CRM planejado mostra, por setor: nomes
 * inventados (nenhuma pessoa ou empresa de verdade), para a pessoa reconhecer o
 * próprio negócio nas telas de exemplo. Nada daqui vai para o banco.
 */
export interface ExemplosDoSetor {
  contatos: { nome: string; detalhe: string }[];
  empresas: { nome: string; detalhe: string }[];
  negocios: { titulo: string; valor: string }[];
  tarefas: { titulo: string; quando: string }[];
  agenda: { hora: string; titulo: string }[];
  produtos: { nome: string; preco: string }[];
  conversas: { nome: string; ultima: string }[];
}

export type SetorDoExemplo = (typeof BUSINESS_SECTORS)[number]["value"];

/** O setor genérico: vale para "outro", para setor vazio e para o que não está na lista. */
const OUTRO: ExemplosDoSetor = {
  contatos: [
    { nome: "Marina Duarte", detalhe: "Pediu um orçamento ontem" },
    { nome: "Rafael Antunes", detalhe: "Cliente desde março" },
    { nome: "Lívia Prado", detalhe: "Chegou pelo WhatsApp" },
    { nome: "Otávio Reis", detalhe: "Indicado por um cliente" },
  ],
  empresas: [
    { nome: "Padaria Trigo Dourado", detalhe: "2 contatos, 1 negócio" },
    { nome: "Oficina Rota Certa", detalhe: "1 contato, 1 negócio" },
    { nome: "Estúdio Linha Fina", detalhe: "3 contatos" },
  ],
  negocios: [
    { titulo: "Pacote mensal, Marina", valor: "R$ 1.200" },
    { titulo: "Pedido da Trigo Dourado", valor: "R$ 4.800" },
    { titulo: "Renovação, Rafael", valor: "R$ 900" },
    { titulo: "Proposta para a Rota Certa", valor: "R$ 7.500" },
  ],
  tarefas: [
    { titulo: "Ligar para a Marina", quando: "Hoje, 10h" },
    { titulo: "Enviar a proposta da Rota Certa", quando: "Hoje, 15h" },
    { titulo: "Confirmar a entrega do Rafael", quando: "Amanhã" },
  ],
  agenda: [
    { hora: "09:30", titulo: "Reunião com a Trigo Dourado" },
    { hora: "14:00", titulo: "Retorno para a Lívia" },
    { hora: "16:30", titulo: "Visita do Otávio" },
  ],
  produtos: [
    { nome: "Pacote mensal", preco: "R$ 1.200" },
    { nome: "Atendimento avulso", preco: "R$ 180" },
    { nome: "Plano anual", preco: "R$ 11.900" },
  ],
  conversas: [
    { nome: "Lívia Prado", ultima: "Vocês atendem no sábado?" },
    { nome: "Marina Duarte", ultima: "Pode me mandar o orçamento?" },
    { nome: "Otávio Reis", ultima: "Obrigado, até amanhã!" },
  ],
};

/**
 * Os exemplos de cada setor de `BUSINESS_SECTORS`: o genérico mais os dez setores.
 */
export const EXEMPLOS: Record<SetorDoExemplo, ExemplosDoSetor> = {
  imobiliario: {
    contatos: [
      { nome: "Carolina Medeiros", detalhe: "Quer apartamento de 2 quartos" },
      { nome: "Eduardo Nogueira", detalhe: "Quer vender a casa no Jardim" },
      { nome: "Patrícia Salles", detalhe: "Procura sala comercial" },
      { nome: "Henrique Vasconcelos", detalhe: "Primeira visita marcada" },
    ],
    empresas: [
      { nome: "Construtora Vale Sereno", detalhe: "1 empreendimento, 1 negócio" },
      { nome: "Incorporadora Praça Nova", detalhe: "Lançamento com 40 unidades" },
      { nome: "Condomínio Parque dos Ipês", detalhe: "Parceiro de indicações" },
    ],
    negocios: [
      { titulo: "Apartamento 2 quartos, Carolina", valor: "R$ 420.000" },
      { titulo: "Casa no Jardim, Eduardo", valor: "R$ 650.000" },
      { titulo: "Aluguel da sala, Patrícia", valor: "R$ 3.200" },
      { titulo: "Cobertura da Vale Sereno", valor: "R$ 890.000" },
    ],
    tarefas: [
      { titulo: "Ligar para a Carolina", quando: "Hoje, 10h" },
      { titulo: "Enviar fotos da casa do Eduardo", quando: "Hoje, 15h" },
      { titulo: "Preparar contrato da Patrícia", quando: "Amanhã" },
    ],
    agenda: [
      { hora: "09:30", titulo: "Visita com a Carolina" },
      { hora: "14:00", titulo: "Avaliação da casa do Eduardo" },
      { hora: "16:30", titulo: "Visita do Henrique, Vale Sereno" },
    ],
    produtos: [
      { nome: "Avaliação de imóvel", preco: "R$ 600" },
      { nome: "Administração de aluguel", preco: "R$ 250" },
      { nome: "Corretagem de venda", preco: "R$ 15.000" },
    ],
    conversas: [
      { nome: "Carolina Medeiros", ultima: "Ainda tem o de 2 quartos?" },
      { nome: "Henrique Vasconcelos", ultima: "Posso visitar amanhã às 10h?" },
      { nome: "Eduardo Nogueira", ultima: "Quanto vale a minha casa?" },
    ],
  },
  saude: {
    contatos: [
      { nome: "Beatriz Cardoso", detalhe: "Avaliação marcada para hoje" },
      { nome: "Lucas Ferraz", detalhe: "Retorno em 15 dias" },
      { nome: "Helena Moraes", detalhe: "Tratamento em andamento" },
      { nome: "Renato Batista", detalhe: "Pediu horário à noite" },
    ],
    empresas: [
      { nome: "Convênio Vida Plena", detalhe: "Parceiro, 12 pacientes" },
      { nome: "Metalúrgica Orion", detalhe: "Check-up dos funcionários" },
      { nome: "Plano Bem Viver", detalhe: "Convênio, 2 negócios" },
    ],
    negocios: [
      { titulo: "Tratamento, Beatriz", valor: "R$ 2.400" },
      { titulo: "Tratamento, Helena", valor: "R$ 1.800" },
      { titulo: "Check-up da Metalúrgica Orion", valor: "R$ 9.800" },
      { titulo: "Avaliação, Renato", valor: "R$ 280" },
    ],
    tarefas: [
      { titulo: "Confirmar a avaliação da Beatriz", quando: "Hoje, 09h" },
      { titulo: "Ligar para o Lucas sobre o retorno", quando: "Hoje, 11h" },
      { titulo: "Enviar proposta à Metalúrgica Orion", quando: "Amanhã" },
    ],
    agenda: [
      { hora: "08:30", titulo: "Avaliação, Beatriz" },
      { hora: "10:00", titulo: "Retorno, Lucas" },
      { hora: "15:30", titulo: "Tratamento, Helena" },
    ],
    produtos: [
      { nome: "Avaliação inicial", preco: "R$ 280" },
      { nome: "Retorno", preco: "R$ 150" },
      { nome: "Pacote de tratamento", preco: "R$ 2.400" },
    ],
    conversas: [
      { nome: "Renato Batista", ultima: "Tem horário depois das 18h?" },
      { nome: "Helena Moraes", ultima: "Posso remarcar a sessão de sexta?" },
      { nome: "Beatriz Cardoso", ultima: "Chego 10 minutos antes, tudo bem?" },
    ],
  },
  educacao: {
    contatos: [
      { nome: "Gabriela Teixeira", detalhe: "Quer matricular a filha" },
      { nome: "Marcos Pinheiro", detalhe: "Matrícula em andamento" },
      { nome: "Aline Rezende", detalhe: "Aluna do curso de inglês" },
      { nome: "Sérgio Lacerda", detalhe: "Pediu bolsa parcial" },
    ],
    empresas: [
      { nome: "Transportadora Rio Claro", detalhe: "Curso de inglês, 8 alunos" },
      { nome: "Clínica Sorriso Novo", detalhe: "Treinamento da equipe" },
      { nome: "Escritório Contábil Pioneiro", detalhe: "1 contato, 1 negócio" },
    ],
    negocios: [
      { titulo: "Matrícula, Gabriela", valor: "R$ 1.100" },
      { titulo: "Curso de inglês, Aline", valor: "R$ 890" },
      { titulo: "Turma da Rio Claro", valor: "R$ 7.200" },
      { titulo: "Matrícula, Marcos", valor: "R$ 1.100" },
    ],
    tarefas: [
      { titulo: "Enviar a matrícula do Marcos", quando: "Hoje, 10h" },
      { titulo: "Responder sobre a bolsa do Sérgio", quando: "Hoje, 16h" },
      { titulo: "Ligar para a Gabriela", quando: "Amanhã" },
    ],
    agenda: [
      { hora: "09:00", titulo: "Visita da Gabriela à escola" },
      { hora: "14:30", titulo: "Reunião na Rio Claro" },
      { hora: "17:00", titulo: "Entrevista com o Sérgio" },
    ],
    produtos: [
      { nome: "Matrícula anual", preco: "R$ 1.100" },
      { nome: "Curso de inglês", preco: "R$ 890" },
      { nome: "Aula particular", preco: "R$ 120" },
    ],
    conversas: [
      { nome: "Gabriela Teixeira", ultima: "Qual o horário da turma da manhã?" },
      { nome: "Sérgio Lacerda", ultima: "Tem desconto para pagar à vista?" },
      { nome: "Marcos Pinheiro", ultima: "Mandei os documentos agora" },
    ],
  },
  varejo: {
    contatos: [
      { nome: "Fernanda Lopes", detalhe: "Compra todo mês" },
      { nome: "Thiago Barros", detalhe: "Pediu troca de tamanho" },
      { nome: "Juliana Cunha", detalhe: "Provou o vestido azul" },
      { nome: "Caio Mendonça", detalhe: "Quer comprar para a equipe" },
    ],
    empresas: [
      { nome: "Academia Corpo Ativo", detalhe: "Uniformes da equipe" },
      { nome: "Escola Pequeno Passo", detalhe: "Compra no início do ano" },
      { nome: "Hotel Mirante Azul", detalhe: "1 contato, 1 negócio" },
    ],
    negocios: [
      { titulo: "Uniformes da Corpo Ativo", valor: "R$ 5.600" },
      { titulo: "Compra de inverno, Fernanda", valor: "R$ 1.350" },
      { titulo: "Kit presente, Juliana", valor: "R$ 420" },
      { titulo: "Camisetas da equipe, Caio", valor: "R$ 2.300" },
    ],
    tarefas: [
      { titulo: "Separar o pedido da Fernanda", quando: "Hoje, 11h" },
      { titulo: "Trocar o tamanho do Thiago", quando: "Hoje, 17h" },
      { titulo: "Cobrar retorno da Corpo Ativo", quando: "Amanhã" },
    ],
    agenda: [
      { hora: "09:30", titulo: "Retirada do pedido, Fernanda" },
      { hora: "11:00", titulo: "Provador marcado, Juliana" },
      { hora: "15:00", titulo: "Reunião com a Corpo Ativo" },
    ],
    produtos: [
      { nome: "Jaqueta de inverno", preco: "R$ 389" },
      { nome: "Vestido midi", preco: "R$ 219" },
      { nome: "Kit presente", preco: "R$ 140" },
    ],
    conversas: [
      { nome: "Juliana Cunha", ultima: "Chegou a cor azul no M?" },
      { nome: "Thiago Barros", ultima: "Posso trocar na sexta?" },
      { nome: "Caio Mendonça", ultima: "Faz desconto para 20 camisetas?" },
    ],
  },
  servicos: {
    contatos: [
      { nome: "Ricardo Almeida", detalhe: "Pediu visita técnica" },
      { nome: "Débora Nunes", detalhe: "Contrato de manutenção" },
      { nome: "Wagner Tavares", detalhe: "Orçamento de reforma" },
      { nome: "Cláudia Sampaio", detalhe: "Serviço concluído ontem" },
    ],
    empresas: [
      { nome: "Condomínio Jardim Acácias", detalhe: "Manutenção mensal" },
      { nome: "Mercado Vila Verde", detalhe: "2 contatos, 1 negócio" },
      { nome: "Escritório Linha Reta", detalhe: "Contrato anual" },
    ],
    negocios: [
      { titulo: "Manutenção mensal, Acácias", valor: "R$ 2.800" },
      { titulo: "Reforma da cozinha, Wagner", valor: "R$ 14.500" },
      { titulo: "Visita técnica, Ricardo", valor: "R$ 250" },
      { titulo: "Contrato anual, Débora", valor: "R$ 6.900" },
    ],
    tarefas: [
      { titulo: "Enviar o orçamento ao Wagner", quando: "Hoje, 11h" },
      { titulo: "Agendar a visita do Ricardo", quando: "Hoje, 14h" },
      { titulo: "Pedir avaliação à Cláudia", quando: "Amanhã" },
    ],
    agenda: [
      { hora: "08:00", titulo: "Visita técnica, Ricardo" },
      { hora: "13:30", titulo: "Reunião nas Acácias" },
      { hora: "16:00", titulo: "Vistoria na casa do Wagner" },
    ],
    produtos: [
      { nome: "Visita técnica", preco: "R$ 250" },
      { nome: "Manutenção mensal", preco: "R$ 2.800" },
      { nome: "Contrato anual", preco: "R$ 6.900" },
    ],
    conversas: [
      { nome: "Ricardo Almeida", ultima: "Que horas o técnico chega?" },
      { nome: "Débora Nunes", ultima: "Pode renovar o contrato?" },
      { nome: "Cláudia Sampaio", ultima: "Ficou ótimo, obrigada!" },
    ],
  },
  tecnologia: {
    contatos: [
      { nome: "Bruno Carvalho", detalhe: "Pediu demonstração do sistema" },
      { nome: "Camila Freitas", detalhe: "Testando o plano gratuito" },
      { nome: "Diego Rangel", detalhe: "Quer integrar com o ERP" },
      { nome: "Vanessa Coelho", detalhe: "Avalia contratar a equipe" },
    ],
    empresas: [
      { nome: "Logística Ponto Alto", detalhe: "Plano anual em negociação" },
      { nome: "Distribuidora Nova Era", detalhe: "Implantação em andamento" },
      { nome: "Agência Pixel Norte", detalhe: "1 contato, 1 negócio" },
    ],
    negocios: [
      { titulo: "Plano anual, Ponto Alto", valor: "R$ 18.000" },
      { titulo: "Implantação da Nova Era", valor: "R$ 9.500" },
      { titulo: "Plano Pro, Camila", valor: "R$ 4.188" },
      { titulo: "Integração, Diego", valor: "R$ 4.200" },
    ],
    tarefas: [
      { titulo: "Preparar a demonstração do Bruno", quando: "Hoje, 10h" },
      { titulo: "Responder a dúvida do Diego", quando: "Hoje, 15h" },
      { titulo: "Enviar proposta à Nova Era", quando: "Amanhã" },
    ],
    agenda: [
      { hora: "10:00", titulo: "Demonstração, Bruno" },
      { hora: "14:30", titulo: "Reunião com a Vanessa" },
      { hora: "17:00", titulo: "Fechamento com a Ponto Alto" },
    ],
    produtos: [
      { nome: "Plano Básico", preco: "R$ 99" },
      { nome: "Plano Pro", preco: "R$ 349" },
      { nome: "Integração sob medida", preco: "R$ 4.200" },
    ],
    conversas: [
      { nome: "Camila Freitas", ultima: "Como troco para o plano Pro?" },
      { nome: "Diego Rangel", ultima: "A API aceita webhook?" },
      { nome: "Bruno Carvalho", ultima: "Pode ser amanhã às 10h?" },
    ],
  },
  juridico: {
    contatos: [
      { nome: "Roberto Fonseca", detalhe: "Pediu uma consulta" },
      { nome: "Simone Azevedo", detalhe: "Contrato de aluguel para revisar" },
      { nome: "Alexandre Moura", detalhe: "Quer registrar uma marca" },
      { nome: "Tatiane Bastos", detalhe: "Abertura de empresa" },
    ],
    empresas: [
      { nome: "Transportes Santa Rita", detalhe: "Consultoria mensal" },
      { nome: "Padaria Pão Quente", detalhe: "Contratos de fornecedores" },
      { nome: "Clínica Vida Nova", detalhe: "1 contato, 1 negócio" },
    ],
    negocios: [
      { titulo: "Consulta, Roberto", valor: "R$ 400" },
      { titulo: "Contrato de aluguel, Simone", valor: "R$ 1.800" },
      { titulo: "Registro de marca, Alexandre", valor: "R$ 3.500" },
      { titulo: "Consultoria, Santa Rita", valor: "R$ 4.500" },
    ],
    tarefas: [
      { titulo: "Enviar o contrato da Tatiane", quando: "Hoje, 11h" },
      { titulo: "Ligar para o Roberto", quando: "Hoje, 16h" },
      { titulo: "Revisar o contrato da Simone", quando: "Amanhã" },
    ],
    agenda: [
      { hora: "09:00", titulo: "Consulta com o Roberto" },
      { hora: "11:00", titulo: "Reunião, Transportes Santa Rita" },
      { hora: "15:30", titulo: "Assinatura, Simone" },
    ],
    produtos: [
      { nome: "Consulta inicial", preco: "R$ 400" },
      { nome: "Revisão de contrato", preco: "R$ 1.800" },
      { nome: "Consultoria mensal", preco: "R$ 4.500" },
    ],
    conversas: [
      { nome: "Roberto Fonseca", ultima: "Qual o valor da consulta?" },
      { nome: "Tatiane Bastos", ultima: "Já enviei os documentos da empresa" },
      { nome: "Alexandre Moura", ultima: "Posso levar os papéis amanhã?" },
    ],
  },
  financeiro: {
    contatos: [
      { nome: "Leandro Campos", detalhe: "Quer seguro de vida" },
      { nome: "Priscila Gomes", detalhe: "Renovação do seguro do carro" },
      { nome: "Murilo Queiroz", detalhe: "Planejamento financeiro" },
      { nome: "Natália Brito", detalhe: "Seguro residencial" },
    ],
    empresas: [
      { nome: "Transportadora Via Leste", detalhe: "Seguro de frota" },
      { nome: "Mercadinho Boa Compra", detalhe: "Seguro do estabelecimento" },
      { nome: "Construtora Monte Alto", detalhe: "2 contatos, 1 negócio" },
    ],
    negocios: [
      { titulo: "Seguro de vida, Leandro", valor: "R$ 2.400" },
      { titulo: "Renovação do carro, Priscila", valor: "R$ 3.100" },
      { titulo: "Seguro de frota, Via Leste", valor: "R$ 28.000" },
      { titulo: "Planejamento, Murilo", valor: "R$ 1.500" },
    ],
    tarefas: [
      { titulo: "Cotar o seguro da Natália", quando: "Hoje, 10h" },
      { titulo: "Ligar para a Priscila", quando: "Hoje, 15h" },
      { titulo: "Enviar a apólice à Via Leste", quando: "Amanhã" },
    ],
    agenda: [
      { hora: "09:30", titulo: "Reunião com o Leandro" },
      { hora: "14:00", titulo: "Planejamento com o Murilo" },
      { hora: "16:00", titulo: "Visita à Via Leste" },
    ],
    produtos: [
      { nome: "Seguro de vida", preco: "R$ 2.400" },
      { nome: "Seguro auto", preco: "R$ 3.100" },
      { nome: "Planejamento financeiro", preco: "R$ 1.500" },
    ],
    conversas: [
      { nome: "Priscila Gomes", ultima: "Qual o valor da renovação?" },
      { nome: "Natália Brito", ultima: "Consegue cotar para apartamento?" },
      { nome: "Leandro Campos", ultima: "Posso incluir a minha esposa?" },
    ],
  },
  alimentacao: {
    contatos: [
      { nome: "Roberta Siqueira", detalhe: "Encomenda de bolo de aniversário" },
      { nome: "Gustavo Pacheco", detalhe: "Festa para 40 pessoas" },
      { nome: "Mônica Ribeiro", detalhe: "Cliente de marmitas" },
      { nome: "Fábio Cordeiro", detalhe: "Pediu o cardápio de salgados" },
    ],
    empresas: [
      { nome: "Escritório Casa Aberta", detalhe: "Marmitas, 25 por dia" },
      { nome: "Colégio Novo Saber", detalhe: "Lanche das festas" },
      { nome: "Agência Rota Norte", detalhe: "1 contato, 1 negócio" },
    ],
    negocios: [
      { titulo: "Bolo de aniversário, Roberta", valor: "R$ 380" },
      { titulo: "Festa do Gustavo, 40 pessoas", valor: "R$ 3.800" },
      { titulo: "Marmitas da Casa Aberta", valor: "R$ 9.600" },
      { titulo: "Salgados, Fábio", valor: "R$ 520" },
    ],
    tarefas: [
      { titulo: "Confirmar o bolo da Roberta", quando: "Hoje, 09h" },
      { titulo: "Enviar orçamento ao Gustavo", quando: "Hoje, 14h" },
      { titulo: "Fechar o cardápio da Casa Aberta", quando: "Amanhã" },
    ],
    agenda: [
      { hora: "08:00", titulo: "Entrega do bolo, Roberta" },
      { hora: "12:00", titulo: "Entrega das marmitas, Mônica" },
      { hora: "15:30", titulo: "Prova do cardápio, Gustavo" },
    ],
    produtos: [
      { nome: "Bolo de aniversário", preco: "R$ 380" },
      { nome: "Marmita executiva", preco: "R$ 28" },
      { nome: "Cento de salgados", preco: "R$ 130" },
    ],
    conversas: [
      { nome: "Mônica Ribeiro", ultima: "Pode mandar 3 marmitas a mais?" },
      { nome: "Fábio Cordeiro", ultima: "Tem salgado assado?" },
      { nome: "Gustavo Pacheco", ultima: "Dá para fechar para sábado?" },
    ],
  },
  beleza: {
    contatos: [
      { nome: "Larissa Monteiro", detalhe: "Agendou coloração" },
      { nome: "Joana Ventura", detalhe: "Noiva, casamento em dezembro" },
      { nome: "Elaine Pires", detalhe: "Fez escova ontem" },
      { nome: "Rodrigo Machado", detalhe: "Cliente de corte e barba" },
    ],
    empresas: [
      { nome: "Academia Corpo e Mente", detalhe: "Parceria com as alunas" },
      { nome: "Escola de Dança Passo Leve", detalhe: "Dia da beleza da turma" },
      { nome: "Agência de Eventos Brilho", detalhe: "1 contato, 1 negócio" },
    ],
    negocios: [
      { titulo: "Coloração, Larissa", valor: "R$ 380" },
      { titulo: "Pacote de noiva, Joana", valor: "R$ 1.800" },
      { titulo: "Dia da beleza, Passo Leve", valor: "R$ 3.200" },
      { titulo: "Plano mensal, Rodrigo", valor: "R$ 240" },
    ],
    tarefas: [
      { titulo: "Confirmar o horário da Larissa", quando: "Hoje, 08h" },
      { titulo: "Marcar a prova da Joana", quando: "Hoje, 14h" },
      { titulo: "Ligar para a Passo Leve", quando: "Amanhã" },
    ],
    agenda: [
      { hora: "09:00", titulo: "Coloração, Larissa" },
      { hora: "11:30", titulo: "Teste de maquiagem, Joana" },
      { hora: "16:00", titulo: "Corte e barba, Rodrigo" },
    ],
    produtos: [
      { nome: "Coloração", preco: "R$ 380" },
      { nome: "Corte e barba", preco: "R$ 90" },
      { nome: "Pacote de noiva", preco: "R$ 1.800" },
    ],
    conversas: [
      { nome: "Elaine Pires", ultima: "Tem horário de escova sábado?" },
      { nome: "Joana Ventura", ultima: "Quero ver as fotos do teste" },
      { nome: "Larissa Monteiro", ultima: "Posso trocar para as 10h?" },
    ],
  },
  outro: OUTRO,
};

/**
 * Os exemplos do setor da empresa. O valor gravado pode ser "outro:<descrição>",
 * vazio ou um setor que a lista não tem: nesses casos, o genérico.
 */
export function exemplosDoSetor(setor: string | null | undefined): ExemplosDoSetor {
  const chave = (setor ?? "").trim();
  return (EXEMPLOS as Record<string, ExemplosDoSetor | undefined>)[chave] ?? OUTRO;
}
