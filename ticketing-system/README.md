# Ticketing System — Self-Contained Kanban Board

A fully self-contained Kanban ticketing system built with Docker Compose, PostgreSQL, Node.js/Express, and a single-file vanilla HTML/CSS/JS frontend. No frameworks, no build steps, no external SaaS dependencies.

## Architecture

```
┌─────────────────────────────────────────────────────┐
│                   Browser (SPA)                     │
│               index.html (vanilla JS)               │
└──────────────────────┬──────────────────────────────┘
                       │ HTTP / HTTPS
┌──────────────────────▼──────────────────────────────┐
│                  Nginx (frontend)                    │
│    Serves static files + reverse proxies /api/*     │
│    Serves /uploads/* directly for performance       │
└───────┬────────────────────────┬────────────────────┘
        │ /api/*                 │ /uploads/*
┌───────▼──────────┐    ┌───────▼──────────┐
│  Node.js/Express │    │  Uploads Volume  │
│   Backend API    │    │  (shared mount)  │
└───────┬──────────┘    └──────────────────┘
        │
┌───────▼──────────┐
│  PostgreSQL 16   │
│   (pgdata vol)   │
└──────────────────┘

All services on a private Docker bridge network.
```

## Quick Start

### Option 1: Install Script (Recommended)

```bash
# Clone and run
chmod +x install.sh
./install.sh
```

The install script:
- Auto-detects the first available port from 6000
- Generates secure random database credentials
- Starts all services with `docker compose up --build`

#### Install Script Options

```bash
# Specify a port
./install.sh --port 8080

# Enable Let's Encrypt SSL
./install.sh --domain tickets.example.com --email admin@example.com

# SSL on custom port
./install.sh --domain tickets.example.com --email admin@example.com --port 8443

# Help
./install.sh --help
```

### Option 2: Manual Docker Compose

```bash
# Copy and edit environment
cp .env.example .env
# Edit .env as needed

# Start everything
docker compose up --build
```

The system is ready when you see `Backend running on port 3000` in the logs.

## Default Users

| Username | Role   | Workgroup  | Notes                    |
|----------|--------|------------|--------------------------|
| `alice`  | admin  | IT Support | Full access to everything |
| `bob`    | agent  | IT Support | Can manage tickets        |
| `carol`  | agent  | HR         | Can manage HR tickets     |
| `dave`   | viewer | (none)     | Can only see own tickets  |

**Authentication**: Select a user from the dropdown in the top-right of the UI. The system uses header-based auth (`X-User` header).

## Workgroup Stage Configuration

Each workgroup can have custom Kanban stages. If no stages are configured, defaults are used: `Open → In Progress → Completed`.

### Seeded Workgroups

| Workgroup   | Stages                                  |
|-------------|----------------------------------------|
| IT Support  | New → In Progress → Pending → Resolved |
| HR          | Open → In Progress → Completed (default)|
| Facilities  | Reported → Scheduled → Complete        |

### Changing Stages

Via the Admin panel (admin users only):
1. Click "Admin" button in the header
2. Select "Workgroup Settings" tab
3. Edit the stages field (comma-separated values)
4. Save

Via API:
```bash
curl -X PATCH http://localhost:6000/api/workgroups/<workgroup-id> \
  -H "Content-Type: application/json" \
  -H "X-User: alice" \
  -d '{"stages": ["Open", "In Progress", "Review", "Done"]}'
```

## Submission Form Content Syntax

Submission forms use a markdown-like syntax for defining multi-step wizard forms.

### Syntax Reference

```markdown
## Q1: What is the issue? [text] [required]

## Q2: Urgency level [single] [required]
- [ ] Low
- [ ] Medium
- [ ] High
- [ ] Other: ___________

## Q3: Affected systems [multiple]
- [ ] Email
- [ ] VPN
- [ ] Other: ___________
```

### Field Types

| Type       | Syntax     | Renders As          |
|------------|------------|---------------------|
| Text       | `[text]`   | Textarea input      |
| Single     | `[single]` | Radio buttons       |
| Multiple   | `[multiple]`| Checkboxes         |

