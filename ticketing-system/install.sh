#!/usr/bin/env bash
# ============================================================
#  Ticketing System — One-Line Installer
#
#  Usage:
#    ./install.sh                                    # HTTP, auto-picks first free port from 6000
#    ./install.sh --port 8080                        # HTTP on port 8080
#    ./install.sh --domain tickets.example.com --email admin@example.com
#    ./install.sh --domain tickets.example.com --email admin@example.com --port 443
# ============================================================
set -euo pipefail

# ── Defaults ────────────────────────────────────────────────
DOMAIN=""
EMAIL=""
PORT=""
PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m' # No Color

# ── Parse arguments ─────────────────────────────────────────
while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain)  DOMAIN="$2";  shift 2 ;;
    --email)   EMAIL="$2";   shift 2 ;;
    --port)    PORT="$2";    shift 2 ;;
    --help|-h)
      echo "Usage: $0 [--domain DOMAIN] [--email EMAIL] [--port PORT]"
      echo ""
      echo "Options:"
      echo "  --domain   Domain name for Let's Encrypt SSL (e.g. tickets.example.com)"
      echo "  --email    Email address for Let's Encrypt notifications"
      echo "  --port     Host port to expose (default: first available from 6000)"
      echo ""
      echo "Examples:"
      echo "  $0                                          # HTTP on auto-selected port"
      echo "  $0 --port 8080                              # HTTP on port 8080"
      echo "  $0 --domain tickets.example.com --email admin@example.com"
      exit 0
      ;;
    *) echo "Unknown option: $1"; exit 1 ;;
  esac
done

# ── Helper functions ────────────────────────────────────────
log()   { echo -e "${GREEN}[✓]${NC} $*"; }
info()  { echo -e "${BLUE}[i]${NC} $*"; }
warn()  { echo -e "${YELLOW}[!]${NC} $*"; }
err()   { echo -e "${RED}[✗]${NC} $*" >&2; }

check_command() {
  if ! command -v "$1" &>/dev/null; then
    err "$1 is required but not installed."
    return 1
  fi
}

find_free_port() {
  local port="${1:-6000}"
  local max_port=$((port + 1000))
  while [ "$port" -le "$max_port" ]; do
    if ! ss -tlnp 2>/dev/null | grep -q ":${port} " && \
       ! netstat -tlnp 2>/dev/null | grep -q ":${port} "; then
      echo "$port"
      return 0
    fi
    port=$((port + 1))
  done
  # If ss/netstat not available or all ports checked, just return the start port
  echo "${1:-6000}"
}

# ── Banner ──────────────────────────────────────────────────
echo ""
echo -e "${CYAN}${BOLD}╔══════════════════════════════════════════════╗${NC}"
echo -e "${CYAN}${BOLD}║      Ticketing System — Installer            ║${NC}"
echo -e "${CYAN}${BOLD}╚══════════════════════════════════════════════╝${NC}"
echo ""

# ── Pre-flight checks ──────────────────────────────────────
info "Running pre-flight checks..."

MISSING=""
for cmd in docker; do
  if ! check_command "$cmd" 2>/dev/null; then
    MISSING="$MISSING $cmd"
  fi
done

# Check for docker compose (v2 plugin or standalone docker-compose)
COMPOSE_CMD=""
if docker compose version &>/dev/null 2>&1; then
  COMPOSE_CMD="docker compose"
elif command -v docker-compose &>/dev/null; then
  COMPOSE_CMD="docker-compose"
else
  MISSING="$MISSING docker-compose"
fi

if [ -n "$MISSING" ]; then
  err "Missing required tools:${MISSING}"
  echo ""
  echo "Install Docker: https://docs.docker.com/get-docker/"
  exit 1
fi

log "Docker found: $(docker --version)"
log "Compose found: $($COMPOSE_CMD version 2>/dev/null || echo 'available')"

# ── Validate SSL args ──────────────────────────────────────
USE_SSL=false
if [ -n "$DOMAIN" ]; then
  if [ -z "$EMAIL" ]; then
    err "--email is required when --domain is specified"
    exit 1
  fi
  USE_SSL=true
  log "SSL mode: Let's Encrypt for ${BOLD}$DOMAIN${NC}"
fi

# ── Determine port ──────────────────────────────────────────
if [ -z "$PORT" ]; then
  if [ "$USE_SSL" = true ]; then
    PORT=443
  else
    PORT=$(find_free_port 6000)
  fi
fi
log "Host port: ${BOLD}$PORT${NC}"

# ── Generate .env ───────────────────────────────────────────
cd "$PROJECT_DIR"

# Generate a random password if .env doesn't exist or has the default
PG_PASS=$(head -c 32 /dev/urandom | base64 | tr -dc 'a-zA-Z0-9' | head -c 24)
SESSION_KEY=$(head -c 32 /dev/urandom | base64 | tr -dc 'a-zA-Z0-9' | head -c 32)

if [ -f .env ]; then
  warn ".env already exists — backing up to .env.bak"
  cp .env .env.bak
fi

