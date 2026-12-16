FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY bin ./bin
COPY src ./src
USER node
CMD ["node", "/app/bin/ci-runner.mjs"]
