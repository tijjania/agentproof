#!/usr/bin/env bash
# AgentProof — run backend (:8000) + frontend (:3000) for local demo.
# Backend first; frontend waits for it to answer /health.
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/backend"
if [ ! -d .venv ]; then python3 -m venv .venv; fi
.venv/bin/pip install -q -r requirements.txt
[ -f agentproof.db ] || .venv/bin/python seed.py
(.venv/bin/uvicorn app.main:app --port 8000 --host 127.0.0.1 > /tmp/agentproof-backend.log 2>&1 & echo $! > /tmp/agentproof-backend.pid)
for i in $(seq 1 30); do curl -sf http://127.0.0.1:8000/health >/dev/null && break; sleep 1; done
cd "$ROOT/frontend"
[ -d node_modules ] || npm install
(npm run dev -- -p 3000 -H 127.0.0.1 > /tmp/agentproof-frontend.log 2>&1 & echo $! > /tmp/agentproof-frontend.pid)
echo "AgentProof running: frontend http://localhost:3000  backend http://localhost:8000  docs http://localhost:8000/docs"
echo "Stop with: kill \$(cat /tmp/agentproof-backend.pid) \$(cat /tmp/agentproof-frontend.pid)"
