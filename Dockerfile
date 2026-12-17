FROM node:24-alpine

WORKDIR /app

# Install backend runtime dependencies and frontend build dependencies from lockfiles
COPY package.json ./
COPY backend/package*.json ./backend/
COPY frontend/package*.json ./frontend/

RUN cd backend && npm ci --omit=dev && cd ../frontend && npm ci

# Copy application source and clickable UI prototype
COPY backend ./backend
COPY frontend ./frontend
COPY prototype ./prototype

# Build production React bundle and prune frontend build-only node_modules to save image size/RAM
RUN cd frontend && npm run build && rm -rf node_modules

# Ensure writable directory exists for runtime SQLite auto-initialization on Render Free
RUN mkdir -p /app/backend/data

ENV NODE_ENV=production
ENV PORT=4000
EXPOSE 4000

CMD ["node", "backend/src/server.js"]
