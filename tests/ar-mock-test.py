# Drives the whole AR flow in headless Chrome against a fake WebXR session (tests/xr-mock.js):
# start, set left, set right, check, guidance offsets, on-target buzz, screen tap, recalibrate,
# log panel, exit. This checks ar.js and three.js wiring, not real ARCore tracking.
# Usage: python3 tests/ar-mock-test.py http://localhost:8765/ /tmp/shots [/usr/bin/google-chrome]
import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

base = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8765/"
out = Path(sys.argv[2] if len(sys.argv) > 2 else "/tmp/shots")
chrome = sys.argv[3] if len(sys.argv) > 3 else "/usr/bin/google-chrome"
out.mkdir(parents=True, exist_ok=True)
root = Path(__file__).resolve().parent.parent

failures = []


def expect(cond, msg):
    print(("ok   " if cond else "FAIL ") + msg)
    if not cond:
        failures.append(msg)


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=chrome, args=["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
    ctx = browser.new_context(viewport={"width": 412, "height": 915}, device_scale_factor=2, is_mobile=True, has_touch=True)
    ctx.add_init_script(path=str(root / "tests" / "xr-mock.js"))
    page = ctx.new_page()
    logs = []
    page.on("console", lambda m: logs.append(f"{m.type}: {m.text}"))
    page.on("pageerror", lambda e: logs.append(f"pageerror: {e}"))

    couch = json.loads((root / "examples" / "couch-wall.json").read_text())
    page.goto(base, wait_until="networkidle")
    link = page.evaluate("(o) => import('./js/share.js').then((m) => m.makeShareUrl(location.href, o))", couch)
    page.goto(link, wait_until="networkidle")
    page.wait_for_timeout(300)
    expect(page.is_enabled("#start-ar"), "Start AR is enabled when immersive-ar is supported")

    page.click("#start-ar")
    page.wait_for_timeout(1200)
    init = page.evaluate("({ req: __mock.init.requiredFeatures, opt: __mock.init.optionalFeatures, root: __mock.init.domOverlay.root.id })")
    expect(init["req"] == ["hit-test", "local-floor"], f"required features {init['req']}")
    expect(set(init["opt"]) == {"dom-overlay", "anchors", "plane-detection"}, f"optional features {init['opt']}")
    expect(init["root"] == "xr-overlay", "dom overlay root is #xr-overlay")
    expect(page.evaluate("!!__mock.state.hitOpts && !!__mock.state.hitOpts.offsetRay"), "hit test uses a corrected centre ray")
    expect(page.evaluate("__mock.state.frames") > 10, "frames are running")

    # make the WebGL canvas visible over a wall-coloured background for screenshots
    page.add_style_tag(content="main,.topbar,.tabs{visibility:hidden} body{background:#cfc9bf} canvas{position:fixed!important;left:0!important;top:0!important;width:100vw!important;height:100vh!important;opacity:1!important;z-index:99!important}")

    title = page.inner_text("#xr-title")
    expect("Step 1" in title, f"first step shown: {title}")
    # aim at the floor 1 cm in front of the left reference point
    page.evaluate("__mock.lookAtFloor(__mock.floorNear(__mock.L, 1))")
    page.wait_for_timeout(300)
    expect(page.is_enabled("#xr-primary"), "Set left is enabled with a floor hit")
    page.screenshot(path=str(out / "ar-01-left.png"))
    page.click("#xr-primary")
    page.wait_for_timeout(300)
    expect("Step 2" in page.inner_text("#xr-title"), "moved to the right point")
    page.evaluate("__mock.lookAtFloor(__mock.floorNear(__mock.R, 1))")
    page.wait_for_timeout(300)
    page.click("#xr-primary")
    page.wait_for_timeout(400)
    body = page.inner_text("#xr-body")
    expect("AR measured 317 cm, you entered 320 cm" in body, f"check text: {body}")
    expect(page.inner_text("#xr-primary") == "Start marking", "under 3% offers Start marking")
    page.evaluate("__mock.lookAtWall(160, 150, 320, 1.6)")
    page.wait_for_timeout(300)
    page.screenshot(path=str(out / "ar-02-check.png"))

    page.click("#xr-primary")
    page.wait_for_timeout(200)
    # nail 2 of the couch example is the left D-ring at 140 cm, 177 cm
    page.evaluate("__mock.lookAtWall(140 - 2.5, 177 - 1, 320)")
    page.wait_for_timeout(300)
    big = page.inner_text("#xr-readout-big")
    small = page.inner_text("#xr-readout-small")
    expect(big == "Nail 2", f"nearest nail: {big}")
    expect(small == "2.5 cm right, 1 cm up", f"offset text: {small}")
    page.screenshot(path=str(out / "ar-03-guide.png"))
    page.evaluate("__mock.lookAtWall(140.2, 176.9, 320)")
    page.wait_for_timeout(300)
    expect("mark it" in page.inner_text("#xr-readout-big"), "on target within 0.5 cm")
    expect(page.evaluate("__mock.state.vibrations.length") >= 1, "vibrates when on target")
    expect(page.evaluate("document.getElementById('xr-readout').className") == "good", "readout turns green")
    page.screenshot(path=str(out / "ar-04-on-target.png"))
    page.evaluate("__mock.lookAtWall(218, 170, 320, 0.5)")
    page.wait_for_timeout(250)
    expect(page.inner_text("#xr-readout-big").startswith("Nail 4"), "switches to the nearest nail")

    # buttons must not double as AR taps
    prevented = page.evaluate("""() => {
      const e = new Event('beforexrselect', { bubbles: true, cancelable: true });
      document.getElementById('xr-recal').dispatchEvent(e);
      const onButton = e.defaultPrevented;
      const e2 = new Event('beforexrselect', { bubbles: true, cancelable: true });
      document.getElementById('xr-overlay').dispatchEvent(e2);
      return [onButton, e2.defaultPrevented];
    }""")
    expect(prevented == [True, False], f"beforexrselect blocked on buttons only: {prevented}")

    # recalibrate, then set the left point with a screen tap (select event)
    page.click("#xr-recal")
    page.wait_for_timeout(200)
    expect("Step 1" in page.inner_text("#xr-title"), "recalibrate goes back to step 1")
    page.evaluate("__mock.lookAtFloor(__mock.floorNear(__mock.L, 1))")
    page.wait_for_timeout(700)
    page.evaluate("__mock.session.dispatchEvent(new Event('select'))")
    page.wait_for_timeout(300)
    expect("Step 2" in page.inner_text("#xr-title"), "screen tap sets the point")

    # wall method link, then tracking loss
    page.click("#xr-recal")
    page.wait_for_timeout(150)
    page.click("#xr-link")
    page.wait_for_timeout(200)
    expect("Wall method" in page.inner_text("#xr-title"), "secondary wall method reachable")
    page.evaluate("__mock.lookAtWall(1, 120, 320, 1.0)")
    page.wait_for_timeout(250)
    page.click("#xr-primary")
    page.wait_for_timeout(250)
    page.evaluate("__mock.lookAtWall(319, 120, 320, 1.0)")
    page.wait_for_timeout(700)
    page.click("#xr-primary")
    page.wait_for_timeout(250)
    expect("step 3" in page.inner_text("#xr-title"), "wall method asks for the floor")
    page.click("#xr-secondary")
    page.wait_for_timeout(250)
    body = page.inner_text("#xr-body")
    expect("AR measured" in body and "guess" in body, f"wall method check: {body[:90]}")
    page.evaluate("__mock.state.emulated = true")
    page.wait_for_timeout(200)
    expect(page.inner_text("#xr-tracking") == "Tracking lost", "tracking loss is shown")
    page.evaluate("__mock.state.emulated = false")

    page.click("#xr-logbtn")
    page.wait_for_timeout(200)
    log_text = page.inner_text("#xr-log")
    print("\n".join(l for l in log_text.splitlines() if "Set " in l or "Action" in l or "Anchor" in l))
    expect("Anchor ready" in log_text, "anchors were created")
    expect("Planes:" in log_text, "plane counts are logged")
    page.screenshot(path=str(out / "ar-05-log.png"))
    page.click("#xr-logbtn")

    page.click("#xr-exit")
    page.wait_for_timeout(400)
    expect(page.evaluate("document.getElementById('xr-overlay').hidden"), "overlay hidden after exit")
    expect(page.is_enabled("#start-ar"), "Start AR enabled again after exit")
    expect(page.evaluate("document.querySelectorAll('canvas').length") == 0, "canvas removed after exit")

    browser.close()

errors = [line for line in logs if line.startswith(("error", "pageerror")) or "ERROR" in line]
print("Errors in console:" if errors else "No console errors.")
for line in errors:
    print("  ", line)
print(f"{len(failures)} failures")
sys.exit(1 if failures or errors else 0)
