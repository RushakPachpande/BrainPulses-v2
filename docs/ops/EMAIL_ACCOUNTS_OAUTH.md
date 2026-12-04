# Registration email accounts (OAuth setup)

**Audience:** Admins and operators setting up Microsoft 365, Gmail, or Zoho for BrainPulses registration mail.  
**Status:** Current — matches the Settings → Email accounts Connect flow.

Connect once per mailbox. BrainPulses stores the refresh token (encrypted) and renews access tokens when mail is sent. You only Connect again if the provider revokes access, or you replace the client id / secret.

## Why Microsoft showed `AADSTS500113`

```text
AADSTS500113: No reply address is registered for the application.
```

Microsoft Entra ID received BrainPulses’ authorize request, but the app registration has **no Redirect URI (reply URL)** that matches the one BrainPulses sent.

For local API on port **3002**, that URI must be exactly:

```text
http://localhost:3002/api/settings/email-accounts/oauth/callback
```

Common mismatches that cause this error:

| Mistake                                                              | Fix                                        |
| -------------------------------------------------------------------- | ------------------------------------------ |
| No Redirect URI on the app at all                                    | Add the Web redirect URI below             |
| URI registered on **admin** (`5173`) instead of the **API** (`3002`) | Use the API host from `API_PUBLIC_URL`     |
| `https://localhost:...` while the API is `http://`                   | Match the scheme BrainPulses uses          |
| Trailing slash or wrong path                                         | Copy the URI below character-for-character |
| Only a mobile/SPA redirect, not a **Web** platform redirect          | Add under **Web** → Redirect URIs          |

Azure can take a minute to propagate a new redirect URI. Save the app registration, wait briefly, then click Connect again.

## What BrainPulses needs from you

In **Settings → Email accounts → Add account** you enter:

| Field         | Microsoft 365           | Gmail           | Zoho                       |
| ------------- | ----------------------- | --------------- | -------------------------- |
| Account name  | Admin-only label        | Same            | Same                       |
| Client ID     | Application (client) ID | OAuth client ID | Client ID                  |
| Client secret | Client secret **value** | Client secret   | Client secret              |
| Tenant ID     | Directory (tenant) ID   | —               | —                          |
| Data center   | —                       | —               | `.com` / `.in` / `.eu` / … |

The From display name comes from the connected mailbox at the provider. BrainPulses does not ask for a separate sender name.

After Save, click **Connect** (or use Save and connect). You sign in at the provider; BrainPulses stores the refresh token and reads the mailbox address. **Send test** works only after Connected.

Redirect URI (all providers — must match your API public URL):

```text
{API_PUBLIC_URL}/api/settings/email-accounts/oauth/callback
```

| Environment          | Typical value                                                                |
| -------------------- | ---------------------------------------------------------------------------- |
| Local / this machine | `http://localhost:3002/api/settings/email-accounts/oauth/callback`           |
| Production           | `https://api.your-domain.example/api/settings/email-accounts/oauth/callback` |

`API_PUBLIC_URL` defaults to `http://localhost:3002` when unset. After Connect, the browser returns to `{ADMIN_APP_URL}/settings/email-accounts` (default `http://localhost:5173`).

Scopes BrainPulses requests:

| Provider  | Scopes                                               |
| --------- | ---------------------------------------------------- |
| Microsoft | `offline_access` `Mail.Send` `User.Read`             |
| Google    | `https://www.googleapis.com/auth/gmail.send` `email` |
| Zoho      | `ZohoMail.messages.CREATE` `ZohoMail.accounts.READ`  |

## Local / dev checklist before Connect

1. API listening on **3002**, admin on **5173**.
2. In `api/.env.dev` (or equivalent), set if you override defaults:

```text
API_PUBLIC_URL=http://localhost:3002
ADMIN_APP_URL=http://localhost:5173
```

3. To actually send through the provider (not only log the subject), set:

```text
EMAIL_TRANSPORT=live
```

Without that, non-production defaults to `EMAIL_TRANSPORT=log` (subject logged, provider not called). Connect and token storage still work with `log`.

