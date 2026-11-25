#!/bin/sh
# SyncLab sandbox runner (D32). The worker sends a tar archive on stdin; this unpacks it into the
# container's tmpfs and compiles or runs the program. User code never reaches a shell command line.
set -eu

mode="${1:-}"
mkdir -p /tmp/job
cd /tmp/job
tar -xf -

case "$mode" in
  compile-cpp)
    # Diagnostics go to stderr; the finished binary is streamed back on stdout.
    g++ -O2 -std=c++17 -o main main.cpp 1>&2
    cat main
    ;;
  run-cpp)
    exec ./main < input.txt
    ;;
  run-python)
    exec python3 -u main.py < input.txt
    ;;
  run-javascript)
    exec node main.js < input.txt
    ;;
  *)
    echo "synclab-run: unknown mode '$mode'" >&2
    exit 64
    ;;
esac
