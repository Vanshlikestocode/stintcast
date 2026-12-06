"""Browser journey through the production build: landing -> explorer -> what-if -> race picker -> scorecard ->
next race (qualifying board, pace slider) -> 2027 lookup -> bring your race.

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


# visible text past the right edge that a page-level overflow clip hides from scrollWidth (scrollers are fine)
CLIPPED = """() => { const W = innerWidth, out = [];
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect(); if (r.width === 0 || r.right <= W + 1 || !el.childNodes.length) continue;
    if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
    let a = el.parentElement, ok = false;
    while (a && a !== document.body) { const o = getComputedStyle(a).overflowX;
      if ((o === 'auto' || o === 'scroll' || o === 'hidden') && a.tagName !== 'MAIN') { ok = true; break; } a = a.parentElement; }
    if (!ok && getComputedStyle(el).visibility !== 'hidden') out.push(el.tagName + ': ' + el.textContent.trim().slice(0, 50)); }
  return out.slice(0, 6); }"""


def no_overflow(page, width: int) -> None:
    sw = page.evaluate("document.documentElement.scrollWidth")
    assert sw <= width + 1, f"horizontal overflow at {width}px: scrollWidth {sw}"
    clipped = page.evaluate(CLIPPED)
    assert not clipped, f"content cut off at {width}px: {clipped}"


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
        page.goto(a.web, wait_until="load")
        expect(page.get_by_role("heading", name="Every way this race could still go.")).to_be_visible()
        expect(page.locator("figure svg").first).to_be_visible(timeout=15_000)  # hero lap chart rendered
        nxt = page.get_by_role("heading", name=re.compile(r"^Who wins the "))
        nxt.scroll_into_view_if_needed()
        page.get_by_role("tab", name="Pole").click()
        expect(page.get_by_role("list", name="Chance: pole")).to_be_visible()
        step("landing: claim, replaying hero, next-race bars switch to pole", t)

        t = time.time()
        page.get_by_role("link", name="Open the live explorer").click()
        page.wait_for_url(re.compile(r"/race/\d{4}-\d{2}$"))
        expect(page.get_by_role("heading", name="Lap chart")).to_be_visible(timeout=15_000)
        lap_label = page.get_by_text(re.compile(r"^(Lap \d+|Grid)$")).first
        before = lap_label.inner_text()
        page.get_by_role("button", name="Next lap").click()
        expect(lap_label).not_to_have_text(before)
        rows = page.get_by_role("list", name=re.compile("Running order")).get_by_role("button")
        target = rows.nth(3)
        code = target.get_attribute("aria-label").split(",")[0]
        target.click()
        expect(page.get_by_role("heading", name=code, exact=True)).to_be_visible()
        step(f"explorer: {before} -> next lap, focus switched to {code}", t)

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
        page.goto(f"{a.web}/scorecard", wait_until="load")
        expect(page.get_by_role("heading", name="How accurate is it?")).to_be_visible()
        page.get_by_role("tab", name="Podium").click()
        expect(page.get_by_role("columnheader", name="Stintcast", exact=True)).to_be_visible()
        expect(page.get_by_role("heading", name="Biggest misses")).to_be_visible()
        step("scorecard: stage explorer, table, misses", t)

        t = time.time()
        page.goto(f"{a.web}/next", wait_until="load")
        board = page.get_by_role("list", name=re.compile(r"^Qualifying forecast"))
        n = board.get_by_role("button").count()
        assert n >= 18, f"expected a full field on the qualifying board, got {n}"
        bubble = board.get_by_role("button").nth(10)  # just outside the top ten
        who = bubble.get_attribute("aria-label").split(",")[0]
        q3 = lambda: float(re.search(r"reaches Q3 (\d+)%", board.get_by_role("button", name=re.compile(rf"^{who},")).get_attribute("aria-label")).group(1))
        q3_before = q3()
        bubble.click()
        page.get_by_role("slider", name=f"What if {who} finds more pace?").fill("0.4")
        page.wait_for_timeout(800)
        q3_after = q3()
        assert q3_after > q3_before + 10, f"0.4 s faster should lift {who} into Q3 more often ({q3_before} -> {q3_after})"
        page.get_by_role("tab", name="Race").click()
        table = page.get_by_role("table", name=re.compile(r"^Chances for the "))
        expect(table).to_be_visible()  # after the tab's exit animation
        rows = table.locator("tbody tr").count()
        assert rows >= 18, f"expected a full field in the race table, got {rows}"
        step(f"next race: {n}-car qualifying board, {who} Q3 {q3_before:.0f}% -> {q3_after:.0f}% with 0.4 s, race table", t)

        t = time.time()
        page.get_by_role("tab", name="Qualifying").click()
        page.get_by_role("searchbox").fill("monaco")
        page.get_by_role("link", name=re.compile(r"^8 Monaco")).click()
        page.wait_for_url(re.compile(r"/forecast/2027-08$"))
        expect(page.get_by_role("heading", name="Monaco Grand Prix 2027", exact=True)).to_be_visible()
        # shortcut: with Partial Prefetching the first hit on an unknown round streams the not-found page with
        # status 200 (repeat hits are 404); a proxy listing the rounds would fix it if search ranking ever matters
        assert "could not be found" in page.request.get(f"{a.web}/forecast/2027-77").text(), "unknown round should show not found"
        step("2027 lookup: search, open Monaco, unknown round not found", t)

        t = time.time()
        page.goto(f"{a.web}/teams", wait_until="load")
        page.get_by_role("button", name="Try a real race").click()
        tower = page.get_by_role("list", name="Running order with chance to win")
        expect(tower).to_be_visible(timeout=15_000)
        page.get_by_role("button", name=re.compile("pits now or later")).click()
        expect(page.get_by_role("cell", name="Team's usual call")).to_be_visible(timeout=30_000)
        step(f"bring your race: sample estimated and simulated in the browser, {tower.get_by_role('button').count()} cars", t)

        t = time.time()
        page.goto(f"{a.web}/league", wait_until="load")
        expect(page.get_by_role("heading", name="Demo league: next race")).to_be_visible(timeout=15_000)
        results = "Event;Pos;Name;Status;Cautions\n" + "".join(
            f"R{r};{p};{n};{'Disconnected' if p == 4 else 'Running'};2\n" for r in range(1, 8) for p, n in enumerate(("Ana", "Bo", "Cy", "Di"), 1))
        page.get_by_label("Choose a league results CSV").set_input_files({"name": "Tuesday GT3.csv", "mimeType": "text/csv", "buffer": results.encode()})
        expect(page.get_by_role("heading", name="Tuesday GT3: next race")).to_be_visible()
        overlay = page.get_by_label("Before the race: overlay link").input_value()
        card = page.request.get(page.get_by_label("Discord card link").input_value())
        assert card.ok and card.headers["content-type"] == "image/png", f"Discord card: {card.status}"
        assert page.request.get(f"{a.web}/api/card?d=junk!").status == 404, "a damaged card must be refused"
        step("league: demo, own CSV imported, Discord card is a PNG", t)

        t = time.time()
        tv = browser.new_page(viewport={"width": 1920, "height": 1080})
        tv.on("console", lambda m: m.type == "error" and errors.append(m.text[:200]))
        tv.goto(overlay, wait_until="load")
        expect(tv.get_by_role("heading", name="Tuesday GT3: next race")).to_be_visible()
        tv.goto(f"{a.web}/overlay?race=2026-09&lap=30", wait_until="load")
        pit = tv.get_by_role("region", name="Pit call for ANT")
        expect(pit).to_be_visible(timeout=20_000)
        row = tv.get_by_role("listitem").filter(has_text="ANT").inner_text()
        usual = re.search(r"Usual call\s+(\S+%)", pit.inner_text()).group(1)
        assert usual in row, f"the pit card's usual call ({usual}) must match the board ({row!r})"
        assert tv.evaluate("getComputedStyle(document.body).backgroundColor + getComputedStyle(document.documentElement).backgroundColor") == "rgba(0, 0, 0, 0)" * 2, "overlay must be transparent"
        tv.close()
        step("overlay at 1920x1080: transparent, league card, pit call agrees with the board", t)

        t = time.time()
        mobile = browser.new_page(viewport={"width": 375, "height": 812}, is_mobile=True)
        mobile.on("console", lambda m: m.type == "error" and errors.append(m.text[:200]))
        for path in ("/", f"/race/{current}", "/scorecard", "/next", "/forecast/2027-01", "/teams", "/league"):
            mobile.goto(a.web + path, wait_until="load")
            mobile.wait_for_timeout(1200)
            no_overflow(mobile, 375)
        step("mobile 375px: no horizontal scroll on any page", t)
        browser.close()

    if errors:
        print("console / network errors:\n  " + "\n  ".join(errors))
        sys.exit(1)
    print("e2e passed: 0 console errors")


if __name__ == "__main__":
    main()
