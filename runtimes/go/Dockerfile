# syntax=docker/dockerfile:1.7
# Build context: runtimes/. Built by `npm run runtimes:build` or `docker compose build`.
FROM alpine:3.22
RUN apk upgrade --no-cache && apk add --no-cache go
# No network in the sandbox: never download modules or toolchains.
ENV GOTOOLCHAIN=local GOPROXY=off GOFLAGS=-mod=mod CGO_ENABLED=0
# Warm a build cache with the standard library packages programs usually import. The runner copies
# it to /tmp for each compile, so runs do not spend their compile time on the standard library.
COPY go/warmup.go /opt/warmup/main.go
RUN cd /opt/warmup && GOCACHE=/opt/gocache HOME=/tmp go build -o /dev/null main.go \
 && chmod -R a+rX /opt/gocache && rm -rf /opt/warmup /tmp/*
COPY --chmod=0755 runner.sh /usr/local/bin/synclab-run
USER 65534:65534
WORKDIR /tmp
ENTRYPOINT ["/usr/local/bin/synclab-run"]
