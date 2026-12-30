# Headsit

PWA React/Vite pour le Live Shopping TikTok, avec Supabase Auth, PostgreSQL, RLS et Edge Functions.

## Structure

```text
frontend/          PWA React
supabase/migrations/ PostgreSQL, RLS et RPC
supabase/functions/  Paiements, exports et notifications
```

## Prerequis

- Node.js 20+
- Supabase CLI
- Compte Supabase relie au projet Headsit

## Configuration locale

```bash
cd frontend
cp .env.example .env.local
npm install
npm run dev
```

Renseigner uniquement les valeurs publiques dans `.env.local`:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

Les clefs privees des fournisseurs ne doivent jamais etre placees dans `.env.local`.

## Base Supabase

Les migrations sont appliquees avec:

```bash
npx supabase db push --remote
```

Verifier l'historique:

```bash
npx supabase migration list --remote
```

## Edge Functions

```bash
npx supabase functions deploy initiate-payment --remote=<project-ref> --yes
npx supabase functions deploy payment-webhook --remote=<project-ref> --yes
npx supabase functions deploy export-report --remote=<project-ref> --yes
npx supabase functions deploy send-notification --remote=<project-ref> --yes
```

## Secrets fournisseurs

Secrets attendus:

- `CINETPAY_API_KEY`
- `CINETPAY_SITE_ID`
- `WAVE_SECRET_KEY`
- `TWILIO_ACCOUNT_SID`
- `TWILIO_AUTH_TOKEN`
- `TWILIO_SMS_FROM`
- `TWILIO_WHATSAPP_FROM`

Configurer les secrets depuis la dashboard Supabase ou via `npx supabase secrets set`.

## Restrictions

- Aucun mode demo ou donnees fictives en production.
- Authentification obligatoire.
- Isolation par boutique via RLS.
- Les commandes Live doivent etre rattachees a une session TikTok ouverte.
- Aucun webhook Facebook ou Instagram.
