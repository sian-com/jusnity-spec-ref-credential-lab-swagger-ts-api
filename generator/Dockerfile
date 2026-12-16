# 版と digest を固定する（生成物の .mts の読み込みに、型注釈の除去が既定で有効な Node.js 22.18 以降が要るため）
FROM node:22.24.0-alpine@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498
WORKDIR /app
COPY package.json ./
COPY bin ./bin
COPY src ./src
USER node
CMD ["node", "/app/bin/ci-runner.mjs"]
