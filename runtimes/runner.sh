#!/bin/sh
# SyncLab sandbox runner (D32, D38, D39). The worker sends a tar archive on stdin; this unpacks it
# into the container's tmpfs, then compiles or runs the program.
#
#   /tmp/job/src        the project
#   /tmp/job/input.txt  the program's input
#   /tmp/job/out        what a compile step produced (sent back as a tar on stdout, and given to the
#                       run step as out.tar)
#
# User code never reaches a shell command line. File paths and the Java class name do, as separate
# quoted arguments; the worker only sends plain names, and paths start with "./".
set -eu

mode="${1:-}"
if [ "$#" -gt 0 ]; then shift; fi
mkdir -p /tmp/job
cd /tmp/job
tar -xf -
mkdir -p src out
if [ -f out.tar ]; then
  tar -xf out.tar -C out
  rm out.tar
fi
cd src
input=/tmp/job/input.txt

# Send the compile output back on stdout; compiler diagnostics went to stderr.
finish_compile() {
  tar -cf - -C /tmp/job/out .
}

case "$mode" in
  compile-cpp)
    g++ -O2 -std=c++17 -I . -o /tmp/job/out/main "$@" 1>&2
    finish_compile
    ;;
  compile-c)
    gcc -O2 -std=c17 -I . -o /tmp/job/out/main "$@" -lm 1>&2
    finish_compile
    ;;
  compile-rust)
    rustc --edition 2021 -O -o /tmp/job/out/main "$1" 1>&2
    finish_compile
    ;;
  compile-go)
    # A copy of the image's warm build cache, so the standard library is not compiled again.
    cp -R /opt/gocache /tmp/gocache
    export GOCACHE=/tmp/gocache GOPATH=/tmp/gopath
    if [ ! -f go.mod ]; then printf 'module synclab\n\ngo 1.24\n' > go.mod; fi
    go build -o /tmp/job/out/main "$@" 1>&2
    finish_compile
    ;;
  compile-java)
    # javac finds the classes the entry file uses through the source path.
    javac -encoding UTF-8 -nowarn -sourcepath . -d /tmp/job/out "$@" 1>&2
    finish_compile
    ;;
  compile-csharp)
    dotnet /opt/csharp/roslyn/csc.dll -nologo -optimize+ -langversion:latest -target:exe \
      @/opt/csharp/references.rsp -out:/tmp/job/out/main.dll "$@" 1>&2
    cp /opt/csharp/main.runtimeconfig.json /tmp/job/out/
    finish_compile
    ;;
  run-native)
    exec /tmp/job/out/main < "$input"
    ;;
  run-java)
    exec java -XX:+UseSerialGC -XX:TieredStopAtLevel=1 -XX:-UsePerfData -Xshare:auto \
      -cp /tmp/job/out "$1" < "$input"
    ;;
  run-csharp)
    exec dotnet /tmp/job/out/main.dll < "$input"
    ;;
  run-python)
    # Imports resolve from the project root as well as from the entry file's folder.
    export PYTHONPATH=/tmp/job/src
    exec python3 -u "$1" < "$input"
    ;;
  run-javascript)
    exec node "$1" < "$input"
    ;;
  run-typescript)
    # Node runs TypeScript itself by removing the types; this also allows enums and namespaces.
    exec node --experimental-transform-types --no-warnings "$1" < "$input"
    ;;
  run-php)
    exec php "$1" < "$input"
    ;;
  *)
    echo "synclab-run: unknown mode '$mode'" >&2
    exit 64
    ;;
esac
