# Google Calendar e Drive no NEXUS

O cliente OAuth deve ser do tipo **Aplicativo da Web**. Cadastre exatamente:

- Origem JavaScript autorizada: `https://matheusfilgueiras.com`
- URI de redirecionamento: `https://matheusfilgueiras.com/api/google/callback`
- Escopos: `https://www.googleapis.com/auth/calendar.events` e `https://www.googleapis.com/auth/drive.file`

Ative as APIs **Google Calendar API** e **Google Drive API** no mesmo projeto. Se o aplicativo estiver em teste, adicione sua conta em **Público-alvo → Usuários de teste**.

## Credenciais no servidor

No Gerenciador de Arquivos da Hostinger, abra a pasta que contém `public_html` e crie **fora dela** o arquivo `.nexus-google-oauth.json` com este conteúdo:

```json
{
  "client_id": "SEU_CLIENT_ID.apps.googleusercontent.com",
  "client_secret": "SEU_CLIENT_SECRET"
}
```

O PHP procura esse arquivo em `dirname(__DIR__, 2)/.nexus-google-oauth.json` a partir de `public_html/api/google.php`. Também aceita as variáveis de ambiente `NEXUS_GOOGLE_CLIENT_ID` e `NEXUS_GOOGLE_CLIENT_SECRET`. Nunca envie o segredo ao Git, ao formulário do NEXUS ou a esta conversa. A hospedagem precisa executar PHP com cURL e sessões habilitados. Confirme se o build `dist/api/google.php` e o arquivo `dist/.htaccess` são publicados.

## Teste

1. Abra `https://matheusfilgueiras.com/api/google/status`. Deve responder `{"configured":true,"connected":false}` antes da autorização.
2. No NEXUS, abra **ORIGO_CORE → Integrações → Google Calendar** e clique em **Conectar conta Google**.
3. Autorize os dois escopos. O navegador volta para `/nexus/?google=connected`.
4. Use **Carregar eventos** e **Criar evento** no Calendário. No painel Drive, use **Salvar backup no Drive** e **Ver arquivos**.

Os tokens ficam somente na sessão PHP do navegador que autorizou a conta. Encerrar a sessão do navegador ou a expiração da sessão PHP pode exigir uma nova conexão. O backup Drive contém registros e configurações em JSON, mas não os anexos binários do IndexedDB.
