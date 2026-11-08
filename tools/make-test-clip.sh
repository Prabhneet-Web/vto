#!/bin/sh
# Fake-camera clips for headless tests: MediaPipe's own test portrait, framed like a phone selfie
# (portrait 720×1280, face ≈ 55% of the width, so MediaPipe's 63° camera puts it ~40 cm away, as on a real phone).
#   clip.mjpeg   3 s still, then 6 s of in-plane tilt and drift (the glasses must follow)
#   still.mjpeg  a still head with per-frame sensor noise (steadiness: the glasses must not jitter)
set -e
crop="crop=460:818:170:15,scale=720:1280"
if [ ! -f tests/fixtures/clip.mjpeg ] || [ "$0" -nt tests/fixtures/clip.mjpeg ]; then
  ffmpeg -loglevel error -y -loop 1 -i tests/fixtures/portrait.jpg -t 9 -r 30 -vf "\
rotate='if(lt(t,3),0,0.12*sin(2*PI*(t-3)/3))':c=black,\
crop=460:818:'170+if(lt(t,3),0,25*sin(2*PI*(t-3)/2.5))':'15+if(lt(t,3),0,15*sin(2*PI*(t-3)/2))',\
scale=720:1280,format=yuvj420p" -q:v 4 -f mjpeg tests/fixtures/clip.mjpeg
fi
if [ ! -f tests/fixtures/still.mjpeg ] || [ "$0" -nt tests/fixtures/still.mjpeg ]; then
  ffmpeg -loglevel error -y -loop 1 -i tests/fixtures/portrait.jpg -t 3 -r 30 \
    -vf "$crop,noise=alls=8:allf=t+u,format=yuvj420p" -q:v 4 -f mjpeg tests/fixtures/still.mjpeg
fi
