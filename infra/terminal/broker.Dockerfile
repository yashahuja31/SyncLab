FROM node:24-alpine3.22
WORKDIR /opt/terminal
COPY broker.mjs gateway.mjs ./
RUN mkdir /bridges && chown node:node /bridges
USER node
CMD ["node", "broker.mjs"]
