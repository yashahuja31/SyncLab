# syntax=docker/dockerfile:1.7
# Build context: runtimes/. Built by `npm run runtimes:build` or `docker compose build`.
FROM alpine:3.22
RUN apk upgrade --no-cache && apk add --no-cache openjdk21-jdk
ENV PATH=/usr/lib/jvm/java-21-openjdk/bin:$PATH
COPY --chmod=0755 runner.sh /usr/local/bin/synclab-run
USER 65534:65534
WORKDIR /tmp
ENTRYPOINT ["/usr/local/bin/synclab-run"]
