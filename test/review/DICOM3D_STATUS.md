# DICOM 3D panel - where the work stopped (2026-12-20)

Stopped on the owner's word: token usage near 85% (Fable at 100%, others in the 80s). Nothing new started.

## Done
- Branch `claude/dicom-3d-panel` of clearevo_online_tools, head 0ff6cbd (pushed): the 3D panel with the
  owner's route - press and hold on the 2D slice view to aim the 3D at a point (cam_face, also tilted and
  leaning slices), Detail here (finer box around it), Fly down from above the scan over it with
  "the aimed point: N mm below the eye", the last 10 mm at a quarter pace and one pause with the point under
  the centre mark (or "N mm beside it" / "passed" when steered).
- Review rounds 1-18 with failing tests per finding (test/review/*_d3_r*), all fixed; full suite green on
  b41a10e (round 17); the round 18 run on 0ff6cbd: see below.
- Round 18: the Opus reviewer's two findings fixed (0ff6cbd). The Fable reviewer hit its limit before
  reporting (no commit).

## Left
1. Run `$S/full.sh` (review + browser + test.sh) on the branch head if the last run is not recorded green.
2. One more review round (Opus + Sonnet; Fable resets 2026-12-23 17:00 UTC) until a round has no
   findings: the owner's route on the real CT at PC size has not been run end to end by a reviewer yet.
3. Merge `claude/dicom-3d-panel` into master (merge commit), tests on the merge, push both.
4. Deploy: `refresh` the dicom dist into ykasidit.github.io `_tools_dist/dicom` (+ SOURCES line, do not roll
   back batray), new screenshot `/images/dicom_3d_20261220.webp` (< 150 KB, width/height; demo CT), the
   how-to EN/TH text is drafted and committed on the site branch (abaa575, 71d6040), hostile fact-check,
   `./deploy.sh`, verify live.
5. Republish the Claude artifact "DICOM viewer by ClearEvo" (https://claude.ai/artifact/W3y6av8dWcGHrvyF5pjXZk,
   portable / remixable in Claude) with the new 3D, and refresh the blog's "Inside Claude" screenshot.
6. Report to the owner.
