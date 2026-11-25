# syntax=docker/dockerfile:1.7
# Build context: runtimes/. Built by `npm run runtimes:build` or `docker compose build`.
FROM alpine:3.22
ENV DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1 DOTNET_SYSTEM_GLOBALIZATION_INVARIANT=1 \
    DOTNET_EnableDiagnostics=0 DOTNET_gcServer=0
# Programs are compiled with the C# compiler directly (much faster than `dotnet build`). setup.sh
# keeps the compiler, the reference assemblies and the runtime, and removes the rest of the SDK in
# the same layer, so it is neither shipped nor scanned.
COPY --chmod=0755 csharp/setup.sh /tmp/setup.sh
RUN apk upgrade --no-cache && apk add --no-cache dotnet9-sdk && /tmp/setup.sh && rm /tmp/setup.sh
COPY --chmod=0755 runner.sh /usr/local/bin/synclab-run
USER 65534:65534
WORKDIR /tmp
ENTRYPOINT ["/usr/local/bin/synclab-run"]
