# Performance measurements

Measured on the development Windows PC. Listings, server quotas and computer load change between runs. Results belong to the builds, goals and fetched samples described below; they are not a speed guarantee for every item or computer.

## Changes and limits in 0.4.3

Preparation searches now use the same exact predicate partitioning as finished-item searches. Identical requests still share one result. Complete empty availability proofs can eliminate redundant searches; nonempty results retain every original pricing query. Small finished splits run directly to avoid paying for an extra probe.

The solver keeps distinct modifier levels when they affect safe Whittling repairs, uses compact transitions and shares immutable pool calculations. Cost bounds come from a legal complete policy, rather than a spending cap. A cheaper generic fracture route can still beat that initial policy. Tests compare costs, odds, material quantities and physical modifier preservation against separate exhaustive filler-tier enumeration.

This does not solve every large craft within a minute. An offline six-target boots replay reached the one-million-state guard after **184.93 seconds**, using fixed historical numeric prices. It returned no recommendation. Those are calculation diagnostics, not a live-pricing benchmark.

Development testing also encountered a real trade cooldown. The previous queue hid its first 429 while waiting to retry, so unfinished renderer reports did not expose that response. In 0.4.3, provider errors stop the comparison immediately. Throttles are not retried automatically; the server's deadline is saved locally and remains in effect after a restart. Near-exhausted long windows retain extra headroom and wait a full reported period because traffic from other clients cannot be timed from this app's request history.

Old saved calculations and comparison-cache keys are invalidated. Item goals and required stats remain intact. The local regression suite passed 278 tests before the final small-split adjustment; all 17 request-plan tests passed afterward. Live acceptance across the full catalogue has not been established. Only completed, freshly calculated comparisons count as timing passes; a timeout or missing weight is not treated as a fast result.

## Cross-class fresh comparisons in 0.4.2

Each test used an existing six-modifier target unchanged, including the ring's numerical physical-damage floor. The final build completed all selected starting-item calculations at their final quoted prices. No search/listing cache responses, persistent calculation reuse, failed trade requests or upstream retries were reported. These are examples with fetched market samples, not an exhaustive search of every listing or a guarantee for all items and computers.

| Item class and base | Full fresh comparison | Final starting items | Priced / rejected |
| --- | ---: | ---: | ---: |
| Two-hand sword — Regalia Longsword | 22.075 s | 9 | 5 / 4 |
| Ring — Prismatic Ring | 33.339 s | 9 | 5 / 4 |
| Helmet — Cryptic Helm | 28.557 s | 9 | 6 / 3 |

Every priced route passed the displayed-step required-stat protection checks and an independent recomputation of its complete material and replacement-item ledger. Remaining RNG stayed visible. No finished match was verified in these fetched samples; the complete finished searches were still executed. That does not establish that no finished item exists elsewhere on trade.

The initial weapon and helmet tests exposed rejected finished-item queries. Their timings are excluded from the passing results. The correction distinguishes mapped local item stats from different global stats, including both lines of a hybrid defence affix. Oversized finished predicates are partitioned into an exact union of smaller queries; no required filter or value bound is removed. Each branch fetches the original sample size. The combined branch samples therefore retain the original union's cheapest sample before local item verification and final price sorting. Partial-item samples and the crafting action graph keep their existing coverage.

The final local regression suite passed **267 tests across 31 files**. Tests include exact predicate equivalence, cheapest-union sample retention, hybrid-stat bounds and every valid stat source. The shared quota-aware trade queue and required-stat protection rules are unchanged.

## Earlier glove comparison in 0.4.1

The preceding 0.4.0 build took **128.681 seconds**, including a 71.2-second fresh price scan. It evaluated all 26 selected starting items: 24 priced routes and two rejected items. It made 17 searches and 28 listing fetches, plus one reference-data request.

