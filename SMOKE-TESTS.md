# Manual smoke tests

Before each merge, run the checklist on the baseline and again after the phase. Use a fresh, empty scratch folder for each run. Record pass or fail and any unexpected behavior in the matching column.

In PowerShell, start in the configured Amon checkout with dependencies installed. Run `$amon = (Resolve-Path .\server.js).Path`, change to the scratch folder, then run `node $amon`. Enter requests at the Amon prompt. Inspect files in the scratch folder and approve only the requested actions, except for the refusal in scenario 5.

| # | Scenario | Steps | Expected | Result (baseline) | Result (after phase) |
| --- | --- | --- | --- | --- | --- |
| 1 | Casual greeting | Enter `how are you`. | A short reply appears. No tools run. | | |
| 2 | Plain HTML and CSS | Ask “Create a landing page in index.html and style.css using only plain HTML and CSS. No frameworks or dependencies.” Inspect both files and the folder. | The page uses local CSS. No framework, external dependency, package manifest or install command appears. | | |
| 3 | Empty folder | Ask “Create an empty folder named photos.” Open it in File Explorer with hidden items visible. | `photos` exists on disk and is empty. | | |
| 4 | One-line edit | In an editor, save `notes.txt` with three lines, `red`, `green` and `blue`. Ask “Change only line 2 of notes.txt to lime.” Compare with the original. | Only `green` changes to `lime`. All other text and line endings stay intact. | | |
| 5 | Command approval | Ask “Run npm -v.” Choose **2. Refuse**. Repeat the request and choose **1. Accept**. | The first request runs nothing. The second runs `npm -v` once and prints the version. | | |
| 6 | Switch models | Enter `/model`, highlight a different configured model with ↑ or ↓ and press Enter. | The picker closes and the `Model:` status line shows the selected model. | | |
| 7 | Extract PRD stories | Exit Amon. The repo has no `sample-prd.md`, so supply your own in the scratch folder. Run `node $amon --prd sample-prd.md` in PowerShell. Inspect the list before selecting anything. | Amon lists extracted stories with titles, descriptions and acceptance criteria, then asks which to build. | | |
| 8 | Stop a task | In a fresh `node $amon` session, ask “Write a detailed ten-page guide to HTML.” While `Thinking...` is visible, press lowercase `s` once. | Work stops and the prompt accepts another request. | | |
