FROM node:24-alpine3.22
RUN apk add --no-cache ttyd
COPY export.mjs /opt/export.mjs
COPY runtime.mjs /opt/terminal.mjs
USER 65534:65534
ENTRYPOINT ["node", "/opt/terminal.mjs"]
