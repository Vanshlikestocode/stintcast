"""Browser journey through the production build: landing -> explorer -> what-if -> race picker -> scorecard -> next race.

  cd web && npm run build && npx next start -p 3101 &
  .venv/bin/python tests/e2e/journey.py --web http://localhost:3101

Uses installed Google Chrome. Fails on any console error, failed request or horizontal overflow.
"""

from __future__ import annotations

import argparse
import re
import sys
import time

from playwright.sync_api import expect, sync_playwright

errors: list[str] = []


def step(name: str, t0: float) -> None:
    print(f"  ok  {name} ({time.time() - t0:.1f}s)", flush=True)


def no_overflow(page, width: int) -> None:
    sw = page.evaluate("document.documentElement.scrollWidth")
    assert sw <= width + 1, f"horizontal overflow at {width}px: scrollWidth {sw}"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--web", default="http://localhost:3101")
    a = ap.parse_args()
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, channel="chrome")
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        page.on("console", lambda m: m.type == "error" and errors.append(m.text[:200]))
        page.on("pageerror", lambda e: errors.append(str(e)[:200]))
        # a fetch aborted because the test navigated away is not a failure
        page.on("requestfailed", lambda r: r.failure != "net::ERR_ABORTED" and errors.append(f"request failed: {r.url} {r.failure}"))

        t = time.time()
        page.goto(a.web, wait_until="networkidle")
        expect(page.get_by_role("heading", name="Every way this race could still go.")).to_be_visible()
        expect(page.get_by_role("heading", name=re.compile(r"^Next race: "))).to_be_visible()
        expect(page.locator("figure svg").first).to_be_visible(timeout=15_000)  # hero lap chart rendered
        step("landing: claim, next-race forecast, replaying hero chart", t)

        t = time.time()
        page.get_by_role("link", name="Open the explorer").click()
        page.wait_for_url(re.compile(r"/race/\d{4}-\d{2}$"))
        expect(page.get_by_role("heading", name="Lap chart")).to_be_visible(timeout=15_000)
        lap_label = page.locator("header").get_by_text(re.compile(r"^Lap \d+$"))
        before = int(lap_label.inner_text().split()[1])
        page.locator("body").press("ArrowRight")
        expect(lap_label).to_have_text(f"Lap {before + 1}")
        rows = page.get_by_role("table", name=re.compile("Running order")).get_by_role("button")
        target = rows.nth(3)
        code = target.inner_text()
        target.click()
        expect(page.get_by_role("heading", name=code, exact=True)).to_be_visible()
        step(f"explorer: lap {before} -> {before + 1} by keyboard, focus switched to {code}", t)

        t = time.time()
        page.get_by_role("button", name="Safety car now").click()
        expect(page.get_by_role("columnheader", name=re.compile("Safety car on lap"))).to_be_visible(timeout=20_000)
        page.get_by_role("button", name=re.compile("pits now or later")).click()
        expect(page.get_by_role("cell", name="Team's usual call")).to_be_visible(timeout=30_000)
        step("what-if: safety car and pit-call comparisons ran in the browser", t)

        t = time.time()
        picker = page.get_by_role("combobox", name="Race")
        current = page.url.rsplit("/", 1)[1]
        other = next(v for v in picker.locator("option").evaluate_all("els => els.map(e => e.value)") if v != current)
        picker.select_option(other)
        page.wait_for_url(re.compile(rf"/race/{other}$"))
        expect(page.get_by_role("heading", name="Lap chart")).to_be_visible(timeout=15_000)
        step(f"race picker: {current} -> {other}", t)

        t = time.time()
        page.goto(f"{a.web}/scorecard", wait_until="networkidle")
        expect(page.get_by_role("heading", name="How accurate is it?")).to_be_visible()
        expect(page.get_by_role("columnheader", name="Stintcast", exact=True)).to_be_visible()
        expect(page.get_by_role("heading", name="Biggest misses")).to_be_visible()
        step("scorecard: blended forecast scored against baselines", t)

        t = time.time()
        page.goto(f"{a.web}/next", wait_until="networkidle")
        expect(page.get_by_role("heading", name=re.compile(r"^Who wins the "))).to_be_visible()
        n = page.get_by_role("table", name=re.compile(r"^Chances for the ")).locator("tbody tr").count()
        assert n >= 18, f"expected a full field in the next-race table, got {n}"
        step(f"next race: {n} drivers forecast", t)

        t = time.time()
        mobile = browser.new_page(viewport={"width": 375, "height": 812}, is_mobile=True)
        mobile.on("console", lambda m: m.type == "error" and errors.append(m.text[:200]))
        for path in ("/", f"/race/{current}", "/scorecard", "/next"):
            mobile.goto(a.web + path, wait_until="networkidle")
            mobile.wait_for_timeout(800)
            no_overflow(mobile, 375)
        step("mobile 375px: no horizontal scroll on any page", t)
        browser.close()

    if errors:
        print("console / network errors:\n  " + "\n  ".join(errors))
        sys.exit(1)
    print("e2e passed: 0 console errors")


if __name__ == "__main__":
    main()
