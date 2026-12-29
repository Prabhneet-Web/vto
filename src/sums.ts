// What the page shares with makeup's shelf (compare.ts, makeup/cuts.ts) and needs no three.js: apart from fit.ts, which does. All that both of
// makeup's files can reach is made a file of its own, and with three.js in it every shop asked for one more and 4 kB.

export const IRIS_MM = 11.7; // calibration knob: tune against a PD meter on real people (M5)

export const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
