# liposow20261221_CF｜RUNBOOK (automatic first draft, waiting for proofreading)

Update: 2026-12-26

## 0. Environment

Windows native, PowerShell 7 (**no Bash, no heredoc**). Multi-line Python is first saved as `.py` and then `python -u`.
Project root: `D:\_____325WWW______21station\liposow20261221_CF`

## 1. Rebuild

```powershell
cd "D:\_____325WWW______21station\liposow20261221_CF\."
python -u build.py
```
Expected: Last number of pages printed; please fill in the actual number back in `_ProjectStatus.md`.

## 2. Acceptance

```powershell
python -u verify.py
```
Expected: `broken`, `img_missing`, `no_title`, `no_desc`, `no_robots`, `no_alt`, `simpl` are all 0.
(If there is no `verify.py` on this site, first confirm the name of the check script in `_tools` and then add it.)

## 3. Test

(To be added) If there is a test such as `_qa\test_search.py​​`, add the instructions and expected output.

## 4. Screenshot

(To be added) Template: Playwright + `channel="msedge"`, use `file://` absolute path, measure whether `document.documentElement.scrollWidth` is equal to the window width, and collect `pageerror`.

## 5. Deliver the first seven items

1. The page number is consistent with `_project status.md`
2. verify all 0
3. Test all PASS
4. 1440/390 No horizontal overflow, JS error 0
5. The whole picture has alt, and the file name matches `slug-NN-sem`
6. Each page has title/description/canonical/robots
7. Select 10 pictures to confirm the source annotation

## 6. Closing

Update `_Project status.md` → Write new pits `_Known pits.md` → Write decisions `_Decision record.md` → Snapshot `D:\_325_Beanbag\` and synchronize the G slot.
