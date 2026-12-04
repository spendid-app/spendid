import { describe, expect, test } from "bun:test";
import { Counter, Histogram, formatMetrics, gauge } from "../src/utils/prometheus";

describe("formatMetrics", () => {
  test("writes the help, the type and each sample of every metric, ending with a line break", () => {
    expect(formatMetrics([gauge("open_streams", "Streams open.", 3), gauge("due_jobs", "Jobs due.", 0)])).toBe(
      [
        "# HELP open_streams Streams open.",
        "# TYPE open_streams gauge",
        "open_streams 3",
        "# HELP due_jobs Jobs due.",
        "# TYPE due_jobs gauge",
        "due_jobs 0",
        "",
      ].join("\n"),
    );
  });

  test("escapes the backslashes, quotes and line breaks of a label value", () => {
    const counter = new Counter("requests_total", "Requests.");

    counter.increment({ route: 'a\\b"c\nd' });

    expect(formatMetrics([counter.family()])).toContain('requests_total{route="a\\\\b\\"c\\nd"} 1');
  });
});

describe("Counter", () => {
  test("keeps one series per set of labels, whatever the order of their names", () => {
    const counter = new Counter("requests_total", "Requests.");

    counter.increment({
      method: "GET",
      status: "200",
    });
    counter.increment({
      status: "200",
      method: "GET",
    });
    counter.increment({
      method: "GET",
      status: "404",
    });

    expect(counter.family().samples.map((sample) => sample.value)).toEqual([2, 1]);
  });
});

describe("Histogram", () => {
  test("writes cumulative buckets up to +Inf, the sum and the count of each series", () => {
    const histogram = new Histogram("duration_seconds", "Durations.", [0.1, 1]);

    for (const value of [0.05, 0.1, 0.5, 3]) {
      histogram.observe({ route: "/r" }, value);
    }

    expect(formatMetrics([histogram.family()])).toBe(
      [
        "# HELP duration_seconds Durations.",
        "# TYPE duration_seconds histogram",
        'duration_seconds_bucket{route="/r",le="0.1"} 2',
        'duration_seconds_bucket{route="/r",le="1"} 3',
        'duration_seconds_bucket{route="/r",le="+Inf"} 4',
        'duration_seconds_sum{route="/r"} 3.65',
        'duration_seconds_count{route="/r"} 4',
        "",
      ].join("\n"),
    );
  });
});
