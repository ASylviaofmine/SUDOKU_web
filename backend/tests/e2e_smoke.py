"""
End-to-end smoke test for the Sudoku web app.

Drives the real UI in Chrome (system install, no bundled download) and
verifies the full player flow:
  1. board renders 81 cells, a fresh puzzle loads
  2. selecting a cell and typing a digit fills it
  3. Check reports wrong answers
  4. Hint works and is unlimited
  5. Next loads a different puzzle
  6. language toggle switches the whole UI
  7. learning page and drill page render
  8. mobile viewport renders without overflow
  9. a full correct solve reaches the win dialog

Run:  python backend/tests/e2e_smoke.py
"""
from __future__ import annotations

import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
URL = "http://127.0.0.1:8765/index.html"

passed = 0
failed = 0


def check(name: str, condition: bool, detail: str = "") -> None:
    global passed, failed
    if condition:
        passed += 1
        print(f"  PASS  {name}")
    else:
        failed += 1
        print(f"  FAIL  {name} {detail}")


def run() -> int:
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", headless=True)
        page = browser.new_page(viewport={"width": 1280, "height": 900})

        errors: list[str] = []
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(str(e)))

        page.goto(URL, wait_until="networkidle")
        page.wait_for_timeout(700)

        print("\n[1] Board renders")
        cells = page.locator("#board .cell")
        check("81 cells present", cells.count() == 81, f"got {cells.count()}")
        givens = page.evaluate(
            "() => Array.from(document.querySelectorAll('#board .cell'))"
            ".filter(c => c.classList.contains('given')).length"
        )
        check("puzzle has givens", 30 <= givens <= 46, f"givens={givens}")

        print("\n[2] Input a digit")
        # find an empty cell and type the correct digit for it
        target = page.evaluate(
            """() => {
                const st = JSON.parse(localStorage.getItem('sudoku.state.v1'));
                for (let i = 0; i < 81; i++) {
                    if (st.puzzle[i] === 0) return { index: i, answer: st.solution[i] };
                }
                return null;
            }"""
        )
        check("found an empty cell", target is not None)
        page.locator(f"#board .cell[data-index='{target['index']}']").click()
        page.wait_for_timeout(150)
        page.keyboard.press(str(target["answer"]))
        page.wait_for_timeout(250)
        filled = page.evaluate(
            f"""() => {{
                const st = JSON.parse(localStorage.getItem('sudoku.state.v1'));
                return st.values[{target['index']}];
            }}"""
        )
        check("digit entered", filled == target["answer"], f"got {filled}")

        print("\n[3] No live marking; errors only appear after Check")
        page.locator("#board .cell[data-index='0']").click()
        page.wait_for_timeout(120)
        wrong_target = page.evaluate(
            """() => {
                const st = JSON.parse(localStorage.getItem('sudoku.state.v1'));
                for (let i = 0; i < 81; i++) {
                    if (st.puzzle[i] === 0 && st.values[i] !== st.solution[i]) {
                        const wrong = (st.solution[i] % 9) + 1;
                        return { index: i, wrong: wrong };
                    }
                }
                return null;
            }"""
        )
        if wrong_target:
            page.locator(f"#board .cell[data-index='{wrong_target['index']}']").click()
            page.wait_for_timeout(120)
            page.keyboard.press(str(wrong_target["wrong"]))
            page.wait_for_timeout(250)
            marked_before = page.evaluate(
                f"""() => document.querySelectorAll('#board .cell.error').length"""
            )
            check(
                "wrong digit is NOT flagged while typing",
                marked_before == 0,
                f"marked={marked_before}",
            )
            page.locator("#btn-check").click()
            page.wait_for_timeout(350)
            marked_after = page.evaluate(
                f"""() => document.querySelectorAll('#board .cell.error').length"""
            )
            check("wrong digit flagged after Check", marked_after >= 1, f"marked={marked_after}")
        else:
            print("  SKIP  no empty cell available for the wrong-answer check")

        print("\n[4] Check button reports errors")
        page.locator("#btn-check").click()
        page.wait_for_timeout(350)
        toast_visible = page.locator("#toast").is_visible()
        toast_text = page.locator("#toast").inner_text() if toast_visible else ""
        check("check produced feedback", toast_visible and len(toast_text) > 0, f"toast={toast_text!r}")

        print("\n[5] Hint works and is unlimited")
        for attempt in range(3):
            page.locator("#btn-hint").click()
            page.wait_for_timeout(300)
            modal_open = page.locator("#modal-hint").is_visible()
            if not modal_open:
                check(f"hint {attempt+1} opened", False)
                break
            hint_text = page.locator("#hint-text").inner_text()
            check(f"hint {attempt+1} has text", len(hint_text) > 5, f"text={hint_text!r}")
            page.locator("#btn-hint-close").click()
            page.wait_for_timeout(150)

        print("\n[6] Next loads a new puzzle")
        before = page.evaluate(
            "() => JSON.parse(localStorage.getItem('sudoku.state.v1')).puzzle.join('')"
        )
        page.locator("#btn-next").click()
        page.wait_for_timeout(700)
        after = page.evaluate(
            "() => JSON.parse(localStorage.getItem('sudoku.state.v1')).puzzle.join('')"
        )
        check("puzzle changed", before != after)

        print("\n[7] Language toggle")
        # The app auto-detects the browser language, so assert on the flip
        # rather than on a fixed starting state.
        lang_before = page.evaluate("() => document.documentElement.lang")
        page.locator("#btn-lang").click()
        page.wait_for_timeout(350)
        lang_after = page.evaluate("() => document.documentElement.lang")
        expected = "en" if lang_before.startswith("zh") else "zh-CN"
        check("language flipped", lang_after == expected, f"{lang_before} -> {lang_after}")
        pill = page.locator("#pill-difficulty").inner_text()
        if lang_after == "en":
            check("pill shows English", pill == "Easy", f"pill={pill!r}")
        else:
            check("pill shows Chinese", pill == "简单", f"pill={pill!r}")
        page.locator("#btn-lang").click()
        page.wait_for_timeout(300)
        back = page.evaluate("() => document.documentElement.lang")
        check("language toggles back", back == lang_before, f"{lang_after} -> {back}")

        print("\n[8] Drawer, learning page and drills")
        page.locator("#btn-menu").click()
        page.wait_for_timeout(350)
        check("drawer opened", page.locator("#drawer").evaluate("e => e.classList.contains('open')"))
        page.locator("#btn-learn").click()
        page.wait_for_timeout(350)
        lessons = page.locator("#learn-body .lesson-card").count()
        check("6 lessons rendered", lessons == 6, f"got {lessons}")
        page.locator("#btn-learn-back").click()
        page.wait_for_timeout(200)

        page.locator("#btn-menu").click()
        page.wait_for_timeout(300)
        page.locator("#btn-drill").click()
        page.wait_for_timeout(300)
        drills = page.locator("#drill-list .drill-card").count()
        check("5 drills rendered", drills == 5, f"got {drills}")
        page.locator("#btn-drill-back").click()
        page.wait_for_timeout(200)

        print("\n[9] Difficulty switch works")
        page.locator("#btn-menu").click()
        page.wait_for_timeout(300)
        page.locator(".diff-btn[data-difficulty='hard']").click()
        page.wait_for_timeout(1200)
        pill = page.locator("#pill-difficulty").inner_text()
        check("difficulty is hard", pill in ("困难", "Hard"), f"pill={pill!r}")

        print("\n[10] Mobile viewport (iPhone 13)")
        mobile = browser.new_page(viewport={"width": 390, "height": 844})
        mobile.goto(URL, wait_until="networkidle")
        mobile.wait_for_timeout(900)
        overflow = mobile.evaluate(
            "() => document.documentElement.scrollWidth - document.documentElement.clientWidth"
        )
        check("no horizontal overflow", overflow <= 1, f"overflow={overflow}px")
        cell_box = mobile.locator("#board .cell").first.bounding_box()
        check("cell size >= 32px on mobile", cell_box and cell_box["width"] >= 32, f"{cell_box}")
        pad_visible = mobile.locator("#pad-numbers .num-btn").first.is_visible()
        check("number pad visible on mobile", pad_visible)
        mobile.close()

        print("\n[11] Tablet viewport (iPad)")
        tablet = browser.new_page(viewport={"width": 820, "height": 1180})
        tablet.goto(URL, wait_until="networkidle")
        tablet.wait_for_timeout(900)
        t_overflow = tablet.evaluate(
            "() => document.documentElement.scrollWidth - document.documentElement.clientWidth"
        )
        check("no horizontal overflow on tablet", t_overflow <= 1, f"overflow={t_overflow}px")
        tablet.close()

        print("\n[12] Solve the puzzle completely -> win dialog")
        page.locator("#btn-menu").click()
        page.wait_for_timeout(250)
        page.locator(".diff-btn[data-difficulty='easy']").click()
        page.wait_for_timeout(1000)
        # Fill every empty cell through the real UI so the app's own input,
        # validation and completion logic all run.
        filled_count = 0
        for idx in range(81):
            need = page.evaluate(
                f"""() => {{
                    const st = JSON.parse(localStorage.getItem('sudoku.state.v1'));
                    const i = {idx};
                    if (st.puzzle[i] !== 0) return null;
                    return st.solution[i];
                }}"""
            )
            if need is None:
                continue
            page.locator(f"#board .cell[data-index='{idx}']").click()
            page.keyboard.press(str(need))
            filled_count += 1
        page.wait_for_timeout(400)
        result_open = page.locator("#modal-result").is_visible()
        check("win dialog appears", result_open)
        if result_open:
            title = page.locator("#result-title").inner_text()
            check("dialog shows completion", "完成" in title or "Solved" in title, f"title={title!r}")
            solved_count = page.locator("#stat-solved").inner_text()
            check("stats incremented", int(solved_count) >= 1, f"solved={solved_count}")
        print(f"       (filled {filled_count} cells via UI)")

        print("\n[13] Restoring a finished board shows the win dialog")
        page.evaluate(
            """() => {
                const st = JSON.parse(localStorage.getItem('sudoku.state.v1'));
                st.values = st.solution.slice();
                localStorage.setItem('sudoku.state.v1', JSON.stringify(st));
            }"""
        )
        page.reload(wait_until="networkidle")
        page.wait_for_timeout(900)
        check("win dialog after restore", page.locator("#modal-result").is_visible())

        print("\n[14] Next on an unfinished sheet just gives a new sheet")
        page.locator("#modal-result").is_visible()
        page.evaluate(
            """() => {
                const el = document.getElementById('modal-result');
                if (el) el.hidden = true;
            }"""
        )
        page.locator("#btn-next").click()
        page.wait_for_timeout(900)
        check(
            "no nag on unfinished sheet",
            not page.locator("#modal-result").is_visible()
            and not page.locator("#toast").is_visible(),
        )

        print("\n[15] No console errors")
        real_errors = [e for e in errors if "favicon" not in e.lower()]
        check("no JS errors", len(real_errors) == 0, f"errors={real_errors[:3]}")

        browser.close()

    print(f"\n{'='*46}\nPASSED: {passed}   FAILED: {failed}\n{'='*46}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(run())
