FROM node:22-alpine
WORKDIR /app
COPY server.mjs ./
COPY specs ./specs
RUN mkdir -p /var/lab-log /app/data && chown node:node /var/lab-log
USER node
CMD ["node", "/app/server.mjs"]
