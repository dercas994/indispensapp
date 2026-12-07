# Indispensapp 🫙

**La dispensa per sbadati distrattoni.** Tu fai la spesa, al resto ci pensa il barattolo.

- 🏠 **Hub familiari**: una dispensa condivisa, si entra con un codice
- 🧊 **Frigo, dispensa e freezer**, con le scadenze sempre in vista
- 📅 **Calendario delle scadenze**
- 📸 **Sessione spesa** *(in arrivo)*: foto a raffica, l'IA (Gemini, con la chiave di ognuno) legge prodotti e date nel cloud, tu controlli e confermi
- 🔔 **Notifiche scherzose** *(in arrivo)* su Android, browser e iPhone (app aggiunta alla schermata Home)

Si entra solo su invito.

## Dove si trova
- Sito: https://dercas994.github.io/indispensapp/
- App Android: [ultima APK](https://github.com/dercas994/indispensapp/releases/tag/apk-latest)

## Com'è fatto
- React + TypeScript + Vite, pubblicato su GitHub Pages (`.github/workflows/deploy.yml`)
- App Android con Capacitor, costruita da GitHub Actions (`.github/workflows/android.yml`)
- Database, accessi e archivio foto su Supabase (`supabase/schema.sql`); chiavi Gemini cifrate nel Vault

Progetto personale di Dercas.
