# Gestor ERP · API pública v1

> Documentação fictícia, usada como caso de benchmark do agente de integrações (ver `../README.md`).
> Está escrita como a documentação que um cliente entregaria: tem o que a receita precisa e também o que ela não precisa.

A API do Gestor ERP permite consultar e cadastrar clientes, emitir pedidos de venda e consultar notas fiscais a partir de sistemas externos. Todas as rotas aceitam e devolvem JSON (`Content-Type: application/json`), em UTF-8.

## Ambientes

| Ambiente | URL base |
|---|---|
| Produção | `https://api.gestorerp.com.br/v1` |
| Testes (sandbox) | fornecida pelo suporte junto com a chave de testes |

O ambiente de testes já vem com um cliente cadastrado para você experimentar as consultas:

| Campo | Valor |
|---|---|
| `id` | `4821` |
| `nome` | Loja Exemplo Ltda |
| `cpf_cnpj` | 12.345.678/0001-95 |
| `email` | compras@lojaexemplo.com.br |

## Autenticação

Toda requisição precisa do header `X-Api-Key` com a chave da sua conta (Configurações → Integrações → Chaves de API no painel do Gestor). Sem o header, ou com chave inválida, a resposta é `401`:

```json
{ "erro": "chave de API ausente ou inválida", "dica": "envie o header X-Api-Key" }
```

Para conferir a chave: `GET /ping` responde `{ "ok": true, "ambiente": "producao" }` (ou `"testes"`).

## Limites

- 60 requisições por minuto por chave. Acima disso a API responde `429` com o header `Retry-After` em segundos.
- Corpo de requisição de até 1 MB.

## Formato dos erros

Erros de validação respondem `422` com a lista de campos:

```json
{ "erro": "campos inválidos", "campos": { "itens[0].valor_unitario": "maior que zero (em reais)" } }
```

Outros erros respondem `{ "erro": "<mensagem>" }` com o status HTTP correspondente (`400`, `401`, `404`, `409`, `429`, `500`).

## Clientes

### Consultar clientes

`GET /clientes?cpf_cnpj=<documento>` ou `GET /clientes?email=<e-mail>`

Pelo menos um dos dois filtros é obrigatório (`400` sem filtro). O CPF/CNPJ pode ir com ou sem pontuação; o e-mail não diferencia maiúsculas de minúsculas.

Resposta `200`:

```json
{
  "dados": [
    { "id": 4821, "nome": "Loja Exemplo Ltda", "cpf_cnpj": "12345678000195", "email": "compras@lojaexemplo.com.br", "telefone": "5548999990000", "criado_em": "2026-01-10T12:00:00Z" }
  ],
  "total": 1
}
```

Quando nenhum cliente atende ao filtro, `dados` vem vazio e `total` é `0` (não é erro).

### Cadastrar cliente

`POST /clientes`

```json
{
  "nome": "Maria Souza",
  "cpf_cnpj": "123.456.789-09",
  "email": "maria@empresa.com.br",
  "telefone": "5511999998888",
  "endereco": { "logradouro": "Rua A", "numero": "10", "cidade": "São Paulo", "uf": "SP", "cep": "01000-000" }
}
```

| Campo | Obrigatório | Observação |
|---|---|---|
| `nome` | sim | |
| `cpf_cnpj` | não | 11 dígitos (CPF) ou 14 (CNPJ); pontuação é ignorada |
| `email` | não | |
| `telefone` | não | só dígitos, com DDI e DDD |
| `endereco` | não | objeto com `logradouro`, `numero`, `cidade`, `uf`, `cep` |

Resposta `201`:

```json
{ "id": 7001, "nome": "Maria Souza", "criado_em": "2026-11-05T17:12:40Z" }
```

O Gestor **não** impede cadastro repetido: dois `POST /clientes` com o mesmo e-mail criam dois clientes. Consulte antes de cadastrar.

## Pedidos de venda

### Emitir pedido

`POST /pedidos`

```json
{
  "cliente_id": 7001,
  "numero_externo": "6f1c0d2e",
  "data_emissao": "2026-11-05",
  "itens": [
    { "descricao": "Plano anual", "quantidade": 1, "valor_unitario": 4500.00 }
  ],
  "observacoes": "Pedido vindo do CRM"
}
```

| Campo | Obrigatório | Observação |
|---|---|---|
| `cliente_id` | sim | `id` do cliente no Gestor (inteiro) |
| `numero_externo` | não | identificador do pedido no sistema de origem; **único por conta** |
| `data_emissao` | não | `AAAA-MM-DD`; padrão é a data de hoje |
| `itens` | sim | pelo menos um item |
| `itens[].descricao` | sim | |
| `itens[].quantidade` | sim | maior que zero |
| `itens[].valor_unitario` | sim | **em reais, com até duas casas decimais** (ex.: `4500.00`), maior que zero |
| `observacoes` | não | texto livre, até 500 caracteres |

Resposta `201`:

```json
{ "id": 9001, "numero": "PED-009001", "status": "aberto", "total": 4500.00, "criado_em": "2026-11-05T17:12:41Z" }
```

#### Idempotência

Envie o header `Idempotency-Key` com um valor único por pedido. Se a mesma chave for reenviada, ou se o `numero_externo` já existir na conta, a API **não cria outro pedido** e responde `409` com o pedido original:

```json
{ "erro": "pedido já existe", "pedido": { "id": 9001, "numero": "PED-009001" } }
```

Trate `409` como "já feito": o pedido está lá.

### Consultar pedido

`GET /pedidos/{id}` devolve o pedido com os itens e o `status` (`aberto`, `faturado`, `cancelado`).

## Notas fiscais

`POST /notas-fiscais` emite a NF-e de um pedido faturado (`{ "pedido_id": 9001 }`). A emissão é assíncrona: a resposta `202` traz `{ "protocolo": "..." }` e o resultado chega pelo webhook `nota.autorizada`. Só pedidos com `status: "faturado"` podem gerar nota.

## Webhooks do Gestor

Cadastre uma URL em Configurações → Integrações → Webhooks para receber `pedido.faturado`, `pedido.cancelado` e `nota.autorizada`. O corpo é `{ "evento": "...", "dados": { ... } }`, assinado com HMAC-SHA256 no header `X-Gestor-Assinatura`.
