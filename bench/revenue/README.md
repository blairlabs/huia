Temporary benchmark for PR 1006. Drop this commit before pushing to the PR branch.

Run it in a separate checkout. Copy `convex-bench.ts.txt` to `convex/bench.ts` and one
`convex-benchRead-*.ts.txt` to `convex/benchRead.ts` (`after` for the branch, `main` for main).
Copy `bench.mjs` to the root. Start Convex, then run the script:

    CONVEX_AGENT_MODE=anonymous node_modules/.bin/convex dev --local-cloud-port 45210 --local-site-port 45211 --typecheck disable
    node bench.mjs after

The script has never completed a run. `bench:pageSum` reads 2,000 documents a page, which is too much
for the large-document event; that case reads the truth only for the other event.
