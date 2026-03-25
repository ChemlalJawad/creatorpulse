# CreatorPulse — MCN Scheduling & Optimization Platform

**SaaS de pilotage pour réseaux multi-chaînes YouTube (MCN).**
Optimise le calendrier de publication, élimine la cannibalisation d'audience,
et maximise le revenue de chaque créateur.

---

## Stack Technique

| Couche | Technologie | Pourquoi |
|--------|-------------|----------|
| **Frontend** | React 18 + TypeScript + Vite | Rendu rapide, HMR instantané, tree-shaking |
| **State** | Zustand + persist | Léger (2KB), pas de boilerplate, persist localStorage |
| **Styling** | CSS-in-JS inline + CSS variables | Zero-runtime, theme cohérent, responsive natif |
| **Charts** | Recharts + SVG custom | Léger, compatible SSR, personnalisable |
| **Animations** | Framer Motion | Animations fluides 60fps, layout animations |
| **Backend** | Fastify 5 + TypeScript | 2x plus rapide qu'Express, schema validation |
| **ORM** | Prisma 6 | Type-safe, migrations auto, studio GUI |
| **Database** | PostgreSQL 16 | ACID, JSON natif, indexation avancée, mature |
| **Cache** | Redis 7 | Cache overlap matrix + slots, pub/sub ready |
| **Auth** | JWT + bcrypt | Stateless, scalable, refresh token ready |
| **Validation** | Zod | Runtime validation + TypeScript inference |
| **Container** | Docker Compose | One-command deploy, volumes persistants |
| **Proxy** | Nginx | Gzip, cache static, SPA routing, reverse proxy |

---

## Architecture

```
creatorpulse/
├── docker-compose.yml          # Orchestration (PG + Redis + API + Front)
├── .env.example                # Variables d'environnement
│
├── backend/
│   ├── Dockerfile
│   ├── package.json
│   ├── tsconfig.json
│   ├── prisma/
│   │   ├── schema.prisma       # 8 modèles (User, Network, Creator, Schedule...)
│   │   └── seed.ts             # Données démo (8 créateurs, 2 semaines planning)
│   └── src/
│       ├── server.ts           # Point d'entrée Fastify + plugins
│       ├── routes/
│       │   ├── auth.ts         # Register, Login, Me
│       │   ├── creators.ts     # CRUD créateurs + boost
│       │   ├── schedule.ts     # CRUD planning + move
│       │   ├── optimize.ts     # Slots optimaux + auto-optimize
│       │   ├── conflicts.ts    # Détection + résolution
│       │   └── analytics.ts    # Overview, forecast, leaderboard
│       ├── services/
│       │   └── optimization-engine.ts  # 🧠 Algorithme central
│       └── middleware/
│           └── auth.ts
│
└── frontend/
    ├── Dockerfile
    ├── nginx.conf              # Reverse proxy + SPA routing
    ├── vite.config.ts
    ├── package.json
    └── src/
        ├── api.ts              # Client HTTP typé (17 endpoints)
        ├── store.ts            # Zustand (auth + app state)
        └── hooks.ts            # Data fetching + business logic hooks
```

---

## Algorithme d'Optimisation

Le moteur central (`optimization-engine.ts`) calcule un **score /100** pour chaque créneau possible basé sur 6 facteurs :

### Facteurs de scoring

