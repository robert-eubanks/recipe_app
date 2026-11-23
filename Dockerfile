# Stage 1: build the React frontend
FROM node:22-bookworm-slim AS frontend
RUN npm install -g npm@12.0.2
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# Stage 2: backend runtime (serves the API and the built frontend)
FROM node:22-bookworm-slim
RUN npm install -g npm@12.0.2
WORKDIR /app/backend
ENV NODE_ENV=production \
    PORT=8080 \
    DATA_DIR=/data
COPY backend/package*.json ./
RUN npm ci --omit=dev
COPY backend/ ./
COPY --from=frontend /app/frontend/build /app/frontend/build
# SQLite database and uploaded photos live here; mount a persistent volume at /data
RUN mkdir -p /data
VOLUME /data
EXPOSE 8080
CMD ["node", "server.js"]