4. Restart the API after changing those env values.
5. Register the **exact** redirect URI on the provider app (steps below).
6. In BrainPulses: add the account → Connect → consent → **Send test**.

Production uses the same steps with your public `API_PUBLIC_URL` / `ADMIN_APP_URL`, plus `SETTINGS_ENCRYPTION_KEY` (32-byte base64). Create a separate provider app (or extra redirect URI) for production; do not reuse a localhost-only redirect in production.

---

## Microsoft 365

### 1. Create the app registration

1. Open [Microsoft Entra admin center](https://entra.microsoft.com/) → **Identity** → **Applications** → **App registrations** → **New registration**.
2. Name: e.g. `BrainPulses registration mail (dev)`.
3. Supported account types: usually **Accounts in this organizational directory only** (single tenant). Use multi-tenant only if you know you need it.
4. Redirect URI:
   - Platform: **Web**
   - URI: `http://localhost:3002/api/settings/email-accounts/oauth/callback`
5. Register.

### 2. Copy Tenant ID and Client ID

On the app’s **Overview** page:

- **Application (client) ID** → BrainPulses **Client ID**
- **Directory (tenant) ID** → BrainPulses **Tenant ID**

### 3. Create a client secret

1. **Certificates & secrets** → **New client secret**.
2. Add a description and expiry. Copy the **Value** immediately (not the Secret ID). That Value is BrainPulses **Client secret**.

### 4. API permissions

1. **API permissions** → **Add a permission** → **Microsoft Graph** → **Delegated permissions**.
2. Add: `Mail.Send`, `User.Read`, `offline_access` (offline_access may appear under OpenID; Graph delegated Mail.Send / User.Read are required).
3. **Grant admin consent** for your tenant if your org requires it (Mail.Send often does).

### 5. Mailbox requirements

- Connect with a user who has an **Exchange Online / Microsoft 365 mailbox** license.
- App-only (client credentials) send is **not** used; BrainPulses uses delegated `me/sendMail` after interactive Connect.

### 6. Connect in BrainPulses

1. Settings → Email accounts → Add account → **Microsoft 365**.
2. Paste Tenant ID, Client ID, and Client secret.
3. Save and connect → sign in as the mailbox user → consent.
4. Status should become **Connected** with the mailbox address.
5. Send test (with `EMAIL_TRANSPORT=live` if you want a real message).

---

## Gmail (Google)

### 1. Create a Google Cloud project

1. Open [Google Cloud Console](https://console.cloud.google.com/).
2. Create or select a project for BrainPulses mail.

### 2. Configure the OAuth consent screen

1. **APIs & Services** → **OAuth consent screen**.
2. User type: **External** (or Internal for Google Workspace-only testing).
3. App name, support email, developer contact.
4. Scopes: add  
   `https://www.googleapis.com/auth/gmail.send`  
   and  
   `.../auth/userinfo.email` (or the `email` scope BrainPulses requests).
5. **Test users:** while the app is in **Testing**, only listed Google accounts can Connect and receive mail. Add your admin Gmail and any mailbox you will send from.
6. Publishing / verification: `gmail.send` is a **restricted** scope. Testing mode is enough for local trials; a real contest usually needs a published, verified app. In Testing, refresh tokens can expire after about **7 days**.

### 3. Enable Gmail API

**APIs & Services** → **Library** → enable **Gmail API**.

### 4. Create OAuth client credentials

1. **Credentials** → **Create credentials** → **OAuth client ID**.
2. Application type: **Web application**.
3. Name: e.g. `BrainPulses mail (dev)`.
4. Authorized redirect URIs → add exactly:  
   `http://localhost:3002/api/settings/email-accounts/oauth/callback`
5. Create. Copy **Client ID** and **Client secret**.

### 5. Connect in BrainPulses

1. Add account → **Gmail** → Client ID and Client secret.
2. Connect → sign in with a test user that owns the Gmail (or Google Workspace) mailbox.
3. Accept consent (BrainPulses forces consent so a refresh token is issued).
4. Send test with `EMAIL_TRANSPORT=live`.

---

## Zoho Mail

### 1. Pick the data center

Use the same region as the mailbox (BrainPulses field **Data center**):

| Region       | Accounts host (approx.) | Choose in BrainPulses |
| ------------ | ----------------------- | --------------------- |
| Global / US  | accounts.zoho.com       | `com`                 |
| India        | accounts.zoho.in        | `in`                  |
| Europe       | accounts.zoho.eu        | `eu`                  |
| Australia    | accounts.zoho.com.au    | `com_au`              |
| Japan        | accounts.zoho.jp        | `jp`                  |
| Canada       | accounts.zohocloud.ca   | `ca`                  |
| Saudi Arabia | accounts.zoho.sa        | `sa`                  |

Wrong data center → authorize or token exchange fails.

### 2. Register the API client

1. Open Zoho API Console for your DC, e.g. [https://api-console.zoho.com/](https://api-console.zoho.com/) (use the regional console if your org uses one).
2. **Add Client** → type **Server-based Applications** (or the confidential web client type your console offers).
3. Client name: e.g. `BrainPulses mail (dev)`.
4. Homepage URL: your admin origin, e.g. `http://localhost:5173`.
5. Authorized Redirect URI:  
   `http://localhost:3002/api/settings/email-accounts/oauth/callback`
6. Create. Copy **Client ID** and **Client Secret**.

### 3. Scopes

When Zoho asks for scopes (or when you Connect), BrainPulses requests:

- `ZohoMail.messages.CREATE`
- `ZohoMail.accounts.READ`

### 4. Connect in BrainPulses

1. Add account → **Zoho** → Data center, Client ID, and Client secret.
2. Connect → sign in on the matching Zoho accounts host → allow access.
3. BrainPulses stores the Zoho mailbox account id from the connect response.
4. Send test with `EMAIL_TRANSPORT=live`.

---

## Connect flow (all providers)

```text
Admin saves Client ID + secret in BrainPulses
        ↓
Connect → browser opens provider consent
        ↓
Provider redirects to API callback (exact Redirect URI)
        ↓
API stores refresh token (encrypted) → redirects to admin Email accounts
        ↓
Status: Connected → Send test / registration mail
```

If Connect fails after consent, check the admin URL query (`?email=error&reason=...`) and the API logs. Fix the redirect URI or credentials, then Connect again (do not create a duplicate account unless you intend to).

## After a successful local test

1. Create **production** redirect URIs (and usually a separate app registration) using the public `API_PUBLIC_URL`.
2. Set production `API_PUBLIC_URL`, `ADMIN_APP_URL`, `EMAIL_TRANSPORT=live`, and `SETTINGS_ENCRYPTION_KEY`.
3. Add the production account in Settings, Connect with a licensed mailbox user, Send test, then enable registration email on the form.
4. Outbound HTTPS (443) from the VPS to Microsoft / Google / Zoho is required. SMTP port 587 is not used.

## Troubleshooting

| Symptom                                   | Likely cause                                                                     |
| ----------------------------------------- | -------------------------------------------------------------------------------- |
| `AADSTS500113` / no reply address         | Redirect URI missing or not exact (see top of this doc)                          |
| `AADSTS65001` / consent required          | Grant admin consent for Mail.Send                                                |
| Connected but Send test fails             | `EMAIL_TRANSPORT` still `log`; or mailbox unlicensed; or Needs reconnect         |
| Google: only test users / 7-day reconnect | App still in Testing; add test users or publish/verify                           |
| Zoho authorize/token errors               | Wrong data center vs mailbox region                                              |
| Needs reconnect                           | Refresh token revoked; click Connect again (client secret may also have expired) |

## Related code

- Redirect builder: `api/src/modules/mail/config.ts` → `oauthRedirectUri()`
- Scopes and authorize URLs: `api/src/modules/mail/oauth.ts`
- Admin UI: Settings → Email accounts
