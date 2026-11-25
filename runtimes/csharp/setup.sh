#!/bin/sh
# Prepare /opt/csharp for the runner: csc.dll, a response file with the framework reference
# assemblies, and the runtime configuration for the compiled program.
set -eu
root=/usr/lib/dotnet
mkdir -p /opt/csharp
csc=$(ls -d "$root"/sdk/*/Roslyn/bincore/csc.dll | head -n 1)
ln -s "$csc" /opt/csharp/csc.dll
refs=$(ls -d "$root"/packs/Microsoft.NETCore.App.Ref/*/ref/net* | head -n 1)
for dll in "$refs"/*.dll; do echo "-r:$dll"; done > /opt/csharp/references.rsp
version=$(ls "$root"/shared/Microsoft.NETCore.App | head -n 1)
tfm=$(basename "$refs")
cat > /opt/csharp/main.runtimeconfig.json <<JSON
{
  "runtimeOptions": {
    "tfm": "$tfm",
    "framework": { "name": "Microsoft.NETCore.App", "version": "$version" }
  }
}
JSON
