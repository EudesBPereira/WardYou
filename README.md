# WardYou — React Native rebuild

Monorepo (npm workspaces) for the rebuilt WardYou family-safety client.

- `apps/mobile` — Expo (SDK 56) app: Expo Router, TypeScript (strict), NativeWind v4,
  Reanimated 4, i18next, Zustand, TanStack Query, react-native-maps (Google).
- `apps/api` — Node/TypeScript API over PostgreSQL.
- `apps/website` — public site (pages, legal texts, invite links).

Guide for working in the code: [CLAUDE.md](CLAUDE.md). What is done and open: [SUMMARY.md](SUMMARY.md).
Every feature and how it was tested: [docs/RECURSOS.md](docs/RECURSOS.md).

## Run the web preview

```bash
npm install                 # at repo root (installs all workspaces)
npm run mobile:web          # → opens http://localhost:8081 (press w / opens browser)
```

Other commands:

```bash
npm run mobile              # Expo dev server (choose platform)
npm run mobile:android      # Android device/emulator
npm run mobile:typecheck    # tsc --noEmit
```

Copy `apps/mobile/.env.example` → `apps/mobile/.env` and fill secrets (Maps keys, OAuth, API URL).
