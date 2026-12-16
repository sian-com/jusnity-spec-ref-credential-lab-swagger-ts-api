# 版と digest を固定する（ci の生成器と同じイメージにそろえ、再現性を保つ）
FROM node:22.24.0-alpine@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498
WORKDIR /app
COPY server.mjs ./
COPY specs ./specs
RUN mkdir -p /var/lab-log /app/data && chown node:node /var/lab-log
USER node
CMD ["node", "/app/server.mjs"]
