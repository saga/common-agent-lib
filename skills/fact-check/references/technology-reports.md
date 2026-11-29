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


## Hardware capacity and local-model runtime claims

A model's parameter count and weight-file size are not the complete memory requirement. Account separately for:
- model weights and quantization format;
- runtime allocations, compute buffers and graph/workspace memory;
- KV Cache, which depends on architecture, context length, batch/concurrency and cache precision;
- operating-system and other-application memory;
- unified-memory/GPU reservation policies, memory pressure and swap;
- offload or expert-streaming mechanisms.

Record the exact machine/chip, physical memory, OS version, runtime and version, model repository/revision, quantization, context length, prompt/generation lengths, concurrency, memory limit and whether the test used offload. Record peak memory pressure and swap when available.

Use these evidence levels and do not promote a result beyond what was observed:

| Level | Evidence required | What it establishes |
|---|---|---|
| File fit (theoretical) | Inspected artifact size and stated memory budget | The weights may fit on paper |
| Load verified | Successful load of that exact artifact in the named runtime | The runtime can load it in that configuration |
| Generation verified | A completed prompt and generation | Basic inference works |
| Workload stable | Target context, workload and concurrency run without OOM or unacceptable pressure | The stated workload is practically usable |
| Performance measured | Repeated, reproducible latency/throughput measurements | Performance for that exact setup |

An estimate derived from memory bandwidth or model size is not a measured tokens-per-second result. A community report using custom quantization, streaming or runtime patches is evidence for that exact method, not for standard quantization or a default installation.

For two memory configurations using the same chip, do not infer a speed increase from capacity alone. Determine whether the workload is capacity-bound, bandwidth-bound or compute-bound. More memory can make a previously impossible workload feasible or reduce swapping/offload, but it does not itself establish higher bandwidth or faster generation for a model that already fits.

## Comparative purchase and technology decisions

Normalize the full configuration and purchase basis before calculating a premium. Keep list price, upgrade price, tax, delivery, discount and local-market availability distinct. Use deterministic arithmetic for absolute price difference and relative premium; retain exact inputs and date.

Do not compare benchmark figures as if they were paired when model quantization, runtime, context, prompt, hardware, concurrency or measurement procedure differ. Present unmatched results separately with their limitations.

A defensible recommendation states workload assumptions and trade-offs. Do not produce a weighted overall score unless the user supplied defensible weights. Prefer conditional findings over a context-free claim that one option is universally better.