| # | Facteur | Impact | Détail |
|---|---------|--------|--------|
| 1 | **Peak Hour Match** | +20 pts | Créneau dans la fenêtre pic du créateur |
| 2 | **Peak Day Match** | +15 pts | Jour préférentiel du créateur |
| 3 | **Indexing Window** | +12 pts | 2-3h avant le pic (temps pour YouTube d'indexer) |
| 4 | **Time-of-Day** | +8 pts | Prime time général (14-19h semaine, 9-12h weekend) |
| 5 | **Cannibalisation** | -0 à -50 pts | Overlap audience × proximité horaire |
| 6 | **Boost Penalty** | -0 à -80 pts | Zone protégée pour le créateur boosté |

### Détection de Cannibalisation

```
Overlap = Σ min(geo_A[pays], geo_B[pays]) × niche_factor × size_factor

Si overlap > 18% ET gap < 4h → CONFLIT détecté
Perte estimée = vues_moyennes × overlap × 0.30
```

### Auto-Optimisation

1. Détecte tous les conflits du planning
2. Pour chaque conflit : identifie la vidéo à déplacer (plus petite chaîne ou non-boostée)
3. Calcule le meilleur créneau alternatif (score max parmi 6h-23h)
4. Applique le déplacement et invalide le cache Redis

---

## API Endpoints

### Auth
| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/auth/register` | Créer un compte + réseau |
| `POST` | `/api/auth/login` | Connexion → JWT |
| `GET` | `/api/auth/me` | Profil utilisateur |

### Creators
| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/creators` | Liste des créateurs du réseau |
| `GET` | `/api/creators/:id` | Détail + historique metrics |
| `POST` | `/api/creators` | Ajouter un créateur |
| `PATCH` | `/api/creators/:id` | Modifier un créateur |
| `POST` | `/api/creators/:id/boost` | Activer/désactiver le boost |
| `DELETE` | `/api/creators/:id` | Désactiver (soft delete) |

### Schedule
| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/schedule?from=&to=` | Planning par période |
| `POST` | `/api/schedule` | Planifier une vidéo |
| `PATCH` | `/api/schedule/:id` | Modifier une entrée |
| `POST` | `/api/schedule/:id/move` | Déplacer (heure/date) |
| `DELETE` | `/api/schedule/:id` | Supprimer |

### Optimization
| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/optimize/slots/:creatorId` | Top 10 créneaux optimaux |
| `GET` | `/api/optimize/overlap` | Matrice d'overlap (cachée Redis) |
| `POST` | `/api/optimize/auto` | Auto-optimiser tout le planning |

### Conflicts
| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/conflicts` | Conflits actifs |
| `POST` | `/api/conflicts/:id/resolve` | Résoudre un conflit |

### Analytics
| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/analytics/overview` | Stats réseau globales |
| `GET` | `/api/analytics/forecast/:id` | Prévision revenue |
| `GET` | `/api/analytics/leaderboard` | Classement créateurs |

---

## Installation

### Prérequis
- Docker & Docker Compose
- Node.js 22+ (pour dev local)
- Git

### Quick Start (Docker)

```bash
# 1. Cloner le projet
git clone <repo-url> creatorpulse
cd creatorpulse

# 2. Configurer l'environnement
cp .env.example .env
# Éditer .env avec vos valeurs (JWT_SECRET surtout)

# 3. Lancer tout
docker compose up -d

# 4. Seed la base de données
docker compose exec backend npx tsx prisma/seed.ts

# 5. Accéder à l'app
# Frontend: http://localhost:5173
# API:      http://localhost:3001
# DB GUI:   docker compose exec backend npx prisma studio
```

### Dev Local (sans Docker)

```bash
# Terminal 1 — Base de données
docker compose up postgres redis -d

# Terminal 2 — Backend
cd backend
npm install
cp ../.env.example .env
npx prisma db push
npx tsx prisma/seed.ts
npm run dev

# Terminal 3 — Frontend
cd frontend
npm install
npm run dev
```

### Identifiants démo
```
Email:    demo@creatorpulse.io
Password: demo2026!
```

---

## Base de Données

### Modèles Prisma

| Modèle | Description | Relations |
|--------|-------------|-----------|
| `User` | Compte utilisateur | → Network, Sessions, AuditLog |
| `Network` | Réseau MCN | → Creators, Schedule, Conflicts |
| `Creator` | Créateur YouTube | → Schedule, MetricsSnapshots |
| `ScheduleEntry` | Vidéo planifiée | → Creator, Network |
| `Conflict` | Conflit de cannibalisation | → Network |
| `MetricsSnapshot` | Historique métriques | → Creator |
| `Session` | Session JWT | → User |
| `AuditLog` | Journal d'audit | → User |

### Index optimisés
- `schedule_entries(networkId, publishDate)` — Requêtes calendrier
- `schedule_entries(publishDate, publishHour)` — Détection conflits
- `creators(networkId)` — Filtrage par réseau
- `metrics_snapshots(creatorId, date)` — Historique temporel
- `audit_logs(userId, createdAt)` — Traçabilité

---

## Responsive Design

L'interface s'adapte à 3 breakpoints :

| Breakpoint | Layout | Navigation |
|------------|--------|------------|
| **Desktop** (>1024px) | Sidebar 210px + contenu | Sidebar fixe à gauche |
| **Tablet** (768-1024px) | Sidebar 60px (icônes) + contenu | Sidebar compacte |
| **Mobile** (<768px) | Plein écran | Bottom tab bar fixe |

### Adaptations mobile
- Grids passent de 2-4 cols → 1-2 cols
- Calendrier semaine → liste verticale par jour
- Matrice overlap réduite à 6 créateurs
- Touch targets 44px minimum
- Safe area bottom (notch iPhone)
- Scroll horizontal natif pour les tableaux

---

## Déploiement Production

### Variables d'environnement requises

```bash
DB_PASSWORD=<strong-password>
JWT_SECRET=<random-64-chars>
NODE_ENV=production
CORS_ORIGIN=https://votre-domaine.com
```

### Recommandations
- **SSL** : Ajouter Traefik ou Caddy en reverse proxy
- **Backups** : pg_dump quotidien automatisé
- **Monitoring** : Sentry pour les erreurs, Grafana pour les métriques
- **CDN** : CloudFlare devant Nginx pour le static
- **Scale** : Redis Cluster si >1000 créateurs par réseau

---

## Roadmap

- [ ] Intégration YouTube Data API v3 (sync automatique des métriques)
- [ ] Drag & Drop dans le calendrier (react-dnd)
- [ ] Notifications push (conflits en temps réel via WebSocket)
- [ ] Multi-réseau (un user peut gérer plusieurs MCN)
- [ ] Export PDF des rapports analytics
- [ ] Mode sombre / clair toggle
- [ ] Intégration Stripe pour billing SaaS
- [ ] Mobile app (React Native ou Capacitor)
- [ ] A/B testing des créneaux de publication
- [ ] Machine learning prédictif sur les vues

---

## Licence

Propriétaire — CreatorPulse © 2026
