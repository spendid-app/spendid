import { Counter, Histogram } from "./prometheus";
import type { MetricFamily } from "./prometheus";

/** Upper bounds of the buckets of the request durations, in seconds. */
const DURATION_BUCKETS_SECONDS: readonly number[] = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

/** Methods counted under their own name; any other one, which a client may make up, counts as {@link OTHER_METHOD}. */
const KNOWN_METHODS: ReadonlySet<string> = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);

const OTHER_METHOD = "OTHER";

/** A request once answered, as the metrics count it. */
export type AnsweredRequest = {
  readonly method: string;
  /** Pattern of the route that answered (`/v1/groups/:groupId`), never the path of the request. */
  readonly route: string;
  readonly status: number;
  readonly durationSeconds: number;
};

function methodLabel(method: string): string {
  return KNOWN_METHODS.has(method) ? method : OTHER_METHOD;
}

/** Number and durations of the requests answered since the server started, by method, route pattern and status. */
export class RequestMetrics {
  readonly #requests = new Counter("spendid_http_requests_total", "Requests answered, by method, route and status.");
  readonly #durations = new Histogram(
    "spendid_http_request_duration_seconds",
    "Time to answer a request, until its headers are ready, by method and route.",
    DURATION_BUCKETS_SECONDS,
  );

  /** Counts a request that was answered. */
  record(request: AnsweredRequest): void {
    const method = methodLabel(request.method);

    this.#requests.increment({
      method,
      route: request.route,
      status: String(request.status),
    });
    this.#durations.observe(
      {
        method,
        route: request.route,
      },
      request.durationSeconds,
    );
  }

  /** The counter and the histogram of the requests. */
  families(): MetricFamily[] {
    return [this.#requests.family(), this.#durations.family()];
  }
}