### Options
- `[required]` — Makes the question mandatory
- `Other: ___________` — Adds a free-text "Other" option with inline input

### How It Works
1. Each `## Q<n>:` line starts a new question
2. The text between `Q<n>:` and the first `[` is the question label
3. `[type]` specifies the input type
4. `- [ ] Option` lines define choices for single/multiple types
5. The wizard shows one question per screen with Back/Next navigation
6. A review screen at the end shows all answers before submission

## Example `curl` Commands

### Create a Ticket

```bash
curl -X POST http://localhost:6000/api/tickets \
  -H "Content-Type: application/json" \
  -H "X-User: alice" \
  -d '{
    "title": "New laptop request",
    "description": "Need a new laptop for the engineering team.",
    "submitter": "alice",
    "workgroup_id": "a0000000-0000-0000-0000-000000000001",
    "category": "Hardware",
    "location": "Engineering"
  }'
```

### Get Tickets by Workgroup

```bash
curl http://localhost:6000/api/tickets?workgroup=a0000000-0000-0000-0000-000000000001 \
  -H "X-User: alice"
```

### Add a Comment

```bash
curl -X POST http://localhost:6000/api/tickets/1/comments \
  -H "Content-Type: application/json" \
  -H "X-User: alice" \
  -d '{
    "author": "alice",
    "body": "I will look into this right away."
  }'
```

### Change Ticket Status

```bash
curl -X PATCH http://localhost:6000/api/tickets/1 \
  -H "Content-Type: application/json" \
  -H "X-User: alice" \
  -d '{"status": "In Progress"}'
```

### Upload Attachments

```bash
curl -X POST http://localhost:6000/api/tickets/1/attachments \
  -H "X-User: alice" \
  -F "attachments=@screenshot.png"
```

### Transfer Ticket to Another Workgroup

```bash
curl -X POST http://localhost:6000/api/tickets/1/transfer \
  -H "Content-Type: application/json" \
  -H "X-User: alice" \
  -d '{"targetWorkgroup": "a0000000-0000-0000-0000-000000000002"}'
```

### Health Check

```bash
curl http://localhost:6000/api/health
# → {"status":"ok","db":"connected","uptime":123.45}
```

## API Reference

All routes prefixed `/api`. Responses follow `{ data, error, meta }` envelope.

| Method | Route | Description |
|--------|-------|-------------|
| GET | `/api/health` | Health check |
| GET | `/api/tickets` | List tickets (query: workgroup, status, assignee, search, page, limit) |
| GET | `/api/tickets/:id` | Get ticket with comments, notes, attachments |
| POST | `/api/tickets` | Create ticket (supports multipart for attachments) |
| PATCH | `/api/tickets/:id` | Update status, assignee, category, location |
| DELETE | `/api/tickets/:id` | Soft-close (sets to last stage) |
| POST | `/api/tickets/:id/transfer` | Transfer to different workgroup |
| GET/POST | `/api/tickets/:id/comments` | List / add comments |
| GET/POST | `/api/tickets/:id/notes` | List / add internal notes (agent/admin) |
| GET/POST | `/api/tickets/:id/attachments` | List / upload attachments |
| GET | `/api/attachments/file/:name` | Serve uploaded file |
| GET | `/api/workgroups` | List workgroups |
| GET/PATCH | `/api/workgroups/:id` | Get / update workgroup (admin) |
| GET | `/api/locations` | List department locations |
| GET/POST | `/api/forms` | List / create submission forms |
| GET/PATCH/DELETE | `/api/forms/:id` | Get / update / delete form |
| GET/POST | `/api/users` | List / create users |
| GET | `/api/stats` | Dashboard statistics |

## Management

```bash
# View logs
docker compose logs -f

# Restart services
docker compose restart

# Stop everything
docker compose down

# Stop and remove data volumes
docker compose down -v

# Rebuild after code changes
docker compose up --build -d
```
