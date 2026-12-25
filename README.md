# GharKaPaisa

Financial services platform: partners, employees and customers submit credit card, loan and insurance applications; operators process them; partners earn commission through a wallet. It also covers HR, attendance and payroll for internal staff.

| Folder | What it is |
|---|---|
| `backend/` | Node.js + Express API, PostgreSQL, Redis, Socket.IO |
| `frontend/` | React 19 + Vite website and all web panels |
| `mobile/` | Staff app: employee, HR, admin, super admin (Expo 58 / React Native) |
| `partner-mobile/` | Partner app: partners and their team members (Expo 58 / React Native) |
| `documentation/` | Architecture, process flows, roles, integrations, schema |
| `backend/docs/` | Deployment, security, performance and SEO guides |

## Quick start

Requires Node.js 18+ and PostgreSQL 15+. Redis is used for caching and real-time messaging.

```bash
# Backend (http://localhost:5000)
cd backend
npm install
cp .env.example .env      # then fill in the values
npm run migrate
npm run dev

# Website (http://localhost:3000, proxies /api to port 5000)
cd frontend
npm install
npm run dev

# Mobile
cd mobile
npm install
npm start
```

Outside production, the backend also runs migrations on startup. In production it does so only when `AUTO_MIGRATE=true`.

## Documentation

Start with [documentation/README.md](documentation/README.md). The most useful page is [Process flows](documentation/PROCESS_FLOWS.md).

Never commit `.env` files or API keys.

Private and confidential. All rights reserved.
