/** Media type of the Prometheus text exposition format. */
export const PROMETHEUS_CONTENT_TYPE = "text/plain; version=0.0.4; charset=utf-8";

/**
 * Labels of a sample, by name.
 *
 * A value comes from a closed set (a route pattern, a method, a status), never from a path, an identifier or a text a
 * user sent: each value makes a series of its own, kept until the server stops.
 */
export type MetricLabels = Readonly<Record<string, string>>;

type MetricType = "counter" | "gauge" | "histogram";

/** One line of a metric: a value, with its labels and the suffix of its name (`_bucket`, `_sum`…), if any. */
type MetricSample = {
  readonly suffix?: string;
  readonly labels: MetricLabels;
  readonly value: number;
};

/** A metric with its description, as the text format writes it. */
export type MetricFamily = {
  readonly name: string;
  readonly help: string;
  readonly type: MetricType;
  readonly samples: readonly MetricSample[];
};

const INFINITE_BOUND = "+Inf";

function escapeLabelValue(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("\n", "\\n");
}

function formatLabels(labels: MetricLabels): string {
  const pairs = Object.entries(labels).map(([name, value]) => `${name}="${escapeLabelValue(value)}"`);

  return pairs.length === 0 ? "" : `{${pairs.join(",")}}`;
}

function formatSample(name: string, sample: MetricSample): string {
  return `${name}${sample.suffix ?? ""}${formatLabels(sample.labels)} ${sample.value}`;
}

function formatFamily(family: MetricFamily): string {
  return [
    `# HELP ${family.name} ${family.help}`,
    `# TYPE ${family.name} ${family.type}`,
    ...family.samples.map((sample) => formatSample(family.name, sample)),
  ].join("\n");
}

/**
 * Writes metrics in the Prometheus text exposition format.
 *
 * @param families - Metrics to write, in order.
 * @returns The text, ending with a line break.
 */
export function formatMetrics(families: readonly MetricFamily[]): string {
  return `${families.map(formatFamily).join("\n")}\n`;
}

/** Key of a series: the values of its labels, in the order of their names. */
function seriesKey(labels: MetricLabels): string {
  return JSON.stringify(
    Object.keys(labels)
      .toSorted()
      .map((name) => [name, labels[name]]),
  );
}

type CounterSeries = {
  readonly labels: MetricLabels;
  value: number;
};

/** Counter whose series are created by their first increment. */
export class Counter {
  readonly #name: string;
  readonly #help: string;
  readonly #series = new Map<string, CounterSeries>();

  /**
   * @param name - Name of the metric, ending with `_total`.
   * @param help - One sentence that describes it.
   */
  constructor(name: string, help: string) {
    this.#name = name;
    this.#help = help;
  }

  /** Adds one to the series of the labels. */
  increment(labels: MetricLabels): void {
    const key = seriesKey(labels);
    const series = this.#series.get(key) ?? {
      labels,
      value: 0,
    };

    series.value += 1;
    this.#series.set(key, series);
  }

  /** Current values of every series. */
  family(): MetricFamily {
    return {
      name: this.#name,
      help: this.#help,
      type: "counter",
      samples: [...this.#series.values()].map((series) => ({
        labels: series.labels,
        value: series.value,
      })),
    };
  }
}

type HistogramSeries = {
  readonly labels: MetricLabels;
  /** Observations at or below each bound, in the order of the bounds; the last one counts them all. */
  readonly counts: number[];
  sum: number;
};

/** Histogram with fixed bounds, whose series are created by their first observation. */
export class Histogram {
  readonly #name: string;
  readonly #help: string;
  readonly #bounds: readonly number[];
  readonly #series = new Map<string, HistogramSeries>();

  /**
   * @param name - Name of the metric, ending with its unit (`_seconds`).
   * @param help - One sentence that describes it.
   * @param bounds - Upper bounds of the buckets, in increasing order, without the infinite one.
   */
  constructor(name: string, help: string, bounds: readonly number[]) {
    this.#name = name;
    this.#help = help;
    this.#bounds = bounds;
  }

  /** Counts a value in the series of the labels. */
  observe(labels: MetricLabels, value: number): void {
    const key = seriesKey(labels);
    const series = this.#series.get(key) ?? {
      labels,
      counts: Array.from({ length: this.#bounds.length + 1 }, () => 0),
      sum: 0,
    };

    for (const [index, bound] of this.#bounds.entries()) {
      if (value <= bound) {
        series.counts[index] = (series.counts[index] ?? 0) + 1;
      }
    }

    series.counts[this.#bounds.length] = (series.counts[this.#bounds.length] ?? 0) + 1;
    series.sum += value;
    this.#series.set(key, series);
  }

  /** Cumulative buckets, sum and count of every series. */
  family(): MetricFamily {
    return {
      name: this.#name,
      help: this.#help,
      type: "histogram",
      samples: [...this.#series.values()].flatMap((series) => this.#samplesOf(series)),
    };
  }

  #samplesOf(series: HistogramSeries): MetricSample[] {
    const bounds = [...this.#bounds.map(String), INFINITE_BOUND];
    const total = series.counts[this.#bounds.length] ?? 0;
    const buckets = bounds.map((bound, index) => ({
      suffix: "_bucket",
      labels: {
        ...series.labels,
        le: bound,
      },
      value: series.counts[index] ?? 0,
    }));

    return [
      ...buckets,
      {
        suffix: "_sum",
        labels: series.labels,
        value: series.sum,
      },
      {
        suffix: "_count",
        labels: series.labels,
        value: total,
      },
    ];
  }
}

/**
 * Describes a gauge read at the time of the scrape.
 *
 * @param name - Name of the metric.
 * @param help - One sentence that describes it.
 * @param value - Its current value.
 */
export function gauge(name: string, help: string, value: number): MetricFamily {
  return {
    name,
    help,
    type: "gauge",
    samples: [
      {
        labels: {},
        value,
      },
    ],
  };
}
