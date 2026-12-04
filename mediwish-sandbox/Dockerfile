# MediWish sandbox. No npm dependencies: the image is Node plus the app.
FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY server ./server
COPY cli ./cli
COPY public ./public
COPY content ./content
ENV NODE_ENV=production PORT=8080 HOST=0.0.0.0 DATA_DIR=/data
RUN mkdir -p /data && chown node:node /data
VOLUME ["/data"]
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
USER node
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.js"]
