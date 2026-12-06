# NEXUS EXPLOSION RADAR

**Cryptocurrency Market Intelligence Platform — 2,000+ assets, 26 scoring engines, AI trading arena, fully self-hostable.**

پلتفرم هوش بازار ارز دیجیتال — بیش از ۲۰۰۰ دارایی، ۲۶ موتور تحلیلی، میدان نبرد تریدرهای هوش مصنوعی، کاملاً قابل نصب روی سیستم شخصی.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Next.js](https://img.shields.io/badge/Next.js-16-black)](https://nextjs.org)
[![Bun](https://img.shields.io/badge/Runtime-Bun-orange)](https://bun.sh)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-blue)](https://www.typescriptlang.org)
![Paper Trading Only](https://img.shields.io/badge/Mode-Paper%20Trading%20Only-green)

---

## 📖 Table of Contents / فهرست

- [English Guide](#-english-guide)
- [راهنمای فارسی](#-راهنمای-فارسی)
- [Architecture](#-architecture)
- [Troubleshooting](#-troubleshooting)
- [License](#license)

---

## 🇬🇧 English Guide

### What is NEXUS?

NEXUS EXPLOSION RADAR is a self-hosted crypto market intelligence platform that continuously scans **the top ~2,000 cryptocurrency assets** across multiple data sources, scores them with **26 specialized engines**, and surfaces breakout opportunities before they become obvious.

Key capabilities:

| Capability | Details |
|---|---|
| **Universe coverage** | Top-2000 assets (~2,015 tracked) via 3-layer discovery scan |
| **Scoring engines** | 26 engines: accumulation, whale pressure, liquidity magnets, smart money, manipulation detection, ML pump probability, structure, squeeze, forecast, calibration, and more |
| **AI Trading Arena** | 6 autonomous AI trading agents with distinct strategy archetypes compete on virtual (paper) accounts against live prices — with Persian LLM commentary |
| **34 dashboard views** | Radar, signals, whales, screener, heatmap, orderbook, derivatives, backtest, replay, universe, coverage, data quality, and more |
| **Bilingual UI** | Full English + Persian (Farsi) with native RTL support |
| **Paper trading only** | 100% analysis — no exchange keys, no real funds, no order execution |
| **Data provenance** | Every datapoint carries source, timestamp, freshness, and confidence |

> ⚠️ **Disclaimer:** This platform is for research and education only. It does not execute real trades and is not financial advice. Crypto markets are high-risk.

### Tech Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 16 (App Router) + React 19 |
| Language | TypeScript 5 (strict) |
| Styling | Tailwind CSS 4 + shadcn/ui (New York) + Lucide icons |
| Database | Prisma ORM 6 + SQLite (51 models) |
| Runtime | Bun ≥ 1.1 |
| Realtime | socket.io (optional mini-service) |
| AI (optional) | z-ai-web-dev-sdk (backend-only, optional dependency) |

### Requirements

- **Bun 1.1 or newer** (runs on Linux, macOS, and Windows)
- ~2 GB free RAM (dev mode), ~500 MB disk
- Internet access (outbound HTTPS to public market-data APIs: CoinGecko, DexScreener, GeckoTerminal, Binance, OKX, GoPlus)
- No API keys required — all connectors use free public endpoints

### Installation (7 steps, ~5 minutes)

#### Step 1 — Install Bun

**Linux / macOS / WSL:**
```bash
curl -fsSL https://bun.sh/install | bash
```
Then restart your terminal (or run `source ~/.bashrc` / `source ~/.zshrc`).

**Windows (PowerShell):**
```powershell
powershell -c "irm bun.sh/install.ps1 | iex"
```

**macOS (Homebrew):**
```bash
brew install oven-sh/bun/bun
```

Verify:
```bash
bun --version   # must print 1.1.x or newer
```

#### Step 2 — Clone the repository

```bash
git clone https://github.com/man51too/nexus-explosion-radar.git
cd nexus-explosion-radar
```

#### Step 3 — Install dependencies

```bash
bun install
```

> The optional dependency `z-ai-web-dev-sdk` may fail to download on some networks. **That is fine** — the platform detects its absence at runtime and automatically falls back to local statistical commentary. Everything else works without it.

> Note: the repository intentionally ships without a lockfile; `bun install` resolves the latest compatible versions and creates `bun.lock` locally.

#### Step 4 — Configure the environment

Create a `.env` file in the project root:

```bash
echo 'DATABASE_URL=file:../db/custom.db' > .env
```

This path is **relative to the `prisma/` directory**, so the SQLite database will live at `db/custom.db` inside the project. (An `.env.example` is included for reference.)

#### Step 5 — Create the database

```bash
mkdir -p db
bun run db:push
```

This creates `db/custom.db` with all 51 tables. No migration history is needed — `db:push` synchronizes the schema directly.

#### Step 6 — Start the platform

```bash
bun run dev
```

Open **http://localhost:3000** in your browser. The UI appears immediately.

#### Step 7 — What to expect in the first minutes

The background scanner starts automatically on server boot (via Next.js instrumentation). Data fills in progressively:

| Time | What you see |
|---|---|
| 0–30 s | UI shell with 34 views; language toggle (EN/FA) works; most tables empty |
| 30 s – 2 min | First discovery cycle: top-250 assets from CoinGecko appear with live prices |
| 2–10 min | Coverage grows toward 2,000 assets; scores, signals, and heatmap populate |
| 10–30 min | Whale flows, ML probabilities, and the AI Trading Arena's first paper trades |

> 💡 The Arena seeds its 6 AI agents on the first cycle. Commentary refreshes every cycle; without the optional AI SDK it uses a deterministic local-stats summary instead.

### Production deployment (optional)

```bash
bun run build
bun run start
```

The standalone build serves on port 3000 with far lower memory use. Put a reverse proxy (Caddy/Nginx) in front for TLS. A sample `Caddyfile` is included.

### Optional: realtime mini-services

Two optional socket.io services live in `mini-services/`:

```bash
cd mini-services/realtime    && bun install && bun run dev   # port 3003 — live signal stream
cd mini-services/arena-engine && bun install && bun run dev  # arena cycle engine
```

In the sandbox origin these are reached through a gateway using the `XTransformPort` query parameter; for a plain self-hosted setup you can point a socket.io client at `http://localhost:3003` directly, or keep the included Caddy gateway pattern.

### Updating

```bash
git pull
bun install
bun run db:push
bun run dev
```

Your local SQLite database and all collected history are preserved (only additive schema changes are pushed).

---

## 🇮🇷 راهنمای فارسی

### نکسوس چیست؟

**NEXUS EXPLOSION RADAR** یک پلتفرم هوش بازار ارز دیجیتال است که به‌صورت خودکار **۲۰۰۰ ارز برتر بازار** را رصد می‌کند، با **۲۶ موتور تحلیلی تخصصی** امتیازدهی می‌کند و فرصت‌های انفجاری را پیش از آشکار شدن شناسایی می‌کند.

| قابلیت | توضیح |
|---|---|
| پوشش بازار | ۲۰۰۰ دارایی برتر (~۲۰۱۵ ارز رصدشده) با اسکن سه‌لایه |
| موتورهای تحلیل | ۲۶ موتور: تجمیع، فشار نهنگ‌ها، آهن‌ربای نقدینگی، پول هوشمند، تشخیص دستکاری، احتمال پامپ با ML، ساختار، فشردگی، پیش‌بینی و... |
| میدان نبرد هوش مصنوعی | ۶ تریدر هوش مصنوعی با سبک‌های متفاوت روی حساب‌های مجازی با قیمت‌های زنده رقابت می‌کنند |
| ۳۴ نمای داشبورد | رادار، سیگنال‌ها، نهنگ‌ها، اسکرینر، نقشه حرارتی، دفتر سفارش، مشتقات، بک‌تست و... |
| دوزبانه | انگلیسی + فارسی با پشتیبانی کامل راست‌به‌چپ |
| فقط معامله کاغذی | ۱۰۰٪ تحلیلی — بدون کلید صرافی، بدون پول واقعی |
| ردیابی داده | هر داده با منبع، زمان، تازگی و سطح اطمینان |

> ⚠️ **هشدار:** این پلتفرم فقط برای آموزش و پژوهش است. معامله واقعی انجام نمی‌دهد و توصیه مالی نیست. بازار رمزارز پرریسک است.

### پیش‌نیازها

- **Bun نسخه ۱.۱ یا جدیدتر** (لینوکس، مک و ویندوز)
- حدود ۲ گیگابایت رم آزاد و ۵۰۰ مگابایت فضای دیسک
- اتصال اینترنت (دسترسی به APIهای عمومی داده بازار: کوین‌گکو، دکس‌اسکرینر، بایننس، او‌کی‌ایکس و...)
- **بدون نیاز به هیچ کلید API** — همه اتصال‌دهنده‌ها از نقاط پایانی عمومی رایگان استفاده می‌کنند

### نصب در ۷ قدم (حدود ۵ دقیقه)

#### قدم ۱ — نصب Bun

**لینوکس / مک / WSL:**
```bash
curl -fsSL https://bun.sh/install | bash
```
سپس ترمینال را ببندید و دوباره باز کنید (یا `source ~/.bashrc` را اجرا کنید).

**ویندوز (PowerShell):**
```powershell
powershell -c "irm bun.sh/install.ps1 | iex"
```

بررسی نصب:
```bash
bun --version   # باید 1.1.x یا جدیدتر باشد
```

#### قدم ۲ — دریافت سورس

```bash
git clone https://github.com/man51too/nexus-explosion-radar.git
cd nexus-explosion-radar
```

#### قدم ۳ — نصب وابستگی‌ها

```bash
bun install
```

> ممکن است بستهٔ اختیاری `z-ai-web-dev-sdk` روی برخی شبکه‌ها دانلود نشود. **اشکالی ندارد** — پلتفرم غیبت آن را تشخیص می‌دهد و به‌طور خودکار از تحلیل آماری محلی استفاده می‌کند. بقیه امکانات بدون آن کار می‌کند.

#### قدم ۴ — تنظیم متغیر محیطی

در ریشه پروژه فایل `.env` بسازید:

```bash
echo 'DATABASE_URL=file:../db/custom.db' > .env
```

> این مسیر **نسبی به پوشه `prisma/`** است؛ یعنی پایگاه داده در `db/custom.db` داخل پروژه ساخته می‌شود.

#### قدم ۵ — ساخت پایگاه داده

```bash
mkdir -p db
bun run db:push
```

با این کار فایل SQLite با هر ۵۱ جدول ساخته می‌شود.

#### قدم ۶ — اجرای پلتفرم

```bash
bun run dev
```

در مرورگر آدرس **http://localhost:3000** را باز کنید. رابط کاربری بلافاصله نمایش داده می‌شود.

#### قدم ۷ — در دقیقه‌های اول چه اتفاقی می‌افتد؟

اسکنر پس‌زمینه بلافاصله بعد از بالا آمدن سرور شروع به کار می‌کند و داده‌ها به‌تدریج پر می‌شوند:

| زمان | آنچه می‌بینید |
|---|---|
| ۰ تا ۳۰ ثانیه | پوسته رابط کاربری با ۳۴ نما؛ دکمه تغییر زبان کار می‌کند؛ جدول‌ها خالی‌اند |
| ۳۰ ثانیه تا ۲ دقیقه | اولین چرخه اکتشاف: ۲۵۰ ارز برتر با قیمت زنده ظاهر می‌شوند |
| ۲ تا ۱۰ دقیقه | پوشش به سمت ۲۰۰۰ دارایی رشد می‌کند؛ امتیازها و سیگنال‌ها پر می‌شوند |
| ۱۰ تا ۳۰ دقیقه | جریان نهنگ‌ها، احتمالات ML و اولین معاملات کاغذی میدان نبرد |

### به‌روزرسانی

```bash
git pull
bun install
bun run db:push
bun run dev
```

پایگاه داده محلی و تاریخچه جمع‌آوری‌شده حفظ می‌شود.

---

## 🏗 Architecture

```
┌─────────────────────────────────────────────────────┐
│  Next.js 16 App Router (single / route, 34 views)   │
│  React 19 · Tailwind 4 · shadcn/ui · EN/FA + RTL    │
├─────────────────────────────────────────────────────┤
│  45 API routes  /api/nexus/*  (REST, JSON)          │
├─────────────────────────────────────────────────────┤
│  26 scoring engines  src/lib/nexus/engines/*        │
│  3-layer scanner · discovery · regime · consensus   │
├─────────────────────────────────────────────────────┤
│  Connectors (free public APIs, no keys)             │
│  CoinGecko · DexScreener · GeckoTerminal · Binance  │
│  OKX · GoPlus · chain RPCs                          │
├─────────────────────────────────────────────────────┤
│  Prisma 6 + SQLite — 51 models                     │
│  Tokens · Signals · Whales · Arena · Backtest · …   │
└─────────────────────────────────────────────────────┘
```

Full details: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · Scoring: [`docs/SCORING_METHODOLOGY.md`](docs/SCORING_METHODOLOGY.md) · Data sources: [`docs/DATA_SOURCES.md`](docs/DATA_SOURCES.md) · Coverage report: [`docs/NEXUS_3_1_TOP_COVERAGE.md`](docs/NEXUS_3_1_TOP_COVERAGE.md)

### Project structure

```
├── prisma/schema.prisma        # 51 data models
├── src/
│   ├── app/api/nexus/          # 45 REST endpoints
│   ├── components/nexus/       # platform UI (34 views)
│   ├── components/ui/          # shadcn/ui primitives
│   ├── hooks/                  # React hooks
│   └── lib/nexus/              # connectors, engines, scanner, i18n
├── mini-services/              # optional socket.io + arena engine
├── scripts/                    # diagnostics & maintenance utilities
├── docs/                       # reports and methodology
├── examples/websocket/         # socket.io usage example
└── Caddyfile                   # optional reverse-proxy / gateway sample
```

---

## 🔧 Troubleshooting

| # | Problem | Fix |
|---|---|---|
| 1 | `bun: command not found` after install | Restart terminal, or run `source ~/.bashrc` / `source ~/.zshrc` |
| 2 | Port 3000 already in use | `bun run dev` binds 3000; stop the other process or edit the `dev` script port |
| 3 | `PrismaClient did not initialize yet` / missing models | Run `bun run db:generate` (alias `bunx prisma generate`) and restart `bun run dev` |
| 4 | Tables are empty after 10+ minutes | Check outbound HTTPS isn't blocked (corporate proxy/VPN); CoinGecko free tier allows ~30 calls/min — the scanner self-throttles and retries |
| 5 | `bun install` fails on `z-ai-web-dev-sdk` | Safe to ignore — it is an optional dependency; Arena falls back to local statistical commentary |
| 6 | Dev server killed (OOM) on low-RAM machines | Increase swap or run the production build (`bun run build && bun run start`) which uses far less memory |
| 7 | Persian text looks left-aligned | Use the language toggle in the app header — RTL is applied automatically for FA |

---

## 📄 License

Released under the MIT License — see [`LICENSE`](LICENSE). © man51too

---

**NEXUS EXPLOSION RADAR** · v3.2.0 · Paper trading only · Data provenance on every datapoint
