FROM node:24-slim

WORKDIR /app

COPY server/package.json server/package-lock.json* ./server/
RUN npm --prefix server install --omit=dev

COPY client/package.json client/package-lock.json* ./client/
RUN npm --prefix client install

COPY server ./server
COPY client ./client

RUN npm --prefix client run build

ENV NODE_ENV=production
ENV PORT=3001
EXPOSE 3001

VOLUME ["/app/server/data", "/app/server/uploads"]

CMD ["node", "server/index.js"]
