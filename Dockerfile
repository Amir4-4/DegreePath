FROM node:24-alpine

WORKDIR /app

COPY package.json ./
COPY backend/package*.json ./backend/
COPY frontend/package*.json ./frontend/

RUN cd backend && npm install --omit=dev && cd ../frontend && npm install

COPY backend ./backend
COPY frontend ./frontend
COPY prototype ./prototype

RUN cd frontend && npm run build

ENV PORT=4000
EXPOSE 4000

CMD ["node", "backend/src/server.js"]
