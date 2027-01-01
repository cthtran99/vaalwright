# Performance measurements

Measured January 1, 2027 on the development Windows PC. Listing availability and computer load change between runs. These measurements describe this workload, not a speed guarantee for every item or computer.

## Fresh comparison

The forced fresh Massive Mitts comparison took **128.681 seconds**. The price scan took about 71.2 seconds, while calculation ran alongside it; about 57.6 seconds of calculation remained afterward. All 26 selected starting items completed evaluation: 24 had priced routes and two were rejected. The full expected material and replacement-item ledger matched the recommended total. The UI retained its 11-step guide and remaining-RNG notice.

The scan made 17 search requests and 28 listing fetches, plus a reference-data request. There were no reported retries, failed trade requests or cached trade responses.

The live search headers allowed 15 requests per rolling 60 seconds from the IP, alongside account and longer-window limits. Seventeen fresh search requests cannot fit within 60 seconds under that limit. The app preserves the search set and waits. It does not drop searches, use another identity or ignore cooldowns to meet a timing target. The service can change these limits; its headers take priority. See the [provider's rate-limit documentation](https://www.pathofexile.com/developer/docs#rate-limits).

## Calculation work

A controlled heavy-item calculation decreased from 38.118 to 23.967 seconds with the same numerical inputs, cost, probability and 17,932 states. The changes share immutable modifier rows, avoid repeated clearing of already-absent roll values, reduce state-key allocation, and use dense Float64 arrays for repeated cost passes. The complete graph remains available for the material ledger and guide. Action order, outcome order, protection checks and arithmetic precision are retained.

A separate full 26-candidate reference replay took 76.230 seconds after row sharing and state-key changes, versus 90.639 seconds for the prior engine. That replay preceded the final dense-array change. It retained all previously priced costs, probabilities and state coverage. It used controlled historical values outside the live app, with no API requests.

The final crafting regression suite passed 242 tests across 27 files. This is functional and regression evidence; it is not a claim that every possible PoE2 crafting mechanic or weight has been measured.

## Cached comparisons

The preceding build's full matching comparison completed in 66 ms, and 107 ms after an app restart, with no trade requests. Those numbers measure cache reuse, not fresh pricing or fresh calculation. Data, item-state, required-stat or numeric-price changes invalidate the relevant calculation cache. Original search and item timestamps expire after five minutes; currency quotes expire after 35 minutes. Reuse does not renew those timestamps.

## Request pacing

The desktop has one serialized trade queue shared by its windows. Pacing is measured between request starts; it waits for the response before sending the next request, so network latency does not add a second spacing delay. Learned policy cadence, rolling-window budgets, reserved quota headroom, server timeouts and Retry-After remain enforced. Matching pending requests share their response.

The current release does **not** meet an unconditional fresh-full-comparison target of under one minute. Work on calculation speed can reduce CPU time, but cannot remove a provider-imposed wait while preserving the full fresh search set.
