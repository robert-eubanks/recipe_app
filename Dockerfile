# Stage 1: build the React frontend
FROM node:24-trixie-slim AS frontend
RUN npm install -g npm@12.0.2
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# Stage 2: backend runtime (serves the API and the built frontend)
FROM node:24-trixie-slim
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
RUN mkdir -p /data && chown node:node /data
VOLUME /data
EXPOSE 8080
# The app itself never runs as root. A freshly mounted volume belongs to root, so
# the entrypoint fixes its ownership first and then drops to the unprivileged
# "node" user before starting the server.
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "server.js"]
