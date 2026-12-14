# Can Astra resolve “this” in a client recording?

Five paired examples · December 15, 2026 IST · [Reviewed labels](benchmark/labels.json) · [Scoring code](benchmark/score.mjs)

**Audio plus one frame resolved four actionable requests.** Transcript-only analysis routed all five to manual review. Both approaches correctly withheld a check when the request was too vague, even with the product visible.

|Recording|Reviewed operation|Transcript only|Audio + frame|
|---|---|---|---|
|[Seat capacity](benchmark/case0.mp4)|capacity|[manual](benchmark/case0-transcript.json)|[capacity](benchmark/case0-media.json)|
|[Missing email](benchmark/case1.mp4)|requiredEmail|[manual](benchmark/case1-transcript.json)|[requiredEmail](benchmark/case1-media.json)|
|[Duplicate order](benchmark/case2.mp4)|duplicate|[manual](benchmark/case2-transcript.json)|[duplicate](benchmark/case2-media.json)|
|[Cancelled booking](benchmark/case3.mp4)|cancellation|[manual](benchmark/case3-transcript.json)|[cancellation](benchmark/case3-media.json)|
|[Unspecified design change](benchmark/case4.mp4)|manual|[manual](benchmark/case4-transcript.json)|[manual](benchmark/case4-media.json)|

The transcript could not identify which quantity, blank field, button or count the speaker meant. That was a useful abstention. The last speaker only asked for an improvement. A highlighted item gave the media run a location, yet no testable outcome. It would be misleading to count a manual referral as a verified fix.

|Measure|Transcript|Media|
|---|---:|---:|
|Actionable cases mapped to the expected check|0/4|4/4|
|Intentionally underspecified case deferred|1/1|1/1|
|Exact operation including the manual label|1/5|5/5|
|Mean elapsed seconds including agent startup and tools|20.41|21.46|

## Method and limits

Five separately synthesized seven-second recordings across two sandbox apps, using one voice and a marked interface control in each. Each has a distinct utterance. The expected operations and source files were committed before inference. The author reviewed the targets against the rendered frames. No independent external raters. The four actionable tasks overlap the catalog by design.

Each condition used a fresh ChatGPT-authenticated Codex session with GPT-6.3 Astra and ProofShip MCP. The agent received the same catalog, blank project context and supplied 0-second boundary. It received either the spoken script or audio extracted from the MP4 and a JPEG at second 1. Neither the expected label nor the rationale was in the agent input. The static website replays earlier results. No native MP4 input or timestamp discovery is claimed.

Each output had to match the document validated through generate_acceptance_tests. The scorer uses the operation returned by the bounded compiler, with no execution or approval inferred. The ten scored calls completed. No failed case was dropped. This selected ambiguity set measures resolution, not general accuracy. The inputs differ in both speech and visual context. It cannot isolate the effect of vision, measure performance on unfamiliar apps or establish a general success rate.

Run `node benchmark/score.mjs` to verify recorded hashes, quote alignment, MCP records and operations without model calls. To rerun inference in an isolated copy, move the existing case result JSON files out of benchmark, keep labels.json, and use `node benchmark/run.mjs --use-plan` only with sufficient included plan allowance. The script skips existing results. CI only replays the scorer. Windows fixture generation is in benchmark/record.mjs.

---

# December 14, 2026 · Recorded Codex comparison

[Input](public/studio.mp4) · [Transcript](public/studio.vtt) · [Text output](public/studio-transcript.json) · [Media output](public/studio-media.json) · [Checkout output](public/brief-media.json)

Codex CLI 0.177.4, ChatGPT authentication, GPT-6.3 Astra. One run per condition, same four spoken requests and catalog. Media mode supplied mono audio and screenshots at 1, 8, 15 and 22 seconds. Text mode received the narration script. Each run was given the start seconds. Timings include app-server startup and tools. FFmpeg preprocessing is excluded.

|Spoken segment|Transcript only|Audio and frames|
|---|---|---|
|0 s · Block this|Ambiguous, manual|Seat limit, potential defect|
|7 s · Empty email|Required email|Required email|
|14 s · Cancel booking|Cancellation, existing|Cancellation, potential defect|
|21 s · Waiting list|New feature, manual|New feature, manual|
|Catalog matches for three implemented behaviors|2/3|3/3|
|Elapsed time|28.901 s|31.970 s|

The first frame shows five requested seats and only three left. Audio and frames resolved a reference the transcript did not. This is one illustrative example. Audio and visual context changed together. It does not isolate the effect of vision or establish general accuracy. Timestamps were supplied and verified for alignment. These records are application observations, not provider-signed attestations. No API key or billable API endpoint was configured.

A separate 34.070 s run on the checkout recording proposed five items. It classified the 375 px breakpoint and specific coupon values as inferred. Those suggestions stay separate from the previously reviewed checkout checks. Use the UI to inspect both sources. No AI inference is needed to view a report.
