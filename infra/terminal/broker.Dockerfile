FROM cloudflare/cloudflared:latest AS tunnel
FROM node:24-alpine3.22
WORKDIR /opt/terminal
COPY --from=tunnel /usr/local/bin/cloudflared /usr/local/bin/cloudflared
COPY broker.mjs gateway.mjs quick-preview.mjs ./
RUN mkdir /bridges && chown node:node /bridges
USER node
CMD ["node", "broker.mjs"]