cat > .env <<EOF
POSTGRES_DB=ticketing
POSTGRES_USER=tickets
POSTGRES_PASSWORD=${PG_PASS}
UPLOAD_DIR=/uploads
MAX_FILE_SIZE_MB=10
SESSION_SECRET=${SESSION_KEY}
PORT=3000
HOST_PORT=${PORT}
DOMAIN=${DOMAIN}
EMAIL=${EMAIL}
EOF

log "Generated .env with secure random credentials"

# ── SSL setup (if domain provided) ─────────────────────────
if [ "$USE_SSL" = true ]; then
  info "Configuring SSL for ${BOLD}$DOMAIN${NC}..."

  # Write the nginx-ssl.conf with the actual domain
  sed "s/DOMAIN_PLACEHOLDER/$DOMAIN/g" nginx-ssl.conf > nginx-ssl.active.conf
  mv nginx-ssl.active.conf nginx-ssl.conf

  # Start just nginx for the ACME challenge
  info "Starting temporary nginx for certificate issuance..."

  # Create a temporary compose file for cert issuance
  cat > docker-compose.certonly.yml <<CERTEOF
version: '3.8'
services:
  nginx-certonly:
    image: nginx:1.25-alpine
    ports:
      - "80:80"
    volumes:
      - ./nginx-certonly.conf:/etc/nginx/conf.d/default.conf:ro
      - certbot-webroot:/var/www/certbot
    networks:
      - ticketing

  certbot-init:
    image: certbot/certbot
    volumes:
      - certbot-etc:/etc/letsencrypt
      - certbot-var:/var/lib/letsencrypt
      - certbot-webroot:/var/www/certbot
    entrypoint: >
      certbot certonly --webroot --webroot-path=/var/www/certbot
      --email $EMAIL --agree-tos --no-eff-email
      -d $DOMAIN
    depends_on:
      - nginx-certonly
    networks:
      - ticketing

volumes:
  certbot-etc:
  certbot-var:
  certbot-webroot:

networks:
  ticketing:
    driver: bridge
CERTEOF

  # Temporary nginx that only serves ACME challenges
  cat > nginx-certonly.conf <<'ACMEEOF'
server {
    listen 80;
    server_name _;
    location /.well-known/acme-challenge/ {
        root /var/www/certbot;
    }
    location / {
        return 200 'Ticketing system — certificate setup in progress...';
        add_header Content-Type text/plain;
    }
}
ACMEEOF

  # Issue certificate
  $COMPOSE_CMD -f docker-compose.certonly.yml up -d nginx-certonly
  sleep 3
  info "Requesting certificate from Let's Encrypt..."
  $COMPOSE_CMD -f docker-compose.certonly.yml run --rm certbot-init

  # Clean up temporary services
  $COMPOSE_CMD -f docker-compose.certonly.yml down
  rm -f docker-compose.certonly.yml nginx-certonly.conf

  log "SSL certificate obtained for $DOMAIN"

  # Now start the full stack with SSL
  info "Starting full stack with SSL..."
  $COMPOSE_CMD -f docker-compose.yml -f docker-compose.ssl.yml up --build -d
else
  # ── HTTP-only start ────────────────────────────────────────
  info "Starting services (HTTP mode)..."
  $COMPOSE_CMD up --build -d
fi

# ── Wait for health ─────────────────────────────────────────
info "Waiting for services to become healthy..."
RETRIES=30
while [ $RETRIES -gt 0 ]; do
  if curl -sf http://localhost:${PORT}/api/health > /dev/null 2>&1; then
    break
  fi
  RETRIES=$((RETRIES - 1))
  sleep 2
done

if [ $RETRIES -eq 0 ]; then
  warn "Health check did not pass within 60s — services may still be starting."
  warn "Check logs with: $COMPOSE_CMD logs"
else
  log "All services healthy!"
fi

# ── Done ────────────────────────────────────────────────────
echo ""
echo -e "${GREEN}${BOLD}╔══════════════════════════════════════════════╗${NC}"
echo -e "${GREEN}${BOLD}║         Installation Complete!                ║${NC}"
echo -e "${GREEN}${BOLD}╚══════════════════════════════════════════════╝${NC}"
echo ""

if [ "$USE_SSL" = true ]; then
  echo -e "  ${BOLD}URL:${NC}       https://$DOMAIN"
else
  echo -e "  ${BOLD}URL:${NC}       http://localhost:$PORT"
fi
echo ""
echo -e "  ${BOLD}Users:${NC}     alice (admin), bob (agent), carol (agent), dave (viewer)"
echo -e "  ${BOLD}Password:${NC}  Header-based auth — select user in the UI dropdown"
echo ""
echo -e "  ${BOLD}Manage:${NC}"
echo -e "    Logs:    ${CYAN}$COMPOSE_CMD logs -f${NC}"
echo -e "    Stop:    ${CYAN}$COMPOSE_CMD down${NC}"
echo -e "    Restart: ${CYAN}$COMPOSE_CMD restart${NC}"
echo ""
echo -e "  ${BOLD}Database:${NC}  PostgreSQL credentials are in .env"
echo ""
