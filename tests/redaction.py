"""End-to-end tests for the static app. See README for the two browser modes."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory
from threading import Thread
from urllib.parse import urlparse

import fitz
from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]


def sample(folder):
    source = folder / "private-name.pdf"
    with fitz.open() as pdf:
        for w, h in [(400, 500), (500, 400)]:
            page = pdf.new_page(width=w, height=h)
            page.insert_text((50, 60), "SECRET")
            page.insert_text((50, 200), "VISIBLE")
        page = pdf.new_page(width=400, height=500)
        page.insert_text((50, 450), "SECRET")
        page.insert_text((190, 450), "VISIBLE")
        page.set_rotation(90)
        pdf.set_metadata({"author": "SECRET"})
        pdf.embfile_add("secret.txt", b"SECRET")
        pdf.save(source)
    return source


def appearance(tab):
    # Even visitors who prefer dark OS colors get the light default.
    root = tab.locator("html")
    expect(root).to_have_attribute("data-theme", "light")
    tab.click('[data-mode="dark"]')
    expect(root).to_have_attribute("data-theme", "dark")
    expect(tab.locator('[data-mode="dark"]')).to_have_attribute("aria-pressed", "true")
    tab.reload()
    if tab.url.startswith("http"):
        expect(root).to_have_attribute("data-theme", "dark")
    tab.click("#btnHelp")
    expect(tab.locator("#guide")).to_be_visible()
    tab.keyboard.press("Escape")
    expect(tab.locator("#guide")).to_be_hidden()


def mark(tab, number):
    overlay = tab.locator(f'[data-index="{number - 1}"] .overlay')
    expect(overlay).to_be_visible()
    box = overlay.bounding_box()
    # Mark the same portion of each page, irrespective of viewport and rotation.
    x, y = box["x"], box["y"]
    w, h = box["width"], box["height"]
    tab.mouse.move(x + .06 * w, y + .07 * h)
    tab.mouse.down()
    tab.mouse.move(x + .32 * w, y + .22 * h)
    tab.mouse.up()
    expect(overlay.locator("div")).to_have_count(1)


def check_pdf(download):
    assert download.suggested_filename == "redacted.pdf"
    with fitz.open(download.path()) as result:
        assert len(result) == 3 and "SECRET" not in str(result.metadata)
        assert not result.embfile_count()
        for page in result:
            assert page.rect.width == (400 if page.number == 0 else 500)
            assert not page.get_text()
            assert not list(page.annots())
            images = page.get_image_info(xrefs=True)
            assert len(images) == 1
            pixels = page.get_pixmap()
            assert pixels.pixel(50, 55) == (0, 0, 0)
            assert pixels.pixel(10, 10) == (255, 255, 255)
            assert min(page.get_pixmap(clip=fitz.Rect(45, 180, 110, 210)).samples) < 100
            # Verify the embedded image itself contains the opaque rectangle.
            image = fitz.Pixmap(result, images[0]["xref"])
            assert image.pixel(125, 137)[:3] == (0, 0, 0)
            assert image.pixel(int(image.width * .33), 137)[:3] == (255, 255, 255)


def editing(tab, source):
    upload = tab.locator("#fileInput")
    export = tab.locator("#btnExport")
    count = tab.locator("#boxCount")
    upload.set_input_files(dict(name="bad.pdf", mimeType="application/pdf", buffer=b"bad"))
    expect(tab.locator("#loadStatus")).to_contain_text("Could not open")
    upload.set_input_files(source)
    expect(tab.locator("#status")).to_contain_text("Mark at least")
    expect(export).to_be_disabled()
    mark(tab, 1)
    tab.click("#zoomIn")
    expect(tab.locator("#zoomFit")).to_have_text("125%")
    tab.click("#next")
    mark(tab, 2)
    tab.click("#next")
    mark(tab, 3)
    expect(count).to_have_text("3 areas marked")
    expect(tab.locator('[data-index="0"] canvas')).to_have_count(0)
    tab.click("#btnClear")
    tab.click("#btnClearPage")
    expect(count).to_have_text("2 areas marked")
    tab.keyboard.press("Control+z")
    expect(count).to_have_text("3 areas marked")
    tab.click("#btnRedo")
    expect(count).to_have_text("2 areas marked")
    tab.click("#btnUndo")
    tab.click("#btnClear")
    tab.click("#btnClearAll")
    expect(export).to_be_disabled()
    tab.click("#btnUndo")
    expect(count).to_have_text("3 areas marked")
    tab.click("#zoomFit")
    tab.locator("#pageNumber").fill("1")
    tab.keyboard.press("Enter")
    expect(tab.locator('[data-index="0"] .overlay div')).to_have_count(1)
    tab.click("#btnPreview")
    canvas = tab.locator('[data-index="0"] canvas')
    expect(canvas).to_be_visible()
    assert canvas.evaluate("c => [...c.getContext('2d').getImageData(125,137,1,1).data]") == [0, 0, 0, 255]
    tab.click('[data-mode="light"]')
    tab.locator('[data-index="0"] .overlay').click(position={"x": 100, "y": 100})
    expect(count).to_have_text("3 areas marked")
    tab.evaluate("window.saved = window.jspdf; window.jspdf = null")
    export.click()
    expect(tab.locator("#status")).to_contain_text("Export failed")
    tab.evaluate("window.jspdf = window.saved")
    with tab.expect_download() as download:
        export.click()
    check_pdf(download.value)
    tab.click("#btnForget")
    expect(tab.locator(".page-box")).to_have_count(0)
    upload.set_input_files(source)
    expect(tab.locator("#status")).to_contain_text("Mark at least")
    expect(export).to_be_disabled()
    expect(tab.locator("#btnUndo")).to_be_disabled()
    tab.click("#btnForget")


def mobile(tab):
    tab.set_viewport_size({"width": 360, "height": 740})
    tab.click("#sample")
    expect(tab.locator(".overlay")).to_be_visible()
    assert tab.evaluate("document.documentElement.scrollWidth <= innerWidth")
    tab.click("#zoomIn")
    tab.click("#zoomIn")
    tab.click("#btnPan")
    overlay = tab.locator(".overlay")
    box = overlay.bounding_box()
    before = tab.locator("#pages").evaluate("p => p.scrollLeft")
    tab.mouse.move(170, box["y"] + 200)
    tab.mouse.down()
    tab.mouse.move(110, box["y"] + 200)
    tab.mouse.up()
    assert tab.locator("#pages").evaluate("p => p.scrollLeft") > before
    expect(tab.locator("#btnExport")).to_be_disabled()
    tab.click("#btnForget")


def run():
    parser = argparse.ArgumentParser()
    parser.add_argument("--webkit-file", action="store_true")
    args = parser.parse_args()
    handler = partial(SimpleHTTPRequestHandler, directory=str(ROOT))
    with (TemporaryDirectory() as tmp, sync_playwright() as pw,
          ThreadingHTTPServer(("127.0.0.1", 0), handler) as server):
        if args.webkit_file:
            browser = pw.webkit.launch(executable_path=pw.webkit.executable_path)
            url = (ROOT / "index.html").as_uri()
        else:
            Thread(target=server.serve_forever, daemon=True).start()
            browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
            url = f"http://127.0.0.1:{server.server_port}/"
        tab = browser.new_page(color_scheme="dark")
        tab.set_default_timeout(10000)
        errors = []
        tab.on("pageerror", lambda error: errors.append(str(error)))
        requests = []
        tab.on("request", lambda r: requests.append((urlparse(r.url).netloc, r.method)))
        tab.goto(url)
        appearance(tab)
        editing(tab, sample(Path(tmp)))
        mobile(tab)
        assert not errors, errors
        assert all(host in ("", urlparse(url).netloc) and method == "GET"
                   for host, method in requests), requests
        browser.close()
        if not args.webkit_file:
            server.shutdown()
        print("Passed:", url)


if __name__ == "__main__":
    run()
