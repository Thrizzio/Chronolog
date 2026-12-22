# Chronolog

> A retrospective time logging application that lets you reconstruct your day one activity at a time.

Unlike traditional time trackers, Chronolog doesn't ask you to start or stop timers. Time is assumed to be continuously passing. Whenever you switch activities, you simply log what you're doing. Chronolog automatically assigns the elapsed time since the previous log to the newly selected activity.

---

## ✨ ## Why Chronolog?

Traditional time tracking apps require users to start and stop timers whenever they switch tasks. In reality, people forget to start timers, forget to stop them, or abandon them altogether, resulting in inaccurate data.

Chronolog approaches time tracking retrospectively.

Instead of asking **"What are you doing now?"**, it asks:

> **"What have you been doing since your last log?"**

Time is assumed to be continuously passing. Every time you create a new log, Chronolog records the current timestamp and assigns **the entire interval since the previous log** to the activity you select.

### Example

Suppose your previous log was yesterday at midnight.

```
00:00 → Previous log
08:00 → You open Chronolog and select "Sleep"
```

Chronolog records:

```
00:00 ───────── 08:00  → Sleep (8 hours)
```

Later in the day:

```
10:00 → You select "Study"
```

Chronolog records:

```
08:00 ───────── 10:00  → Study (2 hours)
```

Then:

```
12:30 → You select "Gym"
```

Chronolog records:

```
10:00 ───────── 12:30  → Gym (2.5 hours)
```

Every log answers a single question:

> **"What have I been doing since the previous log?"**

The timeline, durations, and summaries are all derived automatically from these retrospective activity logs, allowing users to reconstruct their day without ever managing timers.


---

# Demo

**Frontend**

> https://YOUR-VERCEL-URL.vercel.app

**Backend API**

> https://YOUR-RENDER-URL.onrender.com

---

# Features

## Current

- Create custom activities
- Log activities instantly
- Automatically calculate activity intervals
- Timeline view
- Mobile-friendly interface
- Persistent PostgreSQL database
- REST API
- Full-stack TypeScript

## Planned

- Daily summaries
- Weekly analytics
- Charts
- Edit previous logs
- Delete logs
- Backdate activity entries
- Search & filtering
- Keyboard shortcuts
- Progressive Web App (PWA)
- Authentication
- Multi-user support

---

# Screenshots

> Add screenshots here once the UI is polished.

```
Home
Timeline
Activity Creation
Mobile View
```

---

# Architecture

```
                     Browser
                (React + Vite)
                        │
             HTTP Requests (REST)
                        │
                        ▼
             Express API (Node.js)
                        │
                  Drizzle ORM
                        │
                        ▼
                PostgreSQL Database
```

Production deployment:

```
                GitHub Repository
                        │
        ┌───────────────┴───────────────┐
        │                               │
        ▼                               ▼
   Vercel (Frontend)              Render (API)
                                          │
                                          ▼
                                 Neon PostgreSQL
```

---

# Tech Stack

### Frontend

- React
- TypeScript
- Vite
- Tailwind CSS

### Backend

- Node.js
- Express
- TypeScript

### Database

- PostgreSQL
- Drizzle ORM

### Deployment

- Vercel
- Render
- Neon

---

# Project Structure

```
chronolog/

├── apps/
│   ├── web/                 # React frontend
│   └── api/                 # Express backend
│
├── packages/
│   └── shared/              # Shared types/utilities
│
├── package.json
└── README.md
```

---

# Core Idea

Instead of storing durations, Chronolog stores **events**.

Traditional tracker:

```
Study
Duration: 2 hours
```

Chronolog:

```
10:00 -> Study
12:30 -> Gym
13:30 -> Lunch
```

Durations are computed from consecutive timestamps.

This keeps data simple, immutable, and easy to recalculate.

---

# Database Design

## activities

| Column |
|---------|
| id |
| name |
| color |

---

## time_logs

| Column |
|---------|
| id |
| activity_id |
| timestamp |

Relationships:

```
Activity
   │
   │ 1
   │
   └───────────────∞
                   │
             Time Log
```

---

# Local Development

Clone the repository.

```bash
git clone https://github.com/Thrizzio/recursive-time-tracker.git
```

Install dependencies.

```bash
npm install
```

---

## Backend

```
cd apps/api
```

Create a `.env`.

```env
DATABASE_URL=your_database_url
PORT=3011
```

Run:

```bash
npm run dev
```

---

## Frontend

```
cd apps/web
```

Create:

```env
VITE_API_URL=http://localhost:3011
```

Run:

```bash
npm run dev
```

---

# Building

Backend

```bash
npm run build
```

Frontend

```bash
npm run build
```

---

# API

## Activities

### Get Activities

```
GET /activities
```

---

### Create Activity

```
POST /activities
```

```json
{
  "name": "Study",
  "color": "#3B82F6"
}
```

---

## Time Logs

### Get Logs

```
GET /time-logs
```

---

### Create Log

```
POST /time-logs
```

```json
{
  "activityId": 1
}
```

---

# Deployment

Frontend

- Vercel

Backend

- Render

Database

- Neon PostgreSQL

---

# Future Roadmap

## Version 0.2

- Daily summaries
- Better timeline UI
- Activity editing

## Version 0.3

- Charts
- Weekly reports
- Monthly reports

## Version 0.4

- Notifications
- Keyboard shortcuts
- Favorites

## Version 1.0

- Authentication
- Multi-device sync
- Progressive Web App
- Public release

---

# Lessons Learned

Building Chronolog involved learning:

- Monorepo architecture
- Full-stack TypeScript
- React
- Express
- REST APIs
- PostgreSQL
- Drizzle ORM
- Environment variables
- Deployment
- CI/CD fundamentals
- Production debugging

---

# License

MIT

---

# Architecture & Engineering Notes

- [Transactions, ACID, ORM Trade-offs, and Split Architecture](docs/transactions-acid-orm-tradeoffs.md) — covers `POST /log-session` atomic persistence, rollback test verification, hand-written SQL migration (`apps/api/sql/0001_time_block_integrity_and_note.sql`), Drizzle vs Prisma trade-offs, `generate` vs `push`, and Next.js + Node API split.
