# DigitalGov CRM

CRM interno da DigitalGov (digitalização de documentos para órgãos públicos e empresas), construído
por etapas conforme o *Roteiro Mestre* (A.12). Não é site: abre no login, tem `noindex` e todo dado vem do banco.

## Etapa atual: 1 de 12 — Parte 0 (design) + Módulo 16 (acesso e administração)

| Entregue | Onde |
|---|---|
| Login, 2 fatores (TOTP, obrigatório para ADM), bloqueio após tentativas, sessão que expira por inatividade e por duração | `db/migrations/0001`, `server/src/routes/auth.ts` |
| Primeiro acesso: troca da senha inicial + aceite do termo de confidencialidade (LGPD) | `web/src/pages/auth/Acesso.tsx` |
| Usuários: lista, formulário, detalhe com abas, convite e redefinição de senha por link, desbloqueio, redefinir 2FA, encerrar sessões, desativar, arquivar, excluir (ADM) | `web/src/pages/usuarios/` |
| Matriz de permissões perfil × módulo × ação (+ escopo) e limites de aprovação, editáveis pelo ADM | `/usuarios/permissoes`, `/usuarios/limites` |
| Configurações: empresa, segurança, LGPD, avisos, simulador, integrações (segredos mascarados), numeração dos códigos, feriados | `/configuracoes` |
| Auditoria imutável (nem o dono do banco apaga), com antes/depois, IP e filtros | `/auditoria` |
| Padrões reutilizáveis da Parte 0: lista (busca, filtros salvos, colunas, ordenação, paginação, ações em lote, Excel, cartões no celular), formulário, detalhe com Linha do tempo/Anexos/Comentários, cores de status, modo escuro | `web/src/components/` |
| Menu por perfil vindo do banco; módulos das próximas etapas aparecem marcados com a etapa | tabela `modulos` |
| Utilitários para as próximas etapas: códigos sequenciais por ano (`app.proximo_codigo`), dias úteis com feriados (`app.dias_uteis`, `app.somar_dias_uteis`), `app.pode(modulo, acao)`, `app.pode_aprovar_valor(tipo, valor)` | `db/migrations/0001` |

## Como a segurança funciona

A aplicação conecta ao PostgreSQL como `dg_app`, papel **sem** `BYPASSRLS`. Cada requisição abre uma transação e chama
`auth.contexto(token)`, que valida a sessão no banco e define usuário e perfil para as políticas RLS. Sem contexto, nenhuma
linha é visível. Senhas (bcrypt via pgcrypto), segredo do 2FA e tokens ficam em colunas e esquemas que `dg_app` não lê.
Alterações em qualquer tabela padronizada geram registro em `log_auditoria` por gatilho.

## Rodar

Todos os comandos rodam na raiz do repositório. Requisitos: Node 20+ e PostgreSQL 14+.

```bash
cp .env.example .env   # ajuste senhas e URLs (ou defina as variáveis no ambiente)
npm install
npm run db:bootstrap           # uma vez: cria os papéis dg_owner / dg_app e o banco (precisa de superusuário)
npm run db:seed                # migrações + dados de exemplo
npm run build
npm start                      # aplica migrações pendentes e sobe em http://localhost:3000
```

Variáveis usadas pelo `npm start` (arquivo `.env` ou ambiente da hospedagem):
`DATABASE_URL` (papel dg_app, obrigatória), `DATABASE_OWNER_URL` (dono do esquema, para aplicar migrações),
`PORT`, `COOKIE_SECURE=true` com HTTPS, `STORAGE_DIR` (anexos; use um volume persistente) e
`SEED_EXEMPLO=true` para carregar os dados de exemplo no primeiro deploy.

Docker: `docker build -t digitalgov-crm .` e rode com as mesmas variáveis.

Desenvolvimento com recarga: `npm run dev:server` e `npm run dev:web` (Vite em http://localhost:5173).
`npm run db:reset` apaga e recria o banco de desenvolvimento. `npm test` roda os testes num banco descartável.

Usuários de exemplo (senha inicial = `SEED_SENHA_INICIAL` do `.env`, troca obrigatória no 1º acesso):
`adm@digitalgov.local` (cadastra o 2FA no primeiro login), `gerente@digitalgov.local`, `operador@digitalgov.local`.

## Próxima etapa

2 — Clientes (Módulo 2).
