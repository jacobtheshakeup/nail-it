# Headless check of the setup screen and the 2D plan at a phone viewport (412 x 915).
# Needs Playwright for Python and a Chrome or Chromium binary.
# Usage: serve the app folder over http, then
#   python3 tests/screenshots.py http://localhost:8765/ /tmp/shots [/usr/bin/google-chrome]
import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

base = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8765/"
out = Path(sys.argv[2] if len(sys.argv) > 2 else "/tmp/shots")
chrome = sys.argv[3] if len(sys.argv) > 3 else "/usr/bin/google-chrome"
out.mkdir(parents=True, exist_ok=True)
root = Path(__file__).resolve().parent.parent

problems = []


def check_page(page, label):
    # Anything wider than the viewport means horizontal scrolling on the phone.
    overflow = page.evaluate(
        """() => {
        const vw = document.documentElement.clientWidth;
        const bad = [];
        document.querySelectorAll('body *').forEach((el) => {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.right > vw + 1 && getComputedStyle(el).position !== 'fixed') {
            bad.push(`${el.tagName.toLowerCase()}#${el.id}.${el.className}`.slice(0, 80));
          }
        });
        return { scrollW: document.documentElement.scrollWidth, vw, bad: bad.slice(0, 10) };
      }"""
    )
    if overflow["scrollW"] > overflow["vw"] or overflow["bad"]:
        problems.append(f"{label}: horizontal overflow {overflow}")
    small = page.evaluate(
        """() => Array.from(document.querySelectorAll('button, input, select, textarea, summary'))
          .filter((el) => el.offsetParent !== null)
          .map((el) => { const r = (el.type === 'checkbox' && el.closest('label') ? el.closest('label') : el).getBoundingClientRect(); return { id: el.id || el.className || el.textContent.trim().slice(0, 20), h: Math.round(r.height), w: Math.round(r.width) }; })
          .filter((s) => s.h < 38 || s.w < 38)"""
    )
    if small:
        problems.append(f"{label}: small tap targets {small[:8]}")


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=chrome, args=["--no-sandbox"])
    ctx = browser.new_context(viewport={"width": 412, "height": 915}, device_scale_factor=2, is_mobile=True, has_touch=True)
    page = ctx.new_page()
    logs = []
    page.on("console", lambda m: logs.append(f"{m.type}: {m.text}"))
    page.on("pageerror", lambda e: logs.append(f"pageerror: {e}"))

    page.goto(base, wait_until="networkidle")
    page.wait_for_timeout(500)
    page.screenshot(path=str(out / "01-setup-top.png"))
    page.screenshot(path=str(out / "02-setup-full.png"), full_page=True)
    check_page(page, "setup")

    page.click("button[data-tab=plan]")
    page.wait_for_timeout(300)
    page.screenshot(path=str(out / "03-plan-full.png"), full_page=True)
    check_page(page, "plan")
    status = page.inner_text("#ar-status")

    # Open the couch example through a share link, in inches, with D-rings.
    couch = json.loads((root / "examples" / "couch-wall.json").read_text())
    couch["unit"] = "in"
    link = page.evaluate("(o) => import('./js/share.js').then((m) => m.makeShareUrl(location.href, o))", couch)
    page.goto(link, wait_until="networkidle")
    page.wait_for_timeout(500)
    hash_after = page.evaluate("location.hash")
    tab = page.evaluate("document.querySelector('[aria-selected=true]').dataset.tab")
    page.screenshot(path=str(out / "04-link-couch-plan-inches.png"), full_page=True)
    check_page(page, "plan from link")
    rows = page.eval_on_selector_all("#nail-table tbody tr", "rs => rs.map(r => r.innerText.replace(/\\s+/g, ' '))")

    page.click("button[data-tab=setup]")
    page.wait_for_timeout(300)
    page.screenshot(path=str(out / "05-setup-couch-full.png"), full_page=True)
    check_page(page, "setup couch")

    # Edit a value with a Polish decimal comma and check the plan follows.
    page.click("button[data-unit=cm]")
    page.fill("#arr-furngap", "25,5")
    page.click("button[data-tab=plan]")
    page.wait_for_timeout(200)
    rows_after = page.eval_on_selector_all("#nail-table tbody tr", "rs => rs.map(r => r.innerText.replace(/\\s+/g, ' '))")

    # Grid and custom modes render without errors.
    page.click("button[data-tab=setup]")
    page.click("#arr-type button[data-v=grid]")
    page.click("#arr-type button[data-v=custom]")
    page.wait_for_timeout(200)
    page.screenshot(path=str(out / "06-setup-custom.png"), full_page=True)
    page.click("button[data-tab=layouts]")
    page.wait_for_timeout(200)
    page.screenshot(path=str(out / "07-layouts.png"), full_page=True)
    check_page(page, "layouts")

    # The AR module and three.js must at least load and parse here.
    ar_mod = page.evaluate("import('./js/ar.js').then((m) => typeof m.runAR).catch((e) => 'ERROR ' + e.message)")
    sw = page.evaluate("navigator.serviceWorker.getRegistration().then((r) => !!r)")
    xr_overlay_hidden = page.evaluate("document.getElementById('xr-overlay').hidden")

    browser.close()

print("AR status text:", status)
print("Hash cleared after link load:", hash_after == "", "| tab after link:", tab)
print("Nail rows from link (inches):", rows)
print("Nail rows after editing the gap to 25,5 cm:", rows_after)
print("ar.js import:", ar_mod, "| service worker registered:", sw, "| overlay hidden:", xr_overlay_hidden)
print("Console:")
for line in logs:
    print("  ", line)
print("Layout problems:" if problems else "No layout problems found.")
for pr in problems:
    print("  ", pr)