The final 0.4.1 build completed a forced fresh comparison in **46.574 seconds**: **44.119 seconds** for pricing, with calculation overlapping the scan, followed by **2.455 seconds** of remaining calculation. All **26 final starting items were freshly calculated at their final quoted prices**. There were 25 priced routes and one rejected item. Search/listing caches and the persistent calculation cache were bypassed for this test. No trade failures, upstream retries or cached trade responses were reported. The full material and replacement-item ledger matched the recommended total exactly. The guide retained its 11 steps and six explicitly random steps.

Earlier 0.4.1 development builds measured 71.641, 65.737 and 60.213 seconds before the final scheduling changes. Live listing sets changed between runs. These are end-to-end measurements, not a controlled CPU-only comparison. The under-minute result applies to this measured workload; service cooldowns, other item graphs or computer load can still make another run take longer.

## Combining searches without losing coverage

Identical request bodies share one result within a scan. Selected groups can also use an OR-union availability search or common-condition superset, preserving the same base, item level, online status, corruption restrictions and sort. Only a complete empty response suppresses the original searches. Positive, truncated or inexact responses retain every original pricing request. Provider errors stop the comparison; optional network failures can fall back to the original requests. Each purpose retains its own local stat checks and listing sample. Positive ranked samples are not substituted for their child searches.

The final combined live run used 13 search requests and 26 listing fetches, plus a reference-data request. That compares with 17 searches in the preceding build. Savings depend on actual market availability; a positive union can require its original child searches as well.

## Calculation work

The solver shares immutable modifier rows and exact acquisition kernels, avoids repeated clearing of absent roll values, reduces canonical-key allocation, and uses dense Float64 arrays for repeated cost passes. It materializes the full ledger and guide from the selected policy. Finishing instructions are built lazily; a comparison against the previous implementation preserves terminal costs, probabilities, materials and every guide step.

Pure computation overlaps the serialized market queue. Jobs for provisional items that leave the selected set are stopped; any returning final item is calculated again. When a craft requires a particular fracture, generic partials without that modifier are queued but deferred during pricing so clean bases and fracture-specific items start sooner. Finalization releases every selected item, including those deferred generic partials. On machines reporting at least eight CPU threads, a third worker can process occupied, already-fractured items while the two regular workers handle larger graphs. That worker never accepts an unfractured item. Every final candidate must complete before the comparison is ranked. Worker scheduling changes neither the crafting action set nor required-stat protection.

A controlled heavy-item calculation in the preceding build decreased from 38.118 to 23.967 seconds with the same numerical inputs, cost, probability and 17,932 states. A separate 26-candidate reference replay decreased from 90.639 to 76.230 seconds before the dense-array change, retaining previously priced costs, probabilities and state coverage. Those replays used fixed historical values and made no API requests.

The local suite passed 261 tests before the final scheduling change; its 10 focused scheduling tests also passed afterward. The clean release build runs the full suite again. Regression coverage includes an input with 26,766 states, the full material ledger, required-stat protection, original-kernel comparisons, combined-search fallback and worker cancellation. This does not establish measured weights for every possible game mechanic.

## Cached comparisons

The preceding build's full matching comparison completed in 66 ms, and 107 ms after an app restart, with no trade requests. Those numbers measure cache reuse, not fresh pricing or fresh calculation. Changed item states, required stats, data or numerical prices invalidate the relevant calculation cache. Original search and listing timestamps expire after five minutes; currency quotes expire after 35 minutes. Reuse does not renew those timestamps. A forced fresh scan bypasses both search and initial listing caches, while still sharing duplicate requests inside that scan.

## Request pacing

One serialized trade queue is shared by the app's windows. It follows every observed server policy and rolling-window budget, reserves quota headroom and respects cooldowns and Retry-After. Endpoints sharing a policy share its budget. Verified endpoint policies can use their own allowed cadence; missing or ambiguous headers retain a conservative global fallback. Requests never overlap on the network.

The observed limits included 15 search requests per rolling minute from the IP, alongside shorter account and longer-window limits. The service can change them; current headers take priority. See the [provider's rate-limit documentation](https://www.pathofexile.com/developer/docs#rate-limits). Faster calculation cannot remove an imposed cooldown, and no build can promise that the service will never return a rate-limit response.
