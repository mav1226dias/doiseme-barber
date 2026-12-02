# Integração Definitiva — Evolution API v2 Oficial (`evolution-foundation/evolution-api`)

Este documento descreve como implantar e conectar uma instância externa oficial da **Evolution API v2** (`https://github.com/evolution-foundation/evolution-api`) à **Central de Comunicação** multi-tenant do SaaS, preservando integralmente o módulo legado (`doiseme_*`, `whatsapp_integrations`, `whatsapp_logs`) e operando com o projeto único do Supabase.

---

## 1. Arquitetura e Isolamento

- **API oficial externa:** A Evolution API v2 é executada em infraestrutura própria/externa (Docker, Railway, Render, Fly.io ou VPS com domínio e HTTPS) a partir do repositório oficial [`evolution-foundation/evolution-api`](https://github.com/evolution-foundation/evolution-api). O SaaS não recria o motor Baileys/WhatsApp; ele consome a API REST v2 oficial via adaptador dedicado (`src/modules/communication/adapters/evolutionAdapter.ts`).
- **Configuração exclusivamente no backend:** `EVOLUTION_API_URL`, `EVOLUTION_API_KEY` e `COMM_ENCRYPTION_KEY` existem apenas no servidor (nunca com prefixo `VITE_` e nunca aceitas do navegador em cadastros Evolution).
- **Isolamento rigoroso entre estabelecimentos (multi-tenant):**
  - Cada organização autenticada (derivada exclusivamente do JWT verificado no backend via `users.barbershopId`) recebe canais e instâncias isoladas com prefixo `comm_<org>_<canal>`.
  - Todas as rotas `/api/comm/*` validam o tenant da sessão e retornam `404` / `403` para tentativas entre organizações diferentes.
  - Eventos de webhook validam o segredo exclusivo por canal (`x-comm-webhook-secret`) em comparação de tempo constante e confirmam que `payload.instance` corresponde exatamente à instância registrada para aquele canal.
- **Preservação do módulo legado:**
  - O prefixo `doiseme_*` é bloqueado na Central de Comunicação para impedir colisão com sessões legadas.
  - As tabelas `whatsapp_integrations`, `whatsapp_logs` e as rotas `/api/admin/whatsapp/*` e `/api/admin/master/evolution-*` permanecem intactas.
- **Banco único Supabase:** A Central usa o mesmo projeto Supabase já configurado na aplicação. Nenhuma migração destrutiva deve ser executada; caso as tabelas `comm_*` ainda não existam no banco, o script aditivo fica disponível em `docs/supabase_communication_migration.sql` (e para leitura pelo Painel Master).

---

## 2. Subindo a Evolution API v2 Oficial (Serviço Externo)

Suba um servidor oficial da Evolution API v2 (com Redis e PostgreSQL dedicados da própria Evolution API, conforme documentação oficial do projeto) protegido por HTTPS reverso (Caddy, Nginx, Cloudflare Tunnel ou plataforma PaaS).

Parâmetros recomendados no `.env` da **Evolution API v2**:

```env
SERVER_URL=https://evo.seu-dominio.com.br
AUTHENTICATION_API_KEY=<CHAVE_MESTRA_FORTE_EVOLUTION>
CONFIG_SESSION_PHONE_CLIENT=DoisemePRO
CONFIG_SESSION_PHONE_NAME=Chrome
QRCODE_LIMIT=30
DEL_INSTANCE=false
```

> **Importante:** Não use endereço privado, `localhost`, IP de rede interna ou redirecionamentos HTTP (`301`/`302`). O backend do SaaS bloqueia endereços locais/privados e redirecionamentos por segurança.

---

## 3. Variáveis de Ambiente no Backend do SaaS

Configure exclusivamente no servidor (Vercel / VPS / ambiente Node.js), **sem prefixo `VITE_`**:

| Variável | Obrigatória | Descrição |
| --- | --- | --- |
| `EVOLUTION_API_URL` | Sim | URL HTTPS direta do servidor Evolution API v2 (ex.: `https://evo.seu-dominio.com.br`, sem barra final). |
| `EVOLUTION_API_KEY` | Sim | Chave `apikey` configurada no servidor Evolution API v2. |
| `COMM_ENCRYPTION_KEY` | Sim (prod) | Chave AES-256-GCM (64 caracteres hex ou >= 32 caracteres) para criptografia na Central de Comunicação. |
| `COMM_WEBHOOK_PUBLIC_URL` | Recomendada | URL pública HTTPS do backend do SaaS usada ao registrar o webhook na Evolution API (ex.: `https://app.seu-dominio.com.br`). Se omitida, usa `APP_URL` HTTPS ou `VERCEL_URL`. |
| `APP_URL` | Sim | URL pública HTTPS da aplicação. |
| `SUPABASE_URL` | Sim | URL do projeto Supabase único da aplicação. |
| `SUPABASE_ANON_KEY` | Sim | Chave pública anon do Supabase. |
| `SUPABASE_SERVICE_ROLE_KEY` | Sim | Chave `service_role` do Supabase (somente servidor). |

Geração segura de `COMM_ENCRYPTION_KEY`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

---

## 4. Endpoints da Evolution API v2 Utilizados pelo Adaptador

O adaptador oficial da Central consome:

- `GET /instance/connectionState/{instanceName}` — consulta o estado real da instância (`open`, `connecting`, `close`).
- `GET /instance/fetchInstances?instanceName={instanceName}` — obtém metadados e número conectado (`ownerJid`).
- `POST /instance/create` (`integration: "WHATSAPP-BAILEYS"`, `qrcode: true`) — cria a instância isolada `comm_*` quando ainda não existe.
- `GET /instance/connect/{instanceName}` — gera QR Code em base64 ou código de pareamento.
- `PUT /instance/restart/{instanceName}` — reinicia a sessão quando desconectada/travada durante a ação **Reconectar**.
- `POST /webhook/set/{instanceName}` — configura automaticamente o webhook autenticado com header `x-comm-webhook-secret` e eventos `CONNECTION_UPDATE`, `MESSAGES_UPSERT`, `QRCODE_UPDATED`.
- `GET /webhook/find/{instanceName}` — inspeciona o webhook configurado remotamente durante o diagnóstico do canal.
- `POST /message/sendText/{instanceName}` — envia mensagem individual respeitando opt-out, lista de supressão e idempotência.
- `DELETE /instance/logout/{instanceName}` e `DELETE /instance/delete/{instanceName}` — encerra sessão e remove instância ao desconectar/excluir canal.

---

## 5. Fluxo Operacional na Central de Comunicação (`/admin/comunicacao`)

1. **Cadastrar canal:** Na aba **Evolution API**, informe o nome do canal e opcionalmente o telefone secundário (ou deixe o identificador `comm_*` ser gerado automaticamente). Nenhuma URL ou API Key é solicitada na interface.
2. **Aceitar termo de risco:** Leia e registre explicitamente o aceite de risco de conexão não oficial no backend (`POST /api/comm/channels/:id/accept-risk`).
3. **Iniciar conexão & QR Code:** Clique em **Iniciar conexão** (`POST /api/comm/channels/:id/connect`). O servidor cria/conecta a instância na Evolution API v2, sincroniza o webhook HTTPS autenticado e exibe o QR Code temporário em memória (expiração de ~55s, nunca salvo no banco).
4. **Consultar estado:** A tela consulta automaticamente enquanto `connecting`, e permite checagem manual em **Verificar estado** (`GET /api/comm/channels/:id/status`).
5. **Webhook de recebimento e estado:** A Evolution API envia eventos para:
   `POST {COMM_WEBHOOK_PUBLIC_URL}/api/comm/webhooks/evolution/:channelId`
   com o header `x-comm-webhook-secret` gerado automaticamente por canal.
6. **Diagnóstico e Reconexão:**
   - **Diagnosticar** (`POST /api/comm/channels/:id/diagnose`): valida configuração do servidor, criptografia, aceite de risco, isolamento do identificador, conectividade/autenticação na Evolution API v2 e sincronização do webhook HTTPS, exibindo causas reais sem expor segredos.
   - **Reconectar** (`POST /api/comm/channels/:id/reconnect`): reinicia a instância (`PUT /instance/restart`), recupera sessão ativa ou gera novo QR Code e re-sincroniza o webhook autenticado.

---

## 6. Resolução de Falhas Comuns (Diagnóstico)

| Código no Diagnóstico | Causa provável | Ação recomendada |
| --- | --- | --- |
| `EVOLUTION_NOT_CONFIGURED` | `EVOLUTION_API_URL` ou `EVOLUTION_API_KEY` ausente no backend. | Configurar ambas variáveis no servidor e reiniciar a aplicação. |
| `EVOLUTION_AUTH_FAILED` | API Key recusada (`401`/`403`) pelo servidor Evolution API. | Conferir `EVOLUTION_API_KEY` igual à `AUTHENTICATION_API_KEY` do servidor Evolution. |
| `EVOLUTION_TIMEOUT` / `EVOLUTION_NETWORK_ERROR` | Servidor Evolution desligado, firewall bloqueando ou DNS inacessível. | Verificar saúde da VPS/container Evolution API e conectividade HTTPS de saída. |
| `EVOLUTION_REDIRECT_BLOCKED` | `EVOLUTION_API_URL` respondeu redirecionamento (`3xx`). | Apontar `EVOLUTION_API_URL` diretamente para o endpoint HTTPS final sem redirect. |
| `COMM_WEBHOOK_PUBLIC_URL_MISSING` | Apenas URL local disponível para webhook. | Definir `COMM_WEBHOOK_PUBLIC_URL` ou `APP_URL` com domínio HTTPS público. |
| `EVOLUTION_WEBHOOK_DESYNCED` | Webhook desativado ou apontando para outro destino na Evolution. | Clicar em **Reconectar** para re-registrar o webhook autenticado do canal. |

---

## 7. Checklist Rápido — Evolution API v2 (Render Free) + SaaS (Vercel)

- **Evolution API v2 no Render (Plano Free):**
  - Imagem oficial recomendada: `evoapicloud/evolution-api:v2.3.8`
  - Health check: `GET /` (alinhar `SERVER_PORT=10000` com `PORT=10000` do Render e `SERVER_TYPE=http`)
  - Persistência sem disco: `DATABASE_ENABLED=true`, `DATABASE_PROVIDER=postgresql`, `DATABASE_SAVE_DATA_INSTANCE=true`, `CACHE_REDIS_ENABLED=false`, `CACHE_LOCAL_ENABLED=true`
- **SaaS na Vercel (apenas backend, sem prefixo `VITE_`):**
  - Configurar `EVOLUTION_API_URL`, `EVOLUTION_API_KEY`, `COMM_ENCRYPTION_KEY`, `COMM_WEBHOOK_PUBLIC_URL` e `APP_URL`
  - Validar conectividade sem envio de mensagens em `/api/health`, **Diagnosticar** no canal (`POST /api/comm/channels/:id/diagnose`) ou `POST /api/admin/master/evolution-test`

