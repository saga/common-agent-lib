# Technology reports, product claims and benchmarks

## Product capability claims

Prefer versioned vendor documentation, release notes, API specifications, standards and reproducible source code. Record product edition, version, region, deployment mode and date. Distinguish:
- generally available from preview/beta/experimental;
- documented capability from observed behavior;
- service limit from performance guarantee;
- vendor roadmap from released feature;
- supported configuration from workaround.

Vendor documentation is primary evidence for what the vendor documents. It is not independent evidence that a product is faster, safer or more reliable than alternatives.

## Benchmark comparisons

A fair comparison requires compatible:
- hardware and accelerator model;
- software/runtime/compiler and version;
- model or product version;
- dataset, workload and input distribution;
- precision, batch size, concurrency and context length;
- caching, warm-up and measurement procedure;
- cost basis and utilization assumptions.

Check whether results are throughput, latency, tokens per second, cost per request, total cost of ownership or another metric. Do not mix peak theoretical throughput with sustained production measurements.

Look for omitted baselines, tuned configurations, cherry-picked workloads, test harness differences and vendor sponsorship. Prefer independently reproducible results, while still inspecting their methodology.

## Architecture and standards claims

For protocol and standards claims, use the normative specification and identify version/status. Distinguish a standard requirement from an implementation's optional feature or vendor extension.

For open-source claims, inspect the actual repository, license file, release tag and maintenance status. A GitHub repository being public does not establish that the software is open source under a permissive license.

## Security and reliability claims

Use advisories, CVEs, incident reports, release notes, test results and independent audits where available. Scope claims by version, configuration, threat model and date. Absence of a public vulnerability report is not proof that a system is secure.

## Reproducibility

If the report gives benchmark or performance numbers without enough detail to reproduce them, classify the result as not independently reproducible. Do not infer the missing hardware, workload or configuration.
