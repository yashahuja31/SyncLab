#!/bin/sh
# Prepare /opt/csharp for the runner and strip the SDK down to what a compile needs (D39):
#   - the C# compiler (Roslyn's csc.dll), copied out of the SDK;
#   - a response file listing the framework reference assemblies;
#   - the runtime configuration a compiled program needs.
# Everything else from the SDK (MSBuild, NuGet, F#, templates, workloads) is removed: programs are
# never built with `dotnet build`, and the unused tools only carry vulnerabilities and size.
set -eu
root=/usr/lib/dotnet
mkdir -p /opt/csharp
cp -R "$(ls -d "$root"/sdk/*/Roslyn/bincore | head -n 1)" /opt/csharp/roslyn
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
cd "$root"
rm -rf sdk sdk-manifests templates
for pack in packs/*; do
  if [ "$pack" != packs/Microsoft.NETCore.App.Ref ]; then rm -rf "$pack"; fi
done
rm -rf shared/Microsoft.AspNetCore.App
