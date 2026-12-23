# AgentProof Private Checks (Terminal 3) — container image.
# Alternative to the Render Blueprint (t3/render.yaml) for any Docker host.
# Build from the t3/ directory:  docker build -t agentproof-private-checks .
# Run:  docker run --env-file .env -p 8787:8787 agentproof-private-checks
# No secrets are baked into the image; credentials come from the
# environment only. Without them the service reports NOT_CONFIGURED.

# Debian slim (glibc), not Alpine: the Terminal 3 SDK ships a WASM
# component and glibc avoids musl surprises. Node 20 satisfies the
# package.json engines field (node >= 18).
FROM node:20-slim

ENV NODE_ENV=production \
    PORT=8787

WORKDIR /app

# Dependencies first for layer caching. package-lock.json is committed,
# so npm ci installs exactly the pinned @terminal3/t3n-sdk 5.49.0.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Runtime files only: server source, landing page, operator scripts.
# (contract/, test/ and docs are excluded via .dockerignore.)
COPY src ./src
COPY public ./public
COPY scripts ./scripts

USER node

EXPOSE 8787

# Uses the service's own health route; no curl/wget needed in the image.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/api/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"

CMD ["node", "src/server.js"]
