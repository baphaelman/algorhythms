#!/bin/zsh
# Runs the line-editor checks headless and muted: each in a temp run folder, on a copy of Harbour Lights
# (or a new song). Usage: prototype/line-editor/checks/run.sh [check ...]   (default: all)
eval "$(/opt/homebrew/bin/brew shellenv)"
here=${0:A:h}; song=$here/../runs/2026-12-02-harbour-lights/song.json; tmp=$(mktemp -d)
typeset -A on_new; on_new=(bug1a 1 draw 1)
checks=($@); (( $#checks )) || checks=(bug1a bug1b bug2 bug3 bars drums spell zoom draw play layout)
fails=0
for c in $checks; do
  mkdir -p $tmp/$c; [[ -z ${on_new[$c]} ]] && cp $song $tmp/$c/song.json
  sizes=(""); [[ $c == layout ]] && sizes=("--size 1440x900" "--size 1280x720 --light" "--size 400x860")
  for sz in "${sizes[@]}"; do
    out=$(node $here/../drive.cjs $tmp/$c $here/$c.cjs ${=sz} 2>&1)
    if print -r -- "$out" | grep -q 'STEP FAILED\|PAGE ERRORS'; then fails=$((fails+1)); print "FAIL $c $sz"; print -r -- "$out" | grep -A3 'ASSERT\|STEP FAILED\|PAGE ERRORS'
    else print "pass $c $sz ($(print -r -- "$out" | grep -c '^ok:') checks)"; fi
    [[ -z ${on_new[$c]} ]] && cp $song $tmp/$c/song.json
  done
done
print "screenshots: $tmp"; exit $fails
